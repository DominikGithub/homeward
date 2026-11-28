// Ship OS: the flight computer. It looks at where you are, where you're going (the NEXT
// waypoint) and what's in the tank, and says the one thing to do next:
//   burn → coast → brake → land
// Courses are plotted by test-flying a fan of burns on a copy of the real physics (same
// moving planets, same gravity) and keeping the cheapest one whose path enters the
// target's dashed ring. The search runs a few milliseconds per frame, and since the ship
// keeps flying meanwhile, it plans from where the ship *will* be when it's done: every
// burn has a start time, like a maneuver node. A later start doubles as "wait for the
// launch window" when going right now would be expensive.
import { PHYS } from './config.js';
import { gravity, bodyPos, bodyVel } from './universe.js';
import { deltaV, fuelForDv, mass, cargoUsed } from './ship.js';
import { CLOUDS, HAZE } from './sim.js';
import { clamp, wrapAngle, fmtNum } from './util.js';

const kc = (k) => `<span class="kc">${k}</span>`;
const DIRS = 20;
const MAGS = [5, 10, 16, 24, 34, 46, 62, 82];
const GRID = 1 + DIRS * MAGS.length;
const WAITS = [6, 12, 20, 30, 42];                  // later launch windows worth checking (days)
const WDIRS = 10, WMAGS = [8, 16, 28, 44, 64];
const BUDGET = 3;            // ms of search per frame
const BAD = 400;             // cost penalty: the trip would leave too little fuel to land
const AIM = 0.75;            // aim for 3/4 of the ring radius, so the real path is safely inside
const FAR = 2500;            // beyond this, steer by direction only until you're in the target's system
const SAFE = 1.1;            // fuel safety margin: 10% on top of what a trip to fuel needs
// scoop autopilot: circle at 1.55 R, mid-way through the helium layer (CLOUDS..HAZE R);
// an orbit that stays between LAYER_LO and LAYER_HI is safe and scoops, so it's left alone
export const SKIM = 1.55;
const LAYER_LO = 1.42, LAYER_HI = 1.72;
const GS = {}, SK = {}, P = [0, 0], V = [0, 0], W = [0, 0];
const now = () => performance.now();

export const NAV_STEPS = [['burn', 'Burn'], ['coast', 'Coast'], ['brake', 'Brake'], ['land', 'Land']];

// Δv a powered landing costs on top of your relative speed (see Game.landCost)
export const landExtra = (b) => 0.6 * Math.sqrt(b.GM / b.R);
// Δv a launch from b costs (see Game.launch)
export const launchDv = (b) => Math.sqrt(b.GM / (b.R * 2)) * 1.35;

// The parking orbit a launch from b puts you in at time t: well inside the world's own
// pull (half its Hill radius) and retrograde, which the sun disturbs far less.
export function parkOrbit(b, t, out = {}) {
  const hill = b.parent ? b.orbitR * Math.cbrt(b.GM / (3 * b.parent.GM)) : Infinity;
  const r = b.R * clamp(0.5 * hill / b.R, 1.3, 2), vo = Math.sqrt(b.GM / r);
  bodyPos(b, t, P); bodyVel(b, t, V);
  let ang = 0;
  if (b.parent) { bodyPos(b.parent, t, W); ang = Math.atan2(P[1] - W[1], P[0] - W[0]); }
  out.x = P[0] + Math.cos(ang) * r; out.z = P[1] + Math.sin(ang) * r;
  out.vx = V[0] + Math.sin(ang) * vo; out.vz = V[1] - Math.cos(ang) * vo;
  out.heading = Math.atan2(-Math.cos(ang), Math.sin(ang)); out.t = t;
  return out;
}

// The ship's orbit around body b as it is now: distance r, radial speed vr, and the orbit's
// low and high points rp, ra (ra = Infinity when it isn't bound)
export function orbitLow(b, t, s, out = {}) {
  bodyPos(b, t, P); bodyVel(b, t, V);
  const dx = s.x - P[0], dz = s.z - P[1], r = Math.hypot(dx, dz) || 1, GM = b.GM;
  const rvx = s.vx - V[0], rvz = s.vz - V[1], v2 = rvx * rvx + rvz * rvz;
  const h = Math.abs(dx * rvz - dz * rvx), E = v2 / 2 - GM / r;
  const e = Math.sqrt(Math.max(0, 1 + 2 * E * h * h / (GM * GM)));
  out.r = r; out.vr = (rvx * dx + rvz * dz) / r;
  out.rp = h * h / GM / (1 + e);
  out.ra = E < 0 ? -GM / (2 * E) * (1 + e) : Infinity;
  return out;
}

// Steering to skim gas giant b's helium layer (the drag-free haze between its cloud tops
// at CLOUDS·R and HAZE·R). ap keeps the burn hysteresis (firing). It flies the scoop
// autopilot, and the Ship OS arrow when you skim by hand.
//  · falling in from high up: aim the orbit's low point into the layer with small sideways
//    burns (cheap: no need to kill the fall), coast down nose-first
//  · at the low point, or climbing away after a fast pass: brake into a circle at SKIM·R
//  · below the layer (dived into the clouds): rise, no faster than the engine can stop
//  · once the whole orbit lies inside the layer: nothing to do. With no drag up there the
//    orbit is stable, so it costs no fuel to stay
// Returns the burn (ex, ez), how far off it is (err; burn above ~2), where to face between
// burns (px, pz), r, dr (from SKIM·R), the orbit's low and high points rp, ra, and safe.
export function scoopSteer(b, t, s, acc, ap, out = {}) {
  orbitLow(b, t, s, out);
  const r = out.r, vr = out.vr, rp = out.rp, ra = out.ra, R = b.R, GM = b.GM;
  const dx = s.x - P[0], dz = s.z - P[1];
  const rvx = s.vx - V[0], rvz = s.vz - V[1], v = Math.hypot(rvx, rvz) || 1e-6;
  const nx = dx / r, nz = dz / r, spin = Math.sign(dx * rvz - dz * rvx) || 1;
  const tx = -nz * spin, tz = nx * spin;                // along the orbit, the way it goes round
  const rT = R * SKIM, dr = r - rT;
  out.dr = dr; out.px = tx; out.pz = tz;
  out.safe = rp >= R * LAYER_LO && ra <= R * LAYER_HI;
  if (out.safe) { out.ex = out.ez = out.err = 0; return out; }
  // falling in from above the layer, or captured on a wider orbit: shape the low point, coast
  if ((vr < 0 && r > R * LAYER_LO) || (r > R * 1.9 && ra < R * 2.6)) {
    const lo = R * (ap.firing ? 1.5 : 1.45), hi = R * (ap.firing ? 1.6 : 1.65);
    const k = rp < lo ? 1 : rp > hi ? -1 : 0;           // more angular momentum lifts the low point
    out.ex = tx * k; out.ez = tz * k; out.err = k ? 3 : 0;
    out.px = -rvx / v; out.pz = -rvz / v;               // nose back, ready for the capture burn
    return out;
  }
  // hold: circular speed, sinking or rising toward SKIM·R no faster than the engine can stop
  const gvt = Math.sqrt(GM / r);
  const gvr = dr > 0 ? -Math.min(Math.sqrt(0.5 * acc * dr), 10) : Math.min(-dr * 1.5, 10);
  out.ex = tx * gvt + nx * gvr - rvx; out.ez = tz * gvt + nz * gvr - rvz;
  out.err = Math.hypot(out.ex, out.ez);
  return out;
}

// Fly a burn (Δv dvx, dvz at acceleration acc, like holding W) and then coast, and
// report how it ends: inside the target's ring (hit), into something deadly or solid
// (crash), captured by another world (stuck), or at the horizon (miss = closest pass to
// the aim circle). `out` optionally records the path as x, z pairs from index n0.
// drift: just say where the ship is after H days (no early stop for a closed orbit).
export function coast(bodies, T, x, z, vx, vz, t, H, dvx = 0, dvz = 0, acc = 1, out = null, n0 = 0, drift = false) {
  const t1 = t + H, aim = T.ring * AIM;
  const mag = Math.hypot(dvx, dvz), bx = mag ? dvx / mag * acc : 0, bz = mag ? dvz / mag * acc : 0;
  const tb = t + mag / acc;
  let miss = Infinity, n = n0, steps = 0, lx = x, lz = z, check = t + 2, b0 = null, d0 = 0;
  if (out) { out[n++] = x; out[n++] = z; }
  const res = { hit: false, crash: null, stuck: false, rel: 0, t: 0, miss: 0, n: 0, x: 0, z: 0, vx: 0, vz: 0 };
  while (t < t1 && steps++ < 1200) {
    gravity(x, z, t, bodies, null, GS);
    const b = GS.near;
    if (steps === 1) { b0 = b; d0 = GS.nearD; }
    // keep clear of other worlds (a late or sloppy burn shouldn't become a crash); the
    // world you're leaving only counts once you get much closer than you already are
    let lim = !b ? 0 : b.kind === 'star' ? b.R : b.kind === 'giant' ? b.R * 0.35 : Math.max(2, b.R * 0.5);
    if (b === b0) lim = Math.min(lim, Math.max(0.5, d0 * 0.5));
    if (b && b !== T && GS.nearD < lim) { res.crash = b; break; }
    bodyPos(T, t, P);
    const d = Math.hypot(x - P[0], z - P[1]);
    if (d < aim) {
      bodyVel(T, t, V);
      res.hit = true; res.rel = Math.hypot(vx - V[0], vz - V[1]);
      break;
    }
    if (d - aim < miss) miss = d - aim;
    // step by speed relative to the nearest body (a low orbit is slow relative to its planet)
    if (b) bodyVel(b, t, V); else V[0] = V[1] = 0;
    const rvx = vx - V[0], rvz = vz - V[1], v = Math.hypot(rvx, rvz) + 1;
    // once the burn is over, a closed orbit around another world never gets anywhere
    if (!drift && t > tb && t > check && b && b !== T && b.kind !== 'star') {
      check = t + 2;
      const r = GS.nearD + b.R;
      if (r < b.ring && 0.5 * (rvx * rvx + rvz * rvz) < b.GM / r) { res.stuck = true; break; }
    }
    let h = clamp(0.08 * Math.max(GS.nearD, 1) / v, 0.01, 2), ax = GS.ax, az = GS.az;
    if (t < tb) { h = Math.min(h, 0.25, tb - t + 1e-6); ax += bx; az += bz; }
    vx += ax * h; vz += az * h;
    x += vx * h; z += vz * h; t += h;
    if (out && n < out.length - 4 && Math.abs(x - lx) + Math.abs(z - lz) > 1.5) { out[n++] = x; out[n++] = z; lx = x; lz = z; }
  }
  if (out) { out[n++] = x; out[n++] = z; }
  res.t = t; res.miss = Math.max(0, miss); res.n = n / 2;
  res.x = x; res.z = z; res.vx = vx; res.vz = vz;
  return res;
}

export class Nav {
  // budget: ms of search per frame · recheck: real seconds between re-checks of a coast ·
  // draw: record the course for the flight view (only the Ship OS's own one)
  constructor(budget = BUDGET, recheck = 1.5, draw = true) {
    this.budget = budget; this.recheck = recheck; this.draw = draw;
    this.skimAp = { firing: false };   // burn hysteresis for the hand-flown skim arrow
    this.plan = null;          // the last finished course
    this.job = null;           // a search in progress
    this.pts = new Float64Array(2000);
    this.n = 0;
    this.view = null;
    this.lead = 1;             // how many game days a search takes (measured)
  }

  reset() { this.plan = null; this.job = null; this.n = 0; }

  // ------------------------------------------------------------ course search
  // fixed: plan from that state (a "what if I were there"), with that much Δv
  start(g, T, lead = this.lead, fixed = null, avail = null) {
    const s = g.ship, bodies = g.bodies.slice();
    // plan from where the ship will be once the search is done
    let from = fixed || { x: s.x, z: s.z, vx: s.vx, vz: s.vz, t: g.t };
    const s0 = from;
    const d = Math.hypot(bodyPos(T, s0.t, P)[0] - s0.x, P[1] - s0.z);
    if (!fixed && lead > 0) {
      const r = coast(bodies, T, s.x, s.z, s.vx, s.vz, g.t, lead, 0, 0, 1, null, 0, true);
      if (!r.crash && !r.hit) from = { x: r.x, z: r.z, vx: r.vx, vz: r.vz, t: r.t };
    }
    this.job = {
      T, t0: s0.t, real0: g.t, fixed: !!fixed, s0, from, bodies, H: clamp(d / 8 + 20, 25, 110),
      avail: avail ?? deltaV(s, g.st), extra: landExtra(T), acc: g.st.thrust / mass(s, g.st),
      bx: g.thrustDv[0], bz: g.thrustDv[1], phase: 0, i: 0, refine: 0, best: null, zero: null, wait: null, w: 0, ws: null,
    };
  }

  // test-fly one burn starting from state f and score it (lower is better)
  try(j, f, dvx, dvz) {
    const mag = Math.hypot(dvx, dvz);
    const r = coast(j.bodies, j.T, f.x, f.z, f.vx, f.vz, f.t, j.H + mag / j.acc, dvx, dvz, j.acc);
    const need = mag + (r.hit ? r.rel + j.extra : 0);   // Δv to get there, brake and land
    const cost = r.hit
      ? need + 0.3 * (r.t - j.t0) + (need > j.avail * 0.88 ? BAD + need : 0)
      : 1e4 + r.miss + mag * 0.2 + (r.crash ? 1e4 : 0) + (mag > j.avail ? 1e4 : 0);
    return { dvx, dvz, mag, hit: r.hit, rel: r.rel, tArrive: r.t, tStart: f.t, miss: r.miss, need, cost };
  }

  work(g) {
    const j = this.job, end = now() + this.budget;
    const keep = (c) => { if (!j.best || c.cost < j.best.cost) j.best = c; };
    while (now() < end) {
      if (j.phase === 0) {                                   // a fan of burns
        if (j.i >= GRID) { j.phase = 1; continue; }
        const k = j.i++;
        if (k === 0) { j.zero = this.try(j, j.from, 0, 0); keep(j.zero); continue; }
        const a = ((k - 1) % DIRS) / DIRS * Math.PI * 2, m = MAGS[Math.floor((k - 1) / DIRS)];
        keep(this.try(j, j.from, Math.cos(a) * m, Math.sin(a) * m));
      } else if (j.phase === 1) {                            // polish the winner
        if (j.refine >= 5 || !j.best.mag) {
          const b = j.best;
          j.phase = !b.hit || b.cost >= BAD || b.need > j.avail * 0.6 ? 2 : 3;
          j.i = 0;
          continue;
        }
        const b = j.best, a0 = Math.atan2(b.dvz, b.dvx), da = (Math.PI / DIRS) / (1 << j.refine);
        for (const [a, m] of [[a0 - da, b.mag], [a0 + da, b.mag], [a0, b.mag * 0.88], [a0, b.mag * 1.12]]) keep(this.try(j, j.from, Math.cos(a) * m, Math.sin(a) * m));
        j.refine++;
      } else if (j.phase === 2) {                            // expensive now: is a later window cheaper?
        if (j.w >= WAITS.length) { j.phase = 3; continue; }
        if (!j.ws) {
          const f = j.from, r = coast(j.bodies, j.T, f.x, f.z, f.vx, f.vz, f.t, WAITS[j.w], 0, 0, 1, null, 0, true);
          if (r.crash || r.hit) { j.w = WAITS.length; continue; }
          j.ws = { x: r.x, z: r.z, vx: r.vx, vz: r.vz, t: r.t };
          j.i = 0;
        }
        if (j.i >= WDIRS * WMAGS.length) { j.w++; j.ws = null; continue; }
        const k = j.i++, a = (k % WDIRS) / WDIRS * Math.PI * 2, m = WMAGS[Math.floor(k / WDIRS)];
        const c = this.try(j, j.ws, Math.cos(a) * m, Math.sin(a) * m);
        if (c.hit && (!j.wait || c.cost < j.wait.cost)) j.wait = c;
      } else { this.finish(g); return; }
    }
  }

  finish(g) {
    const j = this.job;
    this.job = null;
    if (!j.fixed) this.lead = clamp((g.t - j.real0) * 1.25 + 0.25, 0.4, 10);
    // you fired the engine while it was thinking: think again from the new path. (The
    // lifeline's searches keep their answer: a rough cost is all they need, they refresh
    // every few seconds, and the scoop autopilot fires almost all the time.)
    if (this.draw && Math.hypot(g.thrustDv[0] - j.bx, g.thrustDv[1] - j.bz) > 1.5) { this.plan = null; return; }
    let c = j.best;
    // if the path you're on already gets there, don't ask for fiddly trims
    const z = j.zero;
    if (z.hit && z.need <= j.avail && z.cost <= c.cost * 1.25 + 10) c = z;
    const wait = !!(j.wait && j.wait.cost + 15 < c.cost);
    if (wait) c = j.wait;
    // took longer than expected and the moment has passed: again, with more lead
    if (this.draw && c.mag && g.t > c.tStart + 0.3) { this.plan = null; return; }
    const f = wait || !this.draw ? null : j.from;
    if (f) {
      // drawn from where the ship was when the search began: the coast up to the burn, then the burn's course
      const a = j.s0, lead = f.t - a.t;
      const r0 = lead > 0 ? coast(j.bodies, j.T, a.x, a.z, a.vx, a.vz, a.t, lead, 0, 0, 1, this.pts, 0, true) : null;
      const r = coast(j.bodies, j.T, f.x, f.z, f.vx, f.vz, f.t, j.H + c.mag / j.acc, c.dvx, c.dvz, j.acc, this.pts, r0 ? r0.n * 2 - 2 : 0);
      this.n = r.n;
    } else this.n = 0;
    this.plan = {
      ...c, T: j.T, bx: j.bx, bz: j.bz, at: g.real, avail: j.avail, heading: Math.atan2(c.dvz, c.dvx),
      window: wait, nowNeed: wait && j.best.hit ? j.best.need : null, active: g.real,
    };
  }

  // Δv still to burn along the planned direction (thrust only: gravity doesn't count)
  burnLeft(g) {
    const p = this.plan;
    if (!p || !p.mag) return 0;
    const lx = p.dvx - (g.thrustDv[0] - p.bx), lz = p.dvz - (g.thrustDv[1] - p.bz);
    return (lx * p.dvx + lz * p.dvz) / p.mag;
  }

  // the burn to make: where to point, how much is left, and whether it's time to fire
  burn() {
    const v = this.view;
    return v && v.arrow != null && v.left > 0.8 ? { heading: v.arrow, left: v.left, fire: v.fire } : null;
  }

  // ------------------------------------------------------------ per frame
  // T: the world to plot a course to · words: also write the Ship OS panel
  update(g, T = g.waypointBody, words = true) {
    if (!T) { this.reset(); if (words) this.view = this.describe(g, null, 0); return; }
    if (this.plan && this.plan.T !== T) this.reset();
    if (this.job && this.job.T !== T) this.job = null;
    const s = g.ship;
    bodyPos(T, g.t, P);
    const dist = Math.hypot(P[0] - s.x, P[1] - s.z);
    const far = T.kind === 'star' || !g.bodies.includes(T) || dist > FAR;
    if (far) { this.reset(); if (words) this.view = this.describeFar(g, T, dist); return; }
    if (this.job) this.work(g);
    else if (this.stale(g)) {
      const p = this.plan;
      // refine a launch window from where the ship will be when it opens
      const lead = p && p.window ? Math.max(this.lead, p.tStart - g.t) : this.lead;
      this.start(g, T, lead);
      this.work(g);
    }
    if (words) this.view = this.describe(g, T, dist);
  }

  stale(g) {
    const p = this.plan;
    if (!p) return true;
    if (g.burning) { p.active = g.real; return false; }
    const toStart = p.tStart - g.t;
    if (p.window) return toStart < 3;                             // time to work out the exact burn
    if (!p.mag) return g.real - p.at > this.recheck;              // coasting: re-check now and then
    if (this.burnLeft(g) < 0.8) return true;                      // burn done: check where it leads
    if (toStart > 0) return Math.hypot(g.thrustDv[0] - p.bx, g.thrustDv[1] - p.bz) > 1.5;
    return g.real - p.active > 1.5 && -toStart > 1;               // overdue and nobody's burning
  }

  // ------------------------------------------------------------ words
  // the course advice, then the fuel check on top (which may overrule it)
  describe(g, T, dist) {
    const v = this.describeCourse(g, T, dist);
    return g.autopilot ? v : this.fuelOverlay(g, g.landCand && (!T || g.landCand.body === T) ? g.landCand.body : T, v);
  }

  describeCourse(g, T, dist) {
    const s = g.ship, lc = g.landCand, ap = g.autopilot;
    const v = { step: null, title: T ? `${T.name} · ${fmtNum(dist)} away` : 'No target', text: '', detail: '', arrow: null, left: 0, fire: false, path: false, due: false, skim: false };
    if (ap && ap.mode === 'scoop') {
      const b = ap.body, o = g.lifeline.opts[0], he = Math.floor(s.cargo.helium3 || 0);
      const hold = `<b>${he}</b> helium-3 aboard · hold ${Math.floor(cargoUsed(s))} / ${g.st.cargoCap}`;
      v.step = 'land'; v.skim = true;
      v.title = `${b.name} · scoop autopilot`;
      v.text = ap.where === 'in' ? `<b>${ap.safe ? 'Circling' : 'Settling'}</b> in ${b.name}'s helium layer, scooping: ${hold}.`
        : ap.where === 'up' ? `<b>Climbing</b> out of the clouds into the helium layer: ${hold}.`
        : `<b>Heading down</b> to ${b.name}'s helium layer, the hazy band just above the clouds: ${hold}.`;
      if (ap.low) v.text += ` <span class="bad">Fuel is at the reserve: it only burns to keep you out of the clouds.</span>`;
      v.detail = `Fuel ${Math.floor(s.fuel)}: it keeps ~${Math.ceil(ap.reserve)}, what getting back to fuel${o ? ` at ${o.body.name}` : ''} needs plus 10%. It stops in the layer once the hold is full: the orbit there is stable and costs no fuel. ${kc('L')} or any flight key takes over.`;
      return v;
    }
    if (ap) {
      v.step = 'brake';
      const goal = ap.mode === 'land' ? 'then it lands' : 'then it lets go';
      v.text = `<b>Autopilot</b> is braking against ${ap.body.name}: <b>${Math.round(ap.rel || 0)}</b> → under ${PHYS.landMaxRel}, ${goal}.`;
      v.detail = `Press ${kc(ap.mode === 'land' ? 'L' : 'R')} or any flight key to take the controls back.`;
      return v;
    }
    // in a landable ring (the target's, or any if you have no target)
    if (lc && (!T || lc.body === T)) return this.describeRing(g, lc, v);
    // at a gas giant: your target, or the one whose ring you're in if you have none
    const G = T || (g.ringBody && g.ringBody.kind === 'giant' ? g.ringBody : null);
    if (G && G.kind === 'giant' && (g.ringBody === G || (g.st.scoop && dist < G.ring * 2))) {
      if (!T) v.title = `${G.name} · gas giant`;
      return this.describeSkim(g, G, v);
    }
    if (!T) {
      v.text = `No course set. Press ${kc('M')}, click a world and choose <b>Set waypoint</b>.`;
      v.detail = 'This panel then guides you there step by step.';
      return v;
    }
    const p = this.plan;
    if (!p || p.T !== T) { v.step = 'burn'; v.text = `Plotting a course to ${T.name}…`; return v; }
    const toStart = p.tStart - g.t, eta = Math.max(1, Math.round(p.tArrive - g.t));
    if (p.window) {
      v.step = 'coast';
      v.text = `Wait for the launch window: in ~<b>${Math.max(1, Math.round(toStart))}</b> days a <b>${Math.round(p.mag)}</b> Δv burn reaches ${T.name}. Coast, or warp ${kc('.')}.`;
      v.detail = p.nowNeed ? `Going right now would cost about ${Math.round(p.nowNeed)} Δv with the landing; you have ${Math.round(p.avail)}. This panel says when to burn.` : 'Right now no burn you can afford gets there. This panel says when to burn.';
      return v;
    }
    if (!p.hit) {
      v.step = 'burn';
      v.text = `No course to ${T.name} fits your fuel right now. Best pass: <b>${fmtNum(p.miss)}</b> from its ring.`;
      v.detail = `Make fuel (${kc('C')}), or get closer first: planets line up differently as time passes.`;
      if (p.mag && this.burnLeft(g) > 0.8) this.burnView(g, p, v, toStart);
      return v;
    }
    const arrive = T.kind === 'giant'
      ? `arriving at about <b>${Math.round(p.rel)}</b>${g.st.scoop ? `: then ${kc('L')} skims it for helium-3` : ''}`
      : p.rel <= PHYS.landMaxRel
        ? `arriving at about <b>${Math.round(p.rel)}</b>, slow enough to land straight away`
        : `arriving at about <b>${Math.round(p.rel)}</b>: ${kc('L')} brakes first, then lands`;
    const short = p.need > p.avail * 0.95 ? ` <span class="bad">Tight on fuel: the trip needs about ${Math.ceil(fuelForDv(s, g.st, p.need))}, you have ${Math.floor(s.fuel)}.</span>` : '';
    if (p.mag && this.burnLeft(g) > 0.8) {
      v.step = 'burn';
      this.burnView(g, p, v, toStart);
      v.detail = `Or hold ${kc('F')} and the ship flies the burn. After it: ${T.name}'s ring in ~${eta} days, ${arrive}.${short}`;
      return v;
    }
    v.step = 'coast';
    if (g.burning > 0 && p.mag) v.text = `Burn done: release ${kc(g.flyingBurn ? 'F' : 'W')}.`;
    else v.text = `On course. You reach ${T.name}'s ring in ~<b>${eta}</b> days. Coast, or press ${kc('.')} to warp.`;
    v.detail = `The cyan path crosses its dashed ring, ${arrive}.${short}`;
    return v;
  }

  burnView(g, p, v, toStart) {
    const s = g.ship, left = this.burnLeft(g);
    v.arrow = p.heading; v.left = left; v.path = true;
    v.fire = toStart <= 0.15;
    v.due = toStart < 1.2;
    const err = wrapAngle(p.heading - s.heading), deg = Math.round(Math.abs(err) * 180 / Math.PI);
    const when = v.fire ? `then hold ${kc('W')}` : `burn in <b>${toStart.toFixed(1)}</b> days`;
    if (deg > 6) v.text = `Turn <b>${err > 0 ? 'right' : 'left'}</b> ${kc(err > 0 ? 'D' : 'A')} ${deg}° to the <b class="grn">green arrow</b>, ${when}.`;
    else if (!v.fire) v.text = `Aligned. Burn in <b>${toStart.toFixed(1)}</b> days: then hold ${kc('W')}.`;
    else v.text = `Hold ${kc('W')}: <b>${Math.ceil(left)}</b> Δv to go.`;
  }

  // flying a gas giant by hand: the same steering the scoop autopilot uses, as an arrow
  describeSkim(g, G, v) {
    const s = g.ship, st = g.st;
    if (!st.scoop) {
      v.step = 'coast';
      v.text = `${G.name} has no surface, and without a gas scoop its clouds burn.`;
      v.detail = `Install a gas scoop (${kc('U')}, while landed) to skim its helium layer for helium-3. ${kc('Shift')} borrows its gravity for a slingshot.`;
      return v;
    }
    v.step = 'land'; v.skim = true;
    const c = scoopSteer(G, g.t, s, st.thrust / mass(s, st), this.skimAp, SK), R = G.R, lp = c.rp / R;
    const hold = `hold ${Math.floor(cargoUsed(s))} / ${st.cargoCap}`;
    if (c.safe) {
      this.skimAp.firing = false;
      v.text = `Your orbit circles inside ${G.name}'s <b>helium layer</b>: the scoop is filling the hold (${hold}). No burn needed: with no drag up there, the orbit is stable.`;
      v.detail = `When you're done, set your next waypoint (${kc('M')}) and this panel plots the way out.`;
      return v;
    }
    const where = lp < 1 ? '<span class="bad">a crash course</span>'
      : lp < CLOUDS ? '<span class="bad">in the clouds, which drag you down</span>'
      : lp <= HAZE ? '<span class="ok">in the helium layer</span>' : 'above the helium layer';
    const low = `Your orbit's low point: <b>${lp.toFixed(2)} R</b>, ${where}.`;
    const fire = this.skimAp.firing = c.err > (this.skimAp.firing ? 0.6 : 2);
    if (fire) {
      const goal = c.r < R * CLOUDS ? 'climb out of the clouds'
        : c.vr < 0 && c.r > R * 1.42 ? (c.rp < R * 1.5 ? 'raise the low point into the layer' : 'lower the low point into the layer')
        : 'brake into a circle inside the layer';
      v.arrow = Math.atan2(c.ez, c.ex); v.left = c.err; v.fire = true;
      const aligned = Math.abs(wrapAngle(v.arrow - s.heading)) < 0.12;
      v.text = `${aligned ? `Hold ${kc('W')}` : `Turn to the green arrow, then hold ${kc('W')}`} to ${goal}. ${low}`;
    } else v.text = `Coast. ${low} The arrow comes back when it's time to burn.`;
    v.detail = `The helium layer is the hazy band from ${CLOUDS} R to ${HAZE} R: circle inside it and the scoop fills the hold (${hold}). The clouds below give more gas but drag you down. ${kc('F')} flies the arrow's burn, or press ${kc('L')} and the autopilot does it all.`;
    return v;
  }

  describeRing(g, lc, v) {
    const b = lc.body, s = g.ship, cost = Math.ceil(g.landCost(lc));
    v.title = `${b.name} · inside its ring`;
    if (lc.rel <= PHYS.landMaxRel) {
      v.step = 'land';
      v.text = s.fuel >= cost
        ? `Slow enough. Press ${kc('L')} or ${kc('Space')} to land on ${b.name} · ${cost} fuel.`
        : `<span class="bad">A powered landing needs ${cost} fuel; you have ${Math.floor(s.fuel)}.</span>`;
      v.detail = s.fuel >= cost ? `Relative speed ${Math.round(lc.rel)} (limit ${PHYS.landMaxRel}).` : `Drift down instead: touching the ground slower than ${PHYS.softLand} costs nothing.`;
      return v;
    }
    v.step = 'brake';
    v.text = s.fuel >= cost
      ? `Too fast to land: <b>${Math.round(lc.rel)}</b> (limit ${PHYS.landMaxRel}). Press ${kc('L')} or ${kc('Space')}: the autopilot brakes, then lands · ~${cost} fuel.`
      : `<span class="bad">Braking and landing needs ~${cost} fuel; you have ${Math.floor(s.fuel)}.</span>`;
    v.detail = s.fuel >= cost ? `${kc('R')} only brakes, so you can look around first.` : `Brake with ${kc('R')} as far as the tank allows, then drift down slower than ${PHYS.softLand}.`;
    return v;
  }

  // ------------------------------------------------------------ fuel safety
  // What the lifeline (see below) says about going to world T:
  //   stranded · no world with fuel is in reach any more
  //   last     · your fuel only just reaches one (+10%): last chance to refuel
  //   risky    · T has no fuel and from T you couldn't get to any: a one-way trip
  //   low      · getting there (under 1.6× the cheapest trip to fuel)
  fuelRisk(g, T) {
    const lf = g.lifeline, s = g.ship;
    if (!lf.ready || !lf.navs.length || (T && (T.target || g.fuelAt(T)))) return null;
    const o = lf.opts[0];
    if (!o) return { level: 'stranded' };
    if (s.fuel <= o.fuel * SAFE + 1) return { level: 'last', o };
    const a = lf.afterRes;
    if (T && a && a.T === T && !a.ok) return { level: 'risky', o, a };
    if (s.fuel <= o.fuel * 1.6) return { level: 'low', o };
    return null;
  }

  fuelOverlay(g, T, v) {
    const r = this.fuelRisk(g, T);
    if (!r) return v;
    const s = g.ship, lf = g.lifeline, n = kc('N'), ice = s.cargo.ice || 0;
    const icePart = ice >= 2 && s.fuel < g.st.tankCap - 5 ? ` First ${kc('C')}: the ${Math.floor(ice)} ice in your hold makes fuel.` : '';
    const names = lf.opts.slice(0, 2).map(o => `<b>${o.body.name}</b> (~${Math.ceil(o.fuel)} fuel)`).join(' or ');
    if (r.level === 'stranded') {
      v.text = `<span class="bad">No fuel within reach:</span> ${Math.floor(s.fuel)} fuel gets you to no world with ice.${icePart}`;
      v.detail = `Grapple an ice rock (${kc('E')} once you've matched its speed) and craft fuel from it (${kc('C')}), or wait: the planets line up differently as time passes.`;
      v.arrow = null; v.left = 0; v.path = false;
    } else if (r.level === 'last') {
      v.step = 'burn';
      v.text = `<span class="bad">Last chance to refuel:</span> your ${Math.floor(s.fuel)} fuel only just gets you to ${names}. ${n} sets course for ${r.o.body.name}.${icePart}`;
      v.detail = T ? `${T.kind === 'giant' ? 'A gas giant has nothing to make fuel from' : `${T.name} has no ice to make fuel`}: going there first would strand you.` : 'Every burn now eats into the fuel you need to get there.';
      v.arrow = null; v.left = 0; v.path = false;
    } else if (r.level === 'risky') {
      const a = r.a, none = T.kind === 'giant' ? 'a gas giant has nothing to make fuel from' : `${T.name} has no ice to make fuel`;
      v.detail = `To go anyway: ${v.text}`;
      v.text = a.left < 1
        ? `<span class="bad">Not enough fuel:</span> getting to ${T.name} takes all you have, and ${none}.`
        : `<span class="bad">One-way trip:</span> after ${T.name} you'd have ~${Math.floor(a.left)} fuel, ${!a.body ? 'and no world with fuel is in reach from there' : isFinite(a.fuel) ? `but getting from there to ${a.body.name} needs ~${Math.ceil(a.fuel)}` : `too little to get from there to ${a.body.name}`}.`;
      v.text += ` Refuel first: ${n} sets course for ${names}.${icePart}`;
    } else {
      v.detail = `${v.detail ? v.detail + ' ' : ''}<span class="amb">Fuel is getting low:</span> the nearest refuel is ${names}; ${n} sets course.${icePart}`;
    }
    return v;
  }

  // the target is in another system: steer by direction until the real search can see it
  describeFar(g, T, dist) {
    const s = g.ship, st = g.st;
    const v = { step: 'burn', title: `${T.kind === 'star' ? `${T.name} system` : T.name} · ${fmtNum(dist)} away`, text: '', detail: '', arrow: null, left: 0, fire: true, path: false, due: false };
    if (T.kind === 'star' && g.env.sys === T.sys) {
      v.step = null;
      v.text = `You're in the ${T.name} system. Pick a world to land on: ${kc('M')}, click it, <b>Set waypoint</b>.`;
      return v;
    }
    bodyPos(T, g.t, W);
    const avail = deltaV(s, st);
    const cruise = clamp(dist / 40, 40, Math.max(40, avail * 0.45));
    const ux = (W[0] - s.x) / dist, uz = (W[1] - s.z) / dist;
    const dvx = ux * cruise - s.vx, dvz = uz * cruise - s.vz, left = Math.hypot(dvx, dvz);
    if (left > Math.max(4, cruise * 0.12)) {
      const head = Math.atan2(dvz, dvx), err = wrapAngle(head - s.heading), deg = Math.round(Math.abs(err) * 180 / Math.PI);
      v.arrow = head; v.left = left;
      v.text = deg > 6
        ? `Turn <b>${err > 0 ? 'right' : 'left'}</b> ${kc(err > 0 ? 'D' : 'A')} ${deg}° to the <b class="grn">green arrow</b>, then hold ${kc('W')}.`
        : `Aligned. Hold ${kc('W')}: <b>${Math.ceil(left)}</b> Δv to cruise speed.`;
      v.detail = `${T.name} is far away. Build up about ${Math.round(cruise)} speed toward it (or hold ${kc('F')}), then coast. The OS plots the exact approach once you're close.`;
    } else {
      v.step = 'coast';
      v.text = `Cruising toward ${T.name}. Coast and use time warp ${kc('.')}.`;
      v.detail = `The OS plots the exact approach within ${fmtNum(FAR)} of it. The map's voyage planner (${kc('M')}) shows the fuel for the whole trip.`;
    }
    return v;
  }
}

// Lifeline: where you could still refuel. It plots real courses (the same search as the
// Ship OS, a little slower) to the nearest few worlds in this system with fuel to be had,
// and from your target onward when the target has none, so the Ship OS can say when a
// burn would strand you and when it's your last chance to get back to fuel.
const LIFE_N = 3;
export class Lifeline {
  constructor() { this.after = new Nav(1.5, 4, false); this.reset(); }

  reset() {
    this.navs = []; this.k = 0; this.at = -1e9;
    this.opts = [];            // reachable fuel worlds, cheapest first: { body, need, fuel, eta }
    this.ready = false;        // every candidate has been searched at least once
    this.after.reset(); this.afterKey = ''; this.after.res = null;
    this.afterAvail = 0;
  }

  update(g) {
    const s = g.ship, st = g.st;
    if (g.real - this.at > 1) {
      this.at = g.real;
      const c = [];
      for (const b of g.bodies) {
        if (!b.landable || !g.fuelAt(b)) continue;
        bodyPos(b, g.t, P);
        const d = Math.hypot(P[0] - s.x, P[1] - s.z);
        if (d < FAR) c.push([d, b]);
      }
      c.sort((a, b) => a[0] - b[0]);
      this.navs = c.slice(0, LIFE_N).map(([, b]) => this.navs.find(n => n.T === b) || Object.assign(new Nav(1.5, 4, false), { T: b }));
    }
    if (this.navs.length) { const n = this.navs[this.k++ % this.navs.length]; n.update(g, n.T, false); }
    const avail = deltaV(s, st);
    let done = 0;
    this.opts.length = 0;
    for (const n of this.navs) {
      const p = n.plan;
      if (!p || p.T !== n.T) continue;
      done++;
      if (p.hit && p.need <= avail) this.opts.push({ body: n.T, need: p.need, fuel: fuelForDv(s, st, p.need), eta: p.tArrive - g.t });
    }
    this.ready = done === this.navs.length;
    this.opts.sort((a, b) => a.fuel - b.fuel);
    this.onward(g);
  }

  // the main course goes to a world without fuel: could you get to fuel from there?
  // Plans from its parking orbit at the arrival time, with the Δv you'd have left
  // after getting there and (for a planet) launching again. Δv adds up whatever the masses.
  onward(g) {
    const p = g.nav.plan, T = p?.T, A = this.after;
    if (!p || !p.hit || !T || T.target || g.fuelAt(T)) { this.afterKey = ''; A.res = null; A.job = null; return; }
    const key = `${T.id}:${Math.round(p.tArrive / 4)}:${Math.round(p.need / 3)}`;
    if (key !== this.afterKey) {
      this.afterKey = key; A.res = null; A.reset();
      const t = p.tArrive + 1;
      let best = null, bd = Infinity;
      bodyPos(T, t, W);
      for (const b of g.bodies) {
        if (b === T || !b.landable || !g.fuelAt(b)) continue;
        bodyPos(b, t, P);
        const d = Math.hypot(P[0] - W[0], P[1] - W[1]);
        if (d < bd) { bd = d; best = b; }
      }
      this.afterAvail = p.avail - p.need - (T.landable ? launchDv(T) : 0);
      if (!best || this.afterAvail <= 0) { A.res = { T, body: best, ok: false, left: this.fuelLeft(g, p.avail - this.afterAvail), fuel: Infinity }; return; }
      A.T = best;
      A.start(g, best, 0, parkOrbit(T, t), this.afterAvail);
    }
    if (A.job) { A.work(g); return; }
    if (!A.res && A.plan) {
      const q = A.plan, used = p.avail - this.afterAvail;
      A.res = { T, body: A.T, ok: q.hit && q.need * SAFE <= this.afterAvail, left: this.fuelLeft(g, used), fuel: q.hit ? this.fuelLeft(g, used) - this.fuelLeft(g, used + q.need) : Infinity };
    }
  }

  // fuel still in the tank after spending Δv dv from where you are now
  fuelLeft(g, dv) { return g.ship.fuel - fuelForDv(g.ship, g.st, dv); }

  get afterRes() { return this.after.res; }
}
