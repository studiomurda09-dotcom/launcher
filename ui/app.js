// Интерфейс лаунчера. В окне Tauri работает с настоящими данными (lib.rs),
// в обычном браузере — в демо-режиме, чтобы можно было смотреть дизайн.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);
const ARROW = '<svg class="i" viewBox="0 0 24 24"><path d="M3 12h15M13 6l6 6-6 6"/></svg>';
const DISCORD = 'https://discord.gg/SzRm7GNyU9';
const LAUNCHER_REPO = 'studiomurda09-dotcom/launcher';

let CATALOG = { apps: [], news: [] };
let INSTALLED = {}; // id → { version, exe, dir, uninstall }
let filter = 'all';
let query = '';
let setTab = 'general';
let showAllVersions = false;
const busy = {}; // id → { pct, stage }
let checking = false; // идёт проверка каталога и релизов

const pref = (k, def) => { const v = localStorage.getItem(k); return v == null ? def : v === '1'; };
const setPref = (k, v) => localStorage.setItem(k, v ? '1' : '0');
const byId = (id) => CATALOG.apps.find((a) => a.id === id);
const onPage = (page) => (location.hash.slice(1) || 'apps') === page;

// ---------- Безопасная вставка ----------
// Каталог и описания релизов приходят из сети: любой их текст идёт в разметку только через эти функции.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Перевод, в который подставляются чужие значения. */
const th = (ru, ...args) => t(ru, ...args.map(escapeHtml));
const arr = (v) => Array.isArray(v) ? v : [];
const safeColor = (c) => /^#[0-9a-f]{3,8}$/i.test(c) ? c : 'var(--accent)';
/** Картинки и видео: файл внутри лаунчера или из репозиториев Proryv на GitHub, остальное — пусто. */
const safeSrc = (src) => /^((icons|shots)\/|https:\/\/raw\.githubusercontent\.com\/studiomurda09-dotcom\/)[\w./%-]+$/.test(src) ? src : '';
const shotsOf = (a) => arr(tx(a, 'screenshots')).map(safeSrc).filter(Boolean);
function normalize(cat) {
  const obj = (x) => x && typeof x === 'object';
  return { ...cat, apps: arr(cat?.apps).filter((a) => obj(a) && typeof a.id === 'string' && /^[a-z0-9-]+$/.test(a.id)), news: arr(cat?.news).filter(obj) };
}

// ---------- Дождь ----------
let rainOn = pref('rain', true);
let minimized = false;
// Кадры идут, только когда дождь включён и окно видно.
const syncRain = (() => {
  const c = $('#rain'), g = c.getContext('2d');
  let drops = [], next = 0;
  const resize = () => {
    c.width = innerWidth; c.height = innerHeight;
    drops = Array.from({ length: Math.round(innerWidth / 9) }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height, l: 10 + Math.random() * 22, v: 9 + Math.random() * 9, a: .06 + Math.random() * .16,
    }));
  };
  resize(); addEventListener('resize', resize);
  function frame() {
    g.clearRect(0, 0, c.width, c.height);
    g.lineWidth = 1.2; g.lineCap = 'round';
    for (const d of drops) {
      g.strokeStyle = `rgba(200,215,255,${d.a})`;
      g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * .18, d.y + d.l); g.stroke();
      d.y += d.v; d.x -= d.v * .18;
      if (d.y > c.height) { d.y = -30; d.x = Math.random() * (c.width + 200); }
    }
    next = requestAnimationFrame(frame);
  }
  return () => {
    const run = rainOn && !document.hidden && !minimized;
    if (run && !next) next = requestAnimationFrame(frame);
    if (!run && next) { cancelAnimationFrame(next); next = 0; }
    if (!rainOn) g.clearRect(0, 0, c.width, c.height);
  };
})();
syncRain();
document.addEventListener('visibilitychange', syncRain);

// ---------- Версии и состояние ----------
const ver = (a) => a.release?.version || null;
function cmpVer(x, y) {
  const p = (s) => String(s).split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  const [a, b] = [p(x), p(y)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
  return 0;
}
function state(a) {
  const have = INSTALLED[a.id];
  if (!ver(a)) return have ? 'ok' : 'soon';
  if (!have) return 'none';
  return cmpVer(have.version, ver(a)) < 0 ? 'update' : 'ok';
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(LANG === 'en' ? 'en-US' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : t('скоро');
const fmtSize = (b) => b ? t('{0} МБ', (b / 1048576).toFixed(1).replace('.', LANG === 'en' ? '.' : ',')) : '—';

const busyLabel = (b) => t({ queue: 'В ОЧЕРЕДИ', download: 'ЗАГРУЗКА {0}%', verify: 'ПРОВЕРКА…', installer: 'ИДЁТ УСТАНОВКА…', remove: 'УДАЛЕНИЕ…' }[b.stage], b.pct);

function mainBtn(a) {
  const s = state(a), b = busy[a.id];
  if (b) return `<button class="btn-white busy" disabled><i style="width:${b.pct}%"></i><span>${busyLabel(b)}</span></button>`;
  if (s === 'soon') return `<button class="btn-white" disabled>${t('СКОРО')}</button>`;
  if (s === 'none') return `<button class="btn-white" data-act="install" data-id="${a.id}">${t('УСТАНОВИТЬ')} ${ARROW}</button>`;
  if (s === 'update') return `<button class="btn-white" data-act="install" data-id="${a.id}">${t('ОБНОВИТЬ')} ${ARROW}</button>`;
  return `<button class="btn-white" data-act="launch" data-id="${a.id}" ${INSTALLED[a.id]?.exe ? '' : 'disabled'}>${t('ЗАПУСТИТЬ')} ${ARROW}</button>`;
}
const logo = (a, cls = '') => `<img class="logo ${cls}" src="${safeSrc(a.logo) || 'icons/launcher.svg'}" alt="" />`;
// Видео на карточке грузится и играет только при наведении, чтобы не есть память.
const preview = (a) => {
  const shot = shotsOf(a)[0], video = safeSrc(a.video);
  return shot || video
    ? `<div class="pv">${shot ? `<img class="shot" data-app="${a.id}" src="${shot}" alt="" />` : ''}${video ? `<video muted loop playsinline preload="none" data-src="${video}"></video>` : ''}</div>`
    : `<div class="pv art">${logo(a)}</div>`;
};
const noShots = (a) => `<div class="noshots">${logo(a)}<span>${t('Скриншоты скоро появятся')}</span></div>`;

// ---------- Утилиты ----------
function renderGrid() {
  const list = CATALOG.apps.filter((a) => {
    const s = state(a);
    if (filter === 'installed' && !['ok', 'update'].includes(s)) return false;
    if (filter === 'updates' && s !== 'update') return false;
    return !query || (a.name + ' ' + tx(a, 'short')).toLowerCase().includes(query);
  });
  $('#apps-count').textContent = CATALOG.apps.length;
  renderBulk();
  $('#grid').innerHTML = list.map((a) => {
    const s = state(a), b = busy[a.id];
    const badge = s === 'soon' ? `<span class="badge soon">${t('СКОРО')}</span>`
      : `<span class="badge ${s === 'update' ? 'upd' : 'ver'}">${escapeHtml(ver(a) || INSTALLED[a.id]?.version)}</span>`;
    const chip = b ? `<span class="chip">${icon('download')}${busyLabel(b)}</span>`
      : s === 'ok' ? `<span class="chip ok">${icon('check')}${t('Установлена')}</span>`
      : s === 'update' ? `<span class="chip">${icon('download')}${t('Обновление')}</span>`
      : s === 'none' ? `<span class="chip dim">${icon('download')}${fmtSize(a.release?.size)}</span>`
      : `<span class="chip dim">${t('Скоро')}</span>`;
    return `<div class="card" data-open="${a.id}" style="--c:${safeColor(a.color)}">
      ${preview(a)}
      <div class="in">
        <b>${escapeHtml(a.name)}</b>
        <div class="author"><span class="ok">${icon('shield')}</span>${escapeHtml(a.author)}</div>
        ${badge}
        <div class="foot">${chip}${logo(a, 'sm')}</div>
      </div></div>`;
  }).join('') + `<div class="card more"><b>${icon('rocket')}</b><b>${t('Скоро ещё')}</b><small>${t('Новые утилиты появятся здесь сами, без обновления лаунчера')}</small></div>`;
}

// ---------- Обзор ----------
const releaseKey = (value) => typeof value === 'string' ? value.trim().replace(/^v(?=\d)/i, '') : '';
const releaseNotesFor = (a) => {
  const version = releaseKey(ver(a));
  return version ? arr(a.changelog).find((c) => releaseKey(c?.v) === version) : null;
};
function releaseCampaign() {
  const group = CATALOG.campaign;
  if (CATALOG.online === false || !group?.title || !Array.isArray(group.apps) || !group.apps.length) return null;
  const seen = new Set();
  const apps = [];
  for (const entry of group.apps) {
    if (!entry || !/^[a-z0-9-]+$/.test(entry.id || '') || seen.has(entry.id)) return null;
    const a = byId(entry.id), expected = releaseKey(entry.version);
    if (!a || !expected || releaseKey(ver(a)) !== expected || !releaseNotesFor(a) ||
        !a.release.download || !/^[a-f0-9]{64}$/i.test(a.release.sha256 || '')) return null;
    seen.add(entry.id);
    apps.push(a);
  }
  return { group, apps };
}
function renderCampaign({ group, apps }) {
  return `<div class="campaign-intro">
    <span class="tag">${t('Обновление линейки')}</span>
    <h3>${escapeHtml(tx(group, 'title'))}</h3>
    ${group.text ? `<p>${escapeHtml(tx(group, 'text'))}</p>` : ''}
  </div><div class="campaign-list" aria-label="${t('Приложения в обновлении')}">
    ${apps.map((a) => {
      const status = state(a);
      const note = releaseNotesFor(a);
      return `<button type="button" class="campaign-app" data-open="${escapeHtml(a.id)}">
        <span class="campaign-copy"><b>${escapeHtml(a.name)} <span class="campaign-version">${escapeHtml(ver(a))}</span></b>
        <small>${escapeHtml(tx(note, 'title'))}</small></span>
        <span class="campaign-status ${status === 'update' ? 'available' : ''}">${t({ update: 'Есть обновление', ok: 'Установлено', none: 'Доступно к установке' }[status])}</span>
        ${ARROW}
      </button>`;
    }).join('')}
  </div>`;
}
function renderOverview() {
  const feature = $('#feature');
  const campaign = releaseCampaign();
  const f = CATALOG.apps.filter((a) => a.release).sort((x, y) => String(y.release.published || '').localeCompare(String(x.release.published || '')))[0];
  const note = f && releaseNotesFor(f);
  const items = arr(tx(note, 'items')).slice(0, 2);
  const summary = note ? [tx(note, 'title'), ...items].filter(Boolean).map((part) => String(part).replace(/[.!?]+$/, '')).join('. ') : '';
  feature.hidden = !campaign && !f;
  feature.classList.toggle('feature-campaign', Boolean(campaign));
  feature.innerHTML = campaign ? renderCampaign(campaign) : f ? `
    ${shotsOf(f).length ? `<div class="pv"><img class="shot" src="${shotsOf(f)[0]}" alt="" /></div>` : ''}
    <div class="in"><span class="tag">${t('Последнее обновление')}</span><h3>${escapeHtml(f.name)} ${escapeHtml(ver(f))}</h3>
      <p>${summary ? escapeHtml(summary) + '.' : t('Описание для этой версии ещё не добавлено.')}</p>
      <button class="btn-white" data-open="${escapeHtml(f.id)}">${t('ПОДРОБНЕЕ')} ${ARROW}</button></div>` : '';
  // Новость без app — про сам лаунчер.
  $('#news').innerHTML = CATALOG.news.map((n) => {
    const a = n.app ? byId(n.app) : { logo: 'icons/launcher.svg' };
    if (!a) return '';
    return `<div class="news-item" ${a.id ? `data-open="${a.id}"` : ''} style="--c:${safeColor(a.color)}">${logo(a, 'md')}
      <div><b>${escapeHtml(tx(n, 'title'))}</b><small>${escapeHtml(tx(n, 'text'))}</small></div><span class="date">${escapeHtml(txDate(n.date))}</span></div>`;
  }).join('');
}

// ---------- Страница утилиты ----------
function renderApp(id) {
  const a = byId(id);
  if (!a) return;
  const s = state(a), have = INSTALLED[a.id];
  const installed = s === 'ok' || s === 'update';
  const box = s === 'update' ? `<div class="info-box blue">${th('Вышла версия {0}. У вас {1} — обновление поставится поверх и не сбросит настройки.', ver(a), have.version)}</div>`
    : s === 'ok' ? `<div class="info-box green">${th('У вас последняя версия {0}.', have.version)}</div>`
    : s === 'soon' ? `<div class="info-box yellow">${t('Утилита в разработке. Как только выйдет релиз, она появится здесь — следите за новостями.')}</div>` : '';
  const imgs = shotsOf(a), video = safeSrc(a.video);
  const shot = (p, cls = '') => `<img class="shot ${cls}" data-app="${a.id}" src="${p}" alt="" />`;
  const shots = video
    ? `<video class="main" src="${video}" ${imgs[0] ? `poster="${imgs[0]}"` : ''} muted loop autoplay playsinline controls></video>${imgs.map((p) => shot(p)).join('')}`
    : imgs.length ? imgs.map((p, i) => shot(p, i ? '' : 'main')).join('') : noShots(a);
  const log = arr(a.changelog).filter((c) => c && typeof c === 'object');
  const shown = showAllVersions ? log : log.slice(0, 3);
  const currentNotes = releaseNotesFor(a);
  const changes = log.length ? `<h2 class="title-lg">${t('Что нового')} <span class="count">${log.length}</span></h2>
    <div class="changes">${shown.map((c) => `
      <div class="change ${c === currentNotes ? 'latest' : ''}">
        <div class="ch-head"><span class="ch-ver">${escapeHtml(c.v)}</span><b>${escapeHtml(tx(c, 'title'))}</b>${c === currentNotes ? `<span class="ch-new">${t('НОВОЕ')}</span>` : ''}<span class="ch-date">${escapeHtml(txDate(c.date))}</span></div>
        <ul>${arr(tx(c, 'items')).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
      </div>`).join('')}</div>
    ${log.length > 3 ? `<button class="btn-outline more-btn" data-act="versions">${showAllVersions ? t('СКРЫТЬ СТАРЫЕ ВЕРСИИ') : t('ВСЕ ВЕРСИИ ({0})', log.length)}</button>` : ''}` : '';
  $('#page-app').innerHTML = `
    <button class="back" data-go="apps">${icon('back')}${t('НАЗАД')}</button>
    <div class="detail" style="--c:${safeColor(a.color)}">
      <div>
        <h1 class="d-title">${logo(a, 'lg')}${escapeHtml(a.name)}</h1>
        <div class="d-meta"><span class="author"><span class="ok">${icon('shield')}</span>${th('Автор: {0}', a.author)}</span><span class="sep"></span><span>${escapeHtml(tx(a, 'short'))}</span></div>
        <div class="d-actions">
          ${mainBtn(a)}
          ${installed && have.dir ? `<button class="btn-dark sq" title="${t('Открыть папку программы')}" data-act="folder" data-id="${a.id}">${icon('folder')}</button>` : ''}
          <button class="btn-dark sq" title="${t('Сообщить о проблеме')}" data-act="report" data-id="${a.id}">${icon('alert')}</button>
          ${installed ? `<button class="btn-dark sq" title="${t('Ещё')}" data-act="more" data-id="${a.id}">${icon('more')}</button>` : ''}
        </div>
        ${box}
        <h2 class="title-lg">${t('Описание')}</h2>
        <p class="d-desc">${escapeHtml(tx(a, 'description'))}</p>
        <div class="facts">
          <div><small>${t('Последнее обновление')}</small><b>${fmtDate(a.release?.published)}</b></div>
          <div><small>${t('Версия')}</small><b>${icon('download')}${escapeHtml(ver(a) || '—')}</b></div>
          <div><small>${t('Размер')}</small><b>${icon('folder')}${fmtSize(a.release?.size)}</b></div>
          <div><small>${t('Лицензия')}</small><b>${icon('code')}${escapeHtml(a.license || '—')}</b></div>
        </div>
        ${changes}
      </div>
      <aside class="gallery">${shots}
        <div class="side-box"><span class="sb-t">${t('Проверено')}<br />${t('на вирусы')}</span>${icon('shield')}<button class="btn-dark" data-act="virustotal" data-id="${a.id}" ${a.release?.sha256 ? '' : 'disabled'}>VirusTotal</button></div>
        <div class="side-box"><span class="sb-t">${t('Открытый')}<br />${t('исходный код')}</span>${icon('code')}<button class="btn-dark" data-act="github" data-id="${a.id}" ${a.repo ? '' : 'disabled'}>GitHub</button></div>
      </aside>
    </div>`;
}

// ---------- Настройки ----------
const sw = (ic, key, title, sub, on) => `<div class="sw-row"><span>${icon(ic)}</span><div><b>${t(title)}</b><small>${t(sub)}</small></div>
  <label class="switch"><input type="checkbox" data-pref="${key}" ${on ? 'checked' : ''}><i></i></label></div>`;
const ACCENTS = ['#4f7cff', '#8b5cf6', '#3ddc84', '#f59e0b', '#ef4444'];
const SETTINGS = {
  general: () => `<h3>${icon('settings')}${t('Основные')}</h3>
    <div class="sw-row"><span>${icon('languages')}</span><div><b>${t('Язык')}</b><small>${t('Язык лаунчера и описаний утилит')}</small></div>
      <div class="seg">${[['system', t('Как в системе')], ['ru', 'RU'], ['en', 'EN']].map(([v, name]) => `<button data-lang="${v}" class="${langPref === v ? 'sel' : ''}">${name}</button>`).join('')}</div></div>
    ${sw('x', 'closeAfter', 'Закрывать лаунчер после запуска утилиты', 'Чтобы он не занимал память, пока вы работаете', pref('closeAfter', true))}
    ${sw('info', 'launchHint', 'Показывать окно перед запуском', 'Подсказка с кнопками «Отмена / Продолжить»', pref('launchHint', true))}
    ${sw('download', 'autoCheck', 'Проверять обновления при запуске', 'Лаунчер сам смотрит свои новые версии на GitHub', pref('autoCheck', true))}`,
  look: () => `<h3>${icon('palette')}${t('Внешний вид')}</h3>
    ${sw('activity', 'rain', 'Эффект дождя', 'Анимированные капли поверх фона', rainOn)}
    <div class="sw-row"><span>${icon('palette')}</span><div><b>${t('Акцентный цвет')}</b><small>${t('Цвет кнопок, вкладок и переключателей')}</small></div>
      <div class="accents">${ACCENTS.map((c) => `<button data-accent="${c}" style="background:${c}" class="${(localStorage.getItem('accent') || ACCENTS[0]) === c ? 'sel' : ''}"></button>`).join('')}</div></div>
    <div class="sw-row"><span>${icon('image')}</span><div><b>${t('Своя картинка на фоне')}</b><small>${t('JPG, PNG или WebP. Хранится только на этом компьютере')}</small></div>
      ${localStorage.getItem('bgImage') ? `<button class="btn-dark" data-act="bg-clear">${t('УБРАТЬ')}</button>` : ''}
      <button class="btn-dark" data-act="bg-pick">${t('ВЫБРАТЬ')}</button></div>`,
  sound: () => `<h3>${icon('music')}${t('Звук')}</h3>
    ${sw('music', 'sfx', 'Звуки интерфейса', 'Щелчки при нажатии и наведении', SFX.on)}
    <div class="sw-row"><span>${icon('activity')}</span><div><b>${t('Громкость')}</b><small id="vol-val">${SFX.vol}%</small></div>
      <input type="range" class="range" id="vol" min="0" max="100" value="${SFX.vol}" /></div>
    <button class="btn-dark" data-act="test-sound">${icon('play')}${t('ПРОВЕРИТЬ ЗВУК')}</button>`,
  about: () => `<h3>${icon('info')}${t('О программе')}</h3>
    <div><b>Proryv Launcher ${appVersion}</b><div class="${CATALOG.online ? 'ver-ok' : 'note'}">${t(checking ? 'Проверяем обновления…' : CATALOG.online ? 'Каталог утилит загружен с GitHub' : 'Нет связи с GitHub — показаны сохранённые данные')}</div>
      ${selfUpdate ? `<div class="note">${th('Доступна версия {0}', selfUpdate.version)}</div>` : ''}</div>
    <button class="btn-white" data-act="${selfUpdate ? 'self-update-ask' : 'self-check'}">${selfUpdate ? th('ОБНОВИТЬ ДО {0}', selfUpdate.version) : t('ПРОВЕРИТЬ ОБНОВЛЕНИЯ')} ${ARROW}</button>
    <button class="btn-dark" data-act="url" data-url="${DISCORD}">${icon('discord')}${t('Поддержка / Discord')}</button>
    <button class="btn-dark" data-act="url" data-url="https://github.com/${LAUNCHER_REPO}">${icon('code')}${t('Исходный код лаунчера')}</button>`,
};
function renderSettings() {
  $$('#set-nav button').forEach((b) => b.classList.toggle('sel', b.dataset.s === setTab));
  $('#set-panel').innerHTML = SETTINGS[setTab]();
}
function applyAccent(c) { document.documentElement.style.setProperty('--accent', c); }
applyAccent(localStorage.getItem('accent') || ACCENTS[0]);

// ---------- Своя картинка на фоне ----------
function applyBackground() {
  const img = localStorage.getItem('bgImage') || '';
  document.documentElement.style.setProperty('--bg-image', /^data:image\/jpeg;base64,[\w+/=]+$/.test(img) ? `url("${img}")` : 'none');
}
applyBackground();
function pickBackground() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => input.files[0] && setBackground(input.files[0]);
  input.click();
}
function setBackground(file) {
  const img = new Image();
  img.onload = () => {
    // Уменьшаем до 1920 px и сжимаем в JPEG: в хранилище окна помещается около 5 МБ.
    const k = Math.min(1, 1920 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    try {
      localStorage.setItem('bgImage', c.toDataURL('image/jpeg', .82));
    } catch { toast(t('Картинка слишком большая — выберите другую'), 'err'); return; }
    applyBackground(); renderSettings();
  };
  img.onerror = () => { URL.revokeObjectURL(img.src); toast(t('Не удалось открыть картинку'), 'err'); };
  img.src = URL.createObjectURL(file);
}

// ---------- Шторка, модалка, тост ----------
function openSheet(id) {
  const a = byId(id);
  $('#sheet-box').innerHTML = `
    <button data-act="refresh">${icon('rotate')}${t('Проверить обновления')}</button>
    ${INSTALLED[id]?.dir ? `<button data-act="folder" data-id="${id}">${icon('folder')}${t('Открыть папку программы')}</button>` : ''}
    ${INSTALLED[id]?.uninstall ? `<button class="red" data-act="uninstall" data-id="${id}">${icon('trash')}${th('Удалить {0}', a.name)}</button>` : ''}
    <button class="btn-dark" data-act="close">${t('ЗАКРЫТЬ')}</button>`;
  $('#sheet').classList.remove('hidden');
  SFX.play('sheet');
}
function openModal(html) { $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden'); SFX.play('sheet'); }
function closeAll() {
  if ($('#sheet').classList.contains('hidden') && $('#modal').classList.contains('hidden')) return;
  $('#sheet').classList.add('hidden'); $('#modal').classList.add('hidden'); SFX.play('close');
}
function toast(msg, kind) {
  $('.toast')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="toast ${kind || ''}">${escapeHtml(msg)}</div>`);
  if (kind === 'err') SFX.play('error');
  setTimeout(() => $('.toast')?.remove(), kind === 'err' ? 5000 : 2600);
}

// ---------- Данные ----------
/** Перерисовать то, что сейчас на экране, не трогая прокрутку. */
function refresh() {
  renderGrid();
  if (location.hash.startsWith('#app/')) renderApp(location.hash.slice(5));
  if (onPage('overview')) renderOverview();
  if (onPage('settings') && setTab === 'about') renderSettings();
}
async function loadInstalled() {
  if (T) INSTALLED = await invoke('installed');
}
async function loadCatalog() {
  if (T) {
    CATALOG = normalize(await invoke('catalog'));
  } else {
    // Демо в браузере: тот же apps.json и выдуманные релизы.
    CATALOG = normalize(await (await fetch('apps.json')).json());
    const demo = { proryv: ['0.4.7', '2026-12-15T14:33:45Z', 3774873], clean: ['0.5.0', '2026-12-15T13:35:59Z', 6867456], soundpad: ['0.1.4', '2026-12-15T13:22:59Z', 8440320] };
    for (const a of CATALOG.apps) if (demo[a.id]) a.release = { version: demo[a.id][0], published: demo[a.id][1], size: demo[a.id][2], sha256: 'demo' };
    INSTALLED = { proryv: { version: '0.4.5', exe: 'demo', dir: 'demo', uninstall: 'demo' }, clean: { version: '0.4.0', exe: 'demo' } };
    CATALOG.online = true;
  }
  await loadInstalled();
}

// ---------- Установка ----------
/** Ставит одну утилиту и ждёт конца; не вышло — бросает ошибку с понятным текстом. */
async function installOne(id, quiet) {
  busy[id] = { pct: 0, stage: 'download' };
  refresh();
  try {
    const ok = await invoke('install', { id, quiet });
    await loadInstalled();
    if (!ok) throw new Error('Установщик закрыт раньше времени — ничего не изменилось');
  } finally {
    delete busy[id];
    refresh();
  }
}
async function install(id) {
  SFX.play('click');
  if (!T) { toast(t('Работает только в приложении')); return; }
  if (busy[id]) return;
  try {
    await installOne(id, false);
    SFX.play('success'); toast(t('Готово, можно запускать'));
  } catch (e) { toast(errText(e), 'err'); }
}
async function uninstall(id) {
  closeAll();
  if (!T) { toast(t('Работает только в приложении')); return; }
  if (busy[id]) return;
  busy[id] = { pct: 100, stage: 'remove' };
  refresh();
  try {
    const gone = await invoke('uninstall', { id });
    await loadInstalled();
    if (gone) SFX.play('success');
    toast(t(gone ? 'Удалено' : 'Удаление отменено'));
  } catch (e) { toast(errText(e), 'err'); }
  delete busy[id];
  refresh();
}

// ---------- Обновить всё ----------
let bulk = null; // { list: [{ id, name }], at, done: [name], failed: [{ name, why }], over }
const updatable = () => CATALOG.apps.filter((a) => state(a) === 'update' && !busy[a.id]);

async function updateAll() {
  if (bulk && !bulk.over) return;
  const list = updatable().map((a) => ({ id: a.id, name: `${a.name} ${ver(a)}` }));
  if (!list.length) return;
  SFX.play('click');
  if (!T) { toast(t('Работает только в приложении')); return; }
  const b = bulk = { list, at: 0, done: [], failed: [], over: false };
  for (const { id } of list) busy[id] = { pct: 0, stage: 'queue' };
  // По очереди: два установщика сразу мешали бы друг другу. Ошибка одной утилиты не останавливает остальные.
  for (const { id, name } of list) {
    try {
      await installOne(id, true);
      b.done.push(name);
    } catch (e) { b.failed.push({ name, why: String(e?.message ?? e) }); }
    b.at++;
  }
  b.over = true;
  SFX.play(b.failed.length ? 'error' : 'success');
  refresh();
}

function renderBulk() {
  const box = $('#bulk'), left = updatable();
  box.hidden = !bulk && !left.length;
  if (box.hidden) return;
  if (bulk && !bulk.over) {
    const now = bulk.list[Math.min(bulk.at, bulk.list.length - 1)], b = busy[now.id];
    const part = b && b.stage !== 'queue' ? b.pct * .8 / 100 : 0; // последние 20% — работа самого установщика
    box.innerHTML = `<div class="bulk-text"><b>${th('Обновляем {0} из {1}: {2}', Math.min(bulk.at + 1, bulk.list.length), bulk.list.length, now.name)}</b><small>${b ? busyLabel(b) : ''}</small>
      <div class="bulk-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((bulk.at + part) / bulk.list.length * 100)}"><i style="width:${(bulk.at + part) / bulk.list.length * 100}%"></i></div></div>`;
  } else if (bulk) {
    const { done, failed } = bulk;
    box.innerHTML = `<div class="bulk-text"><b>${t(!failed.length ? 'Всё обновлено' : done.length ? 'Обновлено не всё' : 'Ничего не обновилось')}</b>
      ${done.length ? `<small class="good">${th('Обновлено: {0}', done.join(', '))}</small>` : ''}
      ${failed.map((f) => `<small class="bad">${th('Не обновлено: {0} — {1}', f.name, errText(f.why))}</small>`).join('')}</div>
      <button class="btn-dark" data-act="bulk-close">${t('ЗАКРЫТЬ')}</button>
      ${failed.length && left.length ? `<button class="btn-white" data-act="update-all">${t('ПОВТОРИТЬ')} ${ARROW}</button>` : ''}`;
  } else {
    box.innerHTML = `<div class="bulk-text"><b>${t('Доступно обновлений: {0}', left.length)}</b><small>${escapeHtml(left.map((a) => `${a.name} ${ver(a)}`).join(', '))}</small>
      <small>${t('Программы закроются и откроются уже обновлёнными. Windows может спросить разрешение.')}</small></div>
      <button class="btn-white" data-act="update-all">${t('ОБНОВИТЬ ВСЁ')} ${ARROW}</button>`;
  }
}

async function launch(id) {
  const a = byId(id);
  closeAll();
  SFX.play('launch');
  if (!T) { toast(t('{0} запущен', a.name)); return; }
  try {
    await invoke('launch', { id });
    toast(t('{0} запущен', a.name));
    // Пока что-то ставится, закрываться нельзя: очередь оборвётся.
    if (pref('closeAfter', true) && !Object.keys(busy).length) setTimeout(() => T.window.getCurrentWindow().close(), 700);
  } catch (e) { toast(errText(e), 'err'); }
}

const run = (cmd, args) => (T ? invoke(cmd, args) : Promise.resolve(toast(t('Работает только в приложении')))).catch((e) => toast(errText(e), 'err'));

// ---------- Клики ----------
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    e.stopPropagation();
    const { id } = act.dataset;
    const a = id && byId(id);
    switch (act.dataset.act) {
      case 'install': install(id); break;
      case 'update-all': updateAll(); break;
      case 'bulk-close': bulk = null; renderBulk(); break;
      case 'bg-pick': pickBackground(); break;
      case 'bg-clear': localStorage.removeItem('bgImage'); applyBackground(); renderSettings(); break;
      case 'launch':
        if (!pref('launchHint', true)) { launch(id); break; }
        openModal(`<h2>${icon('rocket')}${th('Запуск {0}', a.name)}</h2>
          <p>${t('Утилита откроется в своём окне.')}${pref('closeAfter', true) ? ' ' + t('Лаунчер закроется, чтобы не занимать память.') : ''}</p>
          <div class="row"><button class="btn-dark" data-act="close">${t('ОТМЕНА')}</button><button class="btn-white" data-act="launch-go" data-id="${id}">${t('ПРОДОЛЖИТЬ')} ${ARROW}</button></div>
          <div class="or">${t('или')}</div><button class="link" data-act="launch-nohint" data-id="${id}">${t('Понятно, больше не показывать')}</button>`);
        break;
      case 'launch-go': launch(id); break;
      case 'launch-nohint': setPref('launchHint', false); launch(id); break;
      case 'report':
        openModal(`<h2>${icon('alert')}${t('Что-то не работает?')}</h2>
          <p>${t('Напишите в наш Discord: какая утилита, что делали и что пошло не так.')}</p>
          <div class="row"><button class="btn-dark" data-act="close">${t('ЗАКРЫТЬ')}</button><button class="btn-white" data-act="url" data-url="${DISCORD}">${t('ОТКРЫТЬ DISCORD')} ${ARROW}</button></div>`);
        break;
      case 'more': openSheet(id); break;
      case 'folder': closeAll(); run('open_folder', { id }); break;
      case 'uninstall': uninstall(id); break;
      case 'github': run('open_url', { url: `https://github.com/${a.repo}` }); break;
      case 'virustotal': run('open_url', { url: `https://www.virustotal.com/gui/file/${a.release.sha256}` }); break;
      case 'url': closeAll(); run('open_url', { url: act.dataset.url }); break;
      case 'versions': showAllVersions = !showAllVersions; refresh(); break;
      case 'refresh': closeAll(); toast(t('Проверяем обновления…')); checkCatalog(true); break;
      case 'test-sound': SFX.play('success'); break;
      case 'self-check': checkSelfUpdate(true); break;
      case 'self-update-ask': checkSelfUpdate(true); break;
      case 'self-update': installSelfUpdate(); break;
      case 'close': closeAll(); break;
    }
    return;
  }
  const go = e.target.closest('[data-go]');
  if (go) { location.hash = go.dataset.go; return; }
  const open = e.target.closest('[data-open]');
  if (open) { location.hash = 'app/' + open.dataset.open; return; }
  const acc = e.target.closest('[data-accent]');
  if (acc) { localStorage.setItem('accent', acc.dataset.accent); applyAccent(acc.dataset.accent); renderSettings(); return; }
  const lang = e.target.closest('[data-lang]');
  if (lang) setLang(lang.dataset.lang);
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset?.pref;
  if (!k) return;
  const v = e.target.checked;
  if (k === 'sfx') SFX.setOn(v);
  else if (k === 'rain') { rainOn = v; setPref('rain', v); syncRain(); }
  else setPref(k, v);
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'vol') return;
  SFX.setVol(+e.target.value);
  $('#vol-val').textContent = e.target.value + '%';
});
// Картинка не загрузилась (нет сети или файла): вместо дырки показываем значок утилиты.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  if (img.classList.contains('logo')) { if (!img.src.endsWith('icons/launcher.svg')) img.src = 'icons/launcher.svg'; return; }
  if (!img.classList.contains('shot')) return;
  const a = byId(img.dataset.app), pv = img.closest('.pv'), gallery = img.closest('.gallery');
  img.remove();
  if (pv && a) { pv.classList.add('art'); pv.insertAdjacentHTML('beforeend', logo(a)); }
  if (gallery && a && !gallery.querySelector('.main')) {
    const next = gallery.querySelector('img.shot');
    if (next) next.classList.add('main'); else gallery.insertAdjacentHTML('afterbegin', noShots(a));
  }
}, true);
// Видео-превью карточки: играет, пока курсор на карточке.
document.addEventListener('mouseover', (e) => {
  const v = e.target.closest?.('.card')?.querySelector('video[data-src]');
  if (!v || e.relatedTarget && v.closest('.card').contains(e.relatedTarget)) return;
  if (!v.src) v.src = v.dataset.src;
  v.play().catch(() => {});
});
document.addEventListener('mouseout', (e) => {
  const card = e.target.closest?.('.card');
  const v = card?.querySelector('video[data-src]');
  if (!v || e.relatedTarget && card.contains(e.relatedTarget)) return;
  v.pause();
});
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeAll(); });
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeAll(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAll();
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#search').focus(); }
});
$('#filter').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  filter = b.dataset.f;
  $$('#filter button').forEach((x) => x.classList.toggle('sel', x === b));
  renderGrid();
});
$('#set-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  setTab = b.dataset.s; renderSettings();
});
$('#search').addEventListener('input', (e) => {
  query = e.target.value.trim().toLowerCase();
  if (location.hash !== '#apps') location.hash = 'apps';
  renderGrid();
});
$('#win-min').onclick = () => T && T.window.getCurrentWindow().minimize();
$('#win-close').onclick = () => T && T.window.getCurrentWindow().close();

// ---------- Навигация ----------
function route() {
  const h = location.hash.slice(1) || 'apps';
  const page = h.startsWith('app/') ? 'app' : h;
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
  $$('#tabs button').forEach((b) => b.classList.toggle('sel', b.dataset.go === (page === 'app' ? 'apps' : page)));
  if (page === 'app') { showAllVersions = false; renderApp(h.slice(4)); }
  if (page === 'overview') renderOverview();
  if (page === 'settings') renderSettings();
  $('#scroll').scrollTop = 0;
}
addEventListener('hashchange', () => { route(); SFX.play('page'); });

if (T) {
  // Прогресс из lib.rs. Метки может уже не быть, если событие пришло после конца установки.
  T.event.listen('install-progress', ({ payload: p }) => {
    if (!busy[p.id]) return;
    busy[p.id] = { pct: p.pct, stage: p.stage };
    refresh();
  });
  T.event.listen('minimized', ({ payload }) => { minimized = payload; syncRain(); });
}

function setLang(v) {
  langPref = v;
  localStorage.setItem('lang', v);
  applyLang();
  renderGrid(); renderSettings();
}

// ---------- Старт ----------
/** Проверка каталога и релизов в фоне: интерфейс всё это время живой. */
async function checkCatalog(manual) {
  if (checking) return;
  checking = true;
  $('#sync').hidden = false;
  let failed = false;
  try {
    await loadCatalog();
  } catch (e) {
    failed = true;
    toast(t('Не удалось загрузить список утилит') + ': ' + errText(e), 'err');
  }
  checking = false;
  $('#sync').hidden = true;
  refresh();
  if (failed) return;
  const updates = updatable();
  if (!CATALOG.online) toast(t('Нет связи с GitHub — показаны сохранённые данные'));
  else if (updates.length) toast(t('Доступно обновление: {0}', updates.map((a) => `${a.name} ${ver(a)}`).join(', ')));
  else if (manual) toast(t('Обновлений нет'));
}
function showMain() {
  $('#scr-loading').classList.add('hidden');
  $('#scr-main').classList.remove('hidden');
  renderGrid(); route();
}
async function start() {
  // Есть сохранённые релизы — показываем их сразу. Экран загрузки виден только при самом первом запуске.
  if (T) {
    try {
      CATALOG = normalize(await invoke('catalog_saved'));
      await loadInstalled();
    } catch (e) { console.error(e); }
  }
  const saved = CATALOG.apps.some((a) => a.release);
  if (saved) showMain();
  let pct = 0;
  const tick = saved ? 0 : setInterval(() => {
    pct = Math.min(92, pct + 3 + Math.random() * 7);
    $('#load-pct').textContent = pct.toFixed(1) + '%';
  }, 90);
  await checkCatalog(false);
  if (!saved) { clearInterval(tick); showMain(); }
  if (pref('autoCheck', true)) checkSelfUpdate(false);
}

// ---------- Обновление самого лаунчера ----------
let selfUpdate = null; // { version, notes, current }
let appVersion = ''; // настоящую версию отдаёт приложение, в браузере её нет
if (T) T.app.getVersion().then((v) => { appVersion = v; refresh(); });
async function checkSelfUpdate(manual) {
  if (!T) { if (manual) toast(t('Работает только в приложении')); return; }
  try {
    selfUpdate = await invoke('check_self_update');
  } catch (e) {
    if (manual) toast(t('Не удалось проверить обновления лаунчера') + ': ' + errText(e), 'err');
    return;
  }
  refresh();
  if (!selfUpdate) { if (manual) toast(t('У вас последняя версия лаунчера')); return; }
  openModal(`<h2>${icon('rocket')}${t('Новая версия лаунчера')}</h2>
    <p>${th('Вышла версия {0} (у вас {1}).', selfUpdate.version, selfUpdate.current)}${notesHtml(selfUpdate.notes)}</p>
    <div class="row"><button class="btn-dark" data-act="close">${t('ПОЗЖЕ')}</button><button class="btn-white" id="self-upd" data-act="self-update">${t('ОБНОВИТЬ')} ${ARROW}</button></div>`);
}
/** Первые строки описания релиза. Английская часть идёт после заголовка «English». */
function notesHtml(notes) {
  const [ru, en] = String(notes ?? '').split(/^#+ *English.*$/im);
  return (LANG === 'en' && en || ru).split('\n').filter((l) => l.trim() && !l.startsWith('#'))
    .slice(0, 5).map((l) => '<br>' + escapeHtml(l.replace(/[*`]/g, ''))).join('');
}
async function installSelfUpdate() {
  // Обновление перезапустит лаунчер и оборвало бы установку утилит.
  if (Object.keys(busy).length) { toast(t('Дождитесь, пока закончится установка утилит')); return; }
  const b = $('#self-upd');
  if (b) { b.disabled = true; b.classList.add('busy'); b.innerHTML = '<i style="width:0%"></i><span>' + t('ЗАГРУЗКА {0}%', 0) + '</span>'; }
  try {
    await invoke('install_self_update'); // после установки лаунчер перезапустится сам
  } catch (e) { closeAll(); toast(errText(e), 'err'); }
}
if (T) {
  T.event.listen('self-update-progress', ({ payload: pct }) => {
    const b = $('#self-upd');
    if (b) b.innerHTML = `<i style="width:${pct}%"></i><span>${pct < 100 ? t('ЗАГРУЗКА {0}%', pct) : t('УСТАНОВКА…')}</span>`;
  });
}

// Утилиту могли поставить, обновить или удалить без лаунчера (у Proryv свой автоапдейтер),
// поэтому при каждом возврате в окно заново читаем «Установленные приложения».
addEventListener('focus', async () => {
  if (!T || !CATALOG.apps.length || Object.keys(busy).length) return;
  const before = JSON.stringify(INSTALLED);
  await loadInstalled();
  if (JSON.stringify(INSTALLED) !== before) refresh();
});
collectStatic(document.body);
applyLang();
renderIcons();
start();
