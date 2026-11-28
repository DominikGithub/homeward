// Flight physics: thrust (rocket equation), n-body gravity from the nearby system,
// "borrowed" gravity (Shift), contact with bodies, swept rock collisions, and the
// predicted path drawn ahead of the ship.
import { PHYS } from './config.js';
import { gravity, bodyPos, bodyVel } from './universe.js';
import { mass } from './ship.js';
import { rockRadius } from './rocks.js';
import { clamp } from './util.js';

const GA = {}, GB = {};
export const CLOUDS = 1.35;   // a gas giant's cloud tops: below 1.35 R the clouds drag (and burn without a scoop)
export const HAZE = 1.8;      // its helium layer: the thin haze from the cloud tops out to 1.8 R. A scoop fills
                              // up there with no drag at all, so an orbit inside it is stable
const P = [0, 0], V = [0, 0];

export function substep(g) {
  const s = g.ship;
  const v = Math.hypot(s.vx, s.vz) + 1;
  return clamp(0.02 * Math.max(g.nearD, 1) / v, 1 / 300, 0.25);
}

// one physics step of h days. Returns 'landed' | 'dead' | undefined
export function stepFlight(g, h, ctl) {
  const s = g.ship, st = g.st;
  let thr = 0;
  if (ctl.thrust && s.fuel > 0) thr = ctl.thrust > 0 ? st.thrust : -st.thrust * PHYS.retro;
  let ax = 0, az = 0;
  if (thr) {
    const a = thr / mass(s, st);
    ax = Math.cos(s.heading) * a; az = Math.sin(s.heading) * a;
    s.fuel = Math.max(0, s.fuel - Math.abs(thr) / st.ve * h / PHYS.fuelMass);
    g.thrustDv[0] += ax * h; g.thrustDv[1] += az * h;   // engine Δv only: the Ship OS tracks burns with it
  }
  g.burning = thr;
  gravity(s.x, s.z, g.t, g.bodies, ctl.borrow, GA);
  s.vx += (ax + GA.ax) * h;
  s.vz += (az + GA.az) * h;
  const ox = s.x, oz = s.z;
  s.x += s.vx * h; s.z += s.vz * h;
  g.t += h;
  g.nearBody = GA.near; g.nearD = GA.nearD;
  g.rocks.step(h);

  const b = GA.near;
  if (b) {
    bodyPos(b, g.t, P);
    const dx = s.x - P[0], dz = s.z - P[1], r = Math.hypot(dx, dz);
    if (b.kind === 'star') {
      if (r < b.R + 1) { g.die('star'); return 'dead'; }
      if (r < b.R * 2) g.damage(PHYS.starHeat * h * (2 - r / b.R), 'star');
    } else if (b.kind === 'giant') {
      if (r < b.R * CLOUDS) {
        // the clouds thicken with depth: the tops barely slow you, the deep layers drag
        // hard (and a scoop pulls more gas from them than from the haze above)
        const depth = clamp((b.R * CLOUDS - r) / (b.R * (CLOUDS - 1)), 0, 1), drag = 0.06 + 0.5 * depth * depth;
        bodyVel(b, g.t, V);
        const rvx = s.vx - V[0], rvz = s.vz - V[1];
        s.vx -= rvx * drag * h; s.vz -= rvz * drag * h;
        if (st.scoop) g.scoop(b, st.scoop * (1.4 + 0.8 * depth) * h);
        else g.damage(6 * h, 'giant');
        if (r < b.R) {
          g.damage(40 * h, 'giant');
          const nx = dx / r, nz = dz / r;
          s.x = P[0] + nx * b.R; s.z = P[1] + nz * b.R;
          const vr = rvx * nx + rvz * nz;
          if (vr < 0) { s.vx -= vr * nx; s.vz -= vr * nz; }
        }
      } else if (r < b.R * HAZE && st.scoop) {
        // the helium layer: no drag, the scoop fills steadily (a little faster lower down)
        g.scoop(b, st.scoop * (0.8 + 0.6 * (b.R * HAZE - r) / (b.R * (HAZE - CLOUDS))) * h);
      }
    } else if (r < b.R + 0.5) {
      bodyVel(b, g.t, V);
      g.touchdown(b, Math.hypot(s.vx - V[0], s.vz - V[1]));
      return 'landed';
    }
  }
  if (g.state !== 'flight') return 'dead';

  // swept test against nearby rocks (fast ships cover a lot of space in one step)
  for (const rk of g.rocks.near) {
    const R = rockRadius(rk) + PHYS.shipR;
    const px = ox - (rk.x - rk.vx * h), pz = oz - (rk.z - rk.vz * h);
    if (Math.abs(px) > 5000 || Math.abs(pz) > 5000) continue;
    const dx = (s.vx - rk.vx) * h, dz = (s.vz - rk.vz) * h;
    const dd = dx * dx + dz * dz;
    const tc = dd > 0 ? clamp(-(px * dx + pz * dz) / dd, 0, 1) : 0;
    const cx = px + dx * tc, cz = pz + dz * tc;
    if (cx * cx + cz * cz < R * R) {
      const rel = Math.hypot(s.vx - rk.vx, s.vz - rk.vz);
      g.hitRock(rk, rel);
      if (g.state !== 'flight') return 'dead';
    }
  }
  return undefined;
}

// Where you go if you let go now. Bodies keep moving along their orbits while we look ahead.
export function predict(g, horizon, maxPts, borrowId, out) {
  const s = g.ship;
  let x = s.x, z = s.z, vx = s.vx, vz = s.vz, t = g.t;
  const pts = out.pts;
  let n = 0;
  pts[n++] = x; pts[n++] = z;
  const t1 = t + horizon;
  const minStep = horizon * (Math.hypot(vx, vz) + 2) / maxPts;
  let lx = x, lz = z;
  out.end = null; out.endT = 0;
  const wp = g.waypointBody && g.bodies.includes(g.waypointBody) ? g.waypointBody : null;
  out.closest = Infinity; out.cx = 0; out.cz = 0; out.ct = 0;
  let guard = 0, skim = null;
  while (t < t1 && n < maxPts * 2 - 2 && guard++ < 2600) {
    gravity(x, z, t, g.bodies, borrowId, GB);
    const v = Math.hypot(vx, vz) + 1;
    const h = clamp(0.03 * Math.max(GB.nearD, 0.5) / v, 0.004, horizon / 90);
    vx += GB.ax * h; vz += GB.az * h;
    x += vx * h; z += vz * h; t += h;
    if (wp) {
      bodyPos(wp, t, P);
      const d = Math.hypot(x - P[0], z - P[1]);
      if (d < out.closest) { out.closest = d; out.cx = P[0]; out.cz = P[1]; out.ct = t; }
    }
    const b = GB.near;
    if (b) {
      bodyPos(b, t, P);
      // already skimming a giant's clouds: only the deep layers end the path
      const dd = Math.hypot(x - P[0], z - P[1]);
      if (guard === 1 && b.kind === 'giant' && dd < b.R * CLOUDS) skim = b;
      if (dd < (b.kind !== 'giant' ? b.R + 0.5 : b === skim ? b.R * 1.04 : b.R * CLOUDS)) {
        out.end = b; out.endT = t;
        break;
      }
    }
    if (Math.abs(x - lx) + Math.abs(z - lz) > minStep) { pts[n++] = x; pts[n++] = z; lx = x; lz = z; }
  }
  pts[n++] = x; pts[n++] = z;
  out.n = n / 2;
  out.horizon = t - g.t;
  return out;
}

// the closest landable body whose ring you are in, and your speed relative to it
export function landCandidate(g) {
  const s = g.ship;
  let best = null, bestD = Infinity, rel = 0;
  for (const b of g.bodies) {
    if (!b.landable) continue;
    bodyPos(b, g.t, P);
    const d = Math.hypot(s.x - P[0], s.z - P[1]);
    if (d < b.ring && d < bestD) {
      bodyVel(b, g.t, V);
      best = b; bestD = d; rel = Math.hypot(s.vx - V[0], s.vz - V[1]);
    }
  }
  return best ? { body: best, dist: bestD, rel } : null;
}

// the body whose dashed ring you're inside (Shift borrows its gravity)
export function ringBody(g) {
  const s = g.ship;
  let best = null, bestD = Infinity;
  for (const b of g.bodies) {
    if (b.kind === 'star') continue;
    bodyPos(b, g.t, P);
    const d = Math.hypot(s.x - P[0], s.z - P[1]);
    if (d < b.ring && d / b.ring < bestD) { best = b; bestD = d / b.ring; }
  }
  return best;
}

// threats: rocks inside sensor range on a collision course
export function threats(g, out = []) {
  out.length = 0;
  const s = g.ship, range = g.st.sensor;
  for (const rk of g.rocks.near) {
    const px = rk.x - s.x, pz = rk.z - s.z;
    const d = Math.hypot(px, pz);
    if (d > range) continue;
    const vx = rk.vx - s.vx, vz = rk.vz - s.vz;
    const vv = vx * vx + vz * vz;
    if (vv < 1) continue;
    const tca = -(px * vx + pz * vz) / vv;
    if (tca < 0) continue;
    const mx = px + vx * tca, mz = pz + vz * tca;
    const miss = Math.hypot(mx, mz);
    if (miss < rockRadius(rk) + PHYS.shipR + 3) out.push({ rk, tti: tca, rel: Math.sqrt(vv), d });
  }
  out.sort((a, b) => a.tti - b.tti);
  return out;
}
