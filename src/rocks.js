// Asteroids: orbiting belts inside star systems, static rock fields in the void, and
// loose rocks met at random while crossing the Long Dark. Rocks can be mined
// (match speed, hold E) and they hurt when you hit them fast: damage grows with v².
import { SYSTEMS, FIELDS } from './universe.js';
import { rng, hashStr, gauss } from './util.js';
import { VOID_ROCKS } from './config.js';

function pick(mix, r) {
  let tot = 0;
  for (const k in mix) tot += mix[k];
  let x = r() * tot;
  for (const k in mix) { x -= mix[k]; if (x <= 0) return k; }
  return Object.keys(mix)[0];
}

export const rockRadius = (rk) => 0.9 + rk.size * 1.1;
export const rockMass = (rk) => Math.pow(rk.size, 1.5);

const LOOSE_MIX = { iron: 4, ice: 4, silicon: 2, crystal: 0.7, uranium: 0.5 };

export class Rocks {
  constructor() {
    this.belt = [];
    this.field = [];
    this.loose = [];
    this.near = [];
    this.mined = new Set();
    this.r = rng(hashStr('loose') ^ (Date.now() & 0xffff));
    this.until = this.gap();
    for (const s of SYSTEMS) {
      if (!s.belt) continue;
      const r = rng(hashStr(s.id + 'belt'));
      for (let i = 0; i < s.belt.n; i++) {
        const rad = s.belt.r + gauss(r) * s.belt.w * 0.5;
        const size = 1 + Math.floor(Math.pow(r(), 2.2) * 4);
        this.belt.push({ id: `${s.id}:${i}`, sys: s, orbitR: rad, phase: r() * Math.PI * 2,
          omega: Math.sqrt(s.star.GM / Math.pow(rad, 3)), size, type: pick(s.belt.mix, r), amount: 5 + size * 5,
          x: 0, z: 0, vx: 0, vz: 0, spin: r() * 6, seed: (r() * 1e9) | 0 });
      }
    }
    for (const f of FIELDS) {
      const r = rng(hashStr(f.id));
      for (let i = 0; i < f.n; i++) {
        const size = 1 + Math.floor(Math.pow(r(), 1.8) * 4);
        this.field.push({ id: `${f.id}:${i}`, field: f, x: f.center[0] + gauss(r) * f.r * 0.6, z: f.center[1] + gauss(r) * f.r * 0.6,
          vx: 0, vz: 0, size, type: pick(f.mix, r), amount: 6 + size * 6, spin: r() * 6, seed: (r() * 1e9) | 0 });
      }
    }
  }

  gap() { return -Math.log(1 - this.r() * 0.999) * VOID_ROCKS.meanGap; }

  setMined(ids) { this.mined = new Set(ids || []); }

  // refresh positions of the rocks that matter near (sx, sz) at time t
  update(t, sx, sz) {
    const near = this.near;
    near.length = 0;
    for (const s of SYSTEMS) {
      if (!s.belt) continue;
      const d = Math.hypot(sx - s.cx, sz - s.cz);
      if (Math.abs(d - s.belt.r) > 3200) continue;
      for (const rk of this.belt) {
        if (rk.sys !== s || this.mined.has(rk.id)) continue;
        const a = rk.phase + rk.omega * t;
        rk.x = s.cx + rk.orbitR * Math.cos(a);
        rk.z = s.cz + rk.orbitR * Math.sin(a);
        rk.vx = -rk.orbitR * rk.omega * Math.sin(a);
        rk.vz = rk.orbitR * rk.omega * Math.cos(a);
        if (Math.abs(rk.x - sx) < 3500 && Math.abs(rk.z - sz) < 3500) near.push(rk);
      }
    }
    for (const f of FIELDS) {
      if (Math.hypot(sx - f.center[0], sz - f.center[1]) > 6000) continue;
      for (const rk of this.field) if (rk.field === f && !this.mined.has(rk.id)) near.push(rk);
    }
    this.loose = this.loose.filter(rk => !rk.gone && Math.hypot(rk.x - sx, rk.z - sz) < 14000);
    for (const rk of this.loose) near.push(rk);
    return near;
  }

  // positions inside a frame move linearly between exact updates
  step(h) {
    for (const rk of this.near) { rk.x += rk.vx * h; rk.z += rk.vz * h; }
  }

  // a chance meeting in the void: a small cluster drifting across your path ahead
  maybeEncounter(ship, dist, sensor) {
    this.until -= dist;
    if (this.until > 0) return false;
    this.until = this.gap();
    const v = Math.hypot(ship.vx, ship.vz);
    if (v < 20) return false;
    const ux = ship.vx / v, uz = ship.vz / v, px = -uz, pz = ux;
    const ahead = Math.max(sensor * 1.3, v * 6) + 300;
    const off = (this.r() - 0.5) * 130;
    const cx = ship.x + ux * ahead + px * off, cz = ship.z + uz * ahead + pz * off;
    const n = 3 + Math.floor(this.r() * 5);
    for (let i = 0; i < n; i++) {
      const size = 1 + Math.floor(Math.pow(this.r(), 1.6) * 4);
      this.loose.push({ id: 'loose', x: cx + (this.r() - 0.5) * 140 * ux + (this.r() - 0.5) * 110 * px,
        z: cz + (this.r() - 0.5) * 140 * uz + (this.r() - 0.5) * 110 * pz,
        vx: (this.r() - 0.5) * 6, vz: (this.r() - 0.5) * 6, size, type: pick(LOOSE_MIX, this.r),
        amount: 5 + size * 5, spin: this.r() * 6, seed: (this.r() * 1e9) | 0, loose: true });
    }
    return true;
  }

  remove(rk) {
    if (rk.loose) rk.gone = true; else this.mined.add(rk.id);
    const i = this.near.indexOf(rk);
    if (i >= 0) this.near.splice(i, 1);
  }
}
