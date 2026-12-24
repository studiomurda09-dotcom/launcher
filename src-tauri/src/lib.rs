//! Лаунчер: список утилит с GitHub, установка через их установщики, запуск.
//!
//! Откуда что берётся:
//! - список утилит — apps.json в репозитории лаунчера (без сети — кеш, потом встроенная копия);
//! - версия, размер, ссылка и SHA-256 — из последнего GitHub Release каждой утилиты (страницы github.com, API — запасной путь);
//! - что установлено — из «Установленных приложений» Windows (реестр Uninstall).

use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

/// Сюда выкладывается apps.json. Новая утилита = новый блок в этом файле.
const CATALOG_URL: &str = "https://raw.githubusercontent.com/studiomurda09-dotcom/launcher/main/ui/apps.json";
const BUNDLED_CATALOG: &str = include_str!("../../ui/apps.json");
/// Аккаунт GitHub, из релизов которого лаунчер соглашается что-то ставить.
const OWNER: &str = "studiomurda09-dotcom";
const UA: &str = concat!("ProryvLauncher/", env!("CARGO_PKG_VERSION"));

/// Каталог, который собрала сторона Rust. Окно называет только id утилиты, а пути, ссылки
/// и хеши команды берут отсюда и из реестра: подсунуть свой путь из интерфейса нельзя.
#[derive(Default)]
struct Shared {
    catalog: Mutex<Value>,
    /// Что сейчас ставится или удаляется.
    busy: Mutex<HashSet<String>>,
}

impl Shared {
    fn app(&self, id: &str) -> Result<Value, String> {
        find_app(&self.catalog.lock().unwrap(), id).ok_or_else(|| "Этой утилиты нет в каталоге".into())
    }
}

fn find_app(catalog: &Value, id: &str) -> Option<Value> {
    catalog["apps"].as_array()?.iter().find(|a| a["id"].as_str() == Some(id)).cloned()
}

/// Метка «утилита занята», снимается сама при выходе из команды.
struct Busy<'a>(&'a Shared, String);

impl<'a> Busy<'a> {
    fn take(shared: &'a Shared, id: &str) -> Result<Self, String> {
        if !shared.busy.lock().unwrap().insert(id.to_string()) {
            return Err("Эта утилита уже ставится или удаляется".into());
        }
        Ok(Busy(shared, id.to_string()))
    }
}

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.busy.lock().unwrap().remove(&self.1);
    }
}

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

/// Сохранённый каталог, а если его нет или он битый — встроенный.
fn saved_catalog(dir: &Path) -> Value {
    read_json(&dir.join("catalog.json"))
        .and_then(clean_catalog)
        .unwrap_or_else(|| serde_json::from_str(BUNDLED_CATALOG).expect("встроенный apps.json"))
}

fn fetch_catalog(dir: &Path) -> Value {
    match agent().get(CATALOG_URL).call().ok().and_then(|r| r.into_json::<Value>().ok()).and_then(clean_catalog) {
        Some(v) => {
            let _ = fs::write(dir.join("catalog.json"), v.to_string());
            v
        }
        None => saved_catalog(dir),
    }
}

/// Утилиты без нормального id отбрасываем: по id лаунчер находит программу и хранит её релиз.
fn clean_catalog(mut cat: Value) -> Option<Value> {
    let ok = |a: &Value| a["id"].as_str().is_some_and(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));
    cat.get_mut("apps")?.as_array_mut()?.retain(ok);
    Some(cat)
}

/// Вписывает релизы в каталог и говорит, все ли удалось узнать.
/// Спрашиваем обо всех утилитах сразу: одна медленная не держит остальные.
fn add_releases(cat: &mut Value, saved: &mut Value, fetch: impl Fn(&str, &str, Option<&Value>) -> Option<Value> + Sync) -> bool {
    let Some(apps) = cat["apps"].as_array_mut() else { return true };
    let found: Vec<Option<Option<Value>>> = std::thread::scope(|s| {
        let (fetch, saved) = (&fetch, &*saved);
        let jobs: Vec<_> = apps
            .iter()
            .map(|a| {
                let (id, repo, pat) = (a["id"].as_str().unwrap_or_default(), a["repo"].as_str(), a["asset"].as_str());
                repo.zip(pat).map(|(repo, pat)| s.spawn(move || fetch(repo, pat, saved.get(id))))
            })
            .collect();
        jobs.into_iter().map(|j| j.map(|j| j.join().unwrap_or(None))).collect()
    });
    let mut online = true;
    for (a, found) in apps.iter_mut().zip(found) {
        let Some(found) = found else { continue };
        let id = a["id"].as_str().unwrap_or_default().to_string();
        match found {
            Some(r) => saved[&id] = r,
            None => online = false,
        }
        a["release"] = saved.get(&id).cloned().unwrap_or(Value::Null);
    }
    online
}

fn saved_releases(dir: &Path) -> Value {
    read_json(&dir.join("releases.json")).filter(Value::is_object).unwrap_or_else(|| json!({}))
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

/// Сохранённые данные без сети: их интерфейс показывает сразу, пока идёт проверка.
#[tauri::command]
fn catalog_saved(app: AppHandle, shared: State<Shared>) -> Value {
    let dir = data_dir(&app);
    let mut cat = saved_catalog(&dir);
    add_releases(&mut cat, &mut saved_releases(&dir), |_, _, saved| saved.cloned());
    *shared.catalog.lock().unwrap() = cat.clone();
    cat
}

/// Свежий каталог и релизы с GitHub.
#[tauri::command]
async fn catalog(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = data_dir(&app);
        let mut cat = fetch_catalog(&dir);
        let mut releases = saved_releases(&dir);
        let online = add_releases(&mut cat, &mut releases, fetch_release);
        let _ = fs::write(dir.join("releases.json"), releases.to_string());
        cat["online"] = json!(online);
        *app.state::<Shared>().catalog.lock().unwrap() = cat.clone();
        cat
    })
    .await
    .map_err(|e| e.to_string())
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

#[tauri::command]
fn installed(shared: State<Shared>) -> serde_json::Map<String, Value> {
    let cat = shared.catalog.lock().unwrap().clone();
    let apps = cat["apps"].as_array().cloned().unwrap_or_default();
    apps.iter()
        .filter_map(|a| Some((a["id"].as_str()?.to_string(), serde_json::to_value(find_installed(a["reg"].as_str()?)?).ok()?)))
        .collect()
}

/// Где лежит программа из каталога. Всё остальное команды ниже не открывают.
fn installed_app(shared: &Shared, id: &str) -> Result<Installed, String> {
    let app = shared.app(id)?;
    app["reg"].as_str().and_then(find_installed).ok_or_else(|| "Программа не установлена".into())
}

/// Сравнение версий вида 0.4.10 по числам.
fn cmp_ver(a: &str, b: &str) -> std::cmp::Ordering {
    let p = |s: &str| {
        let mut v: Vec<u64> = s.split(['.', '+', '-']).map(|n| n.parse().unwrap_or(0)).collect();
        while v.last() == Some(&0) {
            v.pop();
        }
        v
    };
    p(a).cmp(&p(b))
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
    if r > 32 { Ok(()) } else { Err(open_error(file, r)) }
}

fn open_error(file: &str, code: isize) -> String {
    format!("Windows не смог открыть файл: {file} (код {code})")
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

/// Запущенный процесс, за которым следим.
struct Proc(isize);

impl Proc {
    /// Запускает файл и отдаёт процесс. None — человек отказался в окне прав администратора.
    fn start(file: &str, args: Option<&str>) -> Result<Option<Proc>, String> {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_CANCELLED};
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let (f, a) = (wide(file), args.map(wide));
        let dir = Path::new(file).parent().map(|p| wide(&p.display().to_string()));
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        // Без окна Windows об ошибке: её покажет лаунчер. Запрос прав администратора остаётся.
        info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
        info.lpFile = f.as_ptr();
        info.lpParameters = a.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());
        info.lpDirectory = dir.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());
        info.nShow = SW_SHOWNORMAL;
        if unsafe { ShellExecuteExW(&mut info) } == 0 {
            let code = unsafe { GetLastError() };
            return if code == ERROR_CANCELLED { Ok(None) } else { Err(open_error(file, code as isize)) };
        }
        if info.hProcess.is_null() {
            return Err(open_error(file, 0));
        }
        Ok(Some(Proc(info.hProcess as isize)))
    }

    fn running(&self) -> bool {
        use windows_sys::Win32::Foundation::WAIT_TIMEOUT;
        unsafe { windows_sys::Win32::System::Threading::WaitForSingleObject(self.0 as _, 0) == WAIT_TIMEOUT }
    }

    /// Деинсталлятор NSIS копирует себя во временную папку (Un_A.exe, раньше Au_.exe) и сразу
    /// выходит: настоящее удаление идёт в копии, поэтому ждать надо и её.
    fn uninstall_running(&self) -> bool {
        if self.running() {
            return true;
        }
        let pid = unsafe { windows_sys::Win32::System::Threading::GetProcessId(self.0 as _) };
        processes().iter().any(|(parent, name)| *parent == pid && (name.starts_with("un_") || name.starts_with("au_")))
    }
}

impl Drop for Proc {
    fn drop(&mut self) {
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as _) };
    }
}

/// Все процессы: (номер родителя, имя файла маленькими буквами). Видны и запущенные от администратора.
fn processes() -> Vec<(u32, String)> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
    let mut out = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return out;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut e);
        while more != 0 {
            let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            out.push((e.th32ParentProcessID, String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase()));
            more = Process32NextW(snap, &mut e);
        }
        CloseHandle(snap);
    }
    out
}

/// Ждёт результата, пока жив процесс. true — получилось, false — окно закрыли, а результата нет.
fn wait_for(running: impl Fn() -> bool, done: impl Fn() -> bool, step: Duration) -> bool {
    loop {
        // Порядок важен: сначала «жив ли», потом «готово ли» — иначе потеряем результат,
        // который появился между двумя проверками.
        let alive = running();
        if done() {
            return true;
        }
        if !alive {
            return false;
        }
        std::thread::sleep(step);
    }
}

const STEP: Duration = Duration::from_millis(500);

/// Полный путь к существующему .exe.
fn check_exe(path: &str) -> Result<&str, String> {
    let p = Path::new(path);
    if p.is_absolute() && p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")) {
        Ok(path)
    } else {
        Err("Файл программы не найден".into())
    }
}

#[tauri::command]
fn launch(shared: State<Shared>, id: String) -> Result<(), String> {
    let exe = installed_app(&shared, &id)?.exe.unwrap_or_default();
    shell_open(check_exe(&exe)?, None)
}

#[tauri::command]
fn open_folder(shared: State<Shared>, id: String) -> Result<(), String> {
    let dir = installed_app(&shared, &id)?.dir.unwrap_or_default();
    if !(Path::new(&dir).is_absolute() && Path::new(&dir).is_dir()) {
        return Err("Папка программы не найдена".into());
    }
    shell_open(&dir, None)
}

/// Сайты, на которые ведут кнопки лаунчера.
fn check_url(url: &str) -> Result<(), String> {
    let host = url.strip_prefix("https://").and_then(|r| r.split('/').next());
    if host.is_some_and(|h| ["github.com", "www.virustotal.com", "discord.gg"].contains(&h)) {
        Ok(())
    } else {
        Err("Эту ссылку лаунчер не открывает".into())
    }
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    check_url(&url)?;
    shell_open(&url, None)
}

/// true — программа удалена, false — человек передумал.
#[tauri::command]
async fn uninstall(app: AppHandle, id: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let _busy = Busy::take(&shared, &id)?;
        let reg = shared.app(&id)?["reg"].as_str().unwrap_or_default().to_string();
        let (exe, args) = split_command(&installed_app(&shared, &id)?.uninstall.unwrap_or_default());
        // Программы, поставленные через MSI, удаляет сама Windows.
        if !exe.eq_ignore_ascii_case("msiexec.exe") {
            check_exe(&exe)?;
        }
        let Some(p) = Proc::start(&exe, args.as_deref())? else { return Ok(false) };
        Ok(wait_for(|| p.uninstall_running(), || find_installed(&reg).is_none(), STEP))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Установка ----------

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    pct: u32,
    stage: &'static str,
}

/// Скачивает установщик, сверяет размер и SHA-256, запускает и ждёт, чем кончится.
/// quiet — «Обновить всё»: установщик работает без вопросов, следующий ждёт его закрытия.
/// true — новая версия стоит, false — установщик закрыли раньше времени.
#[tauri::command]
async fn install(app: AppHandle, id: String, quiet: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let _busy = Busy::take(&shared, &id)?;
        let info = shared.app(&id)?;
        let (rel, reg) = (&info["release"], info["reg"].as_str().unwrap_or_default());
        let (url, file, sha) = (rel["download"].as_str().unwrap_or_default(), rel["file"].as_str().unwrap_or_default(), rel["sha256"].as_str());
        let version = rel["version"].as_str().unwrap_or_default();
        check_download(url, file, sha)?;

        let emit = |pct: u32, stage| {
            let _ = app.emit("install-progress", Progress { id: id.clone(), pct, stage });
        };
        let dir = downloads_dir(&app);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = dir.join(file);
        download(url, &path, sha.unwrap_or_default(), rel["size"].as_u64(), emit)?;

        emit(100, "installer");
        let before = find_installed(reg);
        let args = before.as_ref().filter(|_| quiet).and_then(|i| quiet_args(file, i.exe.as_deref()));
        let Some(p) = Proc::start(&path.display().to_string(), args)? else { return Ok(false) };
        let ok = wait_for(|| p.running(), || find_installed(reg).is_some_and(|i| cmp_ver(&i.version, version).is_ge()), STEP);
        if ok {
            if quiet {
                let started = Instant::now();
                while p.running() && started.elapsed() < Duration::from_secs(30) {
                    std::thread::sleep(STEP);
                }
            }
            // Окно «Готово» может ещё висеть, а запущенный файл Windows стереть не даст.
            std::thread::spawn(move || {
                while p.running() {
                    std::thread::sleep(Duration::from_secs(1));
                }
                remove_when_free(&path);
            });
        }
        Ok(ok)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Ключи обновления без вопросов — те же, с которыми программы обновляют себя сами.
fn quiet_args(file: &str, exe: Option<&str>) -> Option<&'static str> {
    if file.contains("-Setup-") {
        return Some("--update");
    }
    if !file.ends_with("_x64-setup.exe") {
        return None;
    }
    // /R открывает программу после установки: нужно, только если она и была открыта.
    let name = exe.and_then(|e| Path::new(e).file_name()).map(|n| n.to_string_lossy().to_lowercase());
    let open = name.is_some_and(|n| processes().iter().any(|(_, p)| *p == n));
    Some(if open { "/P /R /UPDATE" } else { "/P /UPDATE" })
}

fn download(url: &str, path: &Path, sha256: &str, size: Option<u64>, emit: impl Fn(u32, &'static str)) -> Result<(), String> {
    emit(0, "download");
    let part = path.with_extension("part");
    let got = (|| {
        let resp = agent().get(url).call().map_err(|e| format!("Не удалось скачать: {e}"))?;
        let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
        check_size(total, size)?;
        let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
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
                let pct = (done * 100 / total).min(100) as u32;
                if pct != last {
                    last = pct;
                    emit(pct, "download");
                }
            }
        }
        emit(100, "verify");
        check_size(done, size)?;
        Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>())
    })();
    let result = got.and_then(|got: String| {
        if !got.eq_ignore_ascii_case(sha256) {
            return Err("Файл повреждён или подменён: контрольная сумма не совпала. Попробуйте ещё раз.".into());
        }
        fs::rename(&part, path).map_err(|_| "Этот установщик уже открыт — закройте его и попробуйте снова".into())
    });
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

/// Размер со страницы GitHub округлён («3.58 MB»), поэтому сверяем с запасом в 1%.
/// Ноль — сервер не назвал размер заранее, тогда хватит проверки после загрузки.
fn check_size(got: u64, want: Option<u64>) -> Result<(), String> {
    match want {
        Some(want) if got > 0 && got.abs_diff(want) > want / 100 + 10_240 => Err("Размер установщика не совпал с тем, что указан на GitHub. Попробуйте ещё раз.".into()),
        _ => Ok(()),
    }
}

fn downloads_dir(app: &AppHandle) -> PathBuf {
    data_dir(app).join("downloads")
}

/// Сразу после выхода процесса файл ещё может быть занят (антивирус) — пробуем несколько раз.
fn remove_when_free(path: &Path) {
    for _ in 0..10 {
        if fs::remove_file(path).is_ok() || !path.exists() {
            return;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

/// Убирает установщики прошлых запусков. Вызывается до открытия окна: своих загрузок ещё нет,
/// второй копии лаунчера тоже, а файл открытого установщика Windows удалить не даст.
fn clean_downloads(dir: &Path) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        if p.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe") || x.eq_ignore_ascii_case("part")) {
            let _ = fs::remove_file(p);
        }
    }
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

/// Свёрнутое окно WebView2 скрытым не считает, поэтому говорим интерфейсу сами: пусть не рисует дождь.
fn watch_minimize(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::Resized(_) = event {
        let _ = window.emit("minimized", window.is_minimized().unwrap_or(false));
    }
}

pub fn run() {
    tauri::Builder::default()
        // Первым: вторая копия должна выйти раньше, чем что-то сделает.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Shared::default())
        .setup(|app| {
            clean_downloads(&downloads_dir(app.handle()));
            Ok(())
        })
        .on_window_event(watch_minimize)
        .invoke_handler(tauri::generate_handler![
            catalog_saved,
            catalog,
            installed,
            install,
            launch,
            open_folder,
            open_url,
            uninstall,
            check_self_update,
            install_self_update
        ])
        .run(tauri::generate_context!())
        .expect("не удалось запустить лаунчер");
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("launcher-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    /// Отвечает на один запрос и закрывает соединение. claim — какой размер назвать в заголовке.
    fn serve(body: Vec<u8>, claim: usize) -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/a.exe", l.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut c, _) = l.accept().unwrap();
            let _ = c.read(&mut [0; 2048]);
            let _ = c.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {claim}\r\nConnection: close\r\n\r\n").as_bytes());
            let _ = c.write_all(&body);
        });
        url
    }

    fn sha(b: &[u8]) -> String {
        Sha256::digest(b).iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn download_keeps_only_verified_file() {
        let d = temp("download");
        let (p, body) = (d.join("a.exe"), vec![7u8; 200_000]);
        let left = || fs::read_dir(&d).unwrap().count();
        let get = |url: String, sha: &str, size| download(&url, &p, sha, size, |_, _| {});

        assert!(get(serve(body.clone(), body.len()), &"0".repeat(64), None).unwrap_err().contains("контрольная сумма"));
        assert!(get(serve(body.clone(), body.len()), &sha(&body), Some(900_000)).unwrap_err().contains("Размер"));
        assert!(get(serve(body[..1000].to_vec(), body.len()), &sha(&body), None).is_err(), "обрыв на середине");
        assert_eq!(left(), 0, "после ошибки ничего не остаётся");

        get(serve(body.clone(), body.len()), &sha(&body), Some(200_000)).unwrap();
        assert_eq!(fs::read(&p).unwrap(), body);
        assert_eq!(left(), 1);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn old_installers_are_cleaned_but_open_one_stays() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = temp("clean");
        for f in ["old.exe", "half.part", "open.exe", "notes.txt"] {
            fs::write(d.join(f), "x").unwrap();
        }
        let open = fs::OpenOptions::new().read(true).share_mode(1).open(d.join("open.exe")).unwrap();
        clean_downloads(&d);
        let mut left: Vec<_> = fs::read_dir(&d).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["notes.txt", "open.exe"]);
        drop(open);
        clean_downloads(&d.join("нет такой папки"));
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn closed_window_ends_the_wait() {
        let cmd = std::env::var("ComSpec").unwrap();
        let started = Instant::now();
        let p = Proc::start(&cmd, Some("/C exit 0")).unwrap().unwrap();
        assert!(!wait_for(|| p.running(), || false, Duration::from_millis(20)), "закрыли — результата нет");
        assert!(started.elapsed() < Duration::from_secs(30));
        assert!(wait_for(|| true, || true, Duration::from_millis(20)), "готово, хотя окно ещё открыто");
        assert!(!p.uninstall_running());
        assert!(Proc::start(r"C:\нет\такого.exe", None).is_err());
    }

    #[test]
    fn only_catalog_apps_can_be_opened() {
        let s = Shared::default();
        assert!(installed_app(&s, "proryv").is_err(), "каталог ещё не загружен");
        *s.catalog.lock().unwrap() = json!({ "apps": [{ "id": "ghost", "reg": "Нет такой программы 12345" }, { "id": "noreg" }] });
        for id in [r"C:\Windows\System32\cmd.exe", "cmd", "", "../ghost", "Ghost"] {
            assert_eq!(installed_app(&s, id).err().unwrap(), "Этой утилиты нет в каталоге", "{id}");
        }
        assert_eq!(installed_app(&s, "ghost").err().unwrap(), "Программа не установлена");
        assert!(installed_app(&s, "noreg").is_err());
        assert!(check_exe("cmd.exe").is_err(), "только полный путь");
        assert!(check_exe(r"C:\Windows\win.ini").is_err(), "только .exe");
        assert!(check_exe(&std::env::var("ComSpec").unwrap()).is_ok());
    }

    #[test]
    fn only_known_sites_are_opened() {
        for ok in ["https://github.com/a/b", "https://discord.gg/x", "https://www.virustotal.com/gui/file/1"] {
            assert!(check_url(ok).is_ok(), "{ok}");
        }
        for bad in ["http://github.com/", "https://github.com.evil.io/", "https://github.com@evil.io/", r"https://evil.io\github.com/", "file:///C:/a.exe", "calc.exe", ""] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn same_app_is_not_installed_twice() {
        let s = Shared::default();
        let first = Busy::take(&s, "clean").unwrap();
        assert!(Busy::take(&s, "clean").is_err());
        assert!(Busy::take(&s, "proryv").is_ok(), "другую можно");
        drop(first);
        assert!(Busy::take(&s, "clean").is_ok());
    }

    #[test]
    fn versions_compare_by_numbers() {
        assert!(cmp_ver("0.4.10", "0.4.9").is_gt());
        assert!(cmp_ver("0.5", "0.5.0").is_eq());
        assert!(cmp_ver("", "0.1.0").is_lt());
    }

    #[test]
    fn quiet_keys_match_installer_kind() {
        assert_eq!(quiet_args("ProryvClean-Setup-0.6.0.exe", None), Some("--update"));
        assert_eq!(quiet_args("Proryv_0.5.0_x64-setup.exe", Some(r"C:\p\нет-такого-процесса.exe")), Some("/P /UPDATE"));
        let me = std::env::current_exe().unwrap();
        assert_eq!(quiet_args("Proryv_0.5.0_x64-setup.exe", me.to_str()), Some("/P /R /UPDATE"), "программа открыта");
        assert_eq!(quiet_args("other.exe", None), None);
    }

    #[test]
    fn releases_are_checked_in_parallel_and_one_failure_keeps_the_rest() {
        let mut cat = json!({ "apps": [
            { "id": "a", "repo": "o/a", "asset": "x" }, { "id": "b", "repo": "o/b", "asset": "x" },
            { "id": "c", "repo": "o/c", "asset": "x" }, { "id": "soon" }] });
        let mut saved = json!({ "b": { "version": "1.0" } });
        let together = std::sync::Barrier::new(3); // по очереди этот тест не закончился бы никогда
        let online = add_releases(&mut cat, &mut saved, |repo, _, _| {
            together.wait();
            (repo != "o/b").then(|| json!({ "version": "2.0" }))
        });
        assert!(!online);
        let v = |i: usize| cat["apps"][i]["release"]["version"].as_str();
        assert_eq!([v(0), v(1), v(2), v(3)], [Some("2.0"), Some("1.0"), Some("2.0"), None]);
        assert_eq!(saved["a"]["version"], "2.0");
    }

    #[test]
    fn old_and_broken_saved_data_still_open() {
        let d = temp("saved");
        let builtin = saved_catalog(&d);
        assert_eq!(builtin["apps"].as_array().unwrap().len(), 4);
        // Каталог времён 0.1.5: без английских полей.
        fs::write(d.join("catalog.json"), r#"{"schema":1,"apps":[{"id":"proryv","name":"Proryv"},{"id":"x' onload='"},{"name":"без id"}],"news":[]}"#).unwrap();
        fs::write(d.join("releases.json"), r#"{"proryv":{"version":"0.4.7"}}"#).unwrap();
        let mut cat = saved_catalog(&d);
        assert_eq!(cat["apps"].as_array().unwrap().len(), 1, "утилиты с негодным id отброшены");
        assert!(add_releases(&mut cat, &mut saved_releases(&d), |_, _, s| s.cloned()));
        for bad in ["", "{", "[]", r#"{"apps":5}"#] {
            fs::write(d.join("catalog.json"), bad).unwrap();
            fs::write(d.join("releases.json"), bad).unwrap();
            assert_eq!(saved_catalog(&d), builtin, "{bad}");
            assert!(saved_releases(&d).is_object());
        }
        fs::remove_dir_all(d).unwrap();
    }
}
