# :rocket: Proryv Launcher — все утилиты Proryv в одном окне

Мы сделали лаунчер для всех наших бесплатных программ. Больше не нужно искать релизы на GitHub: ставь, обновляй и запускай всё из одного окна.

## :sparkles: Что умеет
- **Все утилиты в одном месте** — Proryv (обход блокировок) и Proryv Clean (чистка Windows) уже внутри
- **Установка в один клик** — лаунчер сам качает установщик с GitHub и сверяет SHA-256
- **Обновления** — показывает, у какой утилиты вышла новая версия, и обновляет поверх без сброса настроек
- **Что нового** — список изменений каждой версии и новости прямо в лаунчере
- **Новые утилиты появляются сами** — без обновления лаунчера
- **Скоро** — :microphone2: **Soundpad** (звуки в микрофон для Discord и игр) и :frame_photo: **Wallpaper** (живые обои с видео и звуком, которые не жрут память)

## :shield: Как всегда
- Бесплатно навсегда, без рекламы и телеметрии
- Открытый код: https://github.com/studiomurda09-dotcom/launcher

## :arrow_down: Скачать
https://github.com/studiomurda09-dotcom/launcher/releases/latest

Нашли баг или есть идея для новой утилиты — пишите сюда :point_down:

---

# :rocket: Proryv Launcher — all Proryv tools in one window

We made a launcher for all our free apps. No more hunting for releases on GitHub: install, update and launch everything from one window.

## :sparkles: Features
- **All tools in one place** — Proryv (unblocking) and Proryv Clean (Windows cleanup) are already inside
- **One-click install** — the launcher downloads the installer from GitHub and verifies its SHA-256
- **Updates** — shows which tool has a new version and updates it in place, keeping your settings
- **What's new** — changelog for every version and news right in the launcher
- **New tools appear by themselves** — no launcher update needed
- **Coming soon** — :microphone2: **Soundpad** (play sounds into your mic for Discord and games) and :frame_photo: **Wallpaper** (live wallpapers with video and sound that don't eat your RAM)

## :shield: As always
- Free forever, no ads, no telemetry
- Open source: https://github.com/studiomurda09-dotcom/launcher

## :arrow_down: Download
https://github.com/studiomurda09-dotcom/launcher/releases/latest

Found a bug or have an idea for a new tool? Write here :point_down:

---

# Шаблон: новая версия утилиты / Template: tool update

```
# :arrows_counterclockwise: <Утилита> <версия> — <главное в 3–5 словах>

## :sparkles: Что нового
- **<Фича>** — <что даёт пользователю>

## :arrow_down: Обновить
Proryv Launcher → <Утилита> → «Обновить». Или вручную: <ссылка на релиз>

---

# :arrows_counterclockwise: <Tool> <version> — <headline>

## :sparkles: What's new
- **<Feature>** — <what it gives the user>

## :arrow_down: Update
Proryv Launcher → <Tool> → "Update". Or manually: <release link>
```

В самом лаунчере новость — это блок в `ui/apps.json` → `news` (`app` — id утилиты; без `app` — новость про лаунчер).
