// The star map (M): a 2D view of everything, from one planet up to both galaxies.
// Click a world to set it as your waypoint, send a robot probe there, or read the
// voyage planner (can this ship survive the trip?).
import { GALAXIES, SYSTEMS, FIELDS, BODY, bodyPos, bodyVel, envAt, spiralPoints } from './universe.js';
import { deltaV, mass } from './ship.js';
import { launchDv, landExtra } from './nav.js';
import { LIFE, RES, DEPOT } from './config.js';
import { rng, clamp, fmtNum, fmtDays } from './util.js';

const P = [0, 0];
const TYPE_NAME = { ice: 'ice world', desert: 'desert world', lush: 'living world', volcanic: 'volcanic world', crystal: 'crystal world', rock: 'rock world', moon: 'moon', rogue: 'rogue world', giant: 'gas giant', earth: 'home' };

// speed² it takes to climb out of the star well at (x, z) (0 outside a star system)
function starWell(x, z) {
  const e = envAt(x, z);
  if (!e.sys || e.sys.rogue) return 0;
  const S = e.sys.star, Q = bodyPos(S, 0, [0, 0]);
  return 2 * S.GM / Math.max(S.R, Math.hypot(x - Q[0], z - Q[1]));
}
const PV = [0, 0];

// Can you make it? A straight-line estimate that pays for the whole trip, so the planner
// never promises more than the ship can fly: launch (if you are landed), climb out of the
// star's well and speed up, cruise, brake into the target's star well and its ring, and the
// powered landing (target = the landable world you fly to, else null). The days spent
// speeding up and braking at the engine's real thrust are added to the trip.
export function plan(game, tx, tz, target = null) {
  const s = game.ship, st = game.st;
  const from = game.state === 'surface' && game.landed ? BODY[game.landed] : null;
  let vx = s.vx, vz = s.vz;
  if (from) { bodyVel(from, game.t || 0, PV); vx = PV[0]; vz = PV[1]; }
  const D = Math.hypot(tx - s.x, tz - s.z);
  const ux = (tx - s.x) / (D || 1), uz = (tz - s.z) / (D || 1);
  const dv = deltaV(s, st);
  const up = from ? launchDv(from) : 0;
  const down = target && target.landable ? Math.sqrt(2 * target.GM / target.ring) + landExtra(target) : 0;
  const avail = dv - up - down;
  const w1 = starWell(s.x, s.z), w2 = starWell(tx, tz);
  // the burn out: from your velocity now to a cruise c that survives the climb out of the well
  const depart = (c) => { const a = Math.sqrt(c * c + w1); return Math.hypot(a * ux - vx, a * uz - vz); };
  const arrive = (c) => Math.sqrt(c * c + w2);
  const need = (c) => depart(c) + arrive(c);
  // fastest cruise the fuel allows; from cMin on, need() only grows with c
  const v0 = Math.max(0, vx * ux + vz * uz);
  const cMin = Math.sqrt(Math.max(0, v0 * v0 - w1));
  const canBrake = need(cMin) <= avail;
  let cruise = Math.max(1, v0), burnDays = 0;
  if (canBrake) {
    let lo = cMin, hi = avail + Math.hypot(vx, vz) + 1;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (need(m) <= avail) lo = m; else hi = m; }
    cruise = Math.max(1, lo);
    // at constant thrust the engine burns thrust/ve tonnes a day; speeding up and braking
    // each cover about half the distance a cruise would in that time
    const m0 = mass(s, st) * Math.exp(-up / st.ve), m1 = m0 * Math.exp(-need(cruise) / st.ve);
    burnDays = (m0 - m1) * st.ve / st.thrust;
  }
  const eta = D / cruise + burnDays / 2;
  const N = 80, seg = eta / N;
  let rations = s.rations, dose = s.dose, deepDays = 0, voidPath = false, minR = rations;
  for (let i = 0; i < N; i++) {
    const f = (i + 0.5) / N;
    const e = envAt(s.x + (tx - s.x) * f, s.z + (tz - s.z) * f);
    const drain = e.deep ? LIFE.drain * (1 - st.recycle) : 0;
    rations = Math.min(st.habCap, rations + (st.grow - drain) * seg);
    minR = Math.min(minR, rations);
    dose += e.rad * (1 - st.radBlock) * seg;
    if (e.deep) deepDays += seg;
    if (e.isVoid || e.belt) voidPath = true;
  }
  const warn = st.sensor / cruise;
  const okFood = minR > 0, okRad = dose < 100, okFuel = canBrake;
  const okRocks = !voidPath || st.deflPool > 0 || warn >= 3 || cruise < 160;
  return { D, dv, up, down, cruise, eta, burnDays, canBrake, rationsEnd: minR, doseEnd: dose, deepDays, voidPath, warn,
    okFood, okRad, okRocks, okFuel, ok: okFood && okRad && okRocks && okFuel };
}

export class StarMap {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('map');
    this.cv = document.getElementById('mapCanvas');
    this.ctx = this.cv.getContext('2d');
    this.card = document.getElementById('mapCard');
    this.open = false;
    this.cx = 0; this.cz = 0; this.scale = 0.2; this.scaleT = 0.2;
    this.sel = null;
    // galaxy dots in world coordinates
    this.dots = GALAXIES.map(g => {
      const pts = spiralPoints(g, g.id === 'andara' ? 2600 : 5200, rng(g.seed + 3));
      const u = g.radius * 1.1;
      const c = g.colors;
      return { g, pts: pts.map(([x, z, t, q]) => [g.center[0] + x * u, g.center[1] + z * u, q < 0.15 ? c[2] : t < 0.4 ? c[0] : c[1], 0.25 + (1 - t) * 0.5]) };
    });
    let drag = null;
    this.cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: 0 }; this.cv.setPointerCapture(e.pointerId); });
    this.cv.addEventListener('pointermove', (e) => {
      this.mx = e.clientX; this.my = e.clientY;
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      this.cx = drag.cx - dx / this.scale; this.cz = drag.cz - dy / this.scale;
      this.follow = false;
    });
    this.cv.addEventListener('pointerup', (e) => {
      if (drag && drag.moved < 5) this.click(e.clientX, e.clientY);
      drag = null;
    });
    this.cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = Math.pow(1.2, -Math.sign(e.deltaY));
      const wx = this.cx + (e.clientX - innerWidth / 2) / this.scale, wz = this.cz + (e.clientY - innerHeight / 2) / this.scale;
      this.scale = this.scaleT = clamp(this.scale * k, 0.0025, 6);
      this.cx = wx - (e.clientX - innerWidth / 2) / this.scale; this.cz = wz - (e.clientY - innerHeight / 2) / this.scale;
      this.follow = false;
    }, { passive: false });
    document.getElementById('mapZoom').addEventListener('click', (e) => {
      const z = e.target.closest('[data-zoom]')?.dataset.zoom;
      if (z) this.preset(z);
    });
    this.card.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a) this.act(a);
    });
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.hidden = !on;
    if (on) {
      const env = this.game.env;
      this.preset(env && env.sys && !env.sys.rogue ? 'system' : env && env.gal ? 'galaxy' : 'universe');
      this.sel = this.game.waypointBody || null;
      this.renderCard();
    }
  }

  preset(z) {
    const s = this.game.ship;
    this.follow = true;
    this.cx = s.x; this.cz = s.z;
    const w = Math.min(innerWidth, innerHeight);
    this.scaleT = this.scale = { ship: w / 300, system: w / 2900, galaxy: w / 26000, universe: w / 175000 }[z];
    if (z === 'universe') { this.cx = 60000; this.cz = 45000; this.follow = false; }
  }

  w2s(x, z) { return [innerWidth / 2 + (x - this.cx) * this.scale, innerHeight / 2 + (z - this.cz) * this.scale]; }

  click(sx, sy) {
    const g = this.game;
    let best = null, bd = 16;
    const consider = (obj, x, z, bonus = 0) => {
      const [px, py] = this.w2s(x, z);
      const d = Math.hypot(px - sx, py - sy) - bonus;
      if (d < bd) { bd = d; best = obj; }
    };
    for (const sys of SYSTEMS) {
      for (const b of sys.all) {
        bodyPos(b, g.t, P);
        if (b.kind === 'star') { if (sys.helio * this.scale < 40) consider(b, P[0], P[1], 4); }
        else consider(b, P[0], P[1], Math.max(0, b.R * this.scale - 4));
      }
    }
    this.sel = best;
    g.sfx.ui();
    this.renderCard();
  }

  act(a) {
    const g = this.game, b = this.sel;
    if (!b) return;
    if (a === 'waypoint') {
      g.waypointBody = g.waypointBody === b ? null : b;
      g.flags.planned = g.flags.planned || (b.id === 'earth');
      g.toastMsg(g.waypointBody ? `Waypoint: ${b.name}` : 'Waypoint cleared', '#ffb24a');
    } else if (a === 'probe') g.sendProbe(b);
    g.sfx.ui();
    this.renderCard();
  }

  renderCard() {
    const g = this.game, b = this.sel;
    if (!b) { this.card.hidden = true; return; }
    this.card.hidden = false;
    bodyPos(b, g.t, P);
    const target = b.kind === 'star' ? b.sys.star : b;
    const pl = plan(g, P[0], P[1], b.landable ? b : null);
    const res = b.res ? Object.keys(b.res).map(k => `<span class="chip"><i style="background:${RES[k].color}"></i>${RES[k].name}</span>`).join('') : '';
    const gas = b.gas ? `<span class="chip"><i style="background:${RES[b.gas].color}"></i>${RES[b.gas].name} (scoop)</span>` : '';
    const base = g.colony.base(b.id);
    const dep = g.colony.depots[b.id];
    const probes = g.colony.probes.filter(p => p.target === b.id);
    let colony = '';
    if (base) colony += `<div class="mc-row"><b>⌂ Your base</b> · ${base.buildings.length} buildings</div>`;
    if (dep) colony += `<div class="mc-row amb"><b>◆ Depot</b> · ${g.t >= dep.at + DEPOT.build ? `online · ${Math.floor(dep.fuel)} fuel · ${Math.floor(dep.rations)} rations` : `robots building · ${Math.ceil(dep.at + DEPOT.build - g.t)} days`}</div>`;
    for (const p of probes) colony += `<div class="mc-row amb">Robot probe en route · ${fmtDays(g.colony.probeEta(p, g.t))}</div>`;
    const ok = (v) => v ? '<span class="ok">✓</span>' : '<span class="bad">✕</span>';
    const nProbe = Math.floor(g.ship.cargo.probe || 0);
    const isWp = g.waypointBody === b;
    const here = g.landed === b.id;
    const title = b.kind === 'star' ? `${b.name}` : b.name;
    const sub = b.kind === 'star' ? `star · ${b.sys.name} system` : `${TYPE_NAME[b.type] || b.type}${b.parent && b.parent.kind !== 'star' ? ` · moon of ${b.parent.name}` : ''}`;
    this.card.innerHTML = `
      <div class="kicker">${sub}</div>
      <div class="mc-title">${title}</div>
      <p class="mc-blurb">${(b.blurb || (b.kind === 'star' ? 'A star. Do not touch.' : ''))}</p>
      ${res || gas ? `<div class="mc-chips">${res}${gas}</div>` : ''}
      ${colony}
      ${here ? '<div class="mc-row">You are here.</div>' : `
      <div class="planner">
        <div class="kicker">Voyage planner</div>
        <div class="pl-row"><span>Distance</span><b>${fmtNum(pl.D)}</b></div>
        <div class="pl-row"><span>Cruise (keeps fuel to brake${b.landable ? ' and land' : ''})</span><b>${fmtNum(pl.cruise)}/day</b></div>
        <div class="pl-row"><span>Travel time</span><b>${fmtDays(pl.eta)}</b></div>
        <div class="pl-row"><span>${ok(pl.okFuel)} Fuel to brake${b.landable ? ' and land' : ''}</span><b>${pl.okFuel ? 'kept' : 'not enough'}</b></div>
        <div class="pl-row"><span>${ok(pl.okFood)} Rations at the end</span><b>${pl.okFood ? Math.floor(pl.rationsEnd) : 'run out'}</b></div>
        <div class="pl-row"><span>${ok(pl.okRad)} Radiation dose on arrival</span><b>${Math.round(pl.doseEnd)}%</b></div>
        ${pl.voidPath ? `<div class="pl-row"><span>${ok(pl.okRocks)} Rock warning time</span><b>${g.st.deflPool ? 'deflector' : `${pl.warn.toFixed(1)} days`}</b></div>` : ''}
        <div class="pl-verdict ${pl.ok ? 'good' : 'bad'}">${pl.ok ? 'This ship can make it.' : verdict(pl)}</div>
      </div>`}
      <div class="mc-btns">
        <button class="btn" data-act="waypoint">${isWp ? 'Clear waypoint' : 'Set waypoint'}</button>
        ${b.landable && !b.target ? `<button class="btn amber" data-act="probe" ${nProbe ? '' : 'disabled'}>Send robot probe${nProbe ? ` (${nProbe})` : ''}</button>` : ''}
      </div>
      ${b.landable && !b.target && !nProbe ? '<div class="mc-note">Build probes at a Robot workshop. They fly ahead and set up a depot that makes fuel and rations.</div>' : ''}`;
    this.cardT = g.real;
  }

  draw() {
    const g = this.game, ctx = this.ctx, W = innerWidth, H = innerHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (this.cv.width !== W * dpr) { this.cv.width = W * dpr; this.cv.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.follow) { this.cx += (g.ship.x - this.cx) * 0.2; this.cz += (g.ship.z - this.cz) * 0.2; }
    if (g.real - (this.cardT || 0) > 0.5) this.renderCard();
    const sc = this.scale;
    ctx.fillStyle = 'rgba(3,4,10,0.94)';
    ctx.fillRect(0, 0, W, H);
    const t = g.t;

    // galaxies
    for (const D of this.dots) {
      const G = D.g;
      const [gx, gy] = this.w2s(G.center[0], G.center[1]);
      const rb = G.belt * sc;
      if (gx + rb < -50 || gx - rb > W + 50 || gy + rb < -50 || gy - rb > H + 50) continue;
      const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, G.radius * sc * 0.35);
      glow.addColorStop(0, 'rgba(255,240,220,0.35)'); glow.addColorStop(1, 'rgba(255,240,220,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(gx - G.radius * sc, gy - G.radius * sc, G.radius * sc * 2, G.radius * sc * 2);
      const sz = clamp(G.radius * sc / 120, 1, 2.4);
      for (const [x, z, c, a] of D.pts) {
        const px = W / 2 + (x - this.cx) * sc, py = H / 2 + (z - this.cz) * sc;
        if (px < 0 || px > W || py < 0 || py > H) continue;
        ctx.globalAlpha = a * 0.6;
        ctx.fillStyle = c;
        ctx.fillRect(px, py, sz, sz);
      }
      ctx.globalAlpha = 1;
      // the radiation belt at the rim
      ctx.beginPath();
      ctx.arc(gx, gy, G.belt * sc, 0, Math.PI * 2);
      ctx.arc(gx, gy, G.radius * sc, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(255,77,97,0.07)';
      ctx.fill();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,77,97,0.45)';
      ctx.lineWidth = 1;
      for (const r of [G.radius, G.belt]) { ctx.beginPath(); ctx.arc(gx, gy, r * sc, 0, Math.PI * 2); ctx.stroke(); }
      ctx.setLineDash([]);
      if (G.belt * sc > 60) {
        this.label(gx, gy - G.belt * sc - 10, `${G.name} · rim radiation belt`, '#ff8a96', 11, 'center');
      }
      if (G.radius * sc < 400) this.label(gx, gy + 4, G.name.toUpperCase(), '#e9f1ff', 13, 'center', true);
    }

    // rock fields
    for (const f of FIELDS) {
      const [x, y] = this.w2s(f.center[0], f.center[1]);
      const r = Math.max(4, f.r * sc);
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = 'rgba(200,190,170,0.6)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      this.label(x + r + 6, y + 4, f.name, '#b9ad98', 11);
    }

    // systems
    for (const sys of SYSTEMS) {
      const [sx, sy] = this.w2s(sys.cx, sys.cz);
      const rr = (sys.helio || 900) * sc;
      if (sx + rr < -100 || sx - rr > W + 100 || sy + rr < -100 || sy - rr > H + 100) continue;
      if (!sys.rogue && rr > 8) {
        ctx.strokeStyle = 'rgba(95,227,255,0.12)';
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.stroke();
      }
      const detail = rr > 50;
      for (const b of sys.all) {
        bodyPos(b, t, P);
        const [x, y] = this.w2s(P[0], P[1]);
        if (b.kind === 'star') {
          const r = Math.max(3, b.R * sc);
          const gl = ctx.createRadialGradient(x, y, 0, x, y, r * 4 + 6);
          gl.addColorStop(0, b.color); gl.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = gl; ctx.fillRect(x - r * 4 - 6, y - r * 4 - 6, r * 8 + 12, r * 8 + 12);
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
          if (!detail && rr > 12) this.label(x + 9, y + 4, sys.name, '#e9f1ff', 12);
          continue;
        }
        if (!detail && !sys.rogue) continue;
        if (b.parent) {
          bodyPos(b.parent, t, P);
          const [px, py] = this.w2s(P[0], P[1]);
          const or = b.orbitR * sc;
          if (or > 6) { ctx.strokeStyle = 'rgba(120,140,190,0.18)'; ctx.beginPath(); ctx.arc(px, py, or, 0, Math.PI * 2); ctx.stroke(); }
          if (b.kind === 'moon' && or < 6) continue;
        }
        const r = Math.max(b.kind === 'giant' ? 4 : 3, b.R * sc);
        ctx.fillStyle = this.bodyColor(b);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        if (b.target) {
          const pr = r + 6 + (Math.sin(g.real * 3) + 1) * 4;
          ctx.strokeStyle = '#5fe3ff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, pr, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1;
        }
        let tag = '';
        if (g.colony.base(b.id)) tag += ' ⌂';
        if (g.colony.depots[b.id]) tag += ' ◆';
        this.label(x + r + 5, y + 4, b.name + tag, b.target ? '#5fe3ff' : this.sel === b ? '#ffd98a' : '#c7d3ee', b.target ? 13 : 11, 'left', b.target);
        if (this.sel === b) { ctx.strokeStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke(); }
      }
    }
    // Earth stays findable at any zoom
    const earth = BODY.earth;
    bodyPos(earth, t, P);
    const [ex, ey] = this.w2s(P[0], P[1]);
    if (Math.max(1, (SYSTEMS.find(s => s.id === 'sol').helio) * sc) < 50) {
      const pr = 7 + (Math.sin(g.real * 3) + 1) * 3;
      ctx.strokeStyle = '#5fe3ff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(ex, ey, pr, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1;
      this.label(ex + 14, ey + 4, 'EARTH', '#5fe3ff', 12, 'left', true);
    }

    // probes
    for (const p of g.colony.probes) {
      const [x, y] = this.w2s(p.x, p.z);
      bodyPos(BODY[p.target], t, P);
      const [tx, ty] = this.w2s(P[0], P[1]);
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,217,138,0.5)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      this.label(x + 6, y - 6, `probe · ${fmtDays(g.colony.probeEta(p, t))}`, '#ffd98a', 10);
    }

    // waypoint line
    const s = g.ship;
    const [shx, shy] = this.w2s(s.x, s.z);
    if (g.waypointBody) {
      bodyPos(g.waypointBody, t, P);
      const [wx, wy] = this.w2s(P[0], P[1]);
      ctx.setLineDash([8, 6]); ctx.strokeStyle = 'rgba(255,178,74,0.6)';
      ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(wx, wy); ctx.stroke(); ctx.setLineDash([]);
    }
    // predicted path
    const pr = g.pred;
    if (pr && pr.n > 1 && g.state === 'flight') {
      ctx.strokeStyle = 'rgba(95,227,255,0.8)'; ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < pr.n; i++) {
        const [x, y] = this.w2s(pr.pts[i * 2], pr.pts[i * 2 + 1]);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    // you
    ctx.save();
    ctx.translate(shx, shy);
    ctx.rotate(s.heading);
    ctx.fillStyle = '#5fe3ff';
    ctx.shadowColor = '#5fe3ff'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 5); ctx.lineTo(-3, 0); ctx.lineTo(-6, -5); ctx.closePath(); ctx.fill();
    ctx.restore();
    this.label(shx + 12, shy - 8, 'YOU', '#5fe3ff', 11, 'left', true);

    // scale bar
    const nice = [1, 2, 5];
    let len = 1;
    for (let e = 0; e < 7; e++) for (const n of nice) { const v = n * Math.pow(10, e); if (v * sc < 160) len = v; }
    ctx.strokeStyle = '#8796b6'; ctx.beginPath(); ctx.moveTo(24, H - 30); ctx.lineTo(24 + len * sc, H - 30); ctx.stroke();
    this.label(24, H - 38, `${fmtNum(len)} units`, '#8796b6', 11);
    document.getElementById('mapWhere').textContent = g.env ? g.env.label : '';
  }

  bodyColor(b) {
    return { ice: '#bfe4ff', desert: '#e0b878', lush: '#5fd0a8', volcanic: '#ff7a4a', crystal: '#c9a8ff', rock: '#a89a8c', moon: '#b8bcc6', rogue: '#6f86c8', giant: '#e8b878', earth: '#5fa8ff' }[b.type] || '#ccc';
  }

  label(x, y, text, color, size = 11, align = 'left', bold = false) {
    const ctx = this.ctx;
    ctx.font = `${bold ? 600 : 500} ${size}px 'Chakra Petch', system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = 'rgba(3,4,10,0.7)';
    ctx.fillText(text, x + 1, y + 1);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
}

function verdict(pl) {
  const r = [];
  if (!pl.okFuel) r.push(`the fuel can't brake${pl.down ? ' and land' : ''} at the end`);
  if (!pl.okFood) r.push('you run out of rations');
  if (!pl.okRad) r.push('the radiation kills you');
  if (!pl.okRocks) r.push('you are too fast to dodge rocks');
  return 'Not yet: ' + r.join(', ') + '.';
}
