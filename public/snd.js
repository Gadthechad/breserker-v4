'use strict';

/* The sound layer from the build Hatem preferred, taken whole: every effect is
   synthesised with WebAudio, no files to fetch, and the bell ding is tuned to
   what the real game plays. window.SND is what the client cues. */

const SND = {
  ctx: null,
  muted: false,
  vol: 0.55,
  init() {
    try { this.muted = localStorage.getItem('breserker.muted') === '1'; } catch (e) {}
  },
  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC(); } catch (e) { return null; }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    return this.ctx;
  },
  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('breserker.muted', m ? '1' : '0'); } catch (e) {}
    if (!m) this.ensure();
  },
  // one decaying partial
  partial(freq, t0, dur, gain, type, slideTo) {
    const c = this.ctx;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },
  noise(t0, dur, gain, f0, f1, q) {
    const c = this.ctx;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1.2;
    f.frequency.setValueAtTime(f0, t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.02);
  },
  play(name, arg) {
    const c = this.ensure();
    if (!c || !this[name]) return;
    try { this[name](c.currentTime + 0.01, arg); } catch (e) {}
  },
  ding(t) { this.partial(4700, t, 0.9, 0.16); this.partial(6700, t, 0.7, 0.12); this.partial(1175, t, 0.5, 0.05); },
  rattle(t) {                       // dice shaken and thrown: a burst of knocks that thins out
    let at = 0;
    for (let i = 0; i < 11; i++) {
      this.noise(t + at, 0.045, 0.5 - i * 0.025, 1400 + Math.random() * 2200, 900, 2.2);
      at += 0.035 + i * 0.012 + Math.random() * 0.02;
    }
  },
  land(t) { this.noise(t, 0.16, 0.55, 700, 180, 1.4); this.partial(150, t, 0.12, 0.2, 'sine', 90); },
  step(t, k) { this.partial(560 + ((k || 0) % 6) * 22, t, 0.07, 0.11, 'triangle', 420); },
  cashUp(t) { this.partial(1319, t, 0.25, 0.13); this.partial(1760, t + 0.07, 0.4, 0.13); this.partial(2637, t + 0.07, 0.3, 0.05); },
  cashDown(t) { this.partial(880, t, 0.22, 0.12, 'triangle'); this.partial(587, t + 0.08, 0.32, 0.12, 'triangle'); },
  buy(t) { this.ding(t); this.cashDown(t + 0.1); },
  card(t) { this.noise(t, 0.28, 0.35, 500, 3200, 0.9); this.partial(988, t + 0.22, 0.4, 0.09); },
  jail(t) { this.partial(110, t, 0.45, 0.3, 'sine', 70); this.noise(t, 0.2, 0.5, 600, 250, 1.6); this.partial(330, t + 0.02, 0.35, 0.07, 'square', 300); },
  build(t) { this.noise(t, 0.05, 0.6, 1800, 900, 2); this.noise(t + 0.11, 0.05, 0.5, 1800, 900, 2); this.partial(740, t + 0.12, 0.2, 0.07); },
  bankrupt(t) { this.partial(392, t, 0.3, 0.14, 'triangle'); this.partial(311, t + 0.22, 0.3, 0.14, 'triangle'); this.partial(233, t + 0.44, 0.6, 0.16, 'triangle'); },
  win(t) { [523, 659, 784, 1047].forEach((f, i) => { this.partial(f, t + i * 0.13, 0.5, 0.13); this.partial(f * 2, t + i * 0.13, 0.35, 0.05); }); },
  error(t) { this.partial(180, t, 0.16, 0.12, 'square', 140); }
};
SND.init();

window.SND = SND;
