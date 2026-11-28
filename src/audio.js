// Tiny WebAudio synth: every sound is generated, no asset files (same approach as Borrowed Gravity).
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; }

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
    this.drone = ctx.createGain(); this.drone.gain.value = 0.05;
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
  ambience(kind) {
    if (!this.ctx || this.same('amb', kind)) return;
    const base = kind === 'void' ? 41.2 : kind === 'belt' ? 46.2 : kind === 'surface' ? 65.4 : 55;
    [1, 1.498, 2.004].forEach((m, i) => this.set(this.droneOsc[i].frequency, base * m, 1.5));
    this.set(this.droneF.frequency, kind === 'void' ? 260 : 420, 1.5);
  }

  tone(freq, dur = 0.2, type = 'sine', vol = 0.15, slide = 0, verb = true) {
    if (!this.ctx || this.muted) return;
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
    if (!this.ctx) return;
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
