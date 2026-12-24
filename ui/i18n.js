// Английский перевод. Интерфейс пишется по-русски, t() подставляет перевод по русской строке.
// {0}, {1} — места для чисел и названий. Тексты утилит и новостей переводятся в apps.json (поля *_en).
const EN = {
  // Окно и вкладки
  'Свернуть': 'Minimize', 'Закрыть': 'Close', 'Синхронизация библиотеки': 'Syncing the library', 'Поиск': 'Search', 'Настройки': 'Settings', 'Утилиты': 'Tools', 'Обзор': 'Overview',
  'Все наши бесплатные программы в одном месте. Новые появляются здесь сами.': 'All our free apps in one place. New ones show up here by themselves.',
  'Все': 'All', 'Установленные': 'Installed', 'Обновления': 'Updates', 'Что нового': "What's new", 'на этой неделе': 'this week', 'Последние обновления': 'Latest updates',
  'НАЗАД': 'BACK', 'Внешний вид лаунчера, обновления и поведение в системе.': 'Launcher look, updates and system behavior.',
  'Основные': 'General', 'Внешний вид': 'Appearance', 'Звук': 'Sound', 'О программе': 'About',

  // Утилиты
  'СКОРО': 'SOON', 'Скоро': 'Soon', 'скоро': 'soon', 'УСТАНОВИТЬ': 'INSTALL', 'ОБНОВИТЬ': 'UPDATE', 'ЗАПУСТИТЬ': 'LAUNCH', 'ПОДРОБНЕЕ': 'DETAILS', 'Установлена': 'Installed', 'Обновление': 'Update', '{0} МБ': '{0} MB',
  'Скоро ещё': 'More to come', 'Новые утилиты появятся здесь сами, без обновления лаунчера': 'New tools will show up here without updating the launcher',
  'В ОЧЕРЕДИ': 'QUEUED', 'ЗАГРУЗКА {0}%': 'DOWNLOADING {0}%', 'ПРОВЕРКА…': 'VERIFYING…', 'ИДЁТ УСТАНОВКА…': 'INSTALLING…', 'УДАЛЕНИЕ…': 'REMOVING…', 'УСТАНОВКА…': 'INSTALLING…',

  // Обновить всё
  'Доступно обновлений: {0}': 'Updates available: {0}', 'ОБНОВИТЬ ВСЁ': 'UPDATE ALL',
  'Программы закроются и откроются уже обновлёнными. Windows может спросить разрешение.': 'The apps will close and reopen updated. Windows may ask for permission.',
  'Обновляем {0} из {1}: {2}': 'Updating {0} of {1}: {2}', 'Всё обновлено': 'Everything is updated', 'Обновлено не всё': 'Some updates failed', 'Ничего не обновилось': 'Nothing was updated',
  'Обновлено: {0}': 'Updated: {0}', 'Не обновлено: {0} — {1}': 'Not updated: {0} — {1}', 'ПОВТОРИТЬ': 'RETRY',
  'Установщик закрыт раньше времени — ничего не изменилось': 'The installer was closed early — nothing changed',

  // Обзор
  'Обновление линейки': 'Lineup update', 'Приложения в обновлении': 'Apps in this update', 'Есть обновление': 'Update available', 'Установлено': 'Installed', 'Доступно к установке': 'Available to install',
  'Последнее обновление': 'Latest update', 'Описание для этой версии ещё не добавлено.': 'No description for this version yet.',

  // Страница утилиты
  'Вышла версия {0}. У вас {1} — обновление поставится поверх и не сбросит настройки.': 'Version {0} is out. You have {1} — the update installs over it and keeps your settings.',
  'У вас последняя версия {0}.': 'You have the latest version, {0}.',
  'Утилита в разработке. Как только выйдет релиз, она появится здесь — следите за новостями.': 'This tool is in development. It will appear here as soon as it is released — stay tuned.',
  'Скриншоты скоро появятся': 'Screenshots are coming soon', 'НОВОЕ': 'NEW', 'СКРЫТЬ СТАРЫЕ ВЕРСИИ': 'HIDE OLD VERSIONS', 'ВСЕ ВЕРСИИ ({0})': 'ALL VERSIONS ({0})',
  'Автор: {0}': 'Author: {0}', 'Открыть папку программы': 'Open app folder', 'Сообщить о проблеме': 'Report a problem', 'Ещё': 'More', 'Описание': 'Description', 'Версия': 'Version', 'Размер': 'Size', 'Лицензия': 'License',
  'Проверено': 'Checked', 'на вирусы': 'for viruses', 'Открытый': 'Open', 'исходный код': 'source code', 'Проверить обновления': 'Check for updates', 'Удалить {0}': 'Uninstall {0}', 'ЗАКРЫТЬ': 'CLOSE',

  // Настройки
  'Язык': 'Language', 'Язык лаунчера и описаний утилит': 'Language of the launcher and tool descriptions', 'Как в системе': 'System',
  'Закрывать лаунчер после запуска утилиты': 'Close the launcher after starting a tool', 'Чтобы он не занимал память, пока вы работаете': 'So it takes no memory while you work',
  'Показывать окно перед запуском': 'Ask before launching', 'Подсказка с кнопками «Отмена / Продолжить»': 'A prompt with “Cancel / Continue” buttons',
  'Проверять обновления при запуске': 'Check for updates on startup', 'Лаунчер сам смотрит свои новые версии на GitHub': 'The launcher looks for its own new versions on GitHub',
  'Эффект дождя': 'Rain effect', 'Анимированные капли поверх фона': 'Animated drops over the background', 'Акцентный цвет': 'Accent color', 'Цвет кнопок, вкладок и переключателей': 'Color of buttons, tabs and switches',
  'Своя картинка на фоне': 'Custom background picture', 'JPG, PNG или WebP. Хранится только на этом компьютере': 'JPG, PNG or WebP. Stored only on this computer', 'ВЫБРАТЬ': 'CHOOSE', 'УБРАТЬ': 'REMOVE',
  'Не удалось открыть картинку': 'Could not open the picture', 'Картинка слишком большая — выберите другую': 'The picture is too large — choose another one',
  'Звуки интерфейса': 'Interface sounds', 'Щелчки при нажатии и наведении': 'Clicks on press and hover', 'Громкость': 'Volume', 'ПРОВЕРИТЬ ЗВУК': 'TEST SOUND',
  'Нет связи с GitHub — показаны сохранённые данные': 'No connection to GitHub — showing saved data', 'Каталог утилит загружен с GitHub': 'The tool catalog is loaded from GitHub', 'Проверяем обновления…': 'Checking for updates…',
  'Доступна версия {0}': 'Version {0} is available', 'ОБНОВИТЬ ДО {0}': 'UPDATE TO {0}', 'ПРОВЕРИТЬ ОБНОВЛЕНИЯ': 'CHECK FOR UPDATES', 'Поддержка / Discord': 'Support / Discord', 'Исходный код лаунчера': 'Launcher source code',

  // Окна и сообщения
  'Запуск {0}': 'Launch {0}', 'Утилита откроется в своём окне.': 'The tool opens in its own window.', 'Лаунчер закроется, чтобы не занимать память.': 'The launcher will close to free up memory.',
  'ОТМЕНА': 'CANCEL', 'ПРОДОЛЖИТЬ': 'CONTINUE', 'или': 'or', 'Понятно, больше не показывать': "Got it, don't show again",
  'Что-то не работает?': 'Something not working?', 'Напишите в наш Discord: какая утилита, что делали и что пошло не так.': 'Tell us on Discord: which tool, what you did and what went wrong.', 'ОТКРЫТЬ DISCORD': 'OPEN DISCORD',
  'Готово, можно запускать': 'Done, ready to launch', 'Удалено': 'Uninstalled', 'Удаление отменено': 'Uninstall cancelled', '{0} запущен': '{0} started', 'Работает только в приложении': 'Works only in the app',
  'Не удалось загрузить список утилит': 'Could not load the tool list', 'Доступно обновление: {0}': 'Update available: {0}', 'Обновлений нет': 'No updates',
  'Не удалось проверить обновления лаунчера': 'Could not check for launcher updates', 'У вас последняя версия лаунчера': 'You have the latest launcher version',
  'Новая версия лаунчера': 'New launcher version', 'Вышла версия {0} (у вас {1}).': 'Version {0} is out (you have {1}).', 'ПОЗЖЕ': 'LATER',
  'Дождитесь, пока закончится установка утилит': 'Wait until the tools finish installing',

  // Ошибки из lib.rs (до двоеточия)
  'Этой утилиты нет в каталоге': 'This tool is not in the catalog', 'Эта утилита уже ставится или удаляется': 'This tool is already being installed or removed', 'Программа не установлена': 'The app is not installed',
  'Файл программы не найден': 'The app file was not found', 'Папка программы не найдена': 'The app folder was not found', 'Эту ссылку лаунчер не открывает': 'The launcher does not open this link',
  'Windows не смог открыть файл': 'Windows could not open the file', 'Не удалось скачать': 'Download failed', 'Обрыв загрузки': 'Download interrupted',
  'Размер установщика не совпал с тем, что указан на GitHub. Попробуйте ещё раз.': 'The installer size does not match the one on GitHub. Try again.',
  'Файл повреждён или подменён: контрольная сумма не совпала. Попробуйте ещё раз.': 'The file is damaged or replaced: the checksum does not match. Try again.',
  'Этот установщик уже открыт — закройте его и попробуйте снова': 'This installer is already open — close it and try again',
  'Странное имя файла установщика': 'Unexpected installer file name', 'Скачивать можно только релизы утилит Proryv с GitHub': 'Only Proryv releases from GitHub can be downloaded',
  'GitHub не отдал контрольную сумму установщика — без неё ставить небезопасно. Попробуйте позже.': 'GitHub did not provide the installer checksum — installing without it is unsafe. Try again later.',
  'Не удалось обновить лаунчер': 'Could not update the launcher',
};
const MONTHS = { января: 'January', февраля: 'February', марта: 'March', апреля: 'April', мая: 'May', июня: 'June', июля: 'July', августа: 'August', сентября: 'September', октября: 'October', ноября: 'November', декабря: 'December' };

let langPref = localStorage.getItem('lang');
if (langPref !== 'ru' && langPref !== 'en') langPref = 'system';
// Как в остальных программах линейки: русский для русскоязычных систем и соседей, иначе английский.
const resolveLang = (v) => v === 'ru' || v === 'en' ? v : /^(ru|be|uk|kk)/i.test(navigator.language || 'ru') ? 'ru' : 'en';
let LANG = resolveLang(langPref);

const t = (ru, ...args) => ((LANG === 'en' && EN[ru]) || ru).replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
/** Поле из каталога на языке интерфейса; нет перевода — русское. */
const tx = (o, key) => (LANG === 'en' && o?.[key + '_en']?.length ? o[key + '_en'] : o?.[key]);
/** «15 декабря» → «December 15» */
const txDate = (s) => LANG !== 'en' ? s : String(s ?? '').replace(/^(\d{1,2}) ([а-я]+)/, (all, d, m) => MONTHS[m] ? `${MONTHS[m]} ${d}` : all);
/** Ошибка из lib.rs: переводится целиком или до двоеточия, дальше идёт подробность от системы. */
function errText(e) {
  const s = String(e?.message ?? e), whole = t(s), i = s.indexOf(': ');
  return whole !== s || i < 0 ? whole : t(s.slice(0, i)) + s.slice(i);
}

// Надписи из index.html: запоминаем русский текст один раз, потом подставляем нужный язык.
const STATIC = [];
function collectStatic(root) {
  for (const n of root.childNodes) {
    if (n.nodeType === 3 && /[а-яё]/i.test(n.nodeValue)) STATIC.push([n.nodeValue.trim(), (v) => { n.nodeValue = v; }]);
    if (n.nodeType !== 1 || n.tagName === 'SCRIPT') continue;
    for (const a of ['placeholder', 'title']) if (n.hasAttribute(a)) STATIC.push([n.getAttribute(a), (v) => n.setAttribute(a, v)]);
    collectStatic(n);
  }
}
function applyLang() {
  LANG = resolveLang(langPref);
  document.documentElement.lang = LANG;
  for (const [ru, set] of STATIC) set(t(ru));
}
