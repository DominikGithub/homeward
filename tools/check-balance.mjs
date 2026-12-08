// Sanity + balance checks, run before every build (npm run check).
// 1. data: every cost names a real resource; every raw resource exists somewhere
// 2. physics: launch orbits sit inside each world's Hill sphere
// 3. layout: rogue worlds are in the void, systems are inside their galaxies
// 4. the design promise: a starter ship can NOT reach Earth, while a fast
//    (lattice), a middle (fusion) and a slow ark build can
// 5. no shortcut: no ship built without uranium, helium-3 or crystal crosses directly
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
    g.state = 'surface'; g.landed = a.id; g.t = 0;        // launch from the world, land on the next
    const p = plan(g, B[0], B[1], b);
    const good = p.ok;
    okAll = okAll && good;
    dose = Math.max(0, p.doseEnd - (b.sys.rogue ? RAD.healBase * restDays : 0));
    if (b.sys.rogue) g.ship.rations = Math.min(g.st.habCap, p.rationsEnd + 60);    // depot restock
    else g.ship.rations = p.rationsEnd;
    rows.push(`${a.name}→${b.name} ${Math.round(p.D)}u @${Math.round(p.cruise)}/d ${Math.round(p.eta)}d food:${Math.floor(p.rationsEnd)} dose:${Math.round(p.doseEnd)}%${p.okFuel ? '' : ' no fuel to land'} ${good ? 'ok' : 'NO'}`);
  }
  console.log(`\n${label} (Δv ${Math.round(deltaV(g.ship, g.st))}, mass ${g.st.dry.toFixed(1)}t dry) → ${okAll ? 'MAKES IT' : 'does not make it'}`);
  for (const r of rows) console.log('   ' + r);
  return okAll;
}
const direct = ['harbor', 'earth'];
const hops = ['harbor', 'wanderer', 'hollow', 'ember', 'earth'];
ok(!legs({}, direct, 'Starter scout, direct'), 'the starter ship must NOT reach Earth');
ok(!legs({ engine: 1, tank: 2 }, direct, 'Chem II + tank III, direct'), 'a lightly upgraded chem ship must NOT reach Earth directly');
ok(!legs({ engine: 1, tank: 3, hab: 1, rad: 1 }, direct, 'Chem II + tank IV + pantry + water jacket, direct'), 'the old Mirr-only shortcut must NOT reach Earth');
ok(legs({ engine: 3, tank: 2, sensors: 2, deflector: 1, rad: 1, hull: 1 }, direct, 'Lattice sprinter, direct'), 'the lattice sprinter should make it');
ok(legs({ engine: 2, tank: 3, sensors: 1, hab: 2, recycler: 1, rad: 2, hull: 2 }, direct, 'Fusion runner, direct'), 'the fusion runner should make it');
ok(legs({ engine: 1, tank: 3, hab: 3, recycler: 2, garden: 2, rad: 2, hull: 2, cargo: 2 }, hops, 'Slow ark, hopping rogue worlds (depots restock + heal)'), 'the slow ark should make it via the rogue worlds');
ok(!legs({ engine: 1, tank: 3, hab: 3, recycler: 2, garden: 2, rad: 2, hull: 2, cargo: 2 }, direct, 'Slow ark, direct (no stops)'), 'the ark should need its stops');

// planner honesty: a launch from Harbor and a landing on Earth are paid for
{
  const g = build({ engine: 1, tank: 3 }), A = bodyPos(BODY.harbor, 0, [0, 0]), B = bodyPos(BODY.earth, 0, [0, 0]);
  Object.assign(g.ship, { x: A[0], z: A[1], vx: 0, vz: 0 });
  const inSpace = plan(g, B[0], B[1]);
  Object.assign(g, { state: 'surface', landed: 'harbor', t: 0 });
  const landed = plan(g, B[0], B[1], BODY.earth);
  ok(landed.up > 0 && landed.down > 0 && landed.cruise < inSpace.cruise, 'the planner must pay for the launch and the landing');
}

// 5. every build of the modules that matter for the crossing (hull, cargo and scoop only add
//    mass, so they stay at level 0): none without uranium, helium-3 or crystal may cross directly,
//    whenever it launches (Harbor's orbital speed helps when it points at Earth)
const INTERMEDIATE = ['plates', 'circuits', 'rods', 'lattice'];
function rawCost(cost, out = {}) {
  for (const [k, n] of Object.entries(cost)) {
    const r = INTERMEDIATE.includes(k) && RECIPES.find(r => r.out[k]);
    if (r) rawCost(Object.fromEntries(Object.entries(r.in).map(([a, b]) => [a, b * n / r.out[k]])), out);
    else out[k] = (out[k] || 0) + n;
  }
  return out;
}
{
  const RARE = ['uranium', 'helium3', 'crystal'];
  const keys = ['engine', 'tank', 'hab', 'recycler', 'garden', 'rad', 'deflector', 'sensors'];
  const year = 2 * Math.PI / BODY.harbor.omega, launches = 32;
  const cheap = [];
  let n = 0;
  (function rec(i, m) {
    if (i < keys.length) {
      for (let l = 0; l < MODULES[keys[i]].levels.length; l++) rec(i + 1, { ...m, [keys[i]]: l });
      return;
    }
    n++;
    const cost = {};
    for (const k of keys) for (let l = 1; l <= m[k]; l++) rawCost(MODULES[k].levels[l].cost, cost);
    if (RARE.some(k => cost[k])) return;
    for (let i = 0; i < launches; i++) {
      const t = year * i / launches, A = bodyPos(BODY.harbor, t, [0, 0]), B = bodyPos(BODY.earth, t, [0, 0]);
      const g = build(m);
      Object.assign(g.ship, { x: A[0], z: A[1], vx: 0, vz: 0 });
      Object.assign(g, { state: 'surface', landed: 'harbor', t });
      const p = plan(g, B[0], B[1], BODY.earth);
      if (p.ok) { cheap.push(`${JSON.stringify(m)} launch day ${Math.round(t)}: ${Math.round(p.eta)}d food:${Math.floor(p.rationsEnd)} dose:${Math.round(p.doseEnd)}%`); break; }
    }
  })(0, {});
  console.log(`\nNo-shortcut search: ${n} builds × ${launches} launch days, ${cheap.length} cross directly without ${RARE.join(', ')}`);
  for (const c of cheap.slice(0, 5)) console.log('   ' + c);
  ok(!cheap.length, `${cheap.length} build(s) without rare materials reach Earth directly`);
}

// 6. random deposits (every new game has its own seed): on every world the starter deposits
//    are there, one a few steps from where you step out, and none on the pad
{
  const { genDeposits, SPAWN, surfaceRadius } = await import('../src/surface.js');
  const POLE = SPAWN.clone().set(0, 1, 0);
  let bad = 0;
  for (let seed = 1; seed <= 200; seed++) {
    for (const b of BODIES) {
      const keys = Object.keys(b.res || {});
      if (!b.landable || !keys.length) continue;
      const Rs = surfaceRadius(b), d = genDeposits(b, seed);
      const starters = [...keys].sort((a, c) => b.res[c] - b.res[a]).slice(0, b.sparse ? 2 : 3);
      const near = Math.min(...d.map(x => x.u.angleTo(SPAWN) * Rs));
      const onPad = d.some(x => x.u.angleTo(POLE) * Rs < 6.5);
      const okStart = starters.every((t, i) => d[i] && d[i].type === t);
      if (near > 10 || onPad || !okStart) { if (!bad++) console.log(`   ${b.name}, seed ${seed}: nearest deposit ${near.toFixed(1)} m, on pad ${onPad}, starters ${okStart}`); }
    }
  }
  ok(!bad, `${bad} random deposit layout(s) without a deposit near the start, or with one on the pad`);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
