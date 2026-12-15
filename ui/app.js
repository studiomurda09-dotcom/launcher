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
const busy = {}; // id → { pct, label }

const pref = (k, def) => { const v = localStorage.getItem(k); return v == null ? def : v === '1'; };
const setPref = (k, v) => localStorage.setItem(k, v ? '1' : '0');
const byId = (id) => CATALOG.apps.find((a) => a.id === id);

// ---------- Дождь ----------
let rainOn = pref('rain', true);
(function rain() {
  const c = $('#rain'), g = c.getContext('2d');
  let drops = [];
  const resize = () => {
    c.width = innerWidth; c.height = innerHeight;
    drops = Array.from({ length: Math.round(innerWidth / 9) }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height, l: 10 + Math.random() * 22, v: 9 + Math.random() * 9, a: .06 + Math.random() * .16,
    }));
  };
  resize(); addEventListener('resize', resize);
  (function frame() {
    g.clearRect(0, 0, c.width, c.height);
    if (rainOn && !document.hidden) {
      g.lineWidth = 1.2; g.lineCap = 'round';
      for (const d of drops) {
        g.strokeStyle = `rgba(200,215,255,${d.a})`;
        g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * .18, d.y + d.l); g.stroke();
        d.y += d.v; d.x -= d.v * .18;
        if (d.y > c.height) { d.y = -30; d.x = Math.random() * (c.width + 200); }
      }
    }
    requestAnimationFrame(frame);
  })();
})();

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
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : 'скоро';
const fmtSize = (b) => b ? (b / 1048576).toFixed(1).replace('.', ',') + ' МБ' : '—';

function mainBtn(a) {
  const s = state(a), b = busy[a.id];
  if (b) return `<button class="btn-white busy" disabled><i style="width:${b.pct}%"></i><span>${b.label}</span></button>`;
  if (s === 'soon') return `<button class="btn-white" disabled>СКОРО</button>`;
  if (s === 'none') return `<button class="btn-white" data-act="install" data-id="${a.id}">УСТАНОВИТЬ ${ARROW}</button>`;
  if (s === 'update') return `<button class="btn-white" data-act="install" data-id="${a.id}">ОБНОВИТЬ ${ARROW}</button>`;
  return `<button class="btn-white" data-act="launch" data-id="${a.id}" ${INSTALLED[a.id]?.exe ? '' : 'disabled'}>ЗАПУСТИТЬ ${ARROW}</button>`;
}
const logo = (a, cls = '') => `<img class="logo ${cls}" src="${a.logo}" alt="" />`;
// Видео на карточке грузится и играет только при наведении, чтобы не есть память.
const preview = (a) => a.screenshots?.length || a.video
  ? `<div class="pv" ${a.screenshots?.length ? `style="background-image:url('${a.screenshots[0]}')"` : ''}>${a.video ? `<video muted loop playsinline preload="none" data-src="${a.video}"></video>` : ''}</div>`
  : `<div class="pv art">${logo(a)}</div>`;

// ---------- Утилиты ----------
function renderGrid() {
  const list = CATALOG.apps.filter((a) => {
    const s = state(a);
    if (filter === 'installed' && !['ok', 'update'].includes(s)) return false;
    if (filter === 'updates' && s !== 'update') return false;
    return !query || (a.name + ' ' + a.short).toLowerCase().includes(query);
  });
  $('#apps-count').textContent = CATALOG.apps.length;
  $('#grid').innerHTML = list.map((a) => {
    const s = state(a), b = busy[a.id];
    const badge = s === 'soon' ? '<span class="badge soon">СКОРО</span>'
      : `<span class="badge ${s === 'update' ? 'upd' : 'ver'}">${ver(a) || INSTALLED[a.id]?.version}</span>`;
    const chip = b ? `<span class="chip">${icon('download')}${b.label}</span>`
      : s === 'ok' ? `<span class="chip ok">${icon('check')}Установлена</span>`
      : s === 'update' ? `<span class="chip">${icon('download')}Обновление</span>`
      : s === 'none' ? `<span class="chip dim">${icon('download')}${fmtSize(a.release?.size)}</span>`
      : `<span class="chip dim">Скоро</span>`;
    return `<div class="card" data-open="${a.id}" style="--c:${a.color}">
      ${preview(a)}
      <div class="in">
        <b>${a.name}</b>
        <div class="author"><span class="ok">${icon('shield')}</span>${a.author}</div>
        ${badge}
        <div class="foot">${chip}${logo(a, 'sm')}</div>
      </div></div>`;
  }).join('') + `<div class="card more"><b>${icon('rocket')}</b><b>Скоро ещё</b><small>Новые утилиты появятся здесь сами, без обновления лаунчера</small></div>`;
}

// ---------- Обзор ----------
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const releaseKey = (value) => typeof value === 'string' ? value.trim().replace(/^v(?=\d)/i, '') : '';
const releaseNotesFor = (a) => {
  const version = releaseKey(ver(a));
  return version && Array.isArray(a.changelog) ? a.changelog.find((c) => releaseKey(c?.v) === version) : null;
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
    <span class="tag">Обновление линейки</span>
    <h3>${escapeHtml(group.title)}</h3>
    ${group.text ? `<p>${escapeHtml(group.text)}</p>` : ''}
  </div><div class="campaign-list" aria-label="Приложения в обновлении">
    ${apps.map((a) => {
      const status = state(a);
      const note = releaseNotesFor(a);
      return `<button type="button" class="campaign-app" data-open="${escapeHtml(a.id)}">
        <span class="campaign-copy"><b>${escapeHtml(a.name)} <span class="campaign-version">${escapeHtml(ver(a))}</span></b>
        <small>${escapeHtml(note.title)}</small></span>
        <span class="campaign-status ${status === 'update' ? 'available' : ''}">${{ update: 'Есть обновление', ok: 'Установлено', none: 'Доступно к установке' }[status]}</span>
        ${ARROW}
      </button>`;
    }).join('')}
  </div>`;
}
function renderOverview() {
  const feature = $('#feature');
  const campaign = releaseCampaign();
  const f = CATALOG.apps.filter((a) => a.release).sort((x, y) => (y.release.published || '').localeCompare(x.release.published || ''))[0];
  const note = f && releaseNotesFor(f);
  const items = Array.isArray(note?.items) ? note.items.slice(0, 2) : [];
  const summary = note ? [note.title, ...items].filter(Boolean).map((part) => String(part).replace(/[.!?]+$/, '')).join('. ') : '';
  feature.hidden = !campaign && !f;
  feature.classList.toggle('feature-campaign', Boolean(campaign));
  feature.innerHTML = campaign ? renderCampaign(campaign) : f ? `
    ${f.screenshots?.length ? `<div class="pv" style="background-image:url('${f.screenshots[0]}')"></div>` : ''}
    <div class="in"><span class="tag">Последнее обновление</span><h3>${escapeHtml(f.name)} ${escapeHtml(ver(f))}</h3>
      <p>${summary ? escapeHtml(summary) + '.' : 'Описание для этой версии ещё не добавлено.'}</p>
      <button class="btn-white" data-open="${escapeHtml(f.id)}">ПОДРОБНЕЕ ${ARROW}</button></div>` : '';
  // Новость без app — про сам лаунчер.
  $('#news').innerHTML = (CATALOG.news || []).map((n) => {
    const a = n.app ? byId(n.app) : { logo: 'icons/launcher.svg', color: 'var(--accent)' };
    if (!a) return '';
    return `<div class="news-item" ${a.id ? `data-open="${a.id}"` : ''} style="--c:${a.color}">${logo(a, 'md')}
      <div><b>${n.title}</b><small>${n.text}</small></div><span class="date">${n.date}</span></div>`;
  }).join('');
}

// ---------- Страница утилиты ----------
function renderApp(id) {
  const a = byId(id);
  if (!a) return;
  const s = state(a), have = INSTALLED[a.id];
  const installed = s === 'ok' || s === 'update';
  const box = s === 'update' ? `<div class="info-box blue">Вышла версия ${ver(a)}. У вас ${have.version} — обновление поставится поверх и не сбросит настройки.</div>`
    : s === 'ok' ? `<div class="info-box green">У вас последняя версия ${have.version}.</div>`
    : s === 'soon' ? `<div class="info-box yellow">Утилита в разработке. Как только выйдет релиз, она появится здесь — следите за новостями.</div>` : '';
  const imgs = a.screenshots || [];
  const shots = a.video
    ? `<video class="main" src="${a.video}" ${imgs[0] ? `poster="${imgs[0]}"` : ''} muted loop autoplay playsinline controls></video>${imgs.map((p) => `<img src="${p}" />`).join('')}`
    : imgs.length
    ? `<img class="main" src="${imgs[0]}" />${imgs.slice(1).map((p) => `<img src="${p}" />`).join('')}`
    : `<div class="noshots">${logo(a)}<span>Скриншоты скоро появятся</span></div>`;
  const log = a.changelog || [];
  const shown = showAllVersions ? log : log.slice(0, 3);
  const currentNotes = releaseNotesFor(a);
  const changes = log.length ? `<h2 class="title-lg">Что нового <span class="count">${log.length}</span></h2>
    <div class="changes">${shown.map((c) => `
      <div class="change ${c === currentNotes ? 'latest' : ''}">
        <div class="ch-head"><span class="ch-ver">${c.v}</span><b>${c.title}</b>${c === currentNotes ? '<span class="ch-new">НОВОЕ</span>' : ''}<span class="ch-date">${c.date}</span></div>
        <ul>${c.items.map((x) => `<li>${x}</li>`).join('')}</ul>
      </div>`).join('')}</div>
    ${log.length > 3 ? `<button class="btn-outline more-btn" data-act="versions">${showAllVersions ? 'СКРЫТЬ СТАРЫЕ ВЕРСИИ' : `ВСЕ ВЕРСИИ (${log.length})`}</button>` : ''}` : '';
  $('#page-app').innerHTML = `
    <button class="back" data-go="apps">${icon('back')}НАЗАД</button>
    <div class="detail" style="--c:${a.color}">
      <div>
        <h1 class="d-title">${logo(a, 'lg')}${a.name}</h1>
        <div class="d-meta"><span class="author"><span class="ok">${icon('shield')}</span>Автор: ${a.author}</span><span class="sep"></span><span>${a.short}</span></div>
        <div class="d-actions">
          ${mainBtn(a)}
          ${installed && have.dir ? `<button class="btn-dark sq" title="Открыть папку программы" data-act="folder" data-id="${a.id}">${icon('folder')}</button>` : ''}
          <button class="btn-dark sq" title="Сообщить о проблеме" data-act="report" data-id="${a.id}">${icon('alert')}</button>
          ${installed ? `<button class="btn-dark sq" title="Ещё" data-act="more" data-id="${a.id}">${icon('more')}</button>` : ''}
        </div>
        ${box}
        <h2 class="title-lg">Описание</h2>
        <p class="d-desc">${a.description}</p>
        <div class="facts">
          <div><small>Последнее обновление</small><b>${fmtDate(a.release?.published)}</b></div>
          <div><small>Версия</small><b>${icon('download')}${ver(a) || '—'}</b></div>
          <div><small>Размер</small><b>${icon('folder')}${fmtSize(a.release?.size)}</b></div>
          <div><small>Лицензия</small><b>${icon('code')}${a.license || '—'}</b></div>
        </div>
        ${changes}
      </div>
      <aside class="gallery">${shots}
        <div class="side-box"><span class="sb-t">Проверено<br />на вирусы</span>${icon('shield')}<button class="btn-dark" data-act="virustotal" data-id="${a.id}" ${a.release?.sha256 ? '' : 'disabled'}>VirusTotal</button></div>
        <div class="side-box"><span class="sb-t">Открытый<br />исходный код</span>${icon('code')}<button class="btn-dark" data-act="github" data-id="${a.id}" ${a.repo ? '' : 'disabled'}>GitHub</button></div>
      </aside>
    </div>`;
}

// ---------- Настройки ----------
const sw = (ic, key, title, sub, on) => `<div class="sw-row"><span>${icon(ic)}</span><div><b>${title}</b><small>${sub}</small></div>
  <label class="switch"><input type="checkbox" data-pref="${key}" ${on ? 'checked' : ''}><i></i></label></div>`;
const ACCENTS = ['#4f7cff', '#8b5cf6', '#3ddc84', '#f59e0b', '#ef4444'];
const SETTINGS = {
  general: () => `<h3>${icon('settings')}Основные</h3>
    ${sw('x', 'closeAfter', 'Закрывать лаунчер после запуска утилиты', 'Чтобы он не занимал память, пока вы работаете', pref('closeAfter', true))}
    ${sw('info', 'launchHint', 'Показывать окно перед запуском', 'Подсказка с кнопками «Отмена / Продолжить»', pref('launchHint', true))}
    ${sw('download', 'autoCheck', 'Проверять обновления при запуске', 'Лаунчер сам смотрит свои новые версии на GitHub', pref('autoCheck', true))}`,
  look: () => `<h3>${icon('palette')}Внешний вид</h3>
    ${sw('activity', 'rain', 'Эффект дождя', 'Анимированные капли поверх фона', rainOn)}
    <div class="sw-row"><span>${icon('palette')}</span><div><b>Акцентный цвет</b><small>Цвет кнопок, вкладок и переключателей</small></div>
      <div class="accents">${ACCENTS.map((c) => `<button data-accent="${c}" style="background:${c}" class="${(localStorage.getItem('accent') || ACCENTS[0]) === c ? 'sel' : ''}"></button>`).join('')}</div></div>
    <p class="note">Свой фон: положите картинку bg.jpg рядом с файлами лаунчера.</p>`,
  sound: () => `<h3>${icon('music')}Звук</h3>
    ${sw('music', 'sfx', 'Звуки интерфейса', 'Щелчки при нажатии и наведении', SFX.on)}
    <div class="sw-row"><span>${icon('activity')}</span><div><b>Громкость</b><small id="vol-val">${SFX.vol}%</small></div>
      <input type="range" class="range" id="vol" min="0" max="100" value="${SFX.vol}" /></div>
    <button class="btn-dark" data-act="test-sound">${icon('play')}ПРОВЕРИТЬ ЗВУК</button>`,
  about: () => `<h3>${icon('info')}О программе</h3>
    <div><b>Proryv Launcher ${appVersion}</b><div class="${CATALOG.online === false ? 'note' : 'ver-ok'}">${CATALOG.online === false ? 'Нет связи с GitHub — показаны сохранённые данные' : 'Каталог утилит загружен с GitHub'}</div>
      ${selfUpdate ? `<div class="note">Доступна версия ${selfUpdate.version}</div>` : ''}</div>
    <button class="btn-white" data-act="${selfUpdate ? 'self-update-ask' : 'self-check'}">${selfUpdate ? `ОБНОВИТЬ ДО ${selfUpdate.version}` : 'ПРОВЕРИТЬ ОБНОВЛЕНИЯ'} ${ARROW}</button>
    <button class="btn-dark" data-act="url" data-url="${DISCORD}">${icon('discord')}Поддержка / Discord</button>
    <button class="btn-dark" data-act="url" data-url="https://github.com/${LAUNCHER_REPO}">${icon('code')}Исходный код лаунчера</button>`,
};
function renderSettings() {
  $$('#set-nav button').forEach((b) => b.classList.toggle('sel', b.dataset.s === setTab));
  $('#set-panel').innerHTML = SETTINGS[setTab]();
}
function applyAccent(c) { document.documentElement.style.setProperty('--accent', c); }
applyAccent(localStorage.getItem('accent') || ACCENTS[0]);

// ---------- Шторка, модалка, тост ----------
function openSheet(id) {
  const a = byId(id);
  $('#sheet-box').innerHTML = `
    <button data-act="refresh">${icon('rotate')}Проверить обновления</button>
    ${INSTALLED[id]?.dir ? `<button data-act="folder" data-id="${id}">${icon('folder')}Открыть папку программы</button>` : ''}
    ${INSTALLED[id]?.uninstall ? `<button class="red" data-act="uninstall" data-id="${id}">${icon('trash')}Удалить ${a.name}</button>` : ''}
    <button class="btn-dark" data-act="close">ЗАКРЫТЬ</button>`;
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
  document.body.insertAdjacentHTML('beforeend', `<div class="toast ${kind || ''}">${msg}</div>`);
  if (kind === 'err') SFX.play('error');
  setTimeout(() => $('.toast')?.remove(), kind === 'err' ? 5000 : 2600);
}

// ---------- Данные ----------
function refresh() {
  renderGrid();
  if (location.hash.startsWith('#app/')) renderApp(location.hash.slice(5));
}
async function loadInstalled() {
  if (!T) return;
  const pairs = CATALOG.apps.filter((a) => a.reg).map((a) => [a.id, a.reg]);
  INSTALLED = await invoke('installed', { apps: pairs });
}
async function loadCatalog() {
  if (T) {
    CATALOG = await invoke('catalog');
  } else {
    // Демо в браузере: тот же apps.json и выдуманные релизы.
    CATALOG = await (await fetch('apps.json')).json();
    const demo = { proryv: ['0.4.3', '2026-12-08T12:33:45Z', 3774873], clean: ['0.3.0', '2026-11-30T19:35:59Z', 6815744] };
    for (const a of CATALOG.apps) if (demo[a.id]) a.release = { version: demo[a.id][0], published: demo[a.id][1], size: demo[a.id][2], sha256: 'demo' };
    INSTALLED = { proryv: { version: '0.4.1', exe: 'demo', dir: 'demo', uninstall: 'demo' } };
  }
  await loadInstalled();
}

// После запуска установщика/деинсталлятора ждём, пока Windows не покажет новую версию.
function waitFor(id, done, label) {
  busy[id] = { pct: 100, label };
  refresh();
  const started = Date.now();
  const t = setInterval(async () => {
    await loadInstalled();
    if (done(INSTALLED[id]) || Date.now() - started > 15 * 60e3) {
      clearInterval(t);
      delete busy[id];
      refresh();
      if (location.hash === '#overview') renderOverview();
      if (done(INSTALLED[id])) { SFX.play('success'); toast(label.startsWith('УДАЛ') ? 'Удалено' : 'Готово, можно запускать'); }
    }
  }, 2000);
}

async function install(id) {
  const a = byId(id), r = a.release;
  SFX.play('click');
  if (!T) { toast('Установка работает только в приложении'); return; }
  busy[id] = { pct: 0, label: 'ЗАГРУЗКА 0%' };
  refresh();
  try {
    await invoke('install', { id, url: r.download, file: r.file, sha256: r.sha256 || null });
    waitFor(id, (i) => i && cmpVer(i.version, r.version) >= 0, 'ИДЁТ УСТАНОВКА…');
  } catch (e) {
    delete busy[id];
    refresh();
    toast(String(e), 'err');
  }
}

async function launch(id) {
  const a = byId(id);
  closeAll();
  SFX.play('launch');
  if (!T) { toast(`${a.name} запущен (демо)`); return; }
  try {
    await invoke('launch', { exe: INSTALLED[id].exe });
    toast(`${a.name} запущен`);
    if (pref('closeAfter', true)) setTimeout(() => T.window.getCurrentWindow().close(), 700);
  } catch (e) { toast(String(e), 'err'); }
}

const run = (cmd, args) => (T ? invoke(cmd, args) : Promise.resolve(toast('Работает только в приложении'))).catch((e) => toast(String(e), 'err'));

// ---------- Клики ----------
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    e.stopPropagation();
    const { id } = act.dataset;
    const a = id && byId(id);
    switch (act.dataset.act) {
      case 'install': install(id); break;
      case 'launch':
        if (!pref('launchHint', true)) { launch(id); break; }
        openModal(`<h2>${icon('rocket')}Запуск ${a.name}</h2>
          <p>Утилита откроется в своём окне.${pref('closeAfter', true) ? ' Лаунчер закроется, чтобы не занимать память.' : ''}</p>
          <div class="row"><button class="btn-dark" data-act="close">ОТМЕНА</button><button class="btn-white" data-act="launch-go" data-id="${id}">ПРОДОЛЖИТЬ ${ARROW}</button></div>
          <div class="or">или</div><button class="link" data-act="launch-nohint" data-id="${id}">Понятно, больше не показывать</button>`);
        break;
      case 'launch-go': launch(id); break;
      case 'launch-nohint': setPref('launchHint', false); launch(id); break;
      case 'report':
        openModal(`<h2>${icon('alert')}Что-то не работает?</h2>
          <p>Напишите в наш Discord: какая утилита, что делали и что пошло не так.</p>
          <div class="row"><button class="btn-dark" data-act="close">ЗАКРЫТЬ</button><button class="btn-white" data-act="url" data-url="${DISCORD}">ОТКРЫТЬ DISCORD ${ARROW}</button></div>`);
        break;
      case 'more': openSheet(id); break;
      case 'folder': closeAll(); run('open_path', { path: INSTALLED[id].dir }); break;
      case 'uninstall':
        closeAll();
        run('uninstall', { command: INSTALLED[id].uninstall }).then(() => T && waitFor(id, (i) => !i, 'УДАЛЕНИЕ…'));
        break;
      case 'github': run('open_url', { url: `https://github.com/${a.repo}` }); break;
      case 'virustotal': run('open_url', { url: `https://www.virustotal.com/gui/file/${a.release.sha256}` }); break;
      case 'url': closeAll(); run('open_url', { url: act.dataset.url }); break;
      case 'versions': showAllVersions = !showAllVersions; refresh(); break;
      case 'refresh': closeAll(); start(true); break;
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
  if (acc) { localStorage.setItem('accent', acc.dataset.accent); applyAccent(acc.dataset.accent); renderSettings(); }
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset?.pref;
  if (!k) return;
  const v = e.target.checked;
  if (k === 'sfx') SFX.setOn(v);
  else if (k === 'rain') { rainOn = v; setPref('rain', v); }
  else setPref(k, v);
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'vol') return;
  SFX.setVol(+e.target.value);
  $('#vol-val').textContent = e.target.value + '%';
});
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

// Прогресс загрузки установщика из lib.rs
if (T) {
  T.event.listen('install-progress', ({ payload: p }) => {
    const label = p.stage === 'download' ? `ЗАГРУЗКА ${p.pct}%` : p.stage === 'verify' ? 'ПРОВЕРКА…' : 'ОТКРЫТ УСТАНОВЩИК';
    busy[p.id] = { pct: p.pct, label };
    refresh();
  });
}

// ---------- Старт: экран синхронизации ----------
async function start(again) {
  if (again) { toast('Проверяю обновления…'); }
  let pct = 0;
  const tick = again ? null : setInterval(() => {
    pct = Math.min(92, pct + 3 + Math.random() * 7);
    $('#load-pct').textContent = pct.toFixed(1) + '%';
  }, 90);
  try {
    await loadCatalog();
  } catch (e) {
    toast('Не удалось загрузить список утилит: ' + e, 'err');
  }
  if (tick) {
    clearInterval(tick);
    $('#load-pct').textContent = '100%';
    await new Promise((r) => setTimeout(r, 250));
    $('#scr-loading').classList.add('hidden');
    $('#scr-main').classList.remove('hidden');
  }
  renderGrid(); route();
  const updates = CATALOG.apps.filter((a) => state(a) === 'update');
  if (CATALOG.online === false) toast('Нет связи с GitHub — показаны сохранённые данные');
  else if (updates.length) toast(`Доступно обновление: ${updates.map((a) => `${a.name} ${ver(a)}`).join(', ')}`);
  if (!again && pref('autoCheck', true)) checkSelfUpdate(false);
}

// ---------- Обновление самого лаунчера ----------
let selfUpdate = null; // { version, notes, current }
let appVersion = '0.1.5';
if (T) T.app.getVersion().then((v) => { appVersion = v; });
async function checkSelfUpdate(manual) {
  if (!T) { if (manual) toast('Работает только в приложении'); return; }
  try {
    selfUpdate = await invoke('check_self_update');
  } catch (e) {
    if (manual) toast('Не удалось проверить обновления лаунчера: ' + e, 'err');
    return;
  }
  if (setTab === 'about' && location.hash === '#settings') renderSettings();
  if (!selfUpdate) { if (manual) toast('У вас последняя версия лаунчера'); return; }
  openModal(`<h2>${icon('rocket')}Новая версия лаунчера</h2>
    <p>Вышла версия ${selfUpdate.version} (у вас ${selfUpdate.current}).${selfUpdate.notes ? '<br>' + selfUpdate.notes.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.replace(/[*`]/g, '')).slice(0, 5).join('<br>') : ''}</p>
    <div class="row"><button class="btn-dark" data-act="close">ПОЗЖЕ</button><button class="btn-white" id="self-upd" data-act="self-update">ОБНОВИТЬ ${ARROW}</button></div>`);
}
async function installSelfUpdate() {
  const b = $('#self-upd');
  if (b) { b.disabled = true; b.classList.add('busy'); b.innerHTML = '<i style="width:0%"></i><span>ЗАГРУЗКА 0%</span>'; }
  try {
    await invoke('install_self_update'); // после установки лаунчер перезапустится сам
  } catch (e) { closeAll(); toast(String(e), 'err'); }
}
if (T) {
  T.event.listen('self-update-progress', ({ payload: pct }) => {
    const b = $('#self-upd');
    if (b) b.innerHTML = `<i style="width:${pct}%"></i><span>${pct < 100 ? `ЗАГРУЗКА ${pct}%` : 'УСТАНОВКА…'}</span>`;
  });
}

// Утилиту могли поставить, обновить или удалить без лаунчера (у Proryv свой автоапдейтер),
// поэтому при каждом возврате в окно заново читаем «Установленные приложения».
addEventListener('focus', async () => {
  if (!T || !CATALOG.apps.length || Object.keys(busy).length) return;
  const before = JSON.stringify(INSTALLED);
  await loadInstalled();
  if (JSON.stringify(INSTALLED) !== before) {
    refresh();
    if (location.hash === '#overview') renderOverview();
  }
});
renderIcons();
start();
