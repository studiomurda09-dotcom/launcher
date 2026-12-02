# Proryv Launcher

Лаунчер бесплатных утилит Proryv: все программы в одном окне, установка, обновление и запуск.

## Как это работает

- **Список утилит** лаунчер берёт из `ui/apps.json` в репозитории `studiomurda09-dotcom/launcher`
  (`https://raw.githubusercontent.com/studiomurda09-dotcom/launcher/main/ui/apps.json`).
  Нет интернета — берётся сохранённая копия, а при первом запуске — копия, встроенная в программу (`ui/apps.json`).
- **Версия, дата, размер, ссылка и SHA-256** берутся из последнего GitHub Release каждой утилиты.
  Выпустил новую версию утилиты на GitHub — лаунчер сам предложит обновиться, `apps.json` трогать не нужно.
- **Что установлено** — из «Установленных приложений» Windows, по полю `reg` (DisplayName).
- **Установка**: лаунчер скачивает установщик, сверяет SHA-256 и запускает его.

## Как добавить новую утилиту

Добавь блок в `ui/apps.json` и запушь в репозиторий лаунчера — у всех она появится при следующем запуске:

```json
{
  "id": "soundpad",
  "name": "Soundpad",
  "logo": "https://raw.githubusercontent.com/studiomurda09-dotcom/launcher/main/ui/icons/soundpad.svg",
  "author": "studiomurda",
  "color": "#c792ea",
  "short": "Одна строка для карточки",
  "description": "Описание для страницы утилиты",
  "license": "GPL-3.0",
  "repo": "studiomurda09-dotcom/soundpad",
  "asset": "_x64-setup.exe",
  "reg": "Soundpad",
  "screenshots": [],
  "changelog": [{ "v": "0.1.0", "date": "1 января", "title": "Первый релиз", "items": ["..."] }]
}
```

- `repo` — где лежат релизы. Без `repo` утилита показывается как «Скоро».
- `asset` — кусок имени установщика в релизе (`.exe`).
- `reg` — как программа называется в «Установленных приложениях» Windows.
- `logo` и `screenshots` — ссылки (https) или пути внутри лаунчера.

## Обновление самого лаунчера

Лаунчер при запуске проверяет `latest.json` в релизах этого репозитория и предлагает обновиться.
Обновление подписано тем же ключом, что и у Proryv (`~/.tauri/proryv.key`), без подписи оно не установится.

Как выпустить новую версию:

1. Поднять версию в `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` и `package.json`.
2. Запушить тег: `git tag v0.1.1 && git push --tags`.
3. GitHub Actions соберёт установщик и `latest.json` (нужны секреты `TAURI_SIGNING_PRIVATE_KEY` и `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, как в репозитории Proryv).

## Сборка

```powershell
npm install
npm run build
```

Установщик появится в `src-tauri/target/release/bundle/nsis/`.

Шрифт Montserrat — SIL Open Font License, см. `ui/fonts/OFL.txt`.
