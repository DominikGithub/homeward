// Sanity + balance checks, run before every build (npm run check).
// 1. data: every cost names a real resource; every raw resource exists somewhere
// 2. physics: launch orbits sit inside each world's Hill sphere
// 3. layout: rogue worlds are in the void, systems are inside their galaxies
// 4. the design promise: a starter ship can NOT reach Earth, while a fast
//    (lattice), a middle (fusion) and a slow ark build can
import { RES, RAW, RECIPES, BUILDINGS, MODULES, RAD } from '../src/config.js';
import { SYSTEMS, BODIES, BODY, GALAXIES, FIELDS, bodyPos } from '../src/universe.js';
import { newShip, stats, deltaV } from '../src/ship.js';
import { plan } from '../src/map.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } };

// 1. data
const costs = [
  ...RECIPES.flatMap(r => [r.in, r.out].map(c => [`recipe ${r.id}`, c])),
  ...Object.entries(BUILDINGS).map(([k, b]) => [`building ${k}`, b.cost]),
  ...Object.entries(MODULES).flatMap(([k, m]) => m.levels.filter(l => l.cost).map(l => [`module ${k}/${l.name}`, l.cost])),
];
for (const [what, c] of costs) for (const k of Object.keys(c)) ok(RES[k], `${what} uses unknown resource "${k}"`);
for (const r of RECIPES) if (r.at) ok(BUILDINGS[r.at], `recipe ${r.id} needs unknown building ${r.at}`);
const found = new Set();
for (const b of BODIES) { for (const k of Object.keys(b.res || {})) found.add(k); if (b.gas) found.add(b.gas); }
for (const f of FIELDS) for (const k of Object.keys(f.mix)) found.add(k);
for (const k of RAW) ok(found.has(k), `raw resource ${k} can't be found anywhere`);
// every product is craftable
for (const k of ['plates', 'circuits', 'rods', 'lattice', 'probe']) ok(RECIPES.some(r => r.out[k]), `nothing makes ${k}`);
// Andara alone must offer everything needed for the endgame
const andara = new Set();
for (const b of BODIES) if (b.sys.galaxy === 'andara') { for (const k of Object.keys(b.res || {})) andara.add(k); if (b.gas) andara.add(b.gas); }
for (const k of RAW) ok(andara.has(k), `${k} is missing from Andara`);

// 2. physics: a parked orbit at 2R must be inside the Hill sphere
for (const b of BODIES) {
  if (!b.parent) continue;
  const hill = b.orbitR * Math.cbrt(b.GM / (3 * b.parent.GM));
  ok(hill > b.R * 2.6, `${b.name}: Hill sphere ${hill.toFixed(0)} too small for a 2R orbit (R ${b.R})`);
  ok(b.orbitR > b.parent.R + b.ring, `${b.name} orbits inside its parent's reach`);
}

// 3. layout
const galOf = (x, z) => GALAXIES.find(g => Math.hypot(x - g.center[0], z - g.center[1]) < g.radius);
const beltOf = (x, z) => GALAXIES.find(g => { const d = Math.hypot(x - g.center[0], z - g.center[1]); return d >= g.radius && d < g.belt; });
for (const s of SYSTEMS) {
  const g = galOf(s.cx, s.cz);
  if (s.rogue) ok(!g && !beltOf(s.cx, s.cz), `${s.name} should be in the void`);
  else {
    ok(g && g.id === s.galaxy, `${s.name} should be inside ${s.galaxy}`);
    ok(!beltOf(s.cx + s.helio, s.cz) && !beltOf(s.cx - s.helio, s.cz), `${s.name}'s heliosphere touches a radiation belt`);
  }
}
for (const f of FIELDS) ok(!galOf(...f.center), `${f.name} should be in the void`);

// 4. can you get home?
function build(mods, extra = {}) {
  const ship = newShip();
  Object.assign(ship.modules, mods);
  const st = stats(ship);
  ship.fuel = st.tankCap; ship.rations = st.habCap; ship.hull = st.hullMax; ship.dose = 0;
  ship.cargo = {};
  Object.assign(ship, extra);
  return { ship, st };
}
function legs(cfg, stops, label, restDays = 60) {
  const g = build(cfg);
  let dose = 0, okAll = true;
  const rows = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = BODY[stops[i]], b = BODY[stops[i + 1]];
    const A = bodyPos(a, 0, [0, 0]), B = bodyPos(b, 0, [0, 0]);
    g.ship.x = A[0]; g.ship.z = A[1]; g.ship.vx = 0; g.ship.vz = 0;
    g.ship.fuel = g.st.tankCap; g.ship.dose = dose;
    const p = plan(g, B[0], B[1]);
    const good = p.okFood && p.okRad && p.okRocks;
    okAll = okAll && good;
    dose = Math.max(0, p.doseEnd - (b.sys.rogue ? RAD.healBase * restDays : 0));
    if (b.sys.rogue) g.ship.rations = Math.min(g.st.habCap, p.rationsEnd + 60);    // depot restock
    else g.ship.rations = p.rationsEnd;
    rows.push(`${a.name}→${b.name} ${Math.round(p.D)}u @${Math.round(p.cruise)}/d ${Math.round(p.eta)}d food:${Math.floor(p.rationsEnd)} dose:${Math.round(p.doseEnd)}% ${good ? 'ok' : 'NO'}`);
  }
  console.log(`\n${label} (Δv ${Math.round(deltaV(g.ship, g.st))}, mass ${g.st.dry.toFixed(1)}t dry) → ${okAll ? 'MAKES IT' : 'does not make it'}`);
  for (const r of rows) console.log('   ' + r);
  return okAll;
}
const direct = ['harbor', 'earth'];
const hops = ['harbor', 'wanderer', 'hollow', 'ember', 'earth'];
ok(!legs({}, direct, 'Starter scout, direct'), 'the starter ship must NOT reach Earth');
ok(!legs({ engine: 1, tank: 2 }, direct, 'Chem II + tank III, direct'), 'a lightly upgraded chem ship must NOT reach Earth directly');
ok(legs({ engine: 3, tank: 2, sensors: 2, deflector: 1, rad: 1, hull: 1 }, direct, 'Lattice sprinter, direct'), 'the lattice sprinter should make it');
ok(legs({ engine: 2, tank: 3, sensors: 1, hab: 2, recycler: 1, rad: 2, hull: 2 }, direct, 'Fusion runner, direct'), 'the fusion runner should make it');
ok(legs({ engine: 1, tank: 3, hab: 3, recycler: 2, garden: 2, rad: 2, hull: 2, cargo: 2 }, hops, 'Slow ark, hopping rogue worlds (depots restock + heal)'), 'the slow ark should make it via the rogue worlds');
ok(!legs({ engine: 1, tank: 3, hab: 3, recycler: 2, garden: 2, rad: 2, hull: 2, cargo: 2 }, direct, 'Slow ark, direct (no stops)'), 'the ark should need its stops');

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
