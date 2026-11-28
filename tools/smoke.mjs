// End-to-end smoke test + screenshot tour. Plays the core loop through the real UI
// and keyboard (teleporting between stages), and fails on any page error.
//
//   npm i --no-save puppeteer-core
//   CHROME=/path/to/chrome node tools/smoke.mjs <outDir> [width height]
// Run `npm run build` first; it plays dist/homeward.html.
import fs from 'fs';
import path from 'path';
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer-core')); } catch {
  console.error('puppeteer-core is not installed: npm i --no-save puppeteer-core'); process.exit(2);
}
const CHROME = process.env.CHROME || ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Set CHROME=/path/to/chrome'); process.exit(2); }
const PAGE = 'file://' + path.resolve(new URL('../dist/homeward.html', import.meta.url).pathname);
const [OUT, W, H] = [process.argv[2] || 'shots', +(process.argv[3] || 960), +(process.argv[4] || 540)];
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new', protocolTimeout: 600000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(PAGE, { timeout: 300000 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = (fn, arg, timeout = 180000) => page.waitForFunction(fn, { timeout, polling: 50 }, arg);
// hold a key until the game reaches a state (frame-rate independent: software GL is slow)
const holdUntil = async (key, fn, arg, timeout) => { await page.keyboard.down(key); try { await until(fn, arg, timeout); } finally { await page.keyboard.up(key); } };
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); };
const hold = async (key, ms) => { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); };
const tap = async (key) => { await page.keyboard.press(key); await sleep(120); };
// panels re-render; retry a click if the node was swapped underneath us
const click = async (sel) => { for (let i = 0; i < 40; i++) { try { await page.click(sel); return; } catch (e) { await sleep(250); } } throw new Error('cannot click ' + sel); };
const check = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); errors.push(msg); } else console.log('ok:', msg); };

await until(() => window.game && window.game.frames > 5);
await sleep(1200);
await shot('01-title');
await page.click('#btnNew');
await sleep(400);
await shot('02-intro');
await page.click('#btnBegin');
await until(() => game.state === 'surface');
await sleep(1500);
await shot('03-surface');
// a jump tucks the legs (knees bent) instead of floating with them straight
await page.keyboard.press('Space');
await until(() => game.surface.air > 0.85, null, 20000);
check(await ev(() => game.surface.astro.knees[0].rotation.x > 1), 'jumping bends the knees');
await shot('03b-jump');
await until(() => game.surface.alt === 0, null, 20000);

// walk up to the nearest deposit of a type and hold E
async function mineNearest(type, amount) {
  await ev((type) => {
    const sv = game.surface;
    const ds = sv.deposits.filter(d => d.obj && d.type === type);
    ds.sort((a, b) => a.u.distanceTo(sv.pu) - b.u.distanceTo(sv.pu));
    const d = ds[0];
    const toward = sv.pu.clone().sub(d.u).normalize();
    sv.pu.copy(d.u).addScaledVector(toward, 2.4 / sv.Rs).normalize();
    sv.pf.copy(d.u).sub(sv.pu).normalize();
    sv.reorth();
  }, type);
  await until(() => game.surface.focus && game.surface.focus.kind === 'deposit');
  const start = await ev((t) => game.ship.cargo[t] || 0, type);
  await holdUntil('KeyE', ([t, n]) => (game.ship.cargo[t] || 0) >= n || !game.surface.focus || game.surface.focus.kind !== 'deposit', [type, start + amount]);
}
await mineNearest('ice', 10);
const ice = await ev(() => game.ship.cargo.ice || 0);
check(ice >= 8, `mined ice by holding E (${ice.toFixed(1)})`);
await shot('04-mining');
await tap('KeyC');
await sleep(300);
await click('[data-a="craft"][data-k="fuel"][data-n="5"]').catch(() => page.click('[data-a="craft"][data-k="fuel"][data-n="1"]'));
await sleep(300);
const fuel = await ev(() => game.ship.fuel);
check(fuel > 12, `crafted fuel (${fuel.toFixed(0)})`);
await shot('05-craft-panel');
await tap('Escape');
await until(() => !game.ui.open);
await mineNearest('iron', 10);
await mineNearest('ice', 4);
await tap('KeyB');
await sleep(300);
await shot('06-build-panel');
await click('[data-a="build"][data-k="hub"]');
await until(() => !!game.surface.ghost);
// face away from things so the ghost is clear
await ev(() => { const sv = game.surface; sv.pu.set(0.35, 1, -0.3).normalize(); sv.pf.set(1, 0, 0); sv.reorth(); });
await until(() => game.surface.placement && game.surface.placement.ok);
await shot('07-placing');
await tap('KeyE');
await until(() => !!game.colony.bases.mirr, null, 20000).catch(() => {});
check(await ev(() => !!game.colony.bases.mirr), 'founded a base hub');
// an extractor on an iron deposit
await ev(() => { game.ship.cargo.iron = (game.ship.cargo.iron || 0) + 12; });
await tap('KeyB');
await click('[data-a="build"][data-k="extractor"]');
await until(() => !!game.surface.ghost);
await ev(() => {
  const sv = game.surface;
  const d = sv.deposits.find(d => d.obj && d.type === 'iron');
  const toward = sv.pu.clone().sub(d.u).normalize();
  sv.pu.copy(d.u).addScaledVector(toward, 6 / sv.Rs).normalize();
  sv.pf.copy(d.u).sub(sv.pu).normalize(); sv.reorth();
});
await until(() => game.surface.placement && game.surface.placement.ok && game.surface.placement.dep);
await tap('KeyE');
await until(() => game.colony.bases.mirr.buildings.some(b => b.type === 'extractor'), null, 20000).catch(() => {});
check(await ev(() => game.colony.bases.mirr.buildings.some(b => b.type === 'extractor')), 'built an extractor on a deposit');
await ev(() => { const sv = game.surface; sv.pu.set(0.12, 1, 0.2).normalize(); sv.pf.set(-0.5, 0, -1).normalize(); sv.reorth(); sv.zoomT = 14; });
await sleep(1500);
await shot('08-base');

// time passes: extractors fill storage
await ev(() => { game.t += 0; });
for (let w = 1; w <= 2; w++) { await tap('Period'); await until((w) => game.warpIdx >= w, w); }
await until(() => (game.colony.bases.mirr.storage.iron || 0) > 0.5);
for (let w = 1; w >= 0; w--) { await tap('Comma'); await until((w) => game.warpIdx <= w, w); }
const stored = await ev(() => game.colony.bases.mirr.storage.iron || 0);
check(stored > 0, `extractor produced iron while time passed (${stored.toFixed(2)})`);

// storage: move single items between the hold and the base
await ev(() => { game.ship.cargo.ice = 15; game.colony.bases.mirr.storage.iron = 7.4; });
await tap('KeyI');
await until(() => game.ui.open && game.ui.tab === 'storage');
await click('[data-a="store"][data-k="ice"][data-n="10"]');
await until(() => (game.colony.bases.mirr.storage.ice || 0) >= 10, null, 20000).catch(() => {});
check(await ev(() => Math.round(game.colony.bases.mirr.storage.ice) === 10 && Math.round(game.ship.cargo.ice) === 5), 'stored 10 ice at the base and kept 5 in the hold');
const ironBefore = await ev(() => game.ship.cargo.iron || 0);
await click('[data-a="take"][data-k="iron"][data-n="1000000000"]');
await until(() => (game.colony.bases.mirr.storage.iron || 0) < 1, null, 20000).catch(() => {});
// the extractor keeps digging at 1x, so a sliver of new iron may already be back in storage
check(await ev((b) => (game.colony.bases.mirr.storage.iron || 0) < 1 && game.ship.cargo.iron - b >= 7.39, ironBefore), 'loaded all of the base\'s iron into the hold');
await sleep(300);
await shot('08b-storage');
await tap('Escape');
await until(() => !game.ui.open);
// leave the hold as it was, so later steps (the gas scoop) have room
await ev((b) => { delete game.ship.cargo.ice; game.ship.cargo.iron = b; }, ironBefore);

// launch
await ev(() => { game.ship.fuel = 100; game.launchCard(true); });
await sleep(300);
await shot('09-launch-card');
await tap('Space');
await until(() => game.state === 'flight');
// first launch: the one-time Ship OS briefing pauses the game until closed
await until(() => !document.getElementById('scrNav').hidden);
check(await ev(() => game.paused), 'first launch shows the Ship OS briefing');
await shot('09b-nav-briefing');
await tap('Space');
await until(() => !game.paused && document.getElementById('scrNav').hidden);
check(await ev(() => game.state === 'flight'), 'Space closes the briefing without landing back on Mirr');
await until(() => !!game.nav.view?.step && !document.getElementById('nav').hidden);
check(await ev(() => document.getElementById('navText').textContent.length > 10), 'the Ship OS panel gives a next step');
await sleep(1500);
await shot('10-flight');
const f0 = await ev(() => game.ship.fuel);
await holdUntil('KeyW', (f) => game.ship.fuel < f - 4 && game.flight.flameLevel > 0.6, f0);
await shot('11-thrust');
await ev(() => { game.flight.zoomT = 1400; });
await until(() => game.flight.zoom > 1200);
await shot('12-system');
await tap('KeyM');
await sleep(600);
await shot('13-map-system');
await ev(() => { game.map.sel = HW.BODY.earth; game.map.preset('universe'); game.map.renderCard(); });
await sleep(500);
await shot('14-map-universe-earth');
await click('[data-act="waypoint"]');
await tap('KeyM');
check(await ev(() => game.flags.planned), 'set Earth as waypoint from the planner');

// fly into Tovan's ring with matched velocity and land with L
await ev(() => {
  const b = HW.BODY.tovan, P = HW.bodyPos(b, game.t, [0, 0]), V = HW.bodyVel(b, game.t, [0, 0]);
  const s = game.ship; s.x = P[0] + b.R * 4; s.z = P[1]; s.vx = V[0]; s.vz = V[1] + 6; s.fuel = 100;
  game.flight.zoomT = 120;
});
await sleep(800);
await shot('15-approach');
await tap('KeyL');
await until(() => game.state === 'surface');
check(await ev(() => game.landed === 'tovan'), 'landed on Tovan with L');
await sleep(1200);
await shot('16-tovan');

// ship upgrades
await ev(() => { Object.assign(game.ship.cargo, { plates: 20, circuits: 10 }); });
await tap('KeyU'); await sleep(300);
await click('[data-a="install"][data-k="engine"]');
await click('[data-a="install"][data-k="tank"]');
await click('[data-a="install"][data-k="hab"]');
await sleep(300);
check(await ev(() => game.ship.modules.engine === 1 && game.ship.modules.tank === 1), 'installed upgrades');
await shot('17-ship-panel');
await tap('Escape');
await until(() => !game.ui.open);

// robots: send a probe ahead from the map, let time pass, land at its depot
await ev(() => { game.ship.cargo.probe = 1; });
await tap('KeyM');
await until(() => game.map.open);
await ev(() => { game.map.sel = HW.BODY.wanderer; game.map.preset('universe'); game.map.renderCard(); });
await click('[data-act="probe"]');
check(await ev(() => game.colony.probes.length === 1), 'launched a robot probe from the map');
await shot('18-map-probe');
await tap('KeyM');
await until(() => !game.map.open);
await ev(() => { for (let i = 0; i < 400; i++) { game.t += 1; game.colony.update(1, game.t); } });
check(await ev(() => game.colony.depotOnline('wanderer', game.t) && game.colony.depots.wanderer.fuel > 100), 'the probe built a depot that makes fuel');
await ev(() => { game.ship.fuel = 10; game.land(HW.BODY.wanderer); });
await until(() => game.state === 'surface' && game.landed === 'wanderer');
await ev(() => { const sv = game.surface; sv.pu.set(-0.05, 1, 0.12).normalize(); sv.pf.set(-0.6, 0, -1).normalize(); sv.reorth(); sv.zoomT = 13; });
await sleep(1500);
await shot('19-rogue-depot');
await ev(() => game.ui.show('storage'));
await click('[data-a="depot"]');
check(await ev(() => game.ship.fuel > 100), 'refuelled at the robot depot');
await shot('20-depot-panel');
await tap('Escape');
await until(() => !game.ui.open);

// gas giant: skim Brann with a scoop for helium-3
await ev(() => { game.ship.modules.scoop = 1; game.refreshStats(); game.ship.fuel = game.st.tankCap; game.launch(); });
await until(() => game.state === 'flight');
await ev(() => {
  const b = HW.BODY.brann, P = HW.bodyPos(b, game.t, [0, 0]), V = HW.bodyVel(b, game.t, [0, 0]);
  const s = game.ship, v = Math.sqrt(b.GM / (b.R * 1.55));   // a circle inside the helium layer
  s.x = P[0] + b.R * 1.55; s.z = P[1]; s.vx = V[0]; s.vz = V[1] + v; s.heading = Math.PI / 2; game.flight.zoomT = 160;
});
await until(() => (game.ship.cargo.helium3 || 0) > 0.5 || game.state !== 'flight');
check(await ev(() => (game.ship.cargo.helium3 || 0) > 0.5), 'scooped helium-3 in a gas giant\'s helium layer');
// L hands the skimming to the scoop autopilot; the lifeline finds where you could refuel
await tap('KeyL');
await until(() => game.autopilot?.mode === 'scoop', null, 30000).catch(() => {});   // the next frame takes the key
check(await ev(() => game.autopilot?.mode === 'scoop'), 'L starts the scoop autopilot');
await until(() => game.state !== 'flight' || (game.autopilot?.where === 'in' && game.autopilot.safe), null, 60000);
check(await ev(() => game.state === 'flight' && game.autopilot?.where === 'in' && game.autopilot.safe), 'the scoop autopilot circles in the helium layer');
await until(() => game.lifeline.ready || game.state !== 'flight', null, 120000);
check(await ev(() => game.state === 'flight' && game.lifeline.opts.length > 0), 'the Ship OS knows where to refuel');
await shot('21-scoop');
await ev(() => { game.autopilot = null; });

// crossing the void at speed: rocks that the deflector can't cover drop the warp
await ev(() => {
  game.ship.modules.engine = 3; game.ship.modules.sensors = 2; game.ship.modules.deflector = 2; game.ship.modules.rad = 3; game.ship.modules.hab = 3;
  game.refreshStats(); game.ship.shield = game.st.deflPool; game.ship.rations = 150; game.ship.hull = game.st.hullMax; game.ship.fuel = game.st.tankCap;
});
await ev(() => {
  const s = game.ship, d = [0.8, 0.6];
  s.x = d[0] * 20000; s.z = d[1] * 20000; s.vx = d[0] * 900; s.vz = d[1] * 900; s.heading = Math.atan2(d[1], d[0]);
  game.flight.zoomT = 300;
});
await sleep(500);
for (let w = 1; w <= 3; w++) { await tap('Period'); await until((w) => game.warpIdx >= w || game.threatList.length > 0, w, 30000).catch(() => {}); }
check(await ev(() => game.warpIdx === 3), 'warp 64× allowed in the void');
const d0 = await ev(() => game.stats.distance);
await until((d) => game.stats.distance > d + 60000 || game.state !== 'flight', d0);
await shot('22-void');
const stat = await ev(() => ({ d: game.stats.distance, loose: game.rocks.loose.length, warp: game.warpIdx, state: game.state, hull: game.ship.hull, dose: game.ship.dose }));
console.log('void:', JSON.stringify(stat));
check(stat.state === 'flight', 'survived the void crossing test');

// pause + help screens
await tap('Escape');
await until(() => game.paused);
await shot('23-pause');
await page.click('#btnHelp');
await until(() => !document.getElementById('scrHelp').hidden);
await shot('24-help');
await page.click('#btnHelpClose');
await page.click('#btnResume');
await until(() => !game.paused);

// death, then back to the last landing (save/load round trip)
await ev(() => { const st = HW.SYS.sol; game.ship.x = st.cx + 20; game.ship.z = st.cz; game.ship.vx = 0; game.ship.vz = 0; });
await until(() => game.state === 'dead');
await shot('25-dead');
await page.click('#btnCheckpoint');
await until(() => game.state === 'surface');
check(await ev(() => game.landed === 'wanderer' && game.colony.depots.wanderer && game.visited.has('tovan')), 'reloaded the last landing with bases, depots and visits intact');
await ev(() => { game.ship.fuel = game.st.tankCap; game.launch(); });
await until(() => game.state === 'flight');

// Earth
await ev(() => {
  const b = HW.BODY.earth, P = HW.bodyPos(b, game.t, [0, 0]), V = HW.bodyVel(b, game.t, [0, 0]);
  const s = game.ship; s.x = P[0] + b.R * 3; s.z = P[1]; s.vx = V[0]; s.vz = V[1]; game.warpIdx = 0; game.flight.zoomT = 160;
});
await sleep(1500);
await shot('26-earth-approach');
await tap('KeyL');
await until(() => game.state === 'won');
await sleep(1500);
await shot('27-won');
await page.click('#btnKeep');
await until(() => game.state === 'surface');
check(await ev(() => game.landed === 'earth' && game.surface.look.gee === 1 && game.surface.life && game.surface.life.rabbits.some(b => !b.hidden)), 'Earth is 1 g, with palms, rabbits and gulls');
await tap('Space');
const hop = await ev(async () => { let m = 0; const f = game.frames; while (game.frames < f + 30) { m = Math.max(m, game.surface.alt); await new Promise(r => setTimeout(r, 15)); } return m; });
check(hop > 0.05 && hop < 0.4, `a jump on Earth is only a little hop (${hop.toFixed(2)})`);
await sleep(1500);
await shot('28-earth');

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
