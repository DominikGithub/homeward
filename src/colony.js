// Bases you build on planets, plus robot probes and the depots they set up.
// Everything here keeps running in game time while you are away.
import { BASE, DEPOT } from './config.js';
import { BODY, bodyPos } from './universe.js';

const P = [0, 0];

export class Colony {
  constructor(data) {
    this.bases = data?.bases || {};      // bodyId → { buildings: [{type, u, dep}], storage: {} }
    this.depots = data?.depots || {};    // bodyId → { at, fuel, rations }
    this.probes = data?.probes || [];    // { id, x, z, target, t0 }
    this.seq = data?.seq || 1;
    this.events = [];
  }

  toJSON() { return { bases: this.bases, depots: this.depots, probes: this.probes, seq: this.seq }; }

  base(id) { return this.bases[id] || null; }
  found(id) { return this.bases[id] || (this.bases[id] = { buildings: [], storage: {} }); }
  has(id, type) { return !!this.bases[id]?.buildings.some(b => b.type === type); }

  launchProbe(x, z, target, t) {
    const p = { id: this.seq++, x, z, target, t0: t };
    this.probes.push(p);
    return p;
  }

  depotOnline(id, t) { const d = this.depots[id]; return d && t >= d.at + DEPOT.build; }

  update(dt, t) {
    for (const id in this.bases) {
      const b = this.bases[id];
      for (const bd of b.buildings) {
        if (bd.type !== 'extractor' || !bd.res) continue;
        const cur = b.storage[bd.res] || 0;
        if (cur < BASE.cap) b.storage[bd.res] = Math.min(BASE.cap, cur + BASE.extract * dt);
      }
    }
    for (const id in this.depots) {
      const d = this.depots[id];
      if (t < d.at + DEPOT.build) continue;
      const res = BODY[id].res || {};
      d.fuel = Math.min(DEPOT.fuelCap, d.fuel + (res.ice ? DEPOT.fuel : DEPOT.fuel * 0.3) * dt);
      d.rations = Math.min(DEPOT.rationCap, d.rations + (res.carbon ? DEPOT.rations : DEPOT.rations * 0.4) * dt);
      if (!d.announced) { d.announced = true; this.events.push({ kind: 'online', body: id }); }
    }
    const step = DEPOT.probeSpeed * dt;
    this.probes = this.probes.filter(p => {
      const b = BODY[p.target];
      bodyPos(b, t, P);
      const dx = P[0] - p.x, dz = P[1] - p.z, d = Math.hypot(dx, dz);
      if (d <= step + b.R) {
        if (!this.depots[p.target]) this.depots[p.target] = { at: t, fuel: 0, rations: 0 };
        else this.depots[p.target].fuel = Math.min(DEPOT.fuelCap, this.depots[p.target].fuel + 40);
        this.events.push({ kind: 'arrived', body: p.target });
        return false;
      }
      p.x += dx / d * step; p.z += dz / d * step;
      return true;
    });
  }

  probeEta(p, t) {
    const b = BODY[p.target];
    bodyPos(b, t, P);
    return Math.hypot(P[0] - p.x, P[1] - p.z) / DEPOT.probeSpeed;
  }
}
