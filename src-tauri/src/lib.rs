//! Лаунчер: список утилит с GitHub, установка через их установщики, запуск.
//!
//! Откуда что берётся:
//! - список утилит — apps.json в репозитории лаунчера (без сети — кеш, потом встроенная копия);
//! - версия, размер, ссылка и SHA-256 — из последнего GitHub Release каждой утилиты (страницы github.com, API — запасной путь);
//! - что установлено — из «Установленных приложений» Windows (реестр Uninstall).

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

/// Сюда выкладывается apps.json. Новая утилита = новый блок в этом файле.
const CATALOG_URL: &str = "https://raw.githubusercontent.com/studiomurda09-dotcom/launcher/main/ui/apps.json";
const BUNDLED_CATALOG: &str = include_str!("../../ui/apps.json");
/// Аккаунт GitHub, из релизов которого лаунчер соглашается что-то ставить.
const OWNER: &str = "studiomurda09-dotcom";
const UA: &str = concat!("ProryvLauncher/", env!("CARGO_PKG_VERSION"));

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().user_agent(UA).timeout_connect(Duration::from_secs(6)).timeout_read(Duration::from_secs(20)).build()
}

fn data_dir(app: &AppHandle) -> PathBuf {
    let dir = app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("ProryvLauncher"));
    let _ = fs::create_dir_all(&dir);
    dir
}

fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(p).ok()?).ok()
}

// ---------- Каталог ----------

fn fetch_catalog(app: &AppHandle) -> Value {
    let cache = data_dir(app).join("catalog.json");
    match agent().get(CATALOG_URL).call().ok().and_then(|r| r.into_json::<Value>().ok()) {
        Some(v) if v["apps"].is_array() => {
            let _ = fs::write(&cache, v.to_string());
            v
        }
        _ => read_json(&cache).unwrap_or_else(|| serde_json::from_str(BUNDLED_CATALOG).expect("встроенный apps.json")),
    }
}

/// Последний релиз утилиты: версия, дата, размер, ссылка, SHA-256.
/// Сначала через страницы github.com — у них нет лимита в 60 запросов в час, как у API.
/// Если версия не сменилась, хватает одного запроса. API — запасной путь, если GitHub поменяет страницы.
fn fetch_release(repo: &str, asset_pat: &str, cached: Option<&Value>) -> Option<Value> {
    web_release(repo, asset_pat, cached).or_else(|| api_release(repo, asset_pat))
}

fn web_release(repo: &str, asset_pat: &str, cached: Option<&Value>) -> Option<Value> {
    // /releases/latest отвечает редиректом на /releases/tag/<тег>
    let no_redirect = ureq::AgentBuilder::new().user_agent(UA).redirects(0).timeout_connect(Duration::from_secs(6)).timeout_read(Duration::from_secs(20)).build();
    let resp = no_redirect.get(&format!("https://github.com/{repo}/releases/latest")).call().ok()?;
    let tag = resp.header("location")?.rsplit_once("/releases/tag/")?.1.to_string();
    let version = tag.trim_start_matches('v');
    if let Some(c) = cached {
        if c["version"].as_str() == Some(version) && c["file"].as_str().is_some_and(|f| f.contains(asset_pat)) {
            return Some(c.clone());
        }
    }
    let html = agent().get(&format!("https://github.com/{repo}/releases/expanded_assets/{tag}")).call().ok()?.into_string().ok()?;
    let (file, sha256, size) = parse_assets(&html, asset_pat)?;
    let published = agent()
        .get(&format!("https://github.com/{repo}/releases/tag/{tag}"))
        .call()
        .ok()
        .and_then(|r| r.into_string().ok())
        .and_then(|h| Some(h.split_once("<relative-time")?.1.split_once("datetime=\"")?.1.split_once('"')?.0.to_string()));
    Some(json!({
        "version": version,
        "published": published,
        "size": size,
        "download": format!("https://github.com/{repo}/releases/download/{tag}/{file}"),
        "file": file,
        "sha256": sha256,
    }))
}

/// Из страницы expanded_assets: имя установщика, SHA-256 и размер (у каждого файла они идут
/// после ссылки на него: …/releases/download/<тег>/<имя>" … sha256:<hex> … 8.02 MB).
fn parse_assets(html: &str, asset_pat: &str) -> Option<(String, Option<String>, Option<u64>)> {
    html.split("/releases/download/").skip(1).find_map(|chunk| {
        let name = chunk.split_once('"')?.0.rsplit('/').next()?;
        if !(name.contains(asset_pat) && name.ends_with(".exe")) {
            return None;
        }
        let sha = chunk
            .split_once("sha256:")
            .map(|(_, s)| s.chars().take_while(char::is_ascii_hexdigit).collect::<String>())
            .filter(|s| s.len() == 64);
        let size = chunk.split(['>', '<']).find_map(|t| {
            let (num, unit) = t.trim().split_once(' ')?;
            let mul = match unit {
                "Bytes" => 1.0,
                "KB" => 1024.0,
                "MB" => 1048576.0,
                "GB" => 1073741824.0,
                _ => return None,
            };
            Some((num.parse::<f64>().ok()? * mul) as u64)
        });
        Some((name.to_string(), sha, size))
    })
}

fn api_release(repo: &str, asset_pat: &str) -> Option<Value> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let rel: Value = agent().get(&url).set("Accept", "application/vnd.github+json").call().ok()?.into_json().ok()?;
    let asset = rel["assets"].as_array()?.iter().find(|a| {
        let n = a["name"].as_str().unwrap_or("");
        n.contains(asset_pat) && n.ends_with(".exe")
    })?;
    Some(json!({
        "version": rel["tag_name"].as_str()?.trim_start_matches('v'),
        "published": rel["published_at"],
        "size": asset["size"],
        "download": asset["browser_download_url"],
        "file": asset["name"],
        "sha256": asset["digest"].as_str().map(|d| d.trim_start_matches("sha256:")),
    }))
}

#[tauri::command]
async fn catalog(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cat = fetch_catalog(&app);
        let rel_cache_path = data_dir(&app).join("releases.json");
        let mut rel_cache = read_json(&rel_cache_path).unwrap_or_else(|| json!({}));
        let mut online = true;
        if let Some(apps) = cat["apps"].as_array_mut() {
            for a in apps.iter_mut() {
                let (Some(repo), Some(pat)) = (a["repo"].as_str(), a["asset"].as_str()) else { continue };
                let id = a["id"].as_str().unwrap_or_default().to_string();
                let rel = match fetch_release(repo, pat, rel_cache.get(&id)) {
                    Some(r) => {
                        rel_cache[&id] = r.clone();
                        Some(r)
                    }
                    None => {
                        online = false;
                        rel_cache.get(&id).cloned()
                    }
                };
                a["release"] = rel.unwrap_or(Value::Null);
            }
        }
        let _ = fs::write(&rel_cache_path, rel_cache.to_string());
        cat["online"] = json!(online);
        Ok(cat)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Что установлено ----------

#[derive(Serialize, Default)]
struct Installed {
    version: String,
    exe: Option<String>,
    dir: Option<String>,
    uninstall: Option<String>,
}

fn find_installed(display_name: &str) -> Option<Installed> {
    use winreg::enums::*;
    use winreg::RegKey;
    const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let roots = [
        (HKEY_CURRENT_USER, KEY_READ),
        (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_32KEY),
    ];
    for (hive, flags) in roots {
        let Ok(list) = RegKey::predef(hive).open_subkey_with_flags(KEY, flags) else { continue };
        for name in list.enum_keys().flatten() {
            let Ok(k) = list.open_subkey_with_flags(&name, flags) else { continue };
            if k.get_value::<String, _>("DisplayName").ok().as_deref() != Some(display_name) {
                continue;
            }
            let get = |v: &str| k.get_value::<String, _>(v).ok().filter(|s| !s.trim().is_empty());
            // DisplayIcon бывает вида "C:\...\app.exe,0" или в кавычках.
            let exe = get("DisplayIcon").map(|s| s.split(',').next().unwrap_or("").trim_matches('"').to_string()).filter(|s| s.ends_with(".exe"));
            let dir = get("InstallLocation").map(|s| s.trim_matches('"').to_string()).or_else(|| exe.as_ref().and_then(|e| Path::new(e).parent().map(|p| p.display().to_string())));
            return Some(Installed { version: get("DisplayVersion").unwrap_or_default(), exe, dir, uninstall: get("UninstallString") });
        }
    }
    None
}

/// apps: пары (id, DisplayName в «Установленных приложениях»).
#[tauri::command]
fn installed(apps: Vec<(String, String)>) -> serde_json::Map<String, Value> {
    apps.into_iter()
        .filter_map(|(id, reg)| find_installed(&reg).map(|i| (id, serde_json::to_value(i).unwrap())))
        .collect()
}

// ---------- Запуск файлов через ShellExecute (работает и с UAC) ----------

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn shell_open(file: &str, args: Option<&str>) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let (f, verb) = (wide(file), wide("open"));
    let a = args.map(wide);
    let dir = Path::new(file).parent().map(|p| wide(&p.display().to_string()));
    let r = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            f.as_ptr(),
            a.as_ref().map_or(std::ptr::null(), |v| v.as_ptr()),
            dir.as_ref().map_or(std::ptr::null(), |v| v.as_ptr()),
            SW_SHOWNORMAL,
        )
    } as isize;
    if r > 32 { Ok(()) } else { Err(format!("Windows не смог открыть {file} (код {r})")) }
}

/// "C:\a b\x.exe" --flag  →  ("C:\a b\x.exe", Some("--flag"))
fn split_command(cmd: &str) -> (String, Option<String>) {
    let cmd = cmd.trim();
    let (exe, rest) = if let Some(s) = cmd.strip_prefix('"') {
        match s.find('"') {
            Some(i) => (&s[..i], &s[i + 1..]),
            None => (s, ""),
        }
    } else {
        match cmd.find(".exe") {
            Some(i) => (&cmd[..i + 4], &cmd[i + 4..]),
            None => (cmd, ""),
        }
    };
    let rest = rest.trim();
    (exe.to_string(), (!rest.is_empty()).then(|| rest.to_string()))
}

#[tauri::command]
fn launch(exe: String) -> Result<(), String> {
    shell_open(&exe, None)
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    shell_open(&path, None)
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Открываются только https-ссылки".into());
    }
    shell_open(&url, None)
}

#[tauri::command]
fn uninstall(command: String) -> Result<(), String> {
    let (exe, args) = split_command(&command);
    shell_open(&exe, args.as_deref())
}

// ---------- Установка ----------

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    pct: u32,
    stage: &'static str,
}

/// Скачивает установщик, сверяет SHA-256 и запускает его.
#[tauri::command]
async fn install(app: AppHandle, id: String, url: String, file: String, sha256: Option<String>) -> Result<(), String> {
    check_download(&url, &file, sha256.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |pct: u32, stage| {
            let _ = app.emit("install-progress", Progress { id: id.clone(), pct, stage });
        };
        emit(0, "download");
        let resp = agent().get(&url).call().map_err(|e| format!("Не удалось скачать: {e}"))?;
        let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
        let dir = data_dir(&app).join("downloads");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = dir.join(&file);
        let mut out = fs::File::create(&path).map_err(|e| e.to_string())?;
        let mut reader = resp.into_reader();
        let mut hasher = Sha256::new();
        let (mut buf, mut done, mut last) = (vec![0u8; 64 * 1024], 0u64, 0u32);
        loop {
            let n = reader.read(&mut buf).map_err(|e| format!("Обрыв загрузки: {e}"))?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            hasher.update(&buf[..n]);
            done += n as u64;
            if total > 0 {
                let pct = (done * 100 / total) as u32;
                if pct != last {
                    last = pct;
                    emit(pct, "download");
                }
            }
        }
        drop(out);

        emit(100, "verify");
        let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !sha256.as_deref().is_some_and(|want| got.eq_ignore_ascii_case(want)) {
            let _ = fs::remove_file(&path);
            return Err("Файл повреждён или подменён: контрольная сумма не совпала. Попробуйте ещё раз.".into());
        }

        emit(100, "installer");
        shell_open(&path.display().to_string(), None)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Ставим только установщики из релизов репозиториев каталога и только с известным SHA-256:
/// без хеша нельзя проверить, что скачалось именно то, что выложено.
fn check_download(url: &str, file: &str, sha256: Option<&str>) -> Result<(), String> {
    if file.contains(['/', '\\']) || !file.ends_with(".exe") {
        return Err("Странное имя файла установщика".into());
    }
    // https://github.com/<OWNER>/<репозиторий>/releases/download/<тег>/<файл> — новые утилиты из
    // свежего каталога тоже подходят, пока они в нашем аккаунте.
    let parts: Option<Vec<&str>> = url.strip_prefix(&format!("https://github.com/{OWNER}/")).map(|r| r.split('/').collect());
    let ours = parts.is_some_and(|p| {
        p.len() == 5 && p[1] == "releases" && p[2] == "download" && p.iter().all(|s| !s.is_empty() && !s.contains(['?', '#'])) && p[4] == file
    });
    if !ours {
        return Err("Скачивать можно только релизы утилит Proryv с GitHub".into());
    }
    if !sha256.is_some_and(|s| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit())) {
        return Err("GitHub не отдал контрольную сумму установщика — без неё ставить небезопасно. Попробуйте позже.".into());
    }
    Ok(())
}

// ---------- Обновление самого лаунчера ----------

/// Есть ли новая версия лаунчера (latest.json в релизах репозитория лаунчера).
#[tauri::command]
async fn check_self_update(app: AppHandle) -> Result<Option<Value>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| json!({ "version": u.version, "notes": u.body, "current": u.current_version })))
}

/// Скачивает новую версию, проверяет подпись, ставит и перезапускает лаунчер.
#[tauri::command]
async fn install_self_update(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let (mut done, mut last) = (0u64, u32::MAX);
    update
        .download_and_install(
            |chunk, total| {
                done += chunk as u64;
                let pct = total.filter(|t| *t > 0).map_or(0, |t| (done * 100 / t) as u32);
                if pct != last {
                    last = pct;
                    let _ = app.emit("self-update-progress", pct);
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("Не удалось обновить лаунчер: {e}"))?;
    app.restart();
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![catalog, installed, install, launch, open_path, open_url, uninstall, check_self_update, install_self_update])
        .run(tauri::generate_context!())
        .expect("не удалось запустить лаунчер");
}

#[cfg(test)]
mod tests {
    use super::{check_download, fetch_release, find_installed, parse_assets, split_command, OWNER};

    /// Живая проверка: GitHub и реестр этого компьютера. Запуск: cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_github_and_registry() {
        for (repo, pat, reg) in [("studiomurda09-dotcom/proryv", "_x64-setup.exe", "Proryv"), ("studiomurda09-dotcom/proryv-clean", "ProryvClean-Setup-", "Proryv Clean")] {
            let r = fetch_release(repo, pat, None).expect("релиз");
            assert_eq!(fetch_release(repo, pat, Some(&r)).as_ref(), Some(&r), "та же версия — берётся из кеша");
            println!("{repo}: {} {} {} bytes sha256={}", r["version"], r["file"], r["size"], r["sha256"]);
            assert!(r["sha256"].as_str().is_some_and(|s| s.len() == 64));
            let i = find_installed(reg);
            println!("  установлено: {:?}", i.as_ref().map(|i| (&i.version, &i.exe, &i.uninstall)));
        }
    }

    #[test]
    fn parses_expanded_assets_page() {
        // Кусок настоящей страницы github.com/<repo>/releases/expanded_assets/<тег>
        let html = r#"<a href="/o/proryv/releases/download/v0.4.3/latest.json" rel="nofollow"><span class="text-bold">latest.json</span></a>
            <span class="Truncate-text">sha256:ad7cd2cc00000000000000000000000000000000000000000000000000000000</span>
            <span class="color-fg-muted text-sm-left flex-auto ml-md-3 nowrap">2.87 KB</span>
            <a href="/o/proryv/releases/download/v0.4.3/Proryv_0.4.3_x64-setup.exe" rel="nofollow" data-turbo="false" class="wb-break-all"> <span class="text-bold">Proryv_0.4.3_x64-setup.exe</span> </a>
            <span data-view-component="true" class="Truncate-text">sha256:5614f1f1a0b59ef10eb47462aa807bf0945b4f23987c2437fd1a284d024d7be9</span>
            <clipboard-copy value="sha256:5614f1f1a0b59ef10eb47462aa807bf0945b4f23987c2437fd1a284d024d7be9"></clipboard-copy>
            <span class="color-fg-muted text-sm-left flex-auto ml-md-3 nowrap">3.58 MB</span>
            <a href="/o/proryv/releases/download/v0.4.3/Proryv_0.4.3_x64-setup.exe.sig" rel="nofollow">sig</a>"#;
        let (file, sha, size) = parse_assets(html, "_x64-setup.exe").expect("установщик");
        assert_eq!(file, "Proryv_0.4.3_x64-setup.exe");
        assert_eq!(sha.as_deref(), Some("5614f1f1a0b59ef10eb47462aa807bf0945b4f23987c2437fd1a284d024d7be9"));
        assert_eq!(size, Some((3.58 * 1048576.0) as u64));
        assert!(parse_assets(html, "ProryvClean-Setup-").is_none());
    }

    #[test]
    fn splits_quoted_and_plain_commands() {
        assert_eq!(split_command(r#""C:\a b\u.exe" --uninstall"#), (r"C:\a b\u.exe".into(), Some("--uninstall".into())));
        assert_eq!(split_command(r#""C:\a b\u.exe""#), (r"C:\a b\u.exe".into(), None));
        assert_eq!(split_command(r"C:\p\uninstall.exe /S"), (r"C:\p\uninstall.exe".into(), Some("/S".into())));
    }

    #[test]
    fn only_own_releases_with_hash_are_installed() {
        let sha = "a".repeat(64);
        let f = "ProryvClean-Setup-0.4.0.exe";
        let ok = format!("https://github.com/{OWNER}/proryv-clean/releases/download/v0.4.0/{f}");
        assert!(check_download(&ok, f, Some(&sha)).is_ok());
        assert!(check_download(&ok, f, None).is_err(), "без хеша не ставим");
        assert!(check_download(&ok, f, Some("")).is_err());
        assert!(check_download(&ok.replace(OWNER, "someone-else"), f, Some(&sha)).is_err(), "чужой репозиторий");
        assert!(check_download(&format!("https://github.com/{OWNER}/x/raw/main/{f}"), f, Some(&sha)).is_err());
        assert!(check_download(&format!("{ok}?x=1"), f, Some(&sha)).is_err());
        assert!(check_download(&ok, "other.exe", Some(&sha)).is_err());
    }
}
