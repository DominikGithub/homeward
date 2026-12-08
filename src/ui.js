// DOM HUD (gauges, markers, prompts, toasts) and the side panel:
// Craft · Ship · Build · Storage.
import { RES, ITEMS, RECIPES, BUILDINGS, BUILD_ORDER, MODULES, MODULE_ORDER, WARPS, DEPOT, BASE } from './config.js';
import { cargoUsed, haveCount, canAfford, deltaV, mass, sortedCargo } from './ship.js';
import { BODY, bodyPos } from './universe.js';
import { fmtNum, clamp } from './util.js';
import { rockRadius } from './rocks.js';
import { NAV_STEPS } from './nav.js';

const $ = (id) => document.getElementById(id);
const P = [0, 0];
const SP = { x: 0, y: 0, behind: false };
const dot = (k) => `<i style="background:${RES[k].color}"></i>`;
const kc = (k) => `<span class="kc">${k}</span>`;
const ALL = 1e9;
// where a crafted product ends up: fuel and rations have their own tanks, never the hold
const DEST = { fuel: 'into the tank', rations: 'into the pantry', hull: 'repair' };

export function chips(game, cost, times = 1) {
  const base = game.landedBase();
  return Object.entries(cost).map(([k, n]) => {
    const have = Math.floor(haveCount(game, k)), need = n * times;
    const inHold = Math.floor(game.ship.cargo[k] || 0), atBase = base ? Math.floor(base.storage[k] || 0) : 0;
    const tip = base ? `${inHold} in your hold + ${atBase} in this base's storage` : `${inHold} in your hold`;
    return `<span class="chip ${have >= need ? '' : 'short'}" title="${tip}">${dot(k)}${need} ${RES[k].name}<em>${have}</em></span>`;
  }).join('');
}

function outText(out, n = 1) {
  return Object.entries(out).map(([k, v]) => `<span class="chip out">${dot(k)}+${v * n} ${RES[k].name}<small>${DEST[k] || 'into the hold'}</small></span>`).join('');
}

const an = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
const itemChips = (obj) => sortedCargo(obj).map(([k, n]) => `<span class="chip">${dot(k)}${n} ${RES[k].name}</span>`).join('');

const GAUGES = [
  ['fuel', 'Fuel', '#ffb24a'], ['hull', 'Hull', '#c3cbe0'], ['rations', 'Rations', '#7dff9a'],
  ['dose', 'Radiation', '#ff4d61'], ['shield', 'Deflector', '#5fe3ff'], ['cargo', 'Hold', '#8796b6'],
];

// third entry: which "ready" count to show next to the key (things you can do right now)
const KEYS = {
  flight: [['W S', 'thrust'], ['A D', 'turn'], ['F', 'fly the burn'], ['R', 'brake'], ['L', 'land / skim'], ['N', 'nearest fuel'], ['Shift', 'borrow gravity'], ['M', 'map'], ['C', 'craft', 'craft'], ['U', 'ship'], ['I', 'storage'], [', .', 'warp'], ['V', 'camera'], ['H', 'help']],
  surface: [['W S', 'walk'], ['A D', 'turn'], ['Shift', 'run'], ['Space', 'jump'], ['E', 'use / mine'], ['B', 'build', 'build'], ['C', 'craft', 'craft'], ['U', 'ship', 'ship'], ['I', 'storage'], ['M', 'map'], [', .', 'wait'], ['H', 'help']],
  build: [['W A S D', 'move the ghost'], ['E', 'place'], ['Esc', 'cancel']],
};

export class UI {
  constructor(game) {
    this.g = game;
    this.gEl = {};
    const box = $('gauges');
    for (const [k, name, col] of GAUGES) {
      const row = document.createElement('div');
      row.className = 'gauge';
      row.style.setProperty('--c', col);
      row.innerHTML = `<div class="g-top"><span class="kicker">${name}</span><b></b></div><div class="g-bar"><div class="g-fill"></div></div>`;
      box.appendChild(row);
      this.gEl[k] = { row, b: row.querySelector('b'), fill: row.querySelector('.g-fill') };
    }
    this.markers = $('markers');
    this.pool = [];
    this.panel = $('panel');
    this.body = $('panelBody');
    this.tab = 'craft';
    this.hl = null;
    this.ready = { craft: 0, ship: 0, build: 0 };
    this.panel.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) { this.show(t.dataset.tab); this.g.sfx.ui(); return; }
      const el = e.target.closest('[data-a]');
      if (el && !el.disabled) this.g.action(el.dataset.a, el.dataset.k, +el.dataset.n || 1);
    });
    $('panelClose').addEventListener('click', () => this.close());
    this.keysFor = '';
    this.lastPanel = 0;
  }

  // ------------------------------------------------------------ panel
  get open() { return !this.panel.hidden; }
  tabs() {
    const g = this.g, t = [['craft', 'Craft'], ['ship', 'Ship']];
    if (g.state === 'surface') t.push(['build', 'Build']);
    t.push(['storage', 'Storage']);
    return t;
  }
  // hl: a machine type whose recipes get highlighted (pressing E at a Smelter opens its recipes)
  show(tab, hl = null) {
    this.panel.hidden = false;
    if (!this.tabs().some(([k]) => k === tab)) tab = 'craft';
    this.tab = tab;
    this.hl = hl;
    this.scrollHl = !!hl;
    this.countReady();
    this.render();
  }
  close() { this.panel.hidden = true; this.hl = null; }
  dirty() { this.needRender = true; }

  render() {
    const g = this.g;
    this.countReady();
    const tabs = this.tabs().map(([k, n], i) => {
      const c = this.ready[k] || 0;
      return `<button class="tab ${k === this.tab ? 'on' : ''}" data-tab="${k}" ${c ? `title="${c} ready now"` : ''}><span>${i + 1}</span>${n}${c ? `<b class="badge">${c}</b>` : ''}</button>`;
    }).join('');
    if (tabs !== this.tabsHtml) $('tabs').innerHTML = this.tabsHtml = tabs;
    // only touch the DOM when something changed, so a click never lands on a replaced button
    const html = this[`render_${this.tab}`]();
    if (html !== this.bodyHtml) {
      const scroll = this.body.scrollTop;
      this.body.innerHTML = this.bodyHtml = html;
      this.body.scrollTop = scroll;
    }
    if (this.scrollHl) {
      this.scrollHl = false;
      const el = this.body.querySelector('.row.hl');
      if (el) el.scrollIntoView({ block: 'center' });
    }
    this.needRender = false;
    this.lastPanel = g.real;
  }

  // ------------------------------------------------------------ what you can do right now
  // can you craft recipe r here and now? If not, why not (shown under the recipe)
  recipeState(r) {
    const g = this.g, s = g.ship, st = g.st, surf = g.state === 'surface';
    const here = !r.at || (surf && g.colony.has(g.landed, r.at));
    if (!here) {
      const m = BUILDINGS[r.at].name;
      const own = Object.keys(g.colony.bases).filter(id => g.colony.has(id, r.at)).map(id => BODY[id].name);
      const why = surf ? `Locked: build ${an(m)} on ${g.landedBody().name} (B) to unlock this.` : `Locked: land on a world where you built ${an(m)}.`;
      return { here, can: false, can5: false, why: why + (own.length ? ` You have one on ${own.join(', ')}.` : '') };
    }
    if (r.out.fuel && s.fuel >= st.tankCap - 0.5) return { here, can: false, can5: false, why: `Fuel tank is full (${Math.floor(s.fuel)} / ${st.tankCap}).` };
    if (r.out.rations && s.rations >= st.habCap - 0.5) return { here, can: false, can5: false, why: `Pantry is full (${Math.floor(s.rations)} / ${st.habCap}).` };
    if (r.out.hull && s.hull >= st.hullMax - 0.5) return { here, can: false, can5: false, why: 'Hull is already whole.' };
    const missing = Object.entries(r.in).filter(([k, n]) => haveCount(g, k) < n).map(([k, n]) => `${Math.ceil(n - haveCount(g, k))} more ${RES[k].name}`);
    if (missing.length) return { here, can: false, can5: false, why: `Need ${missing.join(' and ')}.` };
    return { here, can: true, can5: canAfford(g, r.in, 5), why: '' };
  }

  // a building worth placing now: the hub first, then extractors, then each machine once
  buildUseful(k, base) {
    if (k === 'hub') return !base;
    if (!base) return false;
    if (k === 'extractor') return true;
    return !base.buildings.some(b => b.type === k);
  }

  countReady() {
    const g = this.g, r = { craft: 0, ship: 0, build: 0 };
    for (const rc of RECIPES) if (this.recipeState(rc).can) r.craft++;
    if (g.state === 'surface') {
      for (const k of MODULE_ORDER) {
        const next = MODULES[k].levels[g.ship.modules[k] + 1];
        if (next && canAfford(g, next.cost)) r.ship++;
      }
      const base = g.colony.base(g.landed);
      for (const k of BUILD_ORDER) if (this.buildUseful(k, base) && canAfford(g, BUILDINGS[k].cost)) r.build++;
    }
    this.ready = r;
    return r;
  }

  // ------------------------------------------------------------ storage blocks
  // the ship has three separate stores: the fuel tank, the pantry and the hold
  shipStores(compact) {
    const g = this.g, s = g.ship, st = g.st, used = cargoUsed(s);
    const bin = (name, col, v, cap, what) => `<div class="bin" style="--c:${col}">
        <div class="bin-top"><span>${name}</span><b>${Math.floor(v)} / ${cap}</b></div>
        <div class="bar"><div style="width:${clamp(v / cap * 100, 0, 100)}%"></div></div><small>${what}</small></div>`;
    return `<section>
      <h3>On your ship</h3>
      <div class="bins">${bin('Fuel tank', RES.fuel.color, s.fuel, st.tankCap, 'fuel only')}${bin('Pantry', RES.rations.color, s.rations, st.habCap, 'rations only')}${bin('Hold', '#a9b6d4', used, st.cargoCap, 'materials &amp; parts')}</div>
      <div class="chips"><span class="lbl">In the hold</span>${itemChips(s.cargo) || '<span class="muted">empty</span>'}</div>
      ${compact ? '' : `<div class="note">Fuel and rations have their own tanks. They never take hold space, and they can't be unloaded or stored at a base. Crafted fuel goes straight into the tank, crafted rations into the pantry.</div>`}
    </section>`;
  }

  // short summary of this world's base storage, for the craft / build / ship tabs
  baseLine(what) {
    const g = this.g, base = g.landedBase();
    if (!base) return '';
    return `<section>
      <h3>Base storage · ${g.landedBody().name}</h3>
      <div class="chips">${itemChips(base.storage) || '<span class="muted">empty</span>'}</div>
      <div class="desc">${what} use your hold <b>and</b> this storage ("have" counts both, the base is used first). To take things to another world, load them in <b>Storage</b> (I).</div>
    </section>`;
  }

  transferHtml(base, body) {
    const g = this.g, s = g.ship;
    const free = g.st.cargoCap - cargoUsed(s);
    const keys = ITEMS.filter(k => (s.cargo[k] || 0) >= 1 || (base.storage[k] || 0) >= 1);
    const btn = (a, k, n, label, ok, tip) => `<button class="btn mini ${a === 'store' ? 'ghost' : ''}" data-a="${a}" data-k="${k}" data-n="${n}" title="${tip}" ${ok ? '' : 'disabled'}>${label}</button>`;
    const rows = keys.map(k => {
      const h = Math.floor(s.cargo[k] || 0), b = Math.floor(base.storage[k] || 0), nm = RES[k].name;
      const take = b >= 1 && free >= 1, store = h >= 1;
      return `<div class="xfer-row">
        <span class="xf-name">${dot(k)}${nm}</span>
        <b class="xf-n">${h}</b>
        <span class="xf-btns">${btn('take', k, ALL, '◂ all', take, `Load all ${nm} that fits into your hold`)}${btn('take', k, 10, '◂ 10', take, `Load 10 ${nm} into your hold`)}${btn('take', k, 1, '◂ 1', take, `Load 1 ${nm} into your hold`)}<i class="sep"></i>${btn('store', k, 1, '1 ▸', store, `Store 1 ${nm} at the base`)}${btn('store', k, 10, '10 ▸', store, `Store 10 ${nm} at the base`)}${btn('store', k, ALL, 'all ▸', store, `Store all your ${nm} at the base`)}</span>
        <b class="xf-n">${b}</b>
      </div>`;
    }).join('');
    const ex = base.buildings.filter(b => b.type === 'extractor');
    const rates = {};
    for (const e of ex) if (e.res) rates[e.res] = (rates[e.res] || 0) + BASE.extract;
    const rateTxt = Object.entries(rates).map(([k, r]) => `${dot(k)}+${(r * 100).toFixed(0)} ${RES[k].name} every 100 days`).join(' · ');
    return `<section>
      <h3>Move materials · ${body.name} base</h3>
      <div class="xfer">
        <div class="xfer-row head"><span>Item</span><span class="xf-n">Hold</span><span class="xf-btns lbls"><span>◂ load into ship</span><span>store at base ▸</span></span><span class="xf-n">Base</span></div>
        ${rows || '<div class="desc">Nothing here yet: your hold and this base are both empty.</div>'}
      </div>
      <div class="stat-line"><span>Hold space left: <b>${Math.floor(free)}</b></span><span>Base storage has no limit</span></div>
      <div class="btn-row"><button class="btn" data-a="load" ${free >= 1 && Object.values(base.storage).some(n => n >= 1) ? '' : 'disabled'}>◂ Load all that fits</button><button class="btn ghost" data-a="unload" ${cargoUsed(s) >= 1 ? '' : 'disabled'}>Store the whole hold ▸</button></div>
      <div class="note">You don't have to move anything to craft, build or upgrade here: all of that uses your hold <b>and</b> this base. Load only what you want to take to another world. Bases store materials, not fuel: keep ice here and craft fuel from it when you need it.</div>
      <div class="desc">${rateTxt ? `Extractors: ${rateTxt} (each stops at ${BASE.cap}).` : 'No extractors yet: build one on a deposit and it fills this storage, even while you are away.'}</div>
    </section>`;
  }

  depotHtml(dep, body) {
    const g = this.g, s = g.ship, st = g.st;
    if (g.t < dep.at + DEPOT.build) {
      return `<section><h3>Robot depot · ${body.name}</h3><div class="desc">The robots are still building: ${Math.ceil(dep.at + DEPOT.build - g.t)} days to go.</div></section>`;
    }
    const f = Math.floor(Math.min(dep.fuel, st.tankCap - s.fuel)), r = Math.floor(Math.min(dep.rations, st.habCap - s.rations));
    const full = st.tankCap - s.fuel < 1 && st.habCap - s.rations < 1;
    const label = f + r >= 1 ? `Take +${f} fuel &amp; +${r} rations` : full ? 'Your tank and pantry are full' : 'Empty for now: it refills over time';
    const res = body.res || {};
    const perF = (res.ice ? DEPOT.fuel : DEPOT.fuel * 0.3) * 100, perR = (res.carbon ? DEPOT.rations : DEPOT.rations * 0.4) * 100;
    return `<section><h3>Robot depot · ${body.name}</h3>
      <div class="chips"><span class="chip">${dot('fuel')}${Math.floor(dep.fuel)} / ${DEPOT.fuelCap} Fuel</span><span class="chip">${dot('rations')}${Math.floor(dep.rations)} / ${DEPOT.rationCap} Rations</span></div>
      <div class="btn-row"><button class="btn amber" data-a="depot" ${f + r >= 1 ? '' : 'disabled'}>${label}</button></div>
      <div class="desc">The robots make about +${Math.round(perF)} fuel and +${Math.round(perR)} rations every 100 days, on their own. You can take from a depot but not store in it. Its shelter heals radiation. Shortcut: press E at the depot.</div>
    </section>`;
  }

  elsewhereHtml() {
    const g = this.g, here = g.state === 'surface' ? g.landed : null;
    const rows = [];
    for (const id of Object.keys(g.colony.bases)) {
      if (id === here) continue;
      const b = g.colony.bases[id];
      const machines = [...new Set(b.buildings.map(x => x.type).filter(t => t !== 'hub' && t !== 'extractor'))].map(t => BUILDINGS[t].name);
      rows.push(`<div class="else-row"><b>${BODY[id].name}</b> base${machines.length ? ` · <span class="muted">${machines.join(', ')}</span>` : ''}
        <div class="chips">${itemChips(b.storage) || '<span class="muted">storage empty</span>'}</div></div>`);
    }
    for (const id of Object.keys(g.colony.depots)) {
      if (id === here) continue;
      const d = g.colony.depots[id];
      const txt = g.t >= d.at + DEPOT.build ? `${Math.floor(d.fuel)} fuel · ${Math.floor(d.rations)} rations ready` : `robots building · ${Math.ceil(d.at + DEPOT.build - g.t)} days to go`;
      rows.push(`<div class="else-row"><b>${BODY[id].name}</b> robot depot · <span class="muted">${txt}</span></div>`);
    }
    for (const p of g.colony.probes) rows.push(`<div class="else-row">Robot probe on its way to <b>${BODY[p.target].name}</b> · <span class="muted">arrives in ${Math.ceil(g.colony.probeEta(p, g.t))} days</span></div>`);
    return `<section><h3>Elsewhere</h3>${rows.join('') || '<div class="desc">No other bases or depots yet.</div>'}
      ${rows.length ? '<div class="desc">What is stored on other worlds stays there: land there to use it.</div>' : ''}</section>`;
  }

  // ------------------------------------------------------------ tabs
  recipeRow(r, s) {
    const g = this.g;
    return `<div class="row ${s.here ? '' : 'dim'} ${this.hl && r.at === this.hl ? 'hl' : ''}">
        <div class="row-main"><div class="row-title"><b>${r.name}</b>${r.at ? `<span class="tag">${BUILDINGS[r.at].name}</span>` : ''}</div>
          <div class="chips">${chips(g, r.in)}<span class="arrow">→</span>${outText(r.out)}</div>
          <div class="desc">${s.why ? `<span class="${s.here ? 'amb' : ''}">${s.why}</span>` : r.desc}</div></div>
        <div class="row-btns"><button class="btn" data-a="craft" data-k="${r.id}" data-n="1" ${s.can ? '' : 'disabled'}>Craft</button>
          <button class="btn ghost" data-a="craft" data-k="${r.id}" data-n="5" ${s.can5 ? '' : 'disabled'}>×5</button></div>
      </div>`;
  }

  render_craft() {
    const g = this.g, surf = g.state === 'surface', world = surf ? g.landedBody().name : '';
    const kit = [], mach = [], locked = [];
    for (const r of RECIPES) {
      const s = this.recipeState(r);
      (!r.at ? kit : s.here ? mach : locked).push(this.recipeRow(r, s));
    }
    let html = this.shipStores(true) + this.baseLine('Crafting here can');
    html += `<section><h3>Field kit <span class="muted">anywhere, even in flight</span></h3>${kit.join('')}</section>`;
    if (surf) {
      html += `<section><h3>Machines on ${world}</h3>
        <div class="note">A machine unlocks its recipe on all of ${world}. You don't need to stand next to it: press <b>C</b> anywhere on this world.</div>
        ${mach.join('') || '<div class="desc">No machines here yet. Build them with <b>B</b> (a Base hub first).</div>'}</section>`;
    }
    if (locked.length) {
      html += `<section><h3>Locked <span class="muted">${surf ? `needs that machine on ${world}` : 'land at a world with the machine'}</span></h3>${locked.join('')}</section>`;
    }
    return html;
  }

  render_ship() {
    const g = this.g, s = g.ship, st = g.st;
    const m = mass(s, st), dv = deltaV(s, st);
    const landed = g.state === 'surface';
    const now = { tank: `now ${Math.floor(s.fuel)} fuel`, cargo: `${Math.floor(cargoUsed(s))} used`, hab: `now ${Math.floor(s.rations)} rations`, hull: `now ${Math.ceil(s.hull)}` };
    const rows = MODULE_ORDER.map(k => {
      const def = MODULES[k], lv = s.modules[k], cur = def.levels[lv], next = def.levels[lv + 1];
      const pips = def.levels.map((_, i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('');
      let right = '<span class="muted">max</span>';
      if (next) {
        const can = landed && canAfford(g, next.cost);
        right = `<button class="btn" data-a="install" data-k="${k}" ${can ? '' : 'disabled'}>Install</button>`;
      }
      return `<div class="row">
        <div class="row-main"><div class="row-title"><b>${def.name}</b><span class="pips">${pips}</span></div>
          <div class="desc">${cur.name}: ${cur.info}${now[k] ? ` · <span class="cy">${now[k]}</span>` : ''}</div>
          ${next ? `<div class="next">Next · <b>${next.name}</b>: ${next.info}<span class="mass">+${(next.mass - cur.mass).toFixed(1)} t</span></div><div class="chips">${chips(g, next.cost)}</div>` : ''}
        </div>
        <div class="row-btns">${right}</div>
      </div>`;
    }).join('');
    return `<section>
      <h3>Your ship</h3>
      <div class="ship-stats">
        <div><b>${m.toFixed(1)} t</b><span>mass</span></div>
        <div><b>${fmtNum(dv)}</b><span>Δv left</span></div>
        <div><b>${(st.thrust / m).toFixed(1)}</b><span>accel</span></div>
        <div><b>${fmtNum(st.ve)}</b><span>exhaust</span></div>
      </div>
      <div class="note">${landed ? 'Bigger is slower: every module adds mass, so each tank of fuel buys less speed. Faster engines fix that.' : 'You can only install modules while landed (on any world: no machine needed).'}</div>
    </section>${this.baseLine('Upgrades')}<section><h3>Modules</h3>${rows}</section>`;
  }

  render_build() {
    const g = this.g, world = g.landedBody().name;
    const base = g.colony.base(g.landed);
    const rows = BUILD_ORDER.map(k => {
      const d = BUILDINGS[k];
      const needHub = k !== 'hub' && !base;
      const already = k === 'hub' && base;
      const count = base ? base.buildings.filter(b => b.type === k).length : 0;
      const machine = k !== 'hub' && k !== 'extractor';
      const unlocks = RECIPES.filter(r => r.at === k).map(r => r.name).join(', ');
      const can = !needHub && !already && canAfford(g, d.cost);
      let desc = d.desc;
      if (already) desc = `${world} already has your hub.`;
      else if (needHub) desc = 'Found a base first: build a Base hub.';
      else if (machine && count) desc = `Already built here. One is enough: it unlocks <b>${unlocks}</b> everywhere on ${world}.`;
      else if (machine) desc = `${d.desc} Unlocks <b>${unlocks}</b> in the craft menu, anywhere on ${world}.`;
      return `<div class="row ${needHub || already || (machine && count) ? 'dim' : ''}">
        <div class="row-main"><div class="row-title"><b>${d.name}</b>${count ? `<span class="tag">${machine ? 'built ✓' : `×${count}`}</span>` : ''}</div>
          <div class="chips">${chips(g, d.cost)}</div>
          <div class="desc">${desc}</div></div>
        <div class="row-btns"><button class="btn" data-a="build" data-k="${k}" ${can ? '' : 'disabled'}>Place</button></div>
      </div>`;
    }).join('');
    return this.shipStores(true) + this.baseLine('Buildings') + `<section><h3>Build on ${world}</h3>${rows}</section>`;
  }

  render_storage() {
    const g = this.g;
    let html = this.shipStores(false);
    if (g.state === 'surface') {
      const id = g.landed, body = g.landedBody();
      const base = g.colony.base(id), dep = g.colony.depots[id];
      if (base) html += this.transferHtml(base, body);
      else html += `<section><h3>Base storage · ${body.name}</h3><div class="desc">No base on ${body.name}. Build a <b>Base hub</b> (B) to store materials here. Extractors then fill it, even while you are away.</div></section>`;
      if (dep) html += this.depotHtml(dep, body);
    }
    return html + this.elsewhereHtml();
  }

  // ------------------------------------------------------------ HUD
  setMode(mode, name, desc) {
    document.body.className = `m-${mode}`;
    if (this.modeName !== name) { $('hudModeName').textContent = this.modeName = name; }
    if (this.modeDesc !== desc) { $('hudModeDesc').textContent = this.modeDesc = desc; }
  }

  gauge(k, v, max, text, warn) {
    const e = this.gEl[k];
    if (max <= 0) { e.row.hidden = true; return; }
    e.row.hidden = false;
    e.fill.style.width = `${clamp(v / max * 100, 0, 100)}%`;
    if (e.t !== text) e.b.textContent = e.t = text;
    e.row.classList.toggle('low', !!warn);
  }

  updateCommon() {
    const g = this.g, s = g.ship, st = g.st;
    this.gauge('fuel', s.fuel, st.tankCap, `${Math.floor(s.fuel)} / ${st.tankCap}`, s.fuel < st.tankCap * 0.15);
    this.gauge('hull', s.hull, st.hullMax, `${Math.ceil(s.hull)} / ${st.hullMax}`, s.hull < st.hullMax * 0.3);
    const drain = g.env && g.env.deep ? 0.1 * (1 - st.recycle) - st.grow : -st.grow;
    this.gauge('rations', s.rations, st.habCap, `${Math.floor(s.rations)} / ${st.habCap}${drain > 0.0005 ? ` · ${Math.floor(s.rations / drain)} days` : ''}`, s.rations < st.habCap * 0.2 && drain > 0);
    this.gauge('dose', s.dose, 100, `${Math.round(s.dose)}%`, s.dose > 65);
    this.gauge('shield', s.shield, st.deflPool, `${Math.floor(s.shield)}`, false);
    this.gauge('cargo', cargoUsed(s), st.cargoCap, `${Math.floor(cargoUsed(s))} / ${st.cargoCap}`, false);
    const w = WARPS[g.warpIdx];
    const we = $('hudWarp');
    const wt = w > 1 ? `${'▸'.repeat(g.warpIdx)} ${w}× time` : '';
    if (we.textContent !== wt) we.textContent = wt;
    const day = `Day ${Math.floor(g.t)}`;
    if (this.dayT !== day) $('hudDay').textContent = this.dayT = day;
    const obj = g.objective();
    if (this.objT !== obj) { $('hudObjText').innerHTML = this.objT = obj; $('hudObj').classList.remove('pop'); void $('hudObj').offsetWidth; $('hudObj').classList.add('pop'); }
    if (g.real - (this.readyAt || 0) > 0.3) { this.readyAt = g.real; this.countReady(); }
    if (this.open && (this.needRender || g.real - this.lastPanel > 1)) this.render();
  }

  where(kicker, place) {
    if (this.k1 !== kicker) $('hudWhere').textContent = this.k1 = kicker;
    if (this.k2 !== place) $('hudPlace').textContent = this.k2 = place;
  }

  // the key bar; a number next to a key means "this many things you can do right now"
  keys(set) {
    const html = KEYS[set].map(([k, d, r]) => {
      const n = r ? this.ready[r] || 0 : 0;
      return `<span class="${n ? 'hot' : ''}">${kc(k)}${d}${n ? `<b class="cnt" title="${n} ready now">${n}</b>` : ''}</span>`;
    }).join('');
    if (this.keysFor === html) return;
    $('keys').innerHTML = this.keysFor = html;
  }

  prompt(html) {
    if (this.promptT !== html) { $('prompt').innerHTML = this.promptT = html; $('prompt').classList.toggle('on', !!html); }
  }

  readout(html) { if (this.readT !== html) $('readout').innerHTML = this.readT = html; }

  alert(text, cls = '') {
    const el = $('alert');
    const key = text + cls;
    if (this.alertT === key) return;
    this.alertT = key;
    el.textContent = text;
    el.className = `alert ${text ? 'on' : ''} ${cls}`;
  }

  toast(text, color = '#5fe3ff') {
    const el = $('toast');
    el.textContent = text;
    el.style.color = color;
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }

  log(html, color) {
    const box = $('log');
    const d = document.createElement('div');
    d.className = 'log-item';
    if (color) d.style.setProperty('--c', color);
    d.innerHTML = html;
    box.appendChild(d);
    while (box.children.length > 5) box.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 6000);
    setTimeout(() => d.remove(), 7000);
  }

  // marker pool
  mk(i, x, y, html, cls) {
    let m = this.pool[i];
    if (!m) { m = document.createElement('div'); this.markers.appendChild(m); this.pool[i] = m; }
    if (m._h !== html) { m.innerHTML = html; m._h = html; }
    if (m._c !== cls) { m.className = 'mk ' + cls; m._c = cls; }
    m.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    m.hidden = false;
  }
  mkEnd(n) { for (let i = n; i < this.pool.length; i++) this.pool[i].hidden = true; }

  edge(x, y) {
    const W = innerWidth, H = innerHeight, m = 40;
    const cx = W / 2, cy = H / 2;
    let dx = x - cx, dy = y - cy;
    const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6));
    if (k >= 1) return null;
    return { x: cx + dx * k, y: cy + dy * k, a: Math.atan2(dy, dx) };
  }

  flightMarkers(info) {
    const g = this.g, fv = g.flight, s = g.ship;
    let n = 0;
    const wp = g.waypointBody;
    for (const b of g.bodies) {
      if (b === wp) continue;
      if (b.kind === 'moon' && fv.zoom > 3000) continue;
      bodyPos(b, g.t, P);
      fv.project(P[0], P[1], s.x, s.z, SP);
      if (SP.behind || SP.x < -20 || SP.y < -20 || SP.x > innerWidth + 20 || SP.y > innerHeight + 20) continue;
      const d = Math.hypot(P[0] - s.x, P[1] - s.z);
      const tag = (g.colony.base(b.id) ? ' ⌂' : '') + (g.colony.depots[b.id] ? ' ◆' : '');
      const off = b.kind === 'star' ? 0 : Math.max(10, b.R / fv.zoom * innerHeight * 1.0);
      this.mk(n++, SP.x, SP.y + off, `<span class="mk-n">${b.name}${tag}</span><span class="mk-d">${fmtNum(d)}</span>`, b.kind === 'star' ? 'star' : '');
    }
    if (wp) {
      bodyPos(wp, g.t, P);
      fv.project(P[0], P[1], s.x, s.z, SP);
      const d = Math.hypot(P[0] - s.x, P[1] - s.z);
      const e = SP.behind ? this.edge(innerWidth - SP.x, innerHeight - SP.y) : this.edge(SP.x, SP.y);
      const ca = info.pred && info.pred.closest < Infinity ? ` · pass ${fmtNum(info.pred.closest)}` : '';
      const html = `<span class="arrow" style="transform:rotate(${e ? e.a + Math.PI / 2 : 0}rad)"></span><span class="dia"></span><span class="mk-n">NEXT · ${wp.name}</span><span class="mk-d">${fmtNum(d)}${ca}</span>`;
      if (e) this.mk(n++, e.x, e.y, html, 'next off');
      else this.mk(n++, SP.x, SP.y, html, 'next');
    }
    for (const th of info.threats) {
      fv.project(th.rk.x, th.rk.z, s.x, s.z, SP);
      const e = this.edge(SP.x, SP.y);
      const r = Math.max(14, rockRadius(th.rk) / fv.zoom * innerHeight * 1.3);
      const html = `<span class="ring" style="width:${r * 2}px;height:${r * 2}px;margin:-${r}px 0 0 -${r}px"></span><span class="mk-d">${th.tti.toFixed(1)} d</span>`;
      if (e) this.mk(n++, e.x, e.y, html, 'threat off');
      else this.mk(n++, SP.x, SP.y, html, 'threat');
      if (n > 60) break;
    }
    if (info.mineRock) {
      fv.project(info.mineRock.x, info.mineRock.z, s.x, s.z, SP);
      this.mk(n++, SP.x, SP.y, `<span class="mk-n">${RES[info.mineRock.type].name} rock</span>`, 'rock');
    }
    this.mkEnd(n);
  }

  // the Ship OS panel under the gauges (flight only); text refreshes ~8× a second
  navPanel(v) {
    const el = $('nav');
    if (!v) { if (!el.hidden) el.hidden = true; return; }
    el.hidden = false;
    const now = this.g.real;
    if (v.step === this.navStep && now - (this.navAt || 0) < 0.12) return;
    this.navStep = v.step; this.navAt = now;
    const idx = NAV_STEPS.findIndex(([k]) => k === v.step);
    const steps = NAV_STEPS.map(([k, n], i) => `<span class="ns${i === idx ? ' on' : i < idx ? ' done' : ''}">${k === 'land' && v.skim ? 'Skim' : n}</span>`).join('');
    const html = `${steps}§${v.title}§${v.text}§${v.detail}`;
    if (html === this.navHtml) return;
    this.navHtml = html;
    $('navSteps').innerHTML = steps;
    $('navTitle').textContent = v.title;
    $('navText').innerHTML = v.text;
    $('navDetail').innerHTML = v.detail;
    $('navDetail').hidden = !v.detail;
  }

  surfaceMarkers() {
    const g = this.g, sv = g.surface;
    let n = 0;
    const pp = sv.playerPos();
    const v = pp.clone();
    for (const o of sv.objects) {
      const d = o.u.angleTo(sv.pu) * sv.Rs;
      if (o.kind === 'deposit' && d > 45) continue;
      if (o === sv.focus && o.kind !== 'deposit') continue;   // a deposit keeps its label: it shows what's left while you mine
      v.copy(o.u).multiplyScalar(sv.ground(o.u) + (o.kind === 'deposit' ? 2.6 : 4.5));
      sv.project(v, SP);
      if (SP.behind) continue;
      if (o.kind === 'deposit') this.mk(n++, SP.x, SP.y, `<span class="pin" style="--c:${RES[o.type].color}"></span>${d < 18 ? `<span class="mk-d">${RES[o.type].name} ${Math.floor(o.left)}</span>` : ''}`, 'dep');
      else if (o.kind === 'ship' && d > 10) this.mk(n++, SP.x, SP.y, `<span class="mk-n">Ship</span><span class="mk-d">${Math.round(d)}</span>`, 'ship');
    }
    this.mkEnd(n);
  }
}
