// Homeward: fly anywhere, land, mine, build bases, grow your ship, and cross the
// Long Dark between two galaxies to reach Earth.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RES, ITEMS, RECIPES, BUILDINGS, MODULES, PHYS, LIFE, RAD, WARPS, DEPOT } from './config.js';
import { BODY, SYS, bodyPos, bodyVel, activeBodies, envAt, warpCap } from './universe.js';
import { newShip, stats, mass, deltaV, fuelForDv, turnRate, canAfford, spend, stow, cargoUsed } from './ship.js';
import { stepFlight, substep, predict, landCandidate, ringBody, threats, CLOUDS, HAZE } from './sim.js';
import { Rocks, rockRadius, rockMass } from './rocks.js';
import { Colony } from './colony.js';
import { FlightView } from './flightview.js';
import { SurfaceView, genDeposits } from './surface.js';
import { StarMap } from './map.js';
import { Nav, Lifeline, parkOrbit, launchDv, scoopSteer, orbitLow } from './nav.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { clamp, fmtNum, fmtDays, wrapAngle } from './util.js';

const SAVE = 'homeward-v1', CHECKPOINT = 'homeward-v1-landing';
const P = [0, 0], V = [0, 0], SC = {};
const AP_BACK = 25;   // speed the land autopilot flies back into a ring at, after braking outside it
const $ = (id) => document.getElementById(id);
const kc = (k) => `<span class="kc">${k}</span>`;

const OBJECTIVES = [
  { text: 'Walk to a pale-blue <b>ice</b> deposit and hold <b>E</b> to mine it', done: g => (g.stats.mined.ice || 0) >= 4 },
  { text: 'Press <b>C</b> and craft <b>Fuel</b> from the ice. It goes straight into your fuel tank', done: g => (g.stats.crafted.fuel || 0) >= 1 },
  { text: 'Press <b>B</b> and found a base: place a <b>Base hub</b>', done: g => Object.keys(g.colony.bases).length > 0 },
  { text: 'Build an <b>Extractor</b> on a deposit. It digs while you are away', done: g => (g.stats.built.extractor || 0) >= 1 },
  { text: 'Walk to your ship, press <b>E</b> and launch', done: g => g.stats.launches >= 1 },
  { text: 'Fly to <b>Tovan</b> (NEXT): the <b>Ship OS</b> panel on the right says each step. Inside its dashed ring press <b>L</b>', done: g => g.visited.size >= 2 },
  { text: 'Build a <b>Smelter</b> and a <b>Fabricator</b>, then craft <b>circuits</b> (<b>C</b>, anywhere on that world)', done: g => (g.stats.crafted.circuits || 0) >= 1 },
  { text: 'Install a ship upgrade: press <b>U</b> while landed', done: g => g.stats.upgrades >= 1 },
  { text: 'Open the map (<b>M</b>), click <b>Earth</b> and read the voyage planner', done: g => !!g.flags.planned },
  { text: 'Find uranium (Kesh, Cinder) and make <b>fuel rods</b> at an Enricher', done: g => (g.stats.crafted.rods || 0) >= 1 },
  { text: 'Reach <b>Lastlight</b>, the last star before the Long Dark', done: g => !!g.flags.lastlight },
  { text: 'Cross the <b>Long Dark</b> to the Milky Way', done: g => !!g.flags.milkyway },
  { text: 'Land on <b>Earth</b>', done: g => g.state === 'won' },
];

const DEATH = {
  star: ['Too close to the sun', 'Stars have no surface. Their heat starts at twice their radius.'],
  giant: ['Crushed in the clouds', 'Gas giants have no surface. Skim them high with a gas scoop; never dive.'],
  crash: ['You hit the ground too fast', 'Press L inside a planet\'s ring: the autopilot brakes and lands under power. Or touch down slower than 12.'],
  rock: ['Hit by a rock', 'At high speed even a pebble is deadly. Radar gives you time to dodge; a deflector vaporises rocks.'],
  starved: ['You ran out of rations', 'In deep space you eat. A bigger pantry, a recycler and a sky garden keep you fed on long crossings.'],
  radiation: ['Radiation sickness', 'The galaxy rims and the void are hot. Shielding blocks it; resting at a base or depot heals it.'],
};

class Game {
  constructor() {
    const canvas = $('view');
    let renderer;
    try {
      renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    } catch (e) { $('nogl').hidden = false; return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    this.flight = new FlightView();
    this.surface = new SurfaceView();
    // the scene is drawn into this target; it needs a stencil buffer (surface.js masks the
    // focus ring out where the astronaut is)
    const pr = renderer.getPixelRatio();
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr,
      { type: THREE.HalfFloatType, stencilBuffer: true }));
    this.renderPass = new RenderPass(this.flight.scene, this.flight.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.8, 0.5, 0.22);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.input = new Input(canvas);
    this.sfx = new Sfx();
    this.ui = new UI(this);
    this.map = new StarMap(this);
    this.pred = { pts: new Float64Array(2000), n: 0 };
    this.nav = new Nav();
    this.lifeline = new Lifeline();
    this.iceDeps = {};
    this.threatList = [];
    this.real = 0;
    this.frames = 0;
    this.fresh();
    this.state = 'title';
    this.titleScreen();
    this.wireScreens();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing()) this.save(); });
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
    window.game = this;
    window.HW = { BODY, SYS, bodyPos, bodyVel, envAt };
  }

  // ------------------------------------------------------------ state
  fresh() {
    this.t = 0;
    this.worldSeed = 0;      // 0: the classic deposit layout; startNew() rolls a new one (see genDeposits)
    this.iceDeps = {};
    this.ship = newShip();
    this.colony = new Colony();
    this.rocks = new Rocks();
    this.landed = null;
    this.surfaces = {};
    this.visited = new Set();
    this.stats = { mined: {}, crafted: {}, built: {}, upgrades: 0, launches: 0, distance: 0, maxSpeed: 0, probes: 0 };
    this.flags = {};
    this.warpIdx = 0;
    this.waypointBody = BODY.tovan;
    this.thrustDv = [0, 0];
    this.autopilot = null;
    this.nav.reset();
    this.lifeline.reset();
    this.bodies = [];
    this.nearD = Infinity;
    this.starve = 0;
    this.objIdx = 0;
    this.seenThreats = new WeakSet();
    this.refreshStats();
  }

  refreshStats() {
    this.st = stats(this.ship);
    this.turnRate = turnRate(this.ship, this.st);
    this.flight.setShip(this.ship.modules);
  }

  playing() { return this.state === 'flight' || this.state === 'surface'; }
  landedBody() { return this.landed ? BODY[this.landed] : null; }
  landedBase() { return this.state === 'surface' && this.landed ? this.colony.base(this.landed) : null; }
  surfaceState(id) { return this.surfaces[id] || (this.surfaces[id] = { mined: {} }); }

  objective() {
    while (this.objIdx < OBJECTIVES.length && OBJECTIVES[this.objIdx].done(this)) {
      this.objIdx++;
      if (this.frames > 5 && this.objIdx < OBJECTIVES.length) { this.ui.log('Objective complete', '#7dff9a'); this.sfx.craft(); }
    }
    return OBJECTIVES[Math.min(this.objIdx, OBJECTIVES.length - 1)].text;
  }

  toastMsg(t, c) { this.ui.toast(t, c); }

  // ------------------------------------------------------------ screens
  wireScreens() {
    const on = (id, fn) => $(id).addEventListener('click', () => { this.sfx.ui(); fn(); });
    on('btnNew', () => this.showIntro());
    on('btnContinue', () => this.loadGame(SAVE));
    on('btnBegin', () => this.startNew());
    on('btnResume', () => this.setPaused(false));
    on('btnHelp', () => this.showHelp(true));
    on('btnHelpClose', () => this.showHelp(false));
    on('btnTow', () => this.tow());
    on('btnQuit', () => { this.save(); this.setPaused(false); this.titleScreen(); });
    on('btnCheckpoint', () => this.loadGame(CHECKPOINT));
    on('btnNew2', () => this.showIntro());
    on('btnKeep', () => { $('scrWon').hidden = true; this.state = 'surface'; this.flags.wonSeen = true; $('hud').hidden = false; });
    on('btnNew3', () => this.showIntro());
    on('btnLaunch', () => this.launch());
    on('btnStay', () => this.launchCard(false));
    on('btnNavGo', () => this.navIntro(false));
    on('soundNote', () => this.toggleSound());
    this.soundLabel();
  }

  // the sound button is the only way sound comes on (and off again)
  toggleSound() {
    this.sfx.setOn(!this.sfx.on);
    this.sfx.ui();
    this.soundLabel();
  }
  soundLabel() { $('soundNote').textContent = this.sfx.on ? '♪ Sound on · click to mute' : '♪ Sound off · click to turn on'; }

  hideScreens() { for (const id of ['scrTitle', 'scrIntro', 'scrPause', 'scrDead', 'scrWon', 'scrHelp', 'scrNav', 'soundNote']) $(id).hidden = true; }

  titleScreen() {
    this.state = 'title';
    this.hideScreens();
    this.ui.close();
    this.map.toggle(false);
    this.launchCard(false);
    $('hud').hidden = true;
    $('scrTitle').hidden = false;
    $('btnContinue').hidden = !localStorage.getItem(SAVE);
    $('soundNote').hidden = false;
    this.fresh();
    this.surface.leave();
    this.sfx.ambience('space');
    this.renderPass.scene = this.flight.scene; this.renderPass.camera = this.flight.camera;
    this.flight.zoom = this.flight.zoomT = 520;
    this.bloom.threshold = 0.22; this.bloom.strength = 0.8;
    document.body.className = 'm-title';
  }

  showIntro() {
    this.hideScreens();
    $('scrIntro').hidden = false;
    $('hud').hidden = true;
    this.state = 'intro';
  }

  startNew() {
    this.hideScreens();
    this.fresh();
    this.worldSeed = 1 + Math.floor(Math.random() * 2147483646);   // every new game: its own deposits
    try { localStorage.removeItem(CHECKPOINT); } catch { /* ignore */ }
    const mirr = BODY.mirr;
    this.land(mirr, true);
    this.ui.toast('Mirr · day 0', '#9fdcff');
    this.ui.log('Your fold jump failed. The hull is cracked and the tank is nearly dry.', '#ffb24a');
  }

  setPaused(p) {
    if (!this.playing() && !this.paused) return;
    this.paused = p;
    $('scrPause').hidden = !p;
    $('soundNote').hidden = !p;
    $('btnTow').hidden = !(this.state === 'flight');
    if (!p) $('scrHelp').hidden = true;
  }

  showHelp(on) {
    $('scrHelp').hidden = !on;
    if (on) {
      this.helpFromPause = !$('scrPause').hidden;
      $('scrPause').hidden = true;
      if (this.playing()) this.paused = true;
    } else if (this.helpFromPause) $('scrPause').hidden = false;
    else this.paused = false;
  }

  launchCard(on) {
    const el = $('launch');
    if (!on) { el.hidden = true; this.launchOpen = false; return; }
    const b = this.landedBody();
    const cost = this.launchCost();
    const ok = this.ship.fuel >= cost;
    $('launchTitle').textContent = `Launch from ${b.name}`;
    $('launchText').innerHTML = ok
      ? `Reaching orbit costs <b>${Math.ceil(cost)} fuel</b>. You have ${Math.floor(this.ship.fuel)}.`
      : `Reaching orbit costs <b>${Math.ceil(cost)} fuel</b> and you only have ${Math.floor(this.ship.fuel)}. Mine ice and craft Fuel (${kc('C')}).`;
    $('btnLaunch').disabled = !ok;
    el.hidden = false;
    this.launchOpen = true;
  }

  // ------------------------------------------------------------ save / load
  toJSON() {
    const sv = this.surface;
    return {
      v: 1, t: this.t, worldSeed: this.worldSeed, ship: this.ship, landed: this.landed,
      player: this.state === 'surface' && sv.pu ? { u: sv.pu.toArray(), f: sv.pf.toArray() } : null,
      colony: this.colony.toJSON(), surfaces: this.surfaces, visited: [...this.visited], stats: this.stats,
      flags: this.flags, waypoint: this.waypointBody?.id || null, mined: [...this.rocks.mined], objIdx: this.objIdx,
    };
  }

  save(key = SAVE) {
    if (!this.playing()) return;
    try { localStorage.setItem(key, JSON.stringify(this.toJSON())); } catch { /* quota / private mode */ }
  }

  loadGame(key) {
    let d;
    try { d = JSON.parse(localStorage.getItem(key)); } catch { d = null; }
    if (!d) { this.ui.toast('No save found', '#ff4d61'); return; }
    this.hideScreens();
    this.fresh();
    this.worldSeed = d.worldSeed || 0;      // saves from before random worlds keep the classic layout
    this.t = d.t;
    Object.assign(this.ship, d.ship);
    this.ship.modules = { ...this.ship.modules, ...d.ship.modules };
    this.colony = new Colony(d.colony);
    this.surfaces = d.surfaces || {};
    this.visited = new Set(d.visited || []);
    this.stats = { ...this.stats, ...d.stats };
    this.flags = d.flags || {};
    this.waypointBody = d.waypoint ? BODY[d.waypoint] : null;
    this.rocks.setMined(d.mined);
    this.objIdx = d.objIdx || 0;
    this.refreshStats();
    if (d.landed) {
      this.land(BODY[d.landed], true);
      if (d.player) { this.surface.pu.fromArray(d.player.u); this.surface.pf.fromArray(d.player.f); this.surface.reorth(); }
    } else this.enterFlight();
    this.ui.toast(`Day ${Math.floor(this.t)}`, '#5fe3ff');
  }

  // ------------------------------------------------------------ transitions
  enterFlight() {
    this.state = 'flight';
    this.landed = null;
    this.surface.leave();
    this.renderPass.scene = this.flight.scene; this.renderPass.camera = this.flight.camera;
    this.bloom.threshold = 0.22; this.bloom.strength = 0.8;
    this.flight.zoom = 40; this.flight.zoomT = 75;
    this.flight.lastX = this.ship.x; this.flight.lastZ = this.ship.z;
    $('hud').hidden = false;
    this.paused = false;
    this.autopilot = null;
    this.landCand = null;
    this.nav.reset();
    this.lifeline.reset();
    this.sfx.ambience('space');
  }

  launchCost() { return fuelForDv(this.ship, this.st, launchDv(this.landedBody())); }

  launch() {
    const b = this.landedBody();
    if (!b) return;
    const cost = this.launchCost();
    if (this.ship.fuel < cost) { this.launchCard(true); return; }
    this.launchCard(false);
    this.ship.fuel -= cost;
    // parking orbit (see parkOrbit). The old 2R prograde orbit around Mirr fell back onto
    // the surface within a week.
    const s = this.ship, o = parkOrbit(b, this.t);
    s.x = o.x; s.z = o.z; s.vx = o.vx; s.vz = o.vz; s.heading = o.heading;
    this.stats.launches++;
    this.enterFlight();
    if (this.waypointBody === b) this.waypointBody = null;
    this.sfx.launch();
    this.flash('#fff', 0.35);
    this.save();
    if (!this.flags.navIntro) this.navIntro(true);
  }

  // one-time briefing on the first launch: how to get to another world
  navIntro(on) {
    $('scrNav').hidden = !on;
    this.paused = on;
    if (!on) { this.flags.navIntro = true; this.input.consume('Space', 'Enter', 'Escape'); }
  }

  land(b, quiet = false) {
    this.state = 'surface';
    this.autopilot = null;
    this.landed = b.id;
    this.visited.add(b.id);
    this.warpIdx = 0;
    const s = this.ship;
    bodyPos(b, this.t, P); bodyVel(b, this.t, V);
    s.x = P[0]; s.z = P[1]; s.vx = V[0]; s.vz = V[1];
    this.surface.enter(this, b);
    this.renderPass.scene = this.surface.scene; this.renderPass.camera = this.surface.camera;
    this.bloom.threshold = 0.92; this.bloom.strength = 0.35;
    this.ui.close();
    this.map.toggle(false);
    $('hud').hidden = false;
    this.paused = false;
    this.env = envAt(s.x, s.z);
    this.sfx.ambience('surface');
    if (b.sys.id === 'lastlight') this.flags.lastlight = true;
    if (b.sys.galaxy === 'milkyway') this.flags.milkyway = true;
    if (this.waypointBody === b) this.waypointBody = null;
    if (b.target) { this.win(); return; }
    if (!quiet) {
      this.sfx.land();
      this.ui.toast(`Landed on ${b.name}`, '#7dff9a');
      if (this.colony.depotOnline(b.id, this.t)) this.ui.log('Your robots\' depot is here. Press <b>E</b> at it to refuel and restock.', '#ffd98a');
    }
    this.save();
    this.save(CHECKPOINT);
  }

  touchdown(b, rel) {
    if (!b.landable) return;
    if (rel > PHYS.softLand) {
      this.damage((rel - PHYS.softLand) * PHYS.crashK, 'crash');
      if (this.state !== 'flight') return;
      this.ui.log(`Hard landing at ${Math.round(rel)}. Hull damaged.`, '#ff4d61');
    }
    this.land(b);
  }

  autoLand(force = false) {
    const lc = this.landCand;
    if (!lc) { this.ui.toast('Fly inside a planet\'s dashed ring to land', '#ff4d61'); return; }
    if (!force && lc.rel > PHYS.landMaxRel) { this.ui.toast(`Too fast: ${Math.round(lc.rel)} (need under ${PHYS.landMaxRel})`, '#ff4d61'); return; }
    const cost = this.landCost(lc);
    if (this.ship.fuel < cost) { this.ui.toast(`Need ${Math.ceil(cost)} fuel to land`, '#ff4d61'); return; }
    this.ship.fuel -= cost;
    this.flash('#fff', 0.25);
    this.land(lc.body);
  }

  landCost(lc) { return fuelForDv(this.ship, this.st, lc.rel + 0.6 * Math.sqrt(lc.body.GM / lc.body.R)); }

  // can you get fuel on world b? Ice still in the ground, a base with ice in store or an
  // extractor on ice, or a robot depot. The Ship OS's lifeline plans around these.
  fuelAt(b) {
    if (!b || !b.landable) return false;
    if (this.colony.depotOnline(b.id, this.t)) return true;
    const base = this.colony.bases[b.id];
    if (base && ((base.storage.ice || 0) >= 2 || base.buildings.some(x => x.type === 'extractor' && x.res === 'ice'))) return true;
    return this.iceLeft(b) >= 2;
  }

  iceLeft(b) {
    const deps = this.iceDeps[b.id] || (this.iceDeps[b.id] = genDeposits(b, this.worldSeed).map((d, i) => [i, d.amount, d.type]).filter(d => d[2] === 'ice'));
    const mined = this.surfaces[b.id]?.mined || {};
    let n = 0;
    for (const [i, a] of deps) n += mined[i] ?? a;
    return n;
  }

  // what the L autopilot will do from here, and the fuel it needs. If the ship is too
  // fast to stop inside the ring (turning round + braking takes more room than is left
  // ahead of it), it brakes outside the ring and flies back in at AP_BACK.
  landNeed(lc) {
    if (lc.rel <= PHYS.landMaxRel) return { out: false, fuel: this.landCost(lc) };
    const a = this.st.thrust / mass(this.ship, this.st), goal = PHYS.landMaxRel - 3, v = lc.rel;
    const stop = v * Math.PI / this.turnRate + (v * v - goal * goal) / (2 * a);
    // how much ring is left ahead: where the current relative course leaves it
    const b = lc.body, s = this.ship;
    bodyPos(b, this.t, P); bodyVel(b, this.t, V);
    const px = s.x - P[0], pz = s.z - P[1], ux = (s.vx - V[0]) / v, uz = (s.vz - V[1]) / v;
    const pu = px * ux + pz * uz, ahead = -pu + Math.sqrt(Math.max(0, pu * pu - (px * px + pz * pz) + b.ring * b.ring));
    const out = stop > ahead;
    const extra = 0.6 * Math.sqrt(lc.body.GM / lc.body.R);
    const fuel = out
      ? fuelForDv(this.ship, this.st, v + AP_BACK) + fuelForDv(this.ship, this.st, AP_BACK + extra)
      : fuelForDv(this.ship, this.st, v - goal) + fuelForDv(this.ship, this.st, goal + extra);
    return { out, fuel };
  }

  // ------------------------------------------------------------ autopilot
  // L / Space: land. Slow enough → land now. Too fast → the autopilot turns the ship
  // around, brakes, and lands as soon as it's under the limit.
  landKey() {
    if (this.autopilot?.mode === 'land') { this.autopilotOff('Landing cancelled: you have the controls'); return; }
    const ap = this.autopilot;
    if (ap?.mode === 'scoop') {
      if (ap.mode === 'scoop') this.autopilotOff(ap.safe ? `Autopilot off: your orbit stays in ${ap.body.name}'s helium layer` : 'Autopilot off: you have the controls');
      else this.autopilotOff('Autopilot off: you have the controls');
      return;
    }
    const lc = this.landCand;
    // a gas giant to skim: when there's nothing to land on, or the giant is your waypoint
    // (inside one of its moons' rings, L still means the giant you're heading for)
    const gb = this.scoopBody();
    if (gb && (!lc || (this.waypointBody === gb && lc.body !== gb))) { this.scoopKey(gb); return; }
    if (!lc) {
      this.ui.toast('To land, fly inside a world\'s dashed ring first (the Ship OS panel shows how)', '#ff4d61');
      this.sfx.ui();
      return;
    }
    if (lc.rel <= PHYS.landMaxRel) { this.autoLand(); return; }
    const need = this.landNeed(lc);
    if (this.ship.fuel < need.fuel) {
      this.ui.toast(`Braking${need.out ? ', coming back' : ''} and landing needs ~${Math.ceil(need.fuel)} fuel, you have ${Math.floor(this.ship.fuel)}`, '#ff4d61');
      this.sfx.ui();
      return;
    }
    this.engage('land', lc.body, lc.rel);
    if (need.out) this.ui.log(`Too fast to stop inside the ring: the autopilot brakes outside it, then flies back in`, '#8796b6');
  }

  // the gas giant L would skim: the one whose ring you're in, or your waypoint giant once
  // you're within twice its ring (engaging early gives the autopilot room to shape the
  // approach: a steep, fast dive can't be pulled out of from inside the ring)
  scoopBody() {
    const rb = this.ringBody, wp = this.waypointBody;
    if (rb && rb.kind === 'giant') return rb;
    if (wp && wp.kind === 'giant' && this.bodies.includes(wp)) {
      bodyPos(wp, this.t, P);
      if (Math.hypot(this.ship.x - P[0], this.ship.z - P[1]) < wp.ring * 2) return wp;
    }
    return null;
  }

  // L / Space near a gas giant: the scoop autopilot takes the ship down into the helium
  // layer (the drag-free haze above the clouds) and circles there until the hold is full.
  // It engages even on a low tank: then it only burns to keep the ship out of the clouds.
  scoopKey(b) {
    const s = this.ship, st = this.st;
    const no = (msg) => { this.ui.toast(msg, '#ff4d61'); this.sfx.ui(); };
    if (!st.scoop) { no(`${b.name} is a gas giant: no ground to land on. A gas scoop (U, while landed) lets you skim it for helium-3`); return; }
    if (cargoUsed(s) >= st.cargoCap - 0.5) { no('Hold full: no room for helium-3'); return; }
    const reserve = this.scoopReserve(b) ?? Math.max(s.fuel * 0.3, 2 * this.climbFuel(b));
    this.autopilot = { mode: 'scoop', body: b, rel: 0, reserve, firing: false, safe: false, low: false, where: 'down' };
    if (this.warpIdx > 0) this.warpIdx = 0;
    this.sfx.ui();
    if (s.fuel <= reserve) this.ui.log(`Scoop autopilot on, but fuel (${Math.floor(s.fuel)}) is at the ~${Math.ceil(reserve)} you need to get back to fuel: it only burns to keep you out of ${b.name}'s clouds.`, '#ffb24a');
    else this.ui.log(`Scoop autopilot: down to <b>${b.name}</b>'s helium layer to scoop helium-3. It keeps ~${Math.ceil(reserve)} fuel to get back to fuel.`, '#ff7ad9');
  }

  // fuel to keep while skimming: the lifeline's cheapest trip to fuel +10%, plus a margin
  // for leaving the giant's deep well (null until the lifeline knows one)
  scoopReserve(b) {
    const o = this.lifeline.ready ? this.lifeline.opts[0] : null;
    return o ? o.fuel * 1.1 + this.climbFuel(b) : null;
  }

  climbFuel(b) { return fuelForDv(this.ship, this.st, 0.6 * Math.sqrt(b.GM / b.R)); }

  // HUD words for flying a gas giant by hand: where your orbit's low point lies
  lowPoint(b) {
    const o = orbitLow(b, this.t, this.ship, SC), lp = o.rp / b.R, n = `low point ${lp.toFixed(2)} R`;
    if (lp < 1) return `<span class="bad">${n}: crash course</span>`;
    if (lp < CLOUDS) return `<span class="bad">${n}: in the clouds (drag)</span>`;
    if (lp <= HAZE) return `<span class="ok">${n}: in the helium layer</span>`;
    return `${n}: above the helium layer (${CLOUDS}–${HAZE} R)`;
  }

  // one physics substep (h game days) of the scoop autopilot. It runs inside the physics
  // loop, so a slow frame or time warp can't make it miss a burn on the way down.
  flyScoop(h) {
    const ap = this.autopilot, s = this.ship, st = this.st, b = ap.body;
    // deep in a giant's well, the cost of getting away swings with where you are on the
    // orbit: follow it down at once, but up only slowly
    const want = this.scoopReserve(b);
    if (want != null) ap.reserve = want < ap.reserve ? want : ap.reserve + (want - ap.reserve) * (1 - Math.exp(-h / 20));
    const c = scoopSteer(b, this.t, s, st.thrust / mass(s, st), ap, SC);
    ap.safe = c.safe;
    ap.where = c.r > b.R * HAZE ? 'down' : c.r < b.R * CLOUDS ? 'up' : 'in';
    if (c.r > b.ring * 2.3) { this.autopilotOff(`Too far from ${b.name}: autopilot off`); return 0; }
    const full = cargoUsed(s) >= st.cargoCap - 0.05, low = ap.low = s.fuel <= ap.reserve;
    if (c.safe && (full || low)) {
      // done: the orbit in the layer is stable, so the ship can simply stay
      this.autopilot = null;
      const o = this.lifeline.opts[0], he = Math.floor(s.cargo.helium3 || 0);
      this.ui.toast(full ? `Hold full · orbiting in ${b.name}'s helium layer` : `Fuel at the reserve · orbiting in ${b.name}'s helium layer`, '#7dff9a'); this.sfx.ui();
      this.ui.log(`${full ? 'Hold full' : `Fuel down to what getting back to ${o ? o.body.name : 'fuel'} needs`}: ${he} helium-3 aboard. Your orbit in the helium layer is stable (no drag up there), so stay as long as you like. Set a waypoint (M) and follow the Ship OS.`, '#ff7ad9');
      return 0;
    }
    if (s.fuel <= 0) { this.autopilotOff('Out of fuel: autopilot off'); return 0; }
    // burn off the velocity error (with a little hysteresis). At the reserve it only burns
    // when the orbit would dip into the clouds: getting home matters more than the gas
    let fire = ap.firing = c.err > (ap.firing ? 0.6 : 2);
    if (low && c.rp >= b.R * 1.42) fire = false;
    const aligned = this.steerTo(fire ? Math.atan2(c.ez, c.ex) : Math.atan2(c.pz, c.px), h);
    return fire && aligned ? 1 : 0;
  }

  // N: set course for the cheapest world you can still refuel at
  refuelKey() {
    const lf = this.lifeline, o = lf.opts[0];
    if (!o) { this.ui.toast(lf.ready && lf.navs.length ? 'No world with fuel is within reach' : 'Still checking where you could refuel…', '#ff4d61'); this.sfx.ui(); return; }
    this.waypointBody = o.body;
    this.ui.toast(`Waypoint: ${o.body.name} · ~${Math.ceil(o.fuel)} fuel to get there and land`, '#ffb24a');
    this.sfx.ui();
  }

  // R: brake against the world whose ring you're in, then hand the controls back
  brakeKey() {
    if (this.autopilot) { this.autopilotOff('Autopilot off: you have the controls'); return; }
    const b = this.landCand?.body || this.ringBody;
    if (!b) { this.ui.toast('R brakes against a world: fly into its dashed ring first', '#ff4d61'); this.sfx.ui(); return; }
    bodyVel(b, this.t, V);
    const rel = Math.hypot(this.ship.vx - V[0], this.ship.vz - V[1]);
    if (rel <= PHYS.landMaxRel * 0.6) { this.ui.toast(`Already slow: ${Math.round(rel)} relative to ${b.name}${b.landable ? ' · L lands' : ''}`, '#7dff9a'); return; }
    if (this.ship.fuel <= 0) { this.ui.toast('No fuel to brake with', '#ff4d61'); return; }
    this.engage('brake', b, rel);
  }

  engage(mode, body, rel) {
    this.autopilot = { mode, body, rel };
    if (this.warpIdx > 0) this.warpIdx = 0;
    this.sfx.ui();
    this.ui.log(mode === 'land' ? `Autopilot: braking, then landing on <b>${body.name}</b>` : `Autopilot: braking against <b>${body.name}</b>`, '#7dff9a');
  }

  autopilotOff(msg) {
    this.autopilot = null;
    if (msg) this.ui.toast(msg, '#8796b6');
  }

  // turn toward a heading at the ship's turn rate; true once pointing there
  steerTo(want, dt) {
    const s = this.ship, d = wrapAngle(want - s.heading);
    s.heading += clamp(d, -this.turnRate * dt, this.turnRate * dt);
    return Math.abs(wrapAngle(want - s.heading)) < 0.12;
  }

  // one frame of autopilot. It steers the ship's velocity (relative to the body) toward
  // a goal: zero while braking, or a gentle AP_BACK toward the world when a fast pass
  // carried the ship out of the ring. It burns once the nose points the right way.
  flyAutopilot(dt) {
    const ap = this.autopilot, s = this.ship, b = ap.body;
    bodyPos(b, this.t, P); bodyVel(b, this.t, V);
    const dx = s.x - P[0], dz = s.z - P[1], d = Math.hypot(dx, dz);
    // braking keeps working outside the ring (a fast entry carries the ship out before
    // it can turn around); only give up once it's well clear of the world
    if (d > b.ring * 8) { this.autopilotOff(`Too far from ${b.name}: autopilot off`); return 0; }
    const inRing = this.landCand?.body === b;
    const rvx = s.vx - V[0], rvz = s.vz - V[1], rel = ap.rel = Math.hypot(rvx, rvz);
    if (ap.mode === 'brake' && rel <= PHYS.landMaxRel * 0.6) {
      this.autopilot = null;
      this.ui.toast(`Braked to ${Math.round(rel)} relative${b.landable ? ' · L lands' : ''}`, '#7dff9a'); this.sfx.ui();
      return 0;
    }
    if (ap.mode === 'land' && inRing && rel <= PHYS.landMaxRel - 3) { this.autopilot = null; this.autoLand(); return 0; }
    if (s.fuel <= 0) { this.autopilotOff('Out of fuel: autopilot off'); return 0; }
    // still braking but about to hit the ground: land right now, at whatever it costs
    const closing = -(rvx * dx + rvz * dz) / d;
    if (ap.mode === 'land' && inRing && closing > 0 && (d - b.R) / closing < 0.8) {
      this.autopilot = null;
      this.autoLand(true);
      return 0;
    }
    let gx = 0, gz = 0;
    if (ap.mode === 'land' && !inRing && rel < PHYS.landMaxRel) { gx = -dx / d * AP_BACK; gz = -dz / d * AP_BACK; }
    const ex = gx - rvx, ez = gz - rvz;
    if (Math.hypot(ex, ez) < 4) return 0;   // on its way back in: coast
    return this.steerTo(Math.atan2(ez, ex), dt) ? 1 : 0;
  }

  damage(amount, cause) {
    const a = amount * (1 - this.st.armor);
    this.ship.hull -= a;
    if (a > 2) { this.flight.shake = Math.min(1.5, (this.flight.shake || 0) + a / 30); this.flash('#ff4d61', Math.min(0.5, a / 60)); }
    if (this.ship.hull <= 0) { this.ship.hull = 0; this.die(cause); }
  }

  hitRock(rk, rel) {
    const s = this.ship;
    if (rel < 8) {
      // a gentle bump: match the rock's motion and drift apart
      const dx = s.x - rk.x, dz = s.z - rk.z, d = Math.hypot(dx, dz) || 1;
      s.vx = rk.vx + dx / d * 3; s.vz = rk.vz + dz / d * 3;
      return;
    }
    const cost = 15 * rk.size;
    if (this.st.deflPool > 0 && s.shield >= cost) {
      s.shield -= cost;
      this.rocks.remove(rk);
      this.flight.flashShield();
      this.sfx.deflect();
      this.ui.log(`Deflector vaporised a rock (−${cost} charge)`, '#5fe3ff');
      return;
    }
    const dmg = PHYS.rockK * rockMass(rk) * rel * rel;
    this.rocks.remove(rk);
    this.sfx.impact(dmg > 30);
    this.ui.log(`Rock impact at ${Math.round(rel)}: −${Math.round(dmg * (1 - this.st.armor))} hull`, '#ff4d61');
    this.damage(dmg, 'rock');
  }

  scoop(b, amount) {
    const left = stow(this, 'helium3', amount);
    this.stats.mined.helium3 = (this.stats.mined.helium3 || 0) + amount - left;
    this.scooping = left < amount;
    this.scoopFull = !this.scooping;
  }

  die(cause) {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.paused = false;
    this.ui.close();
    this.map.toggle(false);
    this.launchCard(false);
    this.sfx.engine(0); this.sfx.borrow(false); this.sfx.mining(false);
    this.sfx.die();
    const [t, x] = DEATH[cause] || ['Lost', ''];
    $('deathTitle').textContent = t;
    $('deathText').textContent = x;
    $('deathDay').textContent = `Day ${Math.floor(this.t)} · ${this.visited.size} worlds visited`;
    $('btnCheckpoint').hidden = !localStorage.getItem(CHECKPOINT);
    $('hud').hidden = true;
    $('scrDead').hidden = false;
    this.flash('#ff4d61', 0.6);
  }

  win() {
    this.state = 'won';
    this.sfx.win();
    this.flags.won = true;
    const s = this.ship.modules;
    const kind = s.engine >= 3 ? 'Lattice sprinter' : s.engine === 2 ? (s.hab >= 2 ? 'Fusion ark' : 'Fusion runner') : 'Slow ark';
    const st = [
      [Math.floor(this.t), 'days'], [this.visited.size, 'worlds landed on'], [fmtNum(this.stats.distance), 'units flown'],
      [this.stats.upgrades, 'upgrades'], [Object.keys(this.colony.bases).length, 'bases'], [this.stats.probes, 'robot probes'],
    ];
    $('wonKind').textContent = kind;
    $('wonStats').innerHTML = st.map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
    $('hud').hidden = true;
    $('scrWon').hidden = false;
    try { localStorage.removeItem(SAVE); } catch { /* ignore */ }
  }

  // rescue from a soft-lock (no fuel, drifting): costs time and cargo
  tow() {
    const vis = [...this.visited].map(id => BODY[id]).filter(b => b && !b.target);
    if (!vis.length) return;
    const s = this.ship;
    let best = vis[0], bd = Infinity;
    for (const b of vis) { bodyPos(b, this.t, P); const d = Math.hypot(P[0] - s.x, P[1] - s.z); if (d < bd) { bd = d; best = b; } }
    for (const k in s.cargo) s.cargo[k] = Math.floor(s.cargo[k] * 0.6);
    this.t += 150 + bd / 200;
    s.dose = Math.min(95, s.dose + 5);
    this.setPaused(false);
    this.land(best, true);
    this.ui.toast(`Towed to ${best.name}`, '#ffb24a');
    this.ui.log(`A salvage drone dragged you to ${best.name}. It kept 40% of your cargo as payment.`, '#ffb24a');
  }

  flash(color, a) {
    const el = $('flash');
    el.style.background = color;
    el.style.setProperty('--a', a);
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }

  // ------------------------------------------------------------ actions from the panel / map
  action(a, k, n) {
    if (a === 'craft') this.craft(k, n);
    else if (a === 'install') this.install(k);
    else if (a === 'build') this.startBuild(k);
    else if (a === 'load') this.moveAll(true);
    else if (a === 'unload') this.moveAll(false);
    else if (a === 'take') this.transfer(k, n, true);
    else if (a === 'store') this.transfer(k, n, false);
    else if (a === 'depot') this.takeDepot();
    this.ui.dirty();
  }

  craft(id, n = 1) {
    const r = RECIPES.find(x => x.id === id);
    if (!r) return;
    if (r.at && !(this.state === 'surface' && this.colony.has(this.landed, r.at))) return;
    const s = this.ship, st = this.st;
    let made = 0, why = '';
    for (let i = 0; i < n; i++) {
      if (!canAfford(this, r.in)) { why = why || 'Not enough materials'; break; }
      if (r.out.fuel && s.fuel >= st.tankCap - 0.5) { why = 'Fuel tank is full'; break; }
      if (r.out.rations && s.rations >= st.habCap - 0.5) { why = 'Pantry is full'; break; }
      if (r.out.hull && s.hull >= st.hullMax - 0.5) { why = 'Hull is already whole'; break; }
      spend(this, r.in);
      for (const [k, v] of Object.entries(r.out)) {
        if (k === 'fuel') s.fuel = Math.min(st.tankCap, s.fuel + v);
        else if (k === 'rations') s.rations = Math.min(st.habCap, s.rations + v);
        else if (k === 'hull') s.hull = Math.min(st.hullMax, s.hull + v);
        else if (stow(this, k, v) > 0) { why = 'Hold is full'; }
      }
      made++;
    }
    if (made) {
      this.stats.crafted[id] = (this.stats.crafted[id] || 0) + made;
      this.sfx.craft();
      const out = Object.entries(r.out).map(([k, v]) => `+${v * made} ${RES[k].name}`).join(', ');
      this.ui.log(`Crafted ${out}`, RES[Object.keys(r.out)[0]].color);
    } else if (why) { this.ui.toast(why, '#ff4d61'); }
  }

  install(key) {
    if (this.state !== 'surface') { this.ui.toast('Land first to install modules', '#ff4d61'); return; }
    const lv = this.ship.modules[key], next = MODULES[key].levels[lv + 1];
    if (!next || !canAfford(this, next.cost)) return;
    spend(this, next.cost);
    const oldMax = this.st.hullMax;
    this.ship.modules[key]++;
    this.refreshStats();
    if (this.st.hullMax > oldMax) this.ship.hull += this.st.hullMax - oldMax;
    if (key === 'deflector') this.ship.shield = this.st.deflPool;
    this.stats.upgrades++;
    this.surface.setShip(this.ship.modules);
    this.sfx.upgrade();
    this.ui.toast(next.name, '#5fe3ff');
    this.ui.log(`Installed <b>${next.name}</b>: ${next.info}`, '#5fe3ff');
  }

  startBuild(type) {
    if (this.state !== 'surface') return;
    this.ui.close();
    this.surface.startPlacing(type);
    this.placing = type;
  }

  confirmPlace() {
    const pl = this.surface.placement;
    if (!pl) return;
    const def = BUILDINGS[pl.type];
    if (!pl.ok) { this.ui.toast(pl.why, '#ff4d61'); this.sfx.alert(); return; }
    if (!canAfford(this, def.cost)) { this.ui.toast('Not enough materials', '#ff4d61'); return; }
    if (pl.type !== 'hub' && !this.colony.base(this.landed)) { this.ui.toast('Found a base hub first', '#ff4d61'); return; }
    spend(this, def.cost);
    const base = this.colony.found(this.landed);
    const bd = { type: pl.type, u: pl.u.toArray(), q: pl.q };
    if (pl.dep) { bd.dep = pl.dep.idx; bd.res = pl.dep.type; }
    base.buildings.push(bd);
    this.surface.addBuilding(bd);
    this.surface.stopPlacing();
    this.placing = null;
    this.stats.built[pl.type] = (this.stats.built[pl.type] || 0) + 1;
    this.sfx.build();
    this.ui.toast(def.name, '#7dff9a');
    if (pl.type === 'hub') this.ui.log('Base founded. Its bunk heals radiation; extractors fill its storage. Press <b>I</b> to see and move what is stored where.', '#7dff9a');
  }

  // move up to n of one item between the ship's hold and this world's base storage
  transfer(k, n, toShip) {
    const base = this.landedBase();
    if (!base || !RES[k]) return 0;
    const s = this.ship;
    const [from, to] = toShip ? [base.storage, s.cargo] : [s.cargo, base.storage];
    let amt = Math.min(n, from[k] || 0);
    if (toShip) amt = Math.min(amt, this.st.cargoCap - cargoUsed(s));
    if (amt <= 1e-9) {
      this.ui.toast(toShip && (base.storage[k] || 0) > 0 ? 'Hold is full' : `No ${RES[k].name} to move`, '#ff4d61');
      return 0;
    }
    to[k] = (to[k] || 0) + amt;
    from[k] -= amt;
    if (from[k] <= 1e-9) delete from[k];
    this.sfx.ui();
    return amt;
  }

  moveAll(toShip) {
    const base = this.landedBase();
    if (!base) return;
    let moved = 0;
    if (toShip) {
      for (const k of ITEMS) {
        const n = Math.floor(base.storage[k] || 0);
        if (n < 1) continue;
        const free = Math.floor(this.st.cargoCap - cargoUsed(this.ship));
        const take = Math.min(n, free);
        if (take <= 0) break;
        this.ship.cargo[k] = (this.ship.cargo[k] || 0) + take;
        base.storage[k] -= take;
        if (base.storage[k] <= 1e-9) delete base.storage[k];
        moved += take;
      }
      this.ui.log(moved ? `Loaded ${Math.floor(moved)} into the hold` : 'Nothing loaded: the hold is full', moved ? '#5fe3ff' : '#ff4d61');
    } else {
      for (const k of Object.keys(this.ship.cargo)) {
        moved += this.ship.cargo[k];
        base.storage[k] = (base.storage[k] || 0) + this.ship.cargo[k];
        delete this.ship.cargo[k];
      }
      this.ui.log(`Stored ${Math.floor(moved)} at the ${this.landedBody().name} base`, '#5fe3ff');
    }
    this.sfx.craft();
  }

  // what the depot here would give you right now (it only fills the tank and the pantry)
  depotOffer() {
    const d = this.colony.depots[this.landed];
    if (!d || !this.colony.depotOnline(this.landed, this.t)) return null;
    const s = this.ship, st = this.st;
    return { d, f: Math.max(0, Math.min(d.fuel, st.tankCap - s.fuel)), r: Math.max(0, Math.min(d.rations, st.habCap - s.rations)) };
  }

  takeDepot() {
    const o = this.depotOffer();
    if (!o) return;
    const { d, f, r } = o, s = this.ship, st = this.st;
    if (f + r < 1) { this.ui.toast(st.tankCap - s.fuel < 1 && st.habCap - s.rations < 1 ? 'Tank and pantry are already full' : 'The depot is empty for now', '#8796b6'); return; }
    s.fuel += f; d.fuel -= f; s.rations += r; d.rations -= r;
    this.sfx.upgrade();
    this.ui.toast(`+${Math.floor(f)} fuel · +${Math.floor(r)} rations`, '#ffd98a');
    this.ui.log(`Depot: +${Math.floor(f)} fuel into the tank, +${Math.floor(r)} rations into the pantry`, '#ffd98a');
  }

  sendProbe(b) {
    if ((this.ship.cargo.probe || 0) < 1) return;
    this.ship.cargo.probe -= 1;
    if (this.ship.cargo.probe <= 0) delete this.ship.cargo.probe;
    this.colony.launchProbe(this.ship.x, this.ship.z, b.id, this.t);
    this.stats.probes++;
    this.sfx.launch();
    this.ui.log(`Robot probe launched to <b>${b.name}</b>. It will build a depot there.`, '#ffd98a');
  }

  // ------------------------------------------------------------ per-frame systems
  lifeTick(gdt) {
    const s = this.ship, st = this.st, env = this.env;
    if (!env) return;
    const deep = env.deep;
    let dr = st.grow;
    if (deep) dr -= LIFE.drain * (1 - st.recycle);
    s.rations = clamp(s.rations + dr * gdt, 0, st.habCap);
    if (s.rations <= 0 && deep) {
      this.starve += gdt;
      if (this.starve > LIFE.starveGrace) { this.die('starved'); return; }
    } else this.starve = 0;
    if (this.state === 'flight') {
      s.dose += env.rad * (1 - st.radBlock) * gdt;
    } else {
      const sheltered = this.colony.base(this.landed)?.buildings.some(b => b.type === 'hub') || this.colony.depotOnline(this.landed, this.t);
      s.dose = Math.max(0, s.dose - (sheltered ? RAD.healBase : RAD.heal) * gdt);
    }
    if (s.dose >= 100) { s.dose = 100; this.die('radiation'); return; }
    s.shield = Math.min(st.deflPool, s.shield + st.deflRegen * gdt);
  }

  colonyTick(gdt) {
    this.colony.update(gdt, this.t);
    for (const e of this.colony.events.splice(0)) {
      const b = BODY[e.body];
      if (e.kind === 'arrived') this.ui.log(`Robot probe landed on <b>${b.name}</b>. Building a depot…`, '#ffd98a');
      else if (e.kind === 'online') { this.ui.log(`Depot on <b>${b.name}</b> is online: making fuel and rations.`, '#ffd98a'); this.sfx.craft(); }
      if (this.landed === e.body && this.state === 'surface' && e.kind === 'arrived') this.surface.addDepot();
    }
  }

  warpKeys(cap) {
    const inp = this.input;
    if (inp.hit('Period', 'NumpadAdd')) {
      if (this.warpIdx < cap) { this.warpIdx++; this.sfx.warp(true); }
      else this.ui.toast(cap === 0 ? 'No time warp here' : 'Time warp limited here', '#8796b6');
    }
    if (inp.hit('Comma', 'NumpadSubtract') && this.warpIdx > 0) { this.warpIdx--; this.sfx.warp(false); }
    if (this.warpIdx > cap) this.warpIdx = cap;
  }

  updateFlight(dt) {
    const inp = this.input, s = this.ship, st = this.st, fv = this.flight;
    const frozen = this.paused;
    // steering (real time, so warp doesn't make turning twitchy)
    const turn = frozen ? 0 : (inp.is('KeyD', 'ArrowRight') ? 1 : 0) - (inp.is('KeyA', 'ArrowLeft') ? 1 : 0);
    s.heading += turn * this.turnRate * dt;
    let thrust = frozen ? 0 : (inp.is('KeyW', 'ArrowUp') ? 1 : 0) - (inp.is('KeyS', 'ArrowDown') ? 1 : 0);
    const ringB = this.ringBody = ringBody(this);
    const borrowB = !frozen && ringB && inp.is('ShiftLeft', 'ShiftRight') ? ringB : null;
    // R brakes, L / Space land (braking first if needed), F flies the Ship OS burn.
    // Any steering or thrust of your own hands the controls straight back.
    this.flyingBurn = false;
    if (!frozen) {
      if (this.autopilot && (turn || thrust)) this.autopilotOff('Autopilot off: you have the controls');
      if (inp.hit('KeyR')) this.brakeKey();
      if (inp.hit('KeyL', 'Space')) this.landKey();
      if (inp.hit('KeyN')) this.refuelKey();
      if (this.state !== 'flight') return;
      if (this.autopilot) thrust = this.autopilot.mode === 'scoop' ? (this.autopilot.firing ? 1 : 0) : this.flyAutopilot(dt);
      else if (inp.is('KeyF') && !turn && !thrust) {
        const b = this.nav.burn();
        if (b) { this.flyingBurn = true; thrust = this.steerTo(b.heading, dt) && b.fire && s.fuel > 0 ? 1 : 0; }
        else if (inp.hit('KeyF')) this.ui.toast('No burn to fly right now: the Ship OS panel says why', '#8796b6');
      }
      if (this.state !== 'flight') return;
    }
    // time warp
    this.bodies = activeBodies(s.x, s.z, this.bodies);
    this.env = envAt(s.x, s.z);
    let cap = warpCap(this.env, this.nearD);
    if (thrust || borrowB) cap = Math.min(cap, 1);
    // a planned burn is coming up: drop out of warp once so you don't sail past it
    const nv = this.nav.view, np = this.nav.plan;
    if (nv && nv.due && np && !np.warned && this.warpIdx > 0) { np.warned = true; this.warpIdx = 0; this.ui.toast('Burn coming up · warp off', '#7dff9a'); }
    this.warpKeys(cap);
    const gdt = frozen ? 0 : dt * WARPS[this.warpIdx];
    const ctl = { thrust, borrow: borrowB ? borrowB.id : null };
    this.rocks.update(this.t, s.x, s.z);
    let remain = gdt, guard = 0;
    const deepRocks = this.env.isVoid || this.env.belt;
    const scooper = !frozen && this.autopilot?.mode === 'scoop';
    while (remain > 1e-9 && guard++ < 4000) {
      const h = Math.min(remain, substep(this), scooper ? 0.02 : Infinity);
      if (scooper) thrust = ctl.thrust = this.autopilot?.mode === 'scoop' ? this.flyScoop(h) : 0;
      const px = s.x, pz = s.z;
      const r = stepFlight(this, h, ctl);
      remain -= h;
      const dd = Math.hypot(s.x - px, s.z - pz);
      this.stats.distance += dd;
      if (deepRocks && this.rocks.maybeEncounter(s, dd, st.sensor)) this.rocks.update(this.t, s.x, s.z);
      if (r) break;
      if (this.warpIdx > 0 && this.rocks.loose.length && threats(this, this.threatList).length) {
        if (this.newThreat()) { remain = 0; break; }
      }
    }
    if (this.state !== 'flight') return;
    if (thrust === 0) this.burning = 0;
    const speed = Math.hypot(s.vx, s.vz);
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, speed);
    if (this.env.gal && this.env.gal.id === 'milkyway') this.flags.milkyway = true;
    if (this.env.sys && this.env.sys.id === 'lastlight') this.flags.lastlight = true;
    this.lifeTick(gdt);
    if (this.state !== 'flight') return;
    this.colonyTick(gdt);
    threats(this, this.threatList);
    if (this.threatList.length) this.newThreat();
    this.landCand = landCandidate(this);

    // the predicted path: longer when zoomed out or flying fast
    const horizon = clamp(fv.zoom * 2.4 / Math.max(speed, 3), 6, 900);
    predict(this, horizon, 950, ctl.borrow, this.pred);

    this.nav.update(this);
    this.lifeline.update(this);

    // grapple-mine a rock you've matched speed with
    let mineRock = null;
    for (const rk of this.rocks.near) {
      const d = Math.hypot(rk.x - s.x, rk.z - s.z) - rockRadius(rk);
      if (d < 14 && Math.hypot(rk.vx - s.vx, rk.vz - s.vz) < 10) { mineRock = rk; break; }
    }
    if (mineRock && !frozen && inp.is('KeyE')) {
      this.grapple = (this.grapple || 0) + dt;
      if (this.grapple > 1.2) {
        const left = stow(this, mineRock.type, mineRock.amount);
        const got = mineRock.amount - left;
        this.stats.mined[mineRock.type] = (this.stats.mined[mineRock.type] || 0) + got;
        if (got > 0) { this.rocks.remove(mineRock); this.sfx.craft(); this.ui.log(`Mined ${got} ${RES[mineRock.type].name} from the rock`, RES[mineRock.type].color); }
        else this.ui.toast('Hold is full', '#ff4d61');
        this.grapple = 0;
        mineRock = null;
      }
    } else this.grapple = 0;
    this.sfx.mining(this.grapple > 0);

    // camera
    const w = inp.takeWheel();
    if (w && !this.map.open) fv.zoomT = clamp(fv.zoomT * Math.pow(1.18, w), 16, 14000);
    if (inp.is('Equal')) fv.zoomT = clamp(fv.zoomT * (1 - dt * 1.5), 16, 14000);
    if (inp.is('Minus')) fv.zoomT = clamp(fv.zoomT * (1 + dt * 1.5), 16, 14000);
    if (inp.hit('KeyV')) { fv.chase = !fv.chase; this.ui.toast(fv.chase ? 'Chase camera' : 'North-up camera', '#8796b6'); }

    const info = { pred: this.pred, borrowBody: borrowB, ringBody: ringB, threats: this.threatList, mineRock,
      landRisk: this.pred.end && this.pred.end.landable && !this.landCand, nav: this.nav };
    fv.update(this, dt, info);
    this.sfx.engine(this.burning ? 1 : 0, st.flame);
    this.sfx.borrow(!!borrowB);
    this.sfx.ambience(this.env.isVoid ? 'void' : this.env.belt ? 'belt' : 'space');
    this.sfx.earth(false);

    // HUD
    const ui = this.ui;
    ui.setMode('flight', 'Flight', this.env.label);
    ui.where(this.env.sys ? (this.env.sys.rogue ? 'Rogue world' : `${this.env.sys.name} system`) : this.env.gal ? this.env.gal.name : this.env.belt ? 'Radiation belt' : 'Between galaxies', this.env.sys ? this.env.sys.name : this.env.label);
    ui.keys('flight');
    ui.updateCommon();
    ui.flightMarkers(info);
    ui.navPanel(this.nav.view);
    let prompt = '';
    const lc = this.landCand;
    const ap = this.autopilot;
    if (ap?.mode === 'scoop') prompt = `<b>Scoop autopilot</b> ${ap.where === 'in' ? `circling in ${ap.body.name}'s helium layer` : ap.where === 'up' ? `climbing out of ${ap.body.name}'s clouds` : `heading down to ${ap.body.name}'s helium layer`} · ${Math.floor(s.cargo.helium3 || 0)} helium-3 · hold ${Math.floor(cargoUsed(s))} / ${st.cargoCap} · ${kc('L')} or any flight key takes over`;
    else if (ap) prompt = ap.mode === 'land' && lc?.body !== ap.body && ap.rel < PHYS.landMaxRel
      ? `<b>Autopilot</b> heading back into ${ap.body.name}'s ring to land · any flight key takes over`
      : `<b>Autopilot</b> braking ${ap.mode === 'land' ? 'to land on' : 'against'} ${ap.body.name} · ${Math.round(ap.rel)} → under ${ap.mode === 'land' ? PHYS.landMaxRel : Math.round(PHYS.landMaxRel * 0.6)} · any flight key takes over`;
    else if (mineRock) prompt = `${kc('hold E')} grapple &amp; mine the ${RES[mineRock.type].name} rock${this.grapple ? ` · ${Math.round(this.grapple / 1.2 * 100)}%` : ''}`;
    else if (st.scoop && lc && this.scoopBody() && this.waypointBody === this.scoopBody()) prompt = `${kc('L')} skim ${this.scoopBody().name} for helium-3 (autopilot) · ${this.lowPoint(this.scoopBody())}`;
    else if (lc) {
      const cost = this.landNeed(lc).fuel, short = this.ship.fuel < cost ? ' <span class="bad">(not enough)</span>' : '';
      prompt = lc.rel <= PHYS.landMaxRel
        ? `${kc('L')} land on ${lc.body.name} · ${Math.ceil(cost)} fuel${short}`
        : `${kc('L')} brake &amp; land on ${lc.body.name} (${Math.round(lc.rel)} → under ${PHYS.landMaxRel}) · ~${Math.ceil(cost)} fuel${short} · ${kc('R')} brake only`;
    } else if (this.flyingBurn) prompt = `Ship OS is flying the burn · release ${kc('F')} to stop`;
    else if (st.scoop && this.scoopBody()) prompt = `${kc('L')} skim ${this.scoopBody().name} for helium-3 (autopilot) · ${this.lowPoint(this.scoopBody())}${ringB ? ` · ${kc('Shift')} borrow its gravity` : ''}`;
    else if (ringB) prompt = `${kc('Shift')} borrow ${ringB.name}'s gravity${ringB.kind === 'giant' ? ' · its clouds burn without a gas scoop' : ''}`;
    if (!ap && this.nearBody?.kind === 'giant' && (this.scooping || this.scoopFull)) {
      const gb = this.nearBody;
      bodyPos(gb, this.t, P);
      const deep = Math.hypot(s.x - P[0], s.z - P[1]) < gb.R * CLOUDS;
      prompt = this.scooping
        ? `Scooping helium-3 ${deep ? `in ${gb.name}'s clouds (rich, but they drag you down)` : `in ${gb.name}'s helium layer`} · hold ${Math.floor(cargoUsed(s))} / ${st.cargoCap} · ${this.lowPoint(gb)}`
        : `<span class="bad">Hold full: the scoop has nowhere to put helium-3.</span>${deep ? ' Climb out of the clouds (they slow you down)' : ''}`;
    }
    this.scooping = false; this.scoopFull = false;
    ui.prompt(prompt);
    const rel = lc ? ` · <b>${Math.round(lc.rel)}</b> rel ${lc.body.name}` : '';
    ui.readout(`<b>${fmtNum(speed)}</b> speed${rel} · Δv <b>${fmtNum(deltaV(s, st))}</b> · <b>${mass(s, st).toFixed(1)}</b> t`);
    const th = this.threatList[0];
    if (th) ui.alert(st.deflPool && s.shield >= 15 * th.rk.size ? `ROCK INBOUND · ${th.tti.toFixed(1)} days · deflector ready` : `ROCK INBOUND · ${th.tti.toFixed(1)} days · DODGE`, 'red');
    else if (this.env.belt) ui.alert(`RADIATION BELT · +${(this.env.rad * (1 - st.radBlock)).toFixed(2)}% a day`, 'red');
    else if (this.nearBody && this.nearBody.kind === 'star' && this.nearD < this.nearBody.R) ui.alert('HULL HEATING', 'red');
    else if (s.rations <= 0 && this.env.deep) ui.alert('STARVING', 'red');
    else if (s.fuel <= 0) ui.alert('OUT OF FUEL · drifting', 'amber');
    else ui.alert('');
  }

  // a rock on a collision course: drop out of warp so you can dodge, unless a charged
  // deflector will simply vaporise it
  newThreat() {
    let fresh = false, covered = true, charge = this.ship.shield;
    for (const th of this.threatList) {
      const cost = 15 * th.rk.size;
      if (this.st.deflPool > 0 && charge >= cost) charge -= cost; else covered = false;
      if (!this.seenThreats.has(th.rk)) { this.seenThreats.add(th.rk); fresh = true; }
    }
    if (!fresh) return false;
    this.sfx.alert();
    if (covered) { this.ui.log('Rock on course: the deflector has it.', '#5fe3ff'); return false; }
    if (this.warpIdx > 0) { this.warpIdx = 0; this.ui.toast('Rock ahead · warp off', '#ff4d61'); }
    return true;
  }

  updateSurface(dt) {
    const inp = this.input, sv = this.surface, s = this.ship;
    const frozen = this.paused || this.launchOpen || this.ui.open || this.map.open;
    const b = this.landedBody();
    this.warpKeys(this.placing ? 0 : 2);
    const gdt = this.paused ? 0 : dt * WARPS[this.warpIdx];
    this.t += gdt;
    bodyPos(b, this.t, P); bodyVel(b, this.t, V);
    s.x = P[0]; s.z = P[1]; s.vx = V[0]; s.vz = V[1];
    this.env = envAt(s.x, s.z);
    this.lifeTick(gdt);
    if (this.state !== 'surface') return;
    this.colonyTick(gdt);
    const w = inp.takeWheel();
    if (w) sv.zoomT = clamp(sv.zoomT * Math.pow(1.15, w), 4, 30);
    const mining = !frozen && !this.placing && sv.focus?.kind === 'deposit' && inp.is('KeyE');
    const focus = sv.update(this, dt, inp, { frozen: this.paused || this.launchOpen, mining });
    this.sfx.mining(mining);
    let prompt = '';
    if (this.placing) {
      const pl = sv.placement;
      prompt = pl && pl.ok ? `${kc('E')} place ${BUILDINGS[this.placing].name} · ${kc('Esc')} cancel` : `<span class="bad">${pl ? pl.why : ''}</span> · ${kc('Esc')} cancel`;
      if (!frozen && inp.hit('KeyE')) this.confirmPlace();
    } else if (focus) {
      if (focus.kind === 'deposit') {
        const full = cargoUsed(s) >= this.st.cargoCap - 0.01;
        const into = !full ? 'into your hold' : this.landedBase() ? '<span class="amb">hold full: it goes to base storage</span>' : '<span class="bad">hold full</span>';
        prompt = `${kc('hold E')} mine ${RES[focus.type].name} · ${into} · ${Math.floor(focus.left)} left`;
        if (mining) {
          const amt = Math.min(5 * dt, focus.left);
          const left = stow(this, focus.type, amt);
          const got = amt - left;
          if (left > 0 && got <= 0) { if (!this.fullWarned) this.ui.toast('Hold is full', '#ff4d61'); this.fullWarned = true; }
          else this.fullWarned = false;
          focus.left -= got;
          this.stats.mined[focus.type] = (this.stats.mined[focus.type] || 0) + got;
          this.surfaceState(this.landed).mined[focus.idx] = Math.max(0, focus.left);
          this.mineTick = (this.mineTick || 0) + got;
          if (this.mineTick >= 1) { this.mineTick -= 1; this.sfx.gain(); this.ui.dirty(); }
          if (focus.left <= 0.5) { sv.removeDeposit(focus); this.ui.log(`Deposit used up`, RES[focus.type].color); }
        }
      } else if (focus.kind === 'ship') {
        const cost = Math.ceil(this.launchCost());
        prompt = `${kc('E')} board the ship and launch · costs ${cost} fuel${s.fuel < cost ? ` <span class="bad">(you have ${Math.floor(s.fuel)})</span>` : ''}`;
        if (!frozen && inp.hit('KeyE')) this.launchCard(true);
      } else if (focus.kind === 'building') {
        const t = focus.type, name = BUILDINGS[t].name;
        if (t === 'hub') prompt = `${kc('E')} open base storage: move materials between your ship and this base`;
        else if (t === 'extractor') {
          const res = focus.data?.res;
          prompt = `Extractor: digs ${res ? RES[res].name : 'its deposit'} into base storage · ${kc('E')} open base storage`;
        } else {
          const makes = RECIPES.filter(r => r.at === t).map(r => r.name).join(', ');
          prompt = `${kc('E')} ${name}: craft ${makes} · works from anywhere on ${b.name} with ${kc('C')}`;
        }
        if (!frozen && inp.hit('KeyE')) {
          if (t === 'hub' || t === 'extractor') this.ui.show('storage');
          else this.ui.show('craft', t);
          this.sfx.ui();
        }
      } else if (focus.kind === 'depot') {
        const o = this.depotOffer();
        const d = this.colony.depots[this.landed];
        if (!o) prompt = `Robot depot under construction · ${Math.max(1, Math.ceil(d.at + DEPOT.build - this.t))} days to go`;
        else if (o.f + o.r >= 1) prompt = `${kc('E')} refuel +${Math.floor(o.f)} &amp; restock +${Math.floor(o.r)} rations from the robot depot`;
        else {
          const full = this.st.tankCap - s.fuel < 1 && this.st.habCap - s.rations < 1;
          prompt = `Robot depot · ${full ? 'your tank and pantry are full' : 'empty for now, it refills over time'} · ${kc('E')} see what it holds`;
        }
        if (!frozen && inp.hit('KeyE')) {
          if (o && o.f + o.r >= 1) this.takeDepot();
          else this.ui.show('storage');
        }
      }
    }
    if (this.launchOpen && inp.hit('Space', 'Enter')) this.launch();
    if (this.state !== 'surface') return;
    const ui = this.ui;
    ui.setMode(this.placing ? 'build' : 'surface', this.placing ? 'Build' : 'Surface', this.placing ? BUILDINGS[this.placing].name : `${b.name} · ${this.env.label}`);
    ui.where(b.sys.rogue ? 'Rogue world' : `${b.sys.name} system`, b.name);
    ui.keys(this.placing ? 'build' : 'surface');
    ui.updateCommon();
    ui.surfaceMarkers();
    ui.navPanel(null);
    ui.prompt(prompt);
    const base = this.colony.base(this.landed);
    const g = sv.look.gee;
    ui.readout(`gravity <b>${g} g</b> · ${base ? `base · <b>${base.buildings.length}</b> buildings` : 'no base here'}${this.env.deep ? ' · <span class="amb">deep space: rations drain</span>' : ''}`);
    if (s.rations <= 0 && this.env.deep) ui.alert('STARVING', 'red');
    else ui.alert('');
    this.sfx.engine(0); this.sfx.borrow(false);
    this.sfx.ambience('surface');
  }

  updateTitle(dt) {
    // a slow drift past Mirr for the title screen
    this.t += dt * 0.6;
    const k = SYS.kael;
    const a = this.real * 0.02 + 2.2;
    const s = this.ship;
    s.x = k.cx + Math.cos(a) * 360; s.z = k.cz + Math.sin(a) * 360;
    s.vx = -Math.sin(a) * 30; s.vz = Math.cos(a) * 30;
    s.heading = Math.atan2(s.vz, s.vx);
    this.bodies = activeBodies(s.x, s.z, this.bodies);
    this.rocks.update(this.t, s.x, s.z);
    this.flight.zoomT = 520;
    this.flight.update(this, dt, { pred: null, threats: [] });
  }

  // ------------------------------------------------------------ main loop
  globalKeys() {
    const inp = this.input;
    if (!this.playing()) return;
    if (!$('scrNav').hidden) { if (inp.hit('Space', 'Enter', 'Escape')) this.navIntro(false); return; }
    if (inp.hit('Escape')) {
      if (this.placing) { this.surface.stopPlacing(); this.placing = null; }
      else if (!$('scrHelp').hidden) this.showHelp(false);
      else if (this.ui.open) this.ui.close();
      else if (this.map.open) this.map.toggle(false);
      else if (this.launchOpen) this.launchCard(false);
      else this.setPaused(!this.paused);
      return;
    }
    if (inp.hit('KeyP')) this.setPaused(!this.paused);
    if (this.paused) return;
    if (inp.hit('KeyH')) this.showHelp($('scrHelp').hidden);
    if (inp.hit('KeyM') && !this.placing) { this.map.toggle(); this.sfx.ui(); }
    if (inp.hit('KeyC')) { if (this.ui.open && this.ui.tab === 'craft') this.ui.close(); else this.ui.show('craft'); this.sfx.ui(); }
    if (inp.hit('KeyU')) { if (this.ui.open && this.ui.tab === 'ship') this.ui.close(); else this.ui.show('ship'); this.sfx.ui(); }
    if (inp.hit('KeyB') && this.state === 'surface' && !this.placing) { if (this.ui.open && this.ui.tab === 'build') this.ui.close(); else this.ui.show('build'); this.sfx.ui(); }
    if (inp.hit('KeyI') && !this.placing) { if (this.ui.open && this.ui.tab === 'storage') this.ui.close(); else this.ui.show('storage'); this.sfx.ui(); }
    if (this.ui.open) {
      const tabs = this.ui.tabs();
      for (let i = 0; i < tabs.length; i++) if (inp.hit(`Digit${i + 1}`)) this.ui.show(tabs[i][0]);
    }
  }

  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    try { this.frame(now); } catch (e) {
      // never freeze the game on one bad frame; report it once
      if (!this.reported) { this.reported = true; console.error(e); }
      this.input.endFrame();
    }
  }

  frame(now) {
    // rAF timestamps can predate the constructor's performance.now(): never step backwards
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.real += dt;
    this.frames++;
    this.globalKeys();
    if (this.state === 'flight') this.updateFlight(dt);
    else if (this.state === 'surface') this.updateSurface(dt);
    else if (this.state === 'title' || this.state === 'intro') this.updateTitle(dt);
    else if (this.state === 'won' && this.surface.scene) this.surface.update(this, dt, this.input, { frozen: true });
    if (this.map.open && this.playing()) this.map.draw();
    else this.composer.render();
    if (this.playing() && this.real - (this.lastSave || 0) > 20) { this.lastSave = this.real; this.save(); }
    this.input.endFrame();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.flight.resize(w, h);
    this.surface.resize(w, h);
  }
}

new Game();
