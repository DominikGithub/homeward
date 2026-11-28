// The map of everything: two galaxies, their star systems, the rogue worlds and rock
// fields in the void between them, plus orbits, gravity and the local environment.
// Everything lies in one plane (x, z). Planets move on circular orbits, so a flyby can
// steal (or lose) real speed: a true gravity assist.
import { PHYS, RAD } from './config.js';

export const DIR = [0.8, 0.6];                 // Andara → Milky Way
export const PERP = [-0.6, 0.8];
export const along = (a, p = 0) => [DIR[0] * a + PERP[0] * p, DIR[1] * a + PERP[1] * p];

export const GALAXIES = [
  { id: 'andara', name: 'Andara', center: [0, 0], radius: 9800, belt: 12300, arms: 2, seed: 7, depth: 2600,
    colors: ['#a9c2ff', '#c9a2ff', '#5fe3ff'], blurb: 'A small spiral galaxy. You were thrown here by a failed fold jump.' },
  { id: 'milkyway', name: 'Milky Way', center: along(145000), radius: 31000, belt: 33500, arms: 4, seed: 11, depth: 5200,
    colors: ['#ffe2b0', '#9fc8ff', '#ffb878'], blurb: 'Home. Somewhere on its outer arm is a yellow star called Sol.' },
];

const G_SURF = 15;            // planets: GM = g·R²
const RING = { planet: 7, giant: 4.2, moon: 6 };

// res: relative abundance of surface deposits. gas: what a scoop pulls from a giant.
const DEF = [
  { id: 'kael', name: 'Kael', galaxy: 'andara', center: [-3000, 2500], helio: 1400,
    star: { R: 30, GM: 315000, color: '#ffd27a', glow: '#ffb24a' },
    belt: { r: 780, w: 80, n: 150, mix: { iron: 5, silicon: 3, ice: 2 } },
    bodies: [
      { id: 'mirr', name: 'Mirr', type: 'ice', R: 9, orbit: 260, phase: 0.6, res: { ice: 5, iron: 3, silicon: 1 }, blurb: 'A frozen little world. Your crash site.' },
      { id: 'tovan', name: 'Tovan', type: 'desert', R: 12, orbit: 430, phase: 2.4, res: { silicon: 5, iron: 4, ice: 1 }, blurb: 'Dunes of silicon sand over iron bedrock.' },
      { id: 'ossa', name: 'Ossa', type: 'lush', R: 13, orbit: 600, phase: 4.1, res: { carbon: 5, ice: 3, iron: 2 }, blurb: 'Warm seas and strange green life. Carbon everywhere.' },
      { id: 'brann', name: 'Brann', type: 'giant', R: 32, orbit: 1000, phase: 1.1, pal: 'amber', rings: true, gas: 'helium3', blurb: 'A banded gas giant. Skim it with a scoop for helium-3.' },
      { id: 'kesh', name: 'Kesh', type: 'moon', R: 6, parent: 'brann', orbit: 115, phase: 0, res: { ice: 3, iron: 3, uranium: 1 }, blurb: 'Brann\'s grey moon. A thin vein of uranium.' },
    ] },
  { id: 'serrat', name: 'Serrat', galaxy: 'andara', center: [2500, -3200], helio: 1200,
    star: { R: 22, GM: 200000, color: '#ff8a5a', glow: '#ff4d61' },
    bodies: [
      { id: 'cinder', name: 'Cinder', type: 'volcanic', R: 11, orbit: 240, phase: 3.0, res: { uranium: 5, iron: 4, silicon: 1 }, blurb: 'Lava fields and uranium-rich rock.' },
      { id: 'ashar', name: 'Ashar', type: 'desert', R: 10, orbit: 420, phase: 0.4, pal: 'rust', res: { silicon: 4, iron: 4, ice: 2 }, blurb: 'Red dust and dry riverbeds.' },
      { id: 'velm', name: 'Velm', type: 'giant', R: 28, orbit: 720, phase: 5.2, pal: 'rose', gas: 'helium3', blurb: 'A rose-coloured giant, rich in helium-3.' },
    ] },
  { id: 'ilun', name: 'Ilun', galaxy: 'andara', center: [-5200, -3800], helio: 1300,
    star: { R: 40, GM: 450000, color: '#bfe0ff', glow: '#5fe3ff', rad: 0.05 },
    belt: { r: 470, w: 60, n: 110, mix: { crystal: 2, iron: 4, ice: 4 } },
    bodies: [
      { id: 'vitra', name: 'Vitra', type: 'crystal', R: 10, orbit: 300, phase: 1.8, res: { crystal: 5, silicon: 3, iron: 1 }, blurb: 'Crystal spires grow under a hard blue sun. Radiation is high here.' },
      { id: 'hesk', name: 'Hesk', type: 'giant', R: 26, orbit: 680, phase: 4.4, pal: 'storm', gas: 'helium3', blurb: 'A cold ice giant.' },
      { id: 'nim', name: 'Nim', type: 'ice', R: 5, parent: 'hesk', orbit: 95, phase: 2, res: { ice: 4, crystal: 2, iron: 2 }, blurb: 'A small icy moon with crystal seams.' },
    ] },
  { id: 'lastlight', name: 'Lastlight', galaxy: 'andara', center: along(8400), helio: 1200,
    star: { R: 28, GM: 260000, color: '#ffc07a', glow: '#ffb24a' },
    bodies: [
      { id: 'harbor', name: 'Harbor', type: 'lush', R: 12, orbit: 300, phase: 0.2, pal: 'teal', res: { ice: 4, carbon: 4, iron: 3, silicon: 2 }, blurb: 'The last good harbour before the Long Dark.' },
      { id: 'thule', name: 'Thule', type: 'rock', R: 10, orbit: 520, phase: 2.7, res: { iron: 4, uranium: 2, silicon: 2, ice: 1 }, blurb: 'Bare rock, facing the void.' },
    ] },
  // rogue worlds: no star, drifting in the void. Few deposits, so robots are worth sending ahead.
  { id: 'wanderer', name: 'Wanderer', rogue: true, center: along(36000, 2200),
    bodies: [{ id: 'wanderer', name: 'Wanderer', type: 'rogue', R: 10, res: { ice: 2, iron: 1, carbon: 1 }, sparse: true, blurb: 'A rogue world, frozen in the dark between galaxies.' }] },
  { id: 'hollow', name: 'Hollow', rogue: true, center: along(62000, -2600),
    bodies: [{ id: 'hollow', name: 'Hollow', type: 'rogue', R: 9, pal: 'ash', res: { ice: 2, silicon: 1, uranium: 1 }, sparse: true, blurb: 'Halfway. A dead world with a little ice.' }] },
  { id: 'ember', name: 'Ember', rogue: true, center: along(88000, 1800),
    bodies: [{ id: 'ember', name: 'Ember', type: 'rogue', R: 11, pal: 'lava', res: { ice: 2, carbon: 1, iron: 1 }, sparse: true, blurb: 'Geothermal vents keep a little life going.' }] },
  { id: 'sol', name: 'Sol', galaxy: 'milkyway', center: along(119000), helio: 1500,
    star: { R: 34, GM: 330000, color: '#fff1c9', glow: '#ffd98a' },
    bodies: [
      { id: 'earth', name: 'Earth', type: 'earth', R: 13, orbit: 380, phase: 3.6, target: true, blurb: 'Home.' },
      { id: 'luna', name: 'Moon', type: 'moon', R: 5, parent: 'earth', orbit: 64, phase: 1, res: { iron: 2, silicon: 2, ice: 1 }, blurb: 'You can see it from the beach.' },
      { id: 'mars', name: 'Mars', type: 'desert', R: 9, orbit: 560, phase: 1.2, pal: 'rust', res: { iron: 4, silicon: 3, ice: 2 }, blurb: 'Red, cold, familiar.' },
      { id: 'jupiter', name: 'Jupiter', type: 'giant', R: 34, orbit: 950, phase: 5.0, pal: 'sand', gas: 'helium3', blurb: 'The king of planets.' },
    ] },
];

// Rock fields in the void: lucky places to stop and mine on the way.
export const FIELDS = [
  { id: 'shoal', name: 'The Shoal', center: along(49000, -700), r: 320, n: 42, mix: { ice: 5, iron: 3, crystal: 1, silicon: 2 } },
  { id: 'drift', name: 'Cinder Drift', center: along(101000, 900), r: 260, n: 30, mix: { ice: 4, iron: 3, uranium: 1 } },
];

export const SYSTEMS = [];
export const BODIES = [];
export const BODY = {};

for (const d of DEF) {
  const sys = { id: d.id, name: d.name, galaxy: d.galaxy || null, rogue: !!d.rogue, cx: d.center[0], cz: d.center[1],
    helio: d.helio || 0, belt: d.belt || null, all: [], planets: [], star: null };
  if (d.star) {
    const s = { id: d.id + '-star', name: d.name, kind: 'star', sys, R: d.star.R, GM: d.star.GM, cx: sys.cx, cz: sys.cz,
      color: d.star.color, glow: d.star.glow, rad: d.star.rad || 0, ring: 0, parent: null };
    sys.star = s; sys.all.push(s); BODIES.push(s); BODY[s.id] = s;
  }
  for (const bd of d.bodies) {
    const parent = bd.parent ? BODY[bd.parent] : sys.star;
    const kind = bd.type === 'giant' ? 'giant' : bd.parent ? 'moon' : 'planet';
    const b = { ...bd, kind, sys, parent, GM: G_SURF * bd.R * bd.R, ring: bd.R * RING[kind],
      landable: kind !== 'giant', cx: sys.cx, cz: sys.cz, orbitR: bd.orbit || 0, phase: bd.phase || 0, omega: 0 };
    if (parent) b.omega = Math.sqrt(parent.GM / Math.pow(b.orbitR, 3));
    sys.all.push(b); sys.planets.push(b); BODIES.push(b); BODY[b.id] = b;
  }
  SYSTEMS.push(sys);
}
export const SYS = Object.fromEntries(SYSTEMS.map(s => [s.id, s]));

export function bodyPos(b, t, out = [0, 0]) {
  if (!b.parent) { out[0] = b.cx; out[1] = b.cz; return out; }
  bodyPos(b.parent, t, out);
  const a = b.phase + b.omega * t;
  out[0] += b.orbitR * Math.cos(a);
  out[1] += b.orbitR * Math.sin(a);
  return out;
}

export function bodyVel(b, t, out = [0, 0]) {
  if (!b.parent) { out[0] = 0; out[1] = 0; return out; }
  bodyVel(b.parent, t, out);
  const a = b.phase + b.omega * t;
  out[0] += -b.orbitR * b.omega * Math.sin(a);
  out[1] += b.orbitR * b.omega * Math.cos(a);
  return out;
}

const P = [0, 0];
// Sum of pulls at (x, z). Inside a body the pull is capped at its surface value.
export function gravity(x, z, t, bodies, borrowId, out) {
  let ax = 0, az = 0, near = null, nearD = Infinity;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    bodyPos(b, t, P);
    const dx = P[0] - x, dz = P[1] - z;
    const r = Math.hypot(dx, dz) || 1e-6;
    const rr = r < b.R ? b.R : r;
    const gm = b.id === borrowId ? b.GM * PHYS.borrow : b.GM;
    const a = gm / (rr * rr);
    ax += a * dx / r; az += a * dz / r;
    const s = r - b.R;
    if (s < nearD) { nearD = s; near = b; }
  }
  out.ax = ax; out.az = az; out.near = near; out.nearD = nearD;
  return out;
}

// bodies whose gravity matters near (x, z)
export function activeBodies(x, z, out = []) {
  out.length = 0;
  for (const s of SYSTEMS) {
    const d = Math.hypot(x - s.cx, z - s.cz);
    if (d < (s.rogue ? 3500 : s.helio * 2.6)) for (const b of s.all) out.push(b);
  }
  return out;
}

export function envAt(x, z) {
  let sys = null, sysD = Infinity;
  for (const s of SYSTEMS) {
    const d = Math.hypot(x - s.cx, z - s.cz);
    const lim = s.rogue ? 900 : s.helio;
    if (d < lim && d < sysD) { sys = s; sysD = d; }
  }
  let gal = null, belt = null;
  for (const g of GALAXIES) {
    const d = Math.hypot(x - g.center[0], z - g.center[1]);
    if (d < g.radius) gal = g; else if (d < g.belt) belt = g;
  }
  const helio = !!(sys && !sys.rogue);
  let rad;
  if (belt) rad = RAD.belt;
  else if (helio) rad = RAD.helio + (sys.star.rad || 0);
  else if (gal) rad = RAD.galaxy;
  else rad = RAD.void;
  let label;
  if (sys) label = sys.rogue ? `${sys.name} · rogue world` : `${sys.name} system · ${galaxyName(sys.galaxy)}`;
  else if (belt) label = `${belt.name} rim · radiation belt`;
  else if (gal) label = `${gal.name} · between the stars`;
  else label = 'The Long Dark';
  return { sys, gal, belt, helio, deep: !helio, rad, label, isVoid: !gal && !belt };
}

export function galaxyName(id) { return GALAXIES.find(g => g.id === id)?.name || ''; }

// Max time warp allowed where you are: the busier the space, the slower.
export function warpCap(env, nearD) {
  if (env.helio || nearD < 500) return 1;   // index into WARPS → 4×
  if (env.gal || env.belt) return 2;        // 16×
  return 3;                                  // 64×
}

// Points on a galaxy's spiral (unit radius), shared by the 3D view and the map.
export function spiralPoints(g, n, r) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const arm = i % g.arms;
    const t = Math.pow(r(), 0.6);
    const g1 = (r() + r() + r() - 1.5);
    const ang = arm * (Math.PI * 2 / g.arms) + t * 5.4 + g1 * (0.55 - 0.35 * t);
    const rad = 0.06 + t * 0.94;
    const jx = (r() - 0.5) * 0.06, jz = (r() - 0.5) * 0.06;
    pts.push([Math.cos(ang) * rad + jx, Math.sin(ang) * rad + jz, t, r()]);
  }
  return pts;
}
