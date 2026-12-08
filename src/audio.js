// Tiny WebAudio synth: every sound is generated, no asset files (same approach as Borrowed Gravity).
// Sound starts off: only the player's sound button turns it on (setOn), and it can turn it off again.
export class Sfx {
  constructor() { this.ctx = null; this.on = false; this.amb = 'space'; }

  setOn(on) {
    this.on = on;
    if (on) this.init();
    else if (this.ctx) this.ctx.suspend();
  }

  // the deep-space drone plays only in flight; on a planet's surface it's silent
  droneLevel(kind) { return kind === 'surface' ? 0 : 0.05; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(2.6);
    const vg = ctx.createGain(); vg.gain.value = 0.3;
    this.verb.connect(vg).connect(this.master);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // ambient drone: changes colour between star systems and the void
    this.drone = ctx.createGain(); this.drone.gain.value = this.droneLevel(this.amb);
    this.droneF = ctx.createBiquadFilter(); this.droneF.type = 'lowpass'; this.droneF.frequency.value = 420;
    this.droneOsc = [55, 82.4, 110.3].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'sine' : 'triangle';
      o.frequency.value = f; o.detune.value = (i - 1) * 6;
      o.connect(this.droneF); o.start();
      return o;
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
    const lg = ctx.createGain(); lg.gain.value = 160;
    lfo.connect(lg).connect(this.droneF.frequency); lfo.start();
    this.droneF.connect(this.drone).connect(this.master);
    this.drone.connect(this.verb);

    // engine roar: filtered noise
    const eng = ctx.createBufferSource(); eng.buffer = this.noiseBuf; eng.loop = true;
    this.engF = ctx.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 300;
    this.engG = ctx.createGain(); this.engG.gain.value = 0;
    eng.connect(this.engF).connect(this.engG).connect(this.master); eng.start();

    // borrow hum (Shift)
    this.hum = ctx.createOscillator(); this.hum.type = 'sawtooth'; this.hum.frequency.value = 70;
    this.humF = ctx.createBiquadFilter(); this.humF.type = 'lowpass'; this.humF.frequency.value = 280;
    this.humG = ctx.createGain(); this.humG.gain.value = 0;
    this.hum.connect(this.humF).connect(this.humG).connect(this.master); this.hum.start();

    // mining whine
    this.mine = ctx.createOscillator(); this.mine.type = 'square'; this.mine.frequency.value = 180;
    this.mineF = ctx.createBiquadFilter(); this.mineF.type = 'bandpass'; this.mineF.frequency.value = 900; this.mineF.Q.value = 4;
    this.mineG = ctx.createGain(); this.mineG.gain.value = 0;
    this.mine.connect(this.mineF).connect(this.mineG).connect(this.master); this.mine.start();
  }

  impulse(sec) {
    const ctx = this.ctx, n = ctx.sampleRate * sec;
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    }
    return b;
  }

  set(param, v, k = 0.05) { if (this.ctx) param.setTargetAtTime(v, this.ctx.currentTime, k); }

  // these run every frame: only schedule a change when the value actually changes
  same(key, v) { if (this['_' + key] === v) return true; this['_' + key] = v; return false; }

  engine(level, flame) {
    if (!this.ctx || this.same('eng', level + flame)) return;
    const f = flame === 'fusion' ? 900 : flame === 'lattice' ? 1600 : 380;
    this.set(this.engG.gain, level * 0.32);
    this.set(this.engF.frequency, f + level * 400);
  }
  borrow(on) { if (!this.ctx || this.same('hum', on)) return; this.set(this.humG.gain, on ? 0.07 : 0, 0.08); }
  mining(on) { if (!this.ctx || this.same('mine', on)) return; this.set(this.mineG.gain, on ? 0.04 : 0, 0.03); }
  // kind: 'space', 'void' or 'belt' in flight, 'surface' on a planet
  ambience(kind) {
    this.amb = kind;
    if (!this.ctx || this.same('amb', kind)) return;
    this.set(this.drone.gain, this.droneLevel(kind), kind === 'surface' ? 0.4 : 1.0);
    if (kind === 'surface') return;
    const base = kind === 'void' ? 41.2 : kind === 'belt' ? 46.2 : 55;
    [1, 1.498, 2.004].forEach((m, i) => this.set(this.droneOsc[i].frequency, base * m, 1.5));
    this.set(this.droneF.frequency, kind === 'void' ? 260 : 420, 1.5);
  }

  // ---- Earth: you hear home instead of the drone: a breeze in gusts, the sea
  // (a hush, plus waves that swell, break and wash out) louder the nearer the water is, and
  // birds singing by day, with gulls crying near the shore. Built the first time you walk on
  // Earth; earth(on, sea 0..1, day 0..1) runs every surface frame.
  makeEarth() {
    const ctx = this.ctx;
    this.earthG = ctx.createGain(); this.earthG.gain.value = 0;
    this.earthG.connect(this.master);
    // brown noise (deep, soft) for wind and surf, long enough not to loop audibly, with
    // its ends matched so the loop doesn't click
    const n = ctx.sampleRate * 6, b = this.brownBuf = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const drift = d[n - 1] - d[0];
    for (let i = 0; i < n; i++) d[i] -= drift * i / (n - 1);
    const lfo = (f, amt, target) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.value = amt; o.connect(g).connect(target); o.start();
    };
    // the breeze: band-passed noise, its pitch and level wandering on slow unrelated LFOs
    const w = ctx.createBufferSource(); w.buffer = b; w.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = 0.55;
    const wg = ctx.createGain(); wg.gain.value = 0.3;
    lfo(0.09, 180, wf.frequency); lfo(0.053, 0.16, wg.gain); lfo(0.21, 0.06, wg.gain);
    w.connect(wf).connect(wg).connect(this.earthG); w.start();
    // the sea's steady hush; every breaking wave comes on top (wave())
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
    const sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 650;
    this.surfG = ctx.createGain(); this.surfG.gain.value = 0;
    s.connect(sf).connect(this.surfG).connect(this.earthG); s.start(0, 3);
    this.nextWave = 0; this.nextBird = ctx.currentTime + 1.5;
  }

  earth(on, sea = 0, day = 1) {
    if (!this.ctx) return;
    if (!this.earthG) { if (!on) return; this.makeEarth(); }
    if (!this.same('earth', on)) this.set(this.earthG.gain, on ? 1 : 0, 1.0);
    if (!on) return;
    const t = this.ctx.currentTime, s = Math.round(sea * 20) / 20;
    if (!this.same('sea', s)) this.set(this.surfG.gain, s * 0.5, 0.6);
    if (s > 0.05 && t >= this.nextWave) { this.wave(0.12 + 0.7 * s); this.nextWave = t + 4.5 + Math.random() * 4; }
    if (t >= this.nextBird) {
      if (day > 0.3) this.birdsong(s > 0.3 && Math.random() < 0.35);
      this.nextBird = t + 1.2 + Math.random() * 4.5;
    }
  }

  // one wave: the roar swells and brightens as it breaks, foam fizzes, then it washes out
  wave(peak) {
    const ctx = this.ctx, t = ctx.currentTime, rise = 1.3 + Math.random(), wash = 3 + Math.random() * 2;
    const pan = ctx.createStereoPanner(); pan.pan.value = (Math.random() - 0.5) * 0.8;
    pan.connect(this.earthG);
    const s = ctx.createBufferSource(); s.buffer = this.brownBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.3;
    f.frequency.setValueAtTime(280, t); f.frequency.linearRampToValueAtTime(1500 + Math.random() * 700, t + rise);
    f.frequency.exponentialRampToValueAtTime(320, t + rise + wash);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + rise + wash);
    s.connect(f).connect(g).connect(pan); s.start(t, Math.random() * 5); s.stop(t + rise + wash + 0.1);
    const fz = ctx.createBufferSource(); fz.buffer = this.noiseBuf; fz.loop = true;
    const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 2600;
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(0.0001, t + rise - 0.25); fg.gain.exponentialRampToValueAtTime(peak * 0.12, t + rise + 0.1);
    fg.gain.exponentialRampToValueAtTime(0.0001, t + rise + wash * 0.8);
    fz.connect(hf).connect(fg).connect(pan); fz.start(t + rise - 0.25, Math.random()); fz.stop(t + rise + wash);
  }

  // one note at time t: a quick pitch slide with a fast attack
  chirp(t, f, dur, slide, vol, out, type = 'sine') {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.015, dur / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }

  // a little phrase from somewhere around you: a trill, a two-note call, a warble or a
  // whistle; near the sea sometimes a gull's "kee-ow" instead
  birdsong(gull) {
    const ctx = this.ctx, r = Math.random, t0 = ctx.currentTime + 0.05;
    const pan = ctx.createStereoPanner(); pan.pan.value = (r() - 0.5) * 1.6;
    const near = ctx.createGain(); near.gain.value = 0.45 + r() * 0.55;   // some are further off
    pan.connect(near).connect(this.earthG);
    const v = 0.035;
    if (gull) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.4;
      bp.connect(pan);
      const f = 1150 + r() * 300, n = 2 + (r() * 3 | 0);
      for (let i = 0; i < n; i++) {
        const t = t0 + i * (0.42 + r() * 0.12), o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.85, t); o.frequency.linearRampToValueAtTime(f * 1.12, t + 0.07); o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.34);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * 1.6, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
        o.connect(g).connect(bp); o.start(t); o.stop(t + 0.4);
      }
      return;
    }
    const kind = r();
    if (kind < 0.3) {                                   // trill
      const f = 3200 + r() * 1300, sl = 0.8 + r() * 0.4, n = 6 + (r() * 6 | 0);
      for (let i = 0; i < n; i++) this.chirp(t0 + i * 0.065, f * (1 + (r() - 0.5) * 0.04), 0.045, sl, v, pan);
    } else if (kind < 0.55) {                           // "tee-chur, tee-chur"
      const hi = 3500 + r() * 800, lo = hi * (0.68 + r() * 0.1), n = 2 + (r() * 3 | 0);
      for (let i = 0; i < n; i++) { this.chirp(t0 + i * 0.4, hi, 0.11, 1.05, v, pan); this.chirp(t0 + i * 0.4 + 0.16, lo, 0.13, 0.85, v, pan); }
    } else if (kind < 0.85) {                           // warble
      let t = t0;
      const n = 4 + (r() * 5 | 0);
      for (let i = 0; i < n; i++) { const d = 0.06 + r() * 0.08; this.chirp(t, 2200 + r() * 2600, d, 0.6 + r(), v, pan); t += d + 0.03 + r() * 0.05; }
    } else {                                            // a slow whistle
      const f = 1800 + r() * 800;
      this.chirp(t0, f, 0.26, 1.3, v, pan); this.chirp(t0 + 0.34, f * 1.2, 0.3, 0.72, v, pan);
      if (r() < 0.6) this.chirp(t0 + 0.75, f * 0.9, 0.22, 1.25, v, pan);
    }
  }

  tone(freq, dur = 0.2, type = 'sine', vol = 0.15, slide = 0, verb = true) {
    if (!this.ctx || !this.on) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    if (verb) g.connect(this.verb);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur = 0.4, freq = 800, vol = 0.3, q = 0.8) {
    if (!this.ctx || !this.on) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    f.frequency.exponentialRampToValueAtTime(60, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); g.connect(this.verb);
    s.start(t); s.stop(t + dur + 0.05);
  }

  ui() { this.tone(880, 0.08, 'triangle', 0.06, 0, false); }
  craft() { this.tone(660, 0.12, 'triangle', 0.1); setTimeout(() => this.tone(990, 0.18, 'triangle', 0.1), 70); }
  build() { this.noise(0.35, 500, 0.35); this.tone(220, 0.3, 'square', 0.06, 0.5); }
  upgrade() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, 'triangle', 0.1), i * 90)); }
  gain() { this.tone(1200 + Math.random() * 200, 0.06, 'sine', 0.05, 1.3, false); }
  alert() { this.tone(740, 0.12, 'square', 0.1); setTimeout(() => this.tone(740, 0.12, 'square', 0.1), 180); }
  impact(big) { this.noise(big ? 1.2 : 0.5, big ? 900 : 1600, big ? 0.7 : 0.4); }
  deflect() { this.tone(1800, 0.25, 'sine', 0.12, 0.4); this.noise(0.2, 4000, 0.15); }
  land() { this.noise(0.8, 300, 0.4); }
  launch() { this.noise(1.6, 700, 0.5, 0.5); this.tone(90, 1.2, 'sawtooth', 0.08, 2); }
  warp(up) { this.tone(up ? 300 : 600, 0.25, 'sine', 0.08, up ? 2 : 0.5); }
  win() { [392, 523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => this.tone(f, 1.4, 'triangle', 0.08), i * 160)); }
  die() { this.tone(220, 2.0, 'sawtooth', 0.12, 0.25); this.noise(1.5, 600, 0.5); }
}
