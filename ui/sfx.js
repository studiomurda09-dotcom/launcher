// Звуки интерфейса. Синтезируются на лету через Web Audio — никаких звуковых файлов.
const SFX = (() => {
  let ctx = null;
  let master = null;
  let lastHover = 0;
  const cfg = { on: localStorage.getItem('sfx') !== '0', vol: +(localStorage.getItem('sfxVol') ?? 60) / 100 };

  function audio() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = cfg.vol;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // Один тон с быстрой атакой и затуханием.
  function tone({ type = 'sine', from, to = from, dur, gain, delay = 0 }) {
    const c = audio(), t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Короткий шум через фильтр — «шорох» для шторок и переходов.
  function noise({ dur, gain, f1, f2, q = 1.2 }) {
    const c = audio(), t = c.currentTime;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f1, t);
    f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
  }

  const sounds = {
    hover: () => tone({ from: 2400, to: 2000, dur: 0.035, gain: 0.025 }),
    click: () => { tone({ type: 'triangle', from: 620, to: 380, dur: 0.07, gain: 0.14 }); tone({ from: 1800, to: 1200, dur: 0.02, gain: 0.04 }); },
    soft: () => tone({ type: 'triangle', from: 480, to: 340, dur: 0.06, gain: 0.08 }),
    page: () => noise({ dur: 0.16, gain: 0.05, f1: 700, f2: 2600 }),
    sheet: () => { noise({ dur: 0.22, gain: 0.06, f1: 400, f2: 1800 }); tone({ from: 300, to: 520, dur: 0.18, gain: 0.04 }); },
    close: () => noise({ dur: 0.14, gain: 0.04, f1: 1800, f2: 500 }),
    success: () => [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', from: f, dur: 0.22, gain: 0.09, delay: i * 0.07 })),
    error: () => { tone({ type: 'square', from: 180, to: 150, dur: 0.12, gain: 0.05 }); tone({ type: 'square', from: 180, to: 140, dur: 0.14, gain: 0.05, delay: 0.14 }); },
    launch: () => { tone({ type: 'sawtooth', from: 160, to: 900, dur: 0.35, gain: 0.04 }); noise({ dur: 0.4, gain: 0.05, f1: 300, f2: 4000 }); },
    toggle: () => tone({ type: 'triangle', from: 900, to: 1300, dur: 0.05, gain: 0.07 }),
  };

  function play(name) {
    if (!cfg.on || !sounds[name]) return;
    try { sounds[name](); } catch { /* звук не критичен */ }
  }

  // Автоматически: ховер и клик по всему, что кликается.
  const HOVERABLE = 'button:not(:disabled), .card:not(.more), .news-item, .drop, .tabs button, .set-nav button, .switch, .back';
  let hovered = null;
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest(HOVERABLE);
    if (el === hovered) return;
    hovered = el;
    if (!el || performance.now() - lastHover < 45) return;
    lastHover = performance.now();
    play('hover');
  });
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(HOVERABLE);
    if (!el) return;
    if (el.matches('.switch')) play('toggle');
    else if (el.matches('.tabs button, .set-nav button, .back')) play('soft');
    else if (!el.dataset.act || !['launch', 'more', 'install'].includes(el.dataset.act)) play('click');
  });

  return {
    play,
    get on() { return cfg.on; },
    get vol() { return Math.round(cfg.vol * 100); },
    setOn(v) { cfg.on = v; localStorage.setItem('sfx', v ? '1' : '0'); },
    setVol(v) { cfg.vol = v / 100; localStorage.setItem('sfxVol', v); if (master) master.gain.value = cfg.vol; },
  };
})();
