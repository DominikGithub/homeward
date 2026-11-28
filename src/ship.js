// The ship: installed modules → derived stats, mass and Δv (rocket equation),
// plus the inventory helpers shared by crafting, building and upgrading.
import { MODULES, PHYS, START, ITEMS } from './config.js';

export function newShip() {
  const modules = {};
  for (const k of Object.keys(MODULES)) modules[k] = 0;
  return {
    x: 0, z: 0, vx: 0, vz: 0, heading: -Math.PI / 2,
    modules, fuel: START.fuel, hull: START.hull, rations: START.rations, dose: START.dose,
    shield: 0, cargo: { ...START.cargo },
  };
}

export function stats(ship) {
  const m = ship.modules;
  const L = (k) => MODULES[k].levels[m[k]];
  let dry = PHYS.baseMass;
  for (const k of Object.keys(MODULES)) dry += L(k).mass;
  const eng = L('engine');
  return {
    dry,
    thrust: eng.thrust, ve: eng.ve, flame: eng.flame,
    tankCap: L('tank').cap, cargoCap: L('cargo').cap,
    hullMax: L('hull').max, armor: L('hull').armor,
    habCap: L('hab').cap, recycle: L('recycler').save, grow: L('garden').grow,
    radBlock: L('rad').block, deflPool: L('deflector').pool, deflRegen: L('deflector').regen,
    scoop: L('scoop').rate, sensor: L('sensors').range,
  };
}

export function cargoUsed(ship) {
  let n = 0;
  for (const k in ship.cargo) n += ship.cargo[k];
  return n;
}

export function mass(ship, st) {
  return st.dry + ship.fuel * PHYS.fuelMass + cargoUsed(ship) * PHYS.cargoMass + ship.rations * PHYS.rationMass;
}

export function deltaV(ship, st) {
  const m0 = mass(ship, st), m1 = m0 - ship.fuel * PHYS.fuelMass;
  return st.ve * Math.log(m0 / m1);
}

export function fuelForDv(ship, st, dv) {
  const m0 = mass(ship, st);
  return (m0 - m0 / Math.exp(dv / st.ve)) / PHYS.fuelMass;
}

export function turnRate(ship, st) {
  const m = mass(ship, st);
  return PHYS.turnRate * Math.min(1.15, Math.max(0.35, Math.sqrt(16 / m)));
}

// --- inventory: what you can spend = ship hold + (when landed at a base) its storage
export function pools(game) {
  const p = [game.ship.cargo];
  const base = game.landedBase();
  if (base) p.push(base.storage);
  return p;
}

export function haveCount(game, k) {
  let n = 0;
  for (const p of pools(game)) n += p[k] || 0;
  return n;
}

export function canAfford(game, cost, times = 1) {
  if (!cost) return true;
  for (const k in cost) if (haveCount(game, k) < cost[k] * times) return false;
  return true;
}

// takes from the base first (keeps the hold free), then from the ship
export function spend(game, cost, times = 1) {
  for (const k in cost) {
    let need = cost[k] * times;
    for (const p of pools(game).reverse()) {
      const take = Math.min(need, p[k] || 0);
      if (take > 0) { p[k] -= take; need -= take; if (p[k] <= 1e-9) delete p[k]; }
    }
  }
}

// puts items in the hold; whatever doesn't fit goes to the base (if any). Returns what was left over.
export function stow(game, k, n) {
  const st = game.st;
  const free = Math.max(0, st.cargoCap - cargoUsed(game.ship));
  const a = Math.min(free, n);
  if (a > 0) game.ship.cargo[k] = (game.ship.cargo[k] || 0) + a;
  let rest = n - a;
  const base = game.landedBase();
  if (rest > 0 && base) { base.storage[k] = (base.storage[k] || 0) + rest; rest = 0; }
  return rest;
}

export function sortedCargo(obj) {
  return ITEMS.filter(k => (obj[k] || 0) >= 1).map(k => [k, Math.floor(obj[k])]);
}
