// Every tuning number lives here.
// Time is in days: 1 day = 1 real second at 1× warp. Distances in units (u), speeds in u/day.

export const RES = {
  ice:      { name: 'Ice',          color: '#9fdcff', raw: true, blurb: 'Fuel, rations and a water jacket against radiation.' },
  iron:     { name: 'Iron ore',     color: '#e0956a', raw: true, blurb: 'Smelt it into alloy plates. Every structure needs it.' },
  silicon:  { name: 'Silicon',      color: '#eadca8', raw: true, blurb: 'Circuits, glass and solar skins.' },
  carbon:   { name: 'Carbon',       color: '#7dff9a', raw: true, blurb: 'Living soil: rations and the sky garden.' },
  uranium:  { name: 'Uranium',      color: '#c8ff4a', raw: true, blurb: 'Enrich it into fuel rods for fusion and robots.' },
  helium3:  { name: 'Helium-3',     color: '#ff7ad9', raw: true, blurb: 'Skimmed from gas giants with a scoop. Fusion needs it.' },
  crystal:  { name: 'Crystal',      color: '#b98cff', raw: true, blurb: 'Rare lattice-grown crystal. The way to real speed.' },
  plates:   { name: 'Alloy plates', color: '#c3cbe0' },
  circuits: { name: 'Circuits',     color: '#5fe3ff' },
  rods:     { name: 'Fuel rods',    color: '#d6ff7a' },
  lattice:  { name: 'Lattice',      color: '#d9b8ff' },
  probe:    { name: 'Robot probe',  color: '#ffd98a' },
  // never stored in the hold: fuel goes to the tank, rations to the pantry, hull is repaired
  fuel:     { name: 'Fuel',         color: '#ffb24a', special: true },
  rations:  { name: 'Rations',      color: '#7dff9a', special: true },
  hull:     { name: 'Hull',         color: '#c3cbe0', special: true },
};
export const RAW = ['ice', 'iron', 'silicon', 'carbon', 'uranium', 'helium3', 'crystal'];
export const ITEMS = ['ice', 'iron', 'silicon', 'carbon', 'uranium', 'helium3', 'crystal', 'plates', 'circuits', 'rods', 'lattice', 'probe'];

// at: null = the ship's own field kit (works anywhere, even in flight).
// Otherwise the named building must stand on the world you are on.
export const RECIPES = [
  { id: 'fuel',     name: 'Fuel',              in: { ice: 2 },                        out: { fuel: 6 },     at: null,           desc: 'Onboard electrolyser: split ice into propellant.' },
  { id: 'patch',    name: 'Hull patch',        in: { plates: 1 },                     out: { hull: 25 },    at: null,           desc: 'Weld a plate over the worst damage.' },
  { id: 'mash',     name: 'Emergency rations', in: { carbon: 3 },                     out: { rations: 3 },  at: null,           desc: 'Bland, but it keeps you alive.' },
  { id: 'fuel2',    name: 'Bulk fuel',         in: { ice: 3 },                        out: { fuel: 18 },    at: 'electrolyzer', desc: 'Three times the yield of the field kit.' },
  { id: 'plates',   name: 'Alloy plates',      in: { iron: 2 },                       out: { plates: 1 },   at: 'smelter',      desc: 'The bones of every upgrade.' },
  { id: 'circuits', name: 'Circuits',          in: { silicon: 2, iron: 1 },           out: { circuits: 1 }, at: 'fabricator',   desc: 'Brains for engines, sensors and robots.' },
  { id: 'rations',  name: 'Rations',           in: { carbon: 2, ice: 1 },             out: { rations: 8 },  at: 'greenhouse',   desc: 'Real food, grown under glass.' },
  { id: 'rods',     name: 'Fuel rods',         in: { uranium: 3, plates: 1 },         out: { rods: 1 },     at: 'enricher',     desc: 'Reactor fuel for fusion, deflectors and robots.' },
  { id: 'lattice',  name: 'Lattice',           in: { crystal: 3, circuits: 1 },       out: { lattice: 1 },  at: 'forge',        desc: 'Grown crystal circuitry. Bends space a little.' },
  { id: 'probe',    name: 'Robot probe',       in: { plates: 5, circuits: 3, rods: 1 }, out: { probe: 1 },  at: 'workshop',     desc: 'An autonomous ship with a construction robot inside.' },
];

export const BUILDINGS = {
  hub:          { name: 'Base hub',       cost: { iron: 8 },                             r: 2.8, desc: 'Founds a base. Stores what extractors dig, and its bunk heals radiation fast.' },
  extractor:    { name: 'Extractor',      cost: { iron: 6 },                             r: 1.6, deposit: true, desc: 'Build it on a deposit: it digs forever, even while you are away.' },
  electrolyzer: { name: 'Electrolyser',   cost: { iron: 6, silicon: 2 },                 r: 1.9, desc: 'Bulk fuel: 3 ice → 18 fuel.' },
  smelter:      { name: 'Smelter',        cost: { iron: 10 },                            r: 1.9, desc: 'Iron ore → alloy plates.' },
  fabricator:   { name: 'Fabricator',     cost: { plates: 3, silicon: 4 },               r: 1.9, desc: 'Silicon + iron → circuits.' },
  greenhouse:   { name: 'Greenhouse',     cost: { plates: 2, silicon: 4, carbon: 2 },    r: 2.3, desc: 'Carbon + ice → rations.' },
  enricher:     { name: 'Enricher',       cost: { plates: 5, circuits: 3 },              r: 1.9, desc: 'Uranium → fuel rods.' },
  forge:        { name: 'Crystal forge',  cost: { plates: 5, circuits: 4, crystal: 2 },  r: 1.9, desc: 'Crystal + circuits → lattice.' },
  workshop:     { name: 'Robot workshop', cost: { plates: 6, circuits: 4 },              r: 2.5, desc: 'Builds robot probes (send them ahead from the map).' },
};
export const BUILD_ORDER = Object.keys(BUILDINGS);

export const MODULES = {
  engine: { name: 'Engine', levels: [
    { name: 'Chem thruster',    thrust: 150, ve: 330,  mass: 2, flame: 'chem',    info: 'thrust 150 · exhaust 330' },
    { name: 'Chem thruster II', thrust: 260, ve: 420,  mass: 3, flame: 'chem',    info: 'thrust 260 · exhaust 420', cost: { plates: 6, circuits: 2 } },
    { name: 'Fusion drive',     thrust: 420, ve: 1500, mass: 6, flame: 'fusion',  info: 'exhaust 1500: about 4× the range per tank', cost: { plates: 12, circuits: 8, rods: 4, helium3: 10 } },
    { name: 'Lattice drive',    thrust: 760, ve: 5200, mass: 7, flame: 'lattice', info: 'exhaust 5200: crosses the Long Dark in months, not years', cost: { plates: 14, circuits: 12, rods: 6, lattice: 8, helium3: 10 } },
  ] },
  tank: { name: 'Fuel tank', levels: [
    { name: 'Tank',     cap: 100, mass: 1, info: 'holds 100 fuel' },
    { name: 'Tank II',  cap: 200, mass: 2, info: 'holds 200 fuel', cost: { plates: 5 } },
    { name: 'Tank III', cap: 350, mass: 3, info: 'holds 350 fuel', cost: { plates: 10, circuits: 1 } },
    { name: 'Tank IV',  cap: 550, mass: 4, info: 'holds 550 fuel', cost: { plates: 16, circuits: 3, rods: 2 } },   // rods (here and in Laminate): no ship from common materials crosses the Long Dark directly
  ] },
  cargo: { name: 'Cargo hold', levels: [
    { name: 'Hold',     cap: 40,  mass: 0, info: '40 units of cargo' },
    { name: 'Hold II',  cap: 80,  mass: 1, info: '80 units of cargo', cost: { plates: 3 } },
    { name: 'Hold III', cap: 140, mass: 2, info: '140 units of cargo', cost: { plates: 6 } },
    { name: 'Hold IV',  cap: 220, mass: 3, info: '220 units of cargo', cost: { plates: 10, circuits: 2 } },
  ] },
  hull: { name: 'Hull', levels: [
    { name: 'Scout hull',    max: 100, armor: 0,    mass: 0, info: '100 hull' },
    { name: 'Plated hull',   max: 150, armor: 0.15, mass: 3, info: '150 hull · 15% less damage', cost: { plates: 6 } },
    { name: 'Armoured hull', max: 220, armor: 0.3,  mass: 6, info: '220 hull · 30% less damage', cost: { plates: 12, circuits: 2 } },
    { name: 'Bastion hull',  max: 320, armor: 0.45, mass: 9, info: '320 hull · 45% less damage', cost: { plates: 20, lattice: 2 } },
  ] },
  hab: { name: 'Pantry', levels: [
    { name: 'Locker',      cap: 30,  mass: 0, info: 'stores 30 rations' },
    { name: 'Pantry',      cap: 60,  mass: 2, info: 'stores 60 rations', cost: { plates: 4 } },
    { name: 'Cold store',  cap: 110, mass: 4, info: 'stores 110 rations', cost: { plates: 8, circuits: 2 } },
    { name: 'Ark hold',    cap: 180, mass: 7, info: 'stores 180 rations', cost: { plates: 14, circuits: 4 } },
  ] },
  recycler: { name: 'Recycler', levels: [
    { name: 'None',         save: 0,    mass: 0, info: 'no recycling' },
    { name: 'Recycler',     save: 0.3,  mass: 1, info: 'eat 30% less in deep space', cost: { circuits: 3, plates: 2 } },
    { name: 'Closed loop',  save: 0.55, mass: 2, info: 'eat 55% less in deep space', cost: { circuits: 6, plates: 4, silicon: 4 } },
  ] },
  garden: { name: 'Sky garden', levels: [
    { name: 'None',         grow: 0,    mass: 0, info: 'nothing grows aboard' },
    { name: 'Sky garden',   grow: 0.03, mass: 3, info: 'grows 0.03 rations a day', cost: { plates: 4, silicon: 6, carbon: 6 } },
    { name: 'Orchard deck', grow: 0.07, mass: 5, info: 'grows 0.07 rations a day', cost: { plates: 6, silicon: 8, carbon: 10, circuits: 2 } },
  ] },
  rad: { name: 'Radiation shield', levels: [
    { name: 'None',            block: 0,    mass: 0, info: 'no shielding' },
    { name: 'Water jacket',    block: 0.3,  mass: 4, info: 'blocks 30% of radiation', cost: { ice: 20, plates: 3 } },
    { name: 'Laminate',        block: 0.55, mass: 6, info: 'blocks 55% of radiation', cost: { plates: 10, circuits: 4, rods: 2 } },   // rods: see Tank IV
    { name: 'Magnetic shield', block: 0.8,  mass: 6, info: 'blocks 80% of radiation', cost: { lattice: 4, circuits: 6, rods: 2 } },
  ] },
  deflector: { name: 'Deflector', levels: [
    { name: 'None',         pool: 0,   regen: 0,  mass: 0, info: 'rocks hit the hull' },
    { name: 'Deflector',    pool: 120, regen: 6,  mass: 2, info: 'vaporises rocks: 120 charge, +6 a day', cost: { lattice: 3, circuits: 6, rods: 1 } },
    { name: 'Deflector II', pool: 300, regen: 15, mass: 3, info: 'vaporises rocks: 300 charge, +15 a day', cost: { lattice: 6, circuits: 10, rods: 2 } },
  ] },
  scoop: { name: 'Gas scoop', levels: [
    { name: 'None',      rate: 0,   mass: 0, info: 'gas giants just burn' },
    { name: 'Gas scoop', rate: 2.5, mass: 1, info: 'skim a gas giant low for helium-3', cost: { plates: 4, circuits: 3 } },
  ] },
  sensors: { name: 'Sensors', levels: [
    { name: 'Eyeballs',   range: 600,  mass: 0,   info: 'sees rocks 600 away' },
    { name: 'Radar',      range: 1800, mass: 0.5, info: 'sees rocks 1800 away', cost: { circuits: 4, silicon: 4 } },
    { name: 'Deep radar', range: 5000, mass: 1,   info: 'sees rocks 5000 away', cost: { circuits: 8, crystal: 4 } },
  ] },
};
export const MODULE_ORDER = ['engine', 'tank', 'hull', 'cargo', 'hab', 'recycler', 'garden', 'rad', 'deflector', 'sensors', 'scoop'];

export const PHYS = {
  baseMass: 6,         // t, the bare scout
  fuelMass: 0.05,      // t per fuel unit
  cargoMass: 0.03,     // t per cargo unit
  rationMass: 0.01,
  turnRate: 2.9,       // rad/s for a light ship (heavy ships turn slower)
  retro: 0.45,         // reverse thrusters, as a fraction of main thrust
  borrow: 3,           // hold Shift inside a dashed ring: that body pulls 3× harder
  softLand: 12,        // touching ground slower than this = gentle touchdown
  crashK: 2.2,         // hull damage per u/day above softLand
  landMaxRel: 45,      // press L below this relative speed (inside the ring)
  shipR: 1.6,
  rockK: 0.0018,       // impact damage = k · rock mass · v²
  starHeat: 22,        // hull/day inside 2× a star's radius
};

export const LIFE = { drain: 0.1, starveGrace: 40 };            // rations/day in deep space
export const RAD = { helio: 0.004, galaxy: 0.012, void: 0.18, belt: 1.0, heal: 0.12, healBase: 0.6 };   // % dose per day
export const WARPS = [1, 4, 16, 64];
export const BASE = { extract: 0.12, cap: 240 };                // per extractor, per day
export const DEPOT = { build: 60, fuel: 0.7, rations: 0.08, fuelCap: 500, rationCap: 120, probeSpeed: 320 };
export const VOID_ROCKS = { meanGap: 25000 };   // a few chance meetings per crossing, at any speed
export const START = { fuel: 12, hull: 62, rations: 22, dose: 6, cargo: { iron: 4 } };
