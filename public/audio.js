'use strict';

/* Recorded sound cues for BRESERKER.
   Every sound is a real sample in /sfx (Kenney, CC0 - see sfx/CREDITS.txt),
   decoded once and played through one WebAudio graph. Nothing here synthesises
   a tone and nothing is fetched from outside this server.

   Browsers refuse to start audio until the player touches the page, so the
   context is created on the first gesture and the samples are decoded then.
   If audio is blocked entirely the game still plays; it is just quiet. */

const SFX = (function () {
  const FILES = {
    roll: '/sfx/shuffle.mp3',
    throw: '/sfx/throw.mp3',
    tick: '/sfx/tick.mp3',
    coin: '/sfx/coin.mp3',
    buy: '/sfx/buy.mp3',
    rent: '/sfx/rent.mp3',
    build: '/sfx/build.mp3',
    door: '/sfx/door.mp3',
    card: '/sfx/card.mp3',
    turn: '/sfx/turn.mp3',
    win: '/sfx/win.mp3',
    click: '/sfx/click.mp3'
  };
  // a walking token ticks a dozen times a turn, so those are quiet
  const GAIN = { tick: 0.22, click: 0.3, roll: 0.5, throw: 0.55, coin: 0.5, buy: 0.6, rent: 0.5, build: 0.55, door: 0.6, card: 0.55, turn: 0.55, win: 0.7 };

  let ctx = null;
  let master = null;
  let buffers = {};
  let loading = null;
  let muted = false;
  try { muted = localStorage.getItem('landlord.muted') === '1'; } catch (e) { muted = false; }

  function build() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; }
    return ctx;
  }

  // decode every sample once, in the background, after the first gesture
  function preload() {
    if (loading) return loading;
    const c = build();
    if (!c) return Promise.resolve();
    loading = Promise.all(Object.keys(FILES).map(name =>
      fetch(FILES[name])
        .then(r => r.arrayBuffer())
        .then(buf => new Promise((resolve, reject) => {
          // Safari needs the callback form
          const p = c.decodeAudioData(buf, b => resolve(b), e => reject(e));
          if (p && p.then) p.then(resolve, reject);
        }))
        .then(decoded => { buffers[name] = decoded; })
        .catch(() => { /* a missing cue must never break the game */ })
    ));
    return loading;
  }

  function unlock() {
    const c = build();
    if (!c) return;
    if (c.state === 'suspended') {
      if (!warnedSuspended) { warnedSuspended = true; console.warn('[sfx] audio context starts suspended; resuming on the first gesture'); }
      c.resume().catch(() => {});
    }
    preload();
  }

  let warnedSuspended = false;

  // the preferred layer: the synthesised SND module when it is loaded
  const TO_SND = {
    roll: 'rattle', throw: 'rattle', tick: 'step', coin: 'cashUp', buy: 'buy',
    rent: 'cashDown', build: 'build', door: 'jail', card: 'card', turn: 'ding',
    win: 'win', click: 'step'
  };

  function play(name, opts) {
    if (window.SND) {
      const m = TO_SND[name];
      if (m) { window.SND.setMuted(muted); window.SND.play(m); }
      return;
    }
    if (muted) return;
    const c = build();
    if (!c) return;
    // A desktop browser can still be suspended when the first cue is asked
    // for (the resume is asynchronous). Wait for it instead of dropping the
    // sound, which is why the first click on a desktop was silent.
    if (c.state !== 'running') {
      if (!warnedSuspended) { warnedSuspended = true; console.warn('[sfx] audio context is ' + c.state + ', resuming on this gesture'); }
      if (c.state === 'suspended') c.resume().then(() => play(name, opts)).catch(() => {});
      return;
    }
    const buf = buffers[name];
    if (!buf) { preload(); return; }
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      if (opts && opts.rate) src.playbackRate.value = opts.rate;
      const g = c.createGain();
      const level = (GAIN[name] === undefined ? 0.5 : GAIN[name]) * ((opts && opts.gain) || 1);
      g.gain.value = level;
      src.connect(g);
      g.connect(master);
      src.start(0);
    } catch (e) { /* ignore */ }
  }

  function setMuted(next) {
    muted = !!next;
    if (window.SND) window.SND.setMuted(muted);
    try { localStorage.setItem('landlord.muted', muted ? '1' : '0'); } catch (e) {}
    if (master && ctx) master.gain.value = muted ? 0 : 1;
    if (!muted) { unlock(); play('click'); }
    document.dispatchEvent(new CustomEvent('sfx-mute', { detail: muted }));
    return muted;
  }

  function toggle() { return setMuted(!muted); }

  // Any gesture anywhere on the page unlocks audio: pointerdown, click and a
  // key, on the document and on the window, because a desktop click does not
  // always deliver the same first event a phone tap does.
  ['pointerdown', 'mousedown', 'click', 'touchstart', 'keydown'].forEach(ev => {
    window.addEventListener(ev, unlock, { passive: true });
    document.addEventListener(ev, unlock, { passive: true });
  });

  return {
    play: play,
    unlock: unlock,
    toggle: toggle,
    setMuted: setMuted,
    isMuted: function () { return muted; },
    ready: function () { return !!(window.SND && window.SND.ctx && window.SND.ctx.state === 'running') || (!!ctx && ctx.state === 'running'); },
    loaded: function () { return Object.keys(buffers).length; }
  };
})();

// a top-level const is not a property of window, and the game checks window.SFX
window.SFX = SFX;
