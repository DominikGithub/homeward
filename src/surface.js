// Walking on a planet: a small round world (you can walk all the way around it),
// deposits to mine, your landed ship, and the base you build. Third-person camera.
import * as THREE from 'three';
import { terrainFn, surfaceColor, shoreColor, seaLevel, lookOf, PALETTES } from './textures.js';
import { EarthLife } from './earth.js';
import { buildAstronaut, buildBuilding, buildDeposit, buildShip, ghostOf, GEAR_H } from './models.js';
import { BUILDINGS, RES } from './config.js';
import { rng, hashStr, makeNoise, clamp, lerp } from './util.js';

const UP = new THREE.Vector3(0, 1, 0);
const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tm = new THREE.Matrix4();
const fxHand = new THREE.Vector3(), fxTgt = new THREE.Vector3(), fxDir = new THREE.Vector3(),
  fxSide = new THREE.Vector3(), fxUp = new THREE.Vector3(), WHITE = new THREE.Color(1, 1, 1);

export const surfaceRadius = (b) => 28 + b.R * 2.6;

function pick(mix, r) {
  let tot = 0;
  for (const k in mix) tot += mix[k];
  let x = r() * tot;
  for (const k in mix) { x -= mix[k]; if (x <= 0) return k; }
  return Object.keys(mix)[0];
}

function randUnit(r, out = new THREE.Vector3()) {
  const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return out.set(Math.cos(a) * s, u, Math.sin(a) * s);
}

// where you step out of the ship: next to the pad at the north pole
export const SPAWN = new THREE.Vector3(0.18, 1, 0.12).normalize();
const POLE = new THREE.Vector3(0, 1, 0);

// Deposits of a world. seed 0 is the classic fixed layout (the RL bridge and saves from before
// random worlds use it); a new game picks its own seed (Game.worldSeed), so amounts and places
// differ every game. The same seed always gives the same layout: only what you've mined is saved.
export function genDeposits(b, seed = 0) {
  const Rs = surfaceRadius(b);
  const r = rng(hashStr(b.id + ':dep' + (seed ? ':' + seed : '')));
  const res = b.res || {};
  const keys = Object.keys(res);
  if (!keys.length) return [];
  let W = 0;
  for (const k of keys) W += res[k];
  const count = Math.round(W * (b.sparse ? 1.5 : 3.2));
  const out = [];
  const tooClose = (u, min) => out.some(d => d.u.distanceTo(u) * Rs < min);
  // a few of the world's most common resources right next to the landing pad, so the first
  // steps are easy. A random game puts the first one a few steps from where you step out and
  // scatters the others around the pad (clear of the pad, the ship and you).
  const starters = [...keys].sort((a, c) => res[c] - res[a]).slice(0, b.sparse ? 2 : 3);
  if (!seed) {
    starters.forEach((type, i) => {
      const a = i * 2.1 + 0.7;
      const u = new THREE.Vector3(Math.cos(a) * 15 / Rs, 1, Math.sin(a) * 15 / Rs).normalize();
      out.push({ type, u, amount: 14 + Math.floor(r() * 8), seed: (r() * 1e9) | 0 });
    });
  } else {
    const e1 = new THREE.Vector3(0, 0, 1).cross(SPAWN).normalize(), e2 = new THREE.Vector3().crossVectors(SPAWN, e1);
    starters.forEach((type, i) => {
      let u = null;
      for (let k = 0; k < 60 && !u; k++) {
        let c;
        if (i === 0) {
          const t = r() * Math.PI * 2, d = (5 + r() * 4) / Rs;
          c = SPAWN.clone().addScaledVector(e1, Math.cos(t) * d).addScaledVector(e2, Math.sin(t) * d).normalize();
        } else {
          const a = r() * Math.PI * 2, d = (10 + r() * 10) / Rs;
          c = new THREE.Vector3(Math.cos(a) * d, 1, Math.sin(a) * d).normalize();
        }
        if (c.angleTo(POLE) * Rs < 7 || c.angleTo(SPAWN) * Rs < 3.5 || tooClose(c, 6)) continue;
        u = c;
      }
      if (u) out.push({ type, u, amount: 12 + Math.floor(r() * 12), seed: (r() * 1e9) | 0 });
    });
  }
  let guard = 0;
  while (out.length < count && guard++ < 2000) {
    const u = randUnit(r);
    if (u.y > 1 - 120 / (Rs * Rs)) continue;        // keep the pad clear
    if (tooClose(u, 5)) continue;
    const type = pick(res, r);
    const rare = type === 'uranium' || type === 'crystal';
    const amount = Math.round((rare ? 8 + r() * 8 : 12 + r() * 16) * (b.sparse ? 0.85 : 1));
    out.push({ type, u, amount, seed: (r() * 1e9) | 0 });
  }
  return out;
}

const SKY_VS = `varying vec3 vDir;
void main() { vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
// Stars: measured against the camera's real horizon (on these small worlds it lies well below
// the player's level), they fade out softly near it where there's air to look through, and
// shine right down to the ground on airless worlds.
const SKY_FS = `uniform vec3 up; uniform vec3 sunDir; uniform vec3 zen; uniform vec3 hor; uniform float hasSun;
uniform vec3 camUp; uniform float horizon; uniform float atmo;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = dot(d, up);
  float day = hasSun * smoothstep(-0.25, 0.35, dot(up, sunDir));
  vec3 col = mix(hor, zen, smoothstep(-0.05, 0.7, h));
  col = mix(vec3(0.004, 0.006, 0.016), col, day);
  float sd = max(dot(d, sunDir), 0.0) * hasSun;
  col += vec3(1.0, 0.93, 0.8) * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.18 * day);
  float s = hash(floor(d * 260.0));
  float above = dot(d, camUp) - horizon;
  float clear = mix(1.0, 0.15 + 0.85 * smoothstep(0.0, 0.35, above), atmo);
  col += vec3(0.9, 0.95, 1.0) * step(0.9965, s) * (1.0 - day) * clear;
  gl_FragColor = vec4(col, 1.0);
}`;

export class SurfaceView {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 3000);
    this.scene = null;
    this.zoom = 9;
    this.zoomT = 9;
  }

  // build the world for body b. state: saved per-world data { mined: {idx: amountLeft} }
  enter(game, b) {
    this.leave();
    this.body = b;
    const L = this.look = lookOf(b);
    const Rs = this.Rs = surfaceRadius(b);
    const scene = this.scene = new THREE.Scene();
    const hf = terrainFn(b), fd = makeNoise(hashStr(b.id) + 5);
    const sea = seaLevel(b);
    this.seaR = sea >= 0 ? Rs + (sea - 0.5) * 7 : -1;
    const relief = (u) => (hf(u.x, u.y, u.z) - 0.5) * 7 + (fd(u.x * 9, u.y * 9, u.z * 9, 3) - 0.5) * 2.6;
    const padK = (u) => clamp((1 - u.y) * Rs * Rs / 2 / 90, 0, 1);   // flatten around the north-pole pad
    this.height = (u) => Rs + relief(u) * padK(u);
    this.ground = (u) => Math.max(this.height(u), this.seaR);
    // how high above the sea a spot is by its own relief, so the pad flattened into a hill
    // still counts as hill (Earth's sand, palms and flowers go by this)
    const shoreD = (rel, k) => Rs + Math.max(rel, rel * k) - this.seaR;
    this.shoreD = (u) => shoreD(relief(u), padK(u));
    const earth = b.type === 'earth' && this.seaR > 0;

    // terrain
    const geo = new THREE.IcosahedronGeometry(1, 44);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      tv.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const rel = relief(tv), k = padK(tv), h = Rs + rel * k;
      const n = hf(tv.x, tv.y, tv.z);
      surfaceColor(b, n, tv.x, c);
      if (earth) shoreColor(c, shoreD(rel, k));     // sandy beaches, and paler shallows
      const shade = 0.72 + fd(tv.x * 20, tv.y * 20, tv.z * 20, 2) * 0.22;
      col.set([c.r * shade, c.g * shade, c.b * shade], i * 3);
      pos.setXYZ(i, tv.x * h, tv.y * h, tv.z * h);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 })));
    if (this.seaR > 0) {
      const lava = L.glowSea;
      const seaMat = lava
        ? new THREE.MeshStandardMaterial({ color: '#ff5a1a', emissive: '#ff4a10', emissiveIntensity: 1.3, roughness: 0.6 })
        : new THREE.MeshStandardMaterial({ color: L.sea, transparent: true, opacity: 0.82, roughness: 0.15, metalness: 0.3 });
      scene.add(new THREE.Mesh(new THREE.SphereGeometry(this.seaR, 96, 64), seaMat));
    }

    // sky + light
    this.sunDir = new THREE.Vector3(0.45, 1, 0.3).normalize();
    const hasSun = L.dark ? 0 : 1;
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { up: { value: new THREE.Vector3(0, 1, 0) }, sunDir: { value: this.sunDir }, zen: { value: new THREE.Color(L.sky[0]) }, hor: { value: new THREE.Color(L.sky[1]) }, hasSun: { value: hasSun },
        camUp: { value: new THREE.Vector3(0, 1, 0) }, horizon: { value: 0 }, atmo: { value: L.atmo ? 1 : 0 } },
      vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    this.sunLight = new THREE.DirectionalLight('#fff4e6', hasSun ? 1.7 : 0);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(200);
    scene.add(this.sunLight, this.sunLight.target);
    const pal = PALETTES[L.pal];
    this.hemi = new THREE.HemisphereLight(L.sky[1], pal[0], L.dark ? 0.35 : 0.45);
    scene.add(this.hemi);
    scene.add(new THREE.AmbientLight('#8090b0', L.dark ? 0.25 : 0.1));
    scene.fog = new THREE.Fog(new THREE.Color(L.sky[1]).multiplyScalar(hasSun ? 1 : 0.05), Rs * 0.9, Rs * 3);
    this.fogDay = new THREE.Color(L.sky[1]);

    // decor: scattered rocks (and plants on living worlds)
    const r = rng(hashStr(b.id + ':decor'));
    const rockGeo = new THREE.DodecahedronGeometry(0.5);
    const decor = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: earth ? '#8f8b84' : pal[1], roughness: 0.9, flatShading: true }), 160);
    const q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < 160; i++) {
      const u = randUnit(r);
      if (u.y > 0.995) { decor.setMatrixAt(i, tm.makeScale(0, 0, 0)); continue; }
      q.setFromUnitVectors(UP, u);
      const sc = 0.4 + r() * r() * 2.2;
      s.set(sc, sc * 0.6, sc);
      tm.compose(tv.copy(u).multiplyScalar(this.ground(u)), q, s);
      decor.setMatrixAt(i, tm);
    }
    scene.add(decor);
    if (b.type === 'lush') {
      const tree = new THREE.InstancedMesh(new THREE.ConeGeometry(0.7, 2.6, 7), new THREE.MeshStandardMaterial({ color: '#2fb38a', roughness: 0.8, flatShading: true }), 120);
      let k = 0;
      for (let i = 0; i < 400 && k < 120; i++) {
        const u = randUnit(r);
        if (u.y > 0.99 || this.height(u) <= this.seaR + 0.2) continue;
        q.setFromUnitVectors(UP, u);
        const sc = 0.7 + r() * 0.9;
        tm.compose(tv.copy(u).multiplyScalar(this.height(u) + 1.1 * sc), q, s.set(sc, sc, sc));
        tree.setMatrixAt(k++, tm);
      }
      tree.count = k;
      scene.add(tree);
    }

    // deposits
    this.objects = [];
    const st = game.surfaceState(b.id);
    this.deposits = genDeposits(b, game.worldSeed || 0).map((d, i) => {
      const left = st.mined[i] ?? d.amount;
      const dep = { ...d, idx: i, left, kind: 'deposit', r: 1.3 };
      if (left > 0.5) {
        dep.obj = buildDeposit(d.type, d.seed);
        this.place(dep.obj, d.u, 0);
        dep.obj.scale.setScalar(0.7 + 0.5 * Math.min(1, left / d.amount));
        scene.add(dep.obj);
        this.objects.push(dep);
      }
      return dep;
    });
    // home: palms, trees, flowers, rabbits and gulls (see earth.js)
    this.life = earth ? new EarthLife(this, scene, this.deposits) : null;

    // ship on the pad
    this.shipU = new THREE.Vector3(0, 1, 0);
    this.shipObj = new THREE.Group();
    this.setShip(game.ship.modules);
    this.shipObj.scale.setScalar(1.6);
    this.place(this.shipObj, this.shipU, 0);
    scene.add(this.shipObj);
    this.objects.push({ kind: 'ship', u: this.shipU, r: 2.6 });
    const pad = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.6, 40), new THREE.MeshBasicMaterial({ color: '#5fe3ff', transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
    pad.rotation.x = -Math.PI / 2;
    const padG = new THREE.Group(); padG.add(pad);
    this.place(padG, this.shipU, 0.05);
    scene.add(padG);

    // buildings
    this.buildings = [];
    const base = game.colony.base(b.id);
    if (base) for (const bd of base.buildings) this.addBuilding(bd);
    if (game.colony.depots[b.id]) this.addDepot();

    // you
    this.astro = buildAstronaut();
    this.astro.group.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      Object.assign(o.material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp });
    });
    scene.add(this.astro.group);
    this.astro.lamp.intensity = L.dark ? 30 : 0;
    this.pu = SPAWN.clone();
    // face the ship: the first view (a new game, every landing) shows it
    this.pf = new THREE.Vector3().subVectors(this.shipU, this.pu);
    this.reorth();
    this.alt = 0; this.vAlt = 0; this.airV = 0;
    this.camPos = null; this.camUp = this.pu.clone();
    this.walkT = 0; this.air = 0;
    // mining effect: a tapered glow cone from the hand to the
    // deposit with a brighter core, and small crystal chunks drawn.
    const glow = (o) => new THREE.MeshBasicMaterial({ transparent: true, opacity: o, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const cone = (rTop, rBot) => new THREE.CylinderGeometry(rTop, rBot, 1, 6, 1, true).translate(0, 0.5, 0);
    const fx = this.mineFx = new THREE.Group();
    fx.beam = new THREE.Group();
    fx.outer = new THREE.Mesh(cone(0.26, 0.06), glow(0.3));
    fx.core = new THREE.Mesh(cone(0.07, 0.025), glow(0.85));
    fx.beam.add(fx.outer, fx.core);
    const bitGeo = new THREE.OctahedronGeometry(0.12, 0);
    fx.bits = [];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(bitGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      fx.bits.push(m); fx.add(m);
    }
    fx.add(fx.beam);
    fx.visible = false;
    fx.traverse(o => { o.frustumCulled = false; });
    scene.add(fx);
    // the cyan ring around what's in reach: a ribbon laid over the ground (fitRing). It is
    // depth-tested, so the object it circles hides its far side, but each vertex is pulled
    // 0.5 toward the camera along its view ray (same spot on screen) so the coarser terrain
    // mesh never swallows it
    const RING_SEG = 64, ringGeo = new THREE.BufferGeometry(), idx = [];
    ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_SEG + 1) * 2 * 3), 3));
    for (let i = 0; i < RING_SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    ringGeo.setIndex(idx);
    this.focusG = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color('#5fe3ff') }, opacity: { value: 0.7 } },
      // the log-depth chunks matter: the renderer uses a logarithmic depth buffer
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          mv.xyz *= max(0.0, 1.0 - 0.5 / length(mv.xyz));
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `uniform vec3 color; uniform float opacity;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(color, opacity);
          #include <colorspace_fragment>
        }`,
      transparent: true, side: THREE.DoubleSide, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp }));
    this.focusG.renderOrder = 10;
    this.focusG.frustumCulled = false;
    this.focusG.visible = false;
    this.ringFor = null;
    scene.add(this.focusG);
    this.ghost = null;
  }

  setShip(modules) {
    if (!this.shipObj) return;
    if (this.shipModel) this.shipObj.remove(this.shipModel);
    const sm = buildShip(modules, { landed: true });
    sm.group.position.y = GEAR_H;
    this.shipModel = sm.group;
    this.shipObj.add(sm.group);
  }

  leave() {
    if (!this.scene) return;
    this.life = null;
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.map && !o.isSprite) o.material.map.dispose();
    });
    this.scene = null;
  }

  // lay the focus ring (radius r, 15% wide) on the ground around unit vector u: every point
  // sits a little above the terrain right under it, so it follows slopes and bumps
  fitRing(u, r) {
    const a = this.focusG.geometry.attributes.position, n = a.count / 2 - 1;
    const e1 = tv.set(0, 0, 1).cross(u);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(u);
    e1.normalize();
    const e2 = tv2.crossVectors(u, e1), w = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const t = i / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      for (let j = 0; j < 2; j++) {
        const k = r * (j ? 1.15 : 1) / this.Rs;
        w.copy(u).addScaledVector(e1, c * k).addScaledVector(e2, s * k).normalize();
        w.multiplyScalar(this.ground(w) + 0.25);
        a.setXYZ(i * 2 + j, w.x, w.y, w.z);
      }
    }
    a.needsUpdate = true;
  }

  // stand obj on the surface at unit vector u, facing yaw around the local up
  place(obj, u, lift = 0, yaw = 0) {
    const h = this.ground(u) + lift;
    obj.position.copy(u).multiplyScalar(h);
    obj.quaternion.setFromUnitVectors(UP, u);
    if (yaw) obj.rotateY(yaw);
  }

  addBuilding(bd) {
    const obj = buildBuilding(bd.type);
    const u = new THREE.Vector3().fromArray(bd.u).normalize();
    this.place(obj, u, -0.1);
    if (bd.q) obj.quaternion.fromArray(bd.q);
    this.scene.add(obj);
    const o = { kind: 'building', type: bd.type, u, r: BUILDINGS[bd.type].r, obj, data: bd };
    if (bd.type === 'extractor') o.r = 0.9;
    this.objects.push(o);
    this.buildings.push(o);
    return o;
  }

  addDepot() {
    const u = new THREE.Vector3(-0.22, 1, -0.16).normalize();
    const obj = buildBuilding('depot');
    this.place(obj, u, -0.1, 0.6);
    this.scene.add(obj);
    const o = { kind: 'depot', u, r: 2.0, obj };
    this.objects.push(o);
    this.buildings.push(o);
  }

  removeDeposit(dep) {
    if (dep.obj) this.scene.remove(dep.obj);
    dep.obj = null;
    const i = this.objects.indexOf(dep);
    if (i >= 0) this.objects.splice(i, 1);
  }

  reorth() {
    this.pf.addScaledVector(this.pu, -this.pf.dot(this.pu)).normalize();
  }

  playerPos(out = new THREE.Vector3()) { return out.copy(this.pu).multiplyScalar(this.ground(this.pu) + this.alt); }

  // ------------------------------------------------------------ build placement
  startPlacing(type) {
    this.stopPlacing();
    const obj = buildBuilding(type);
    this.ghost = ghostOf(obj);
    this.ghost.userData.type = type;
    this.scene.add(this.ghost);
  }
  stopPlacing() { if (this.ghost) this.scene.remove(this.ghost); this.ghost = null; this.placement = null; }

  updatePlacement() {
    if (!this.ghost) return null;
    const type = this.ghost.userData.type, def = BUILDINGS[type];
    const ang = 6 / this.Rs;
    const u = tv2.copy(this.pu).multiplyScalar(Math.cos(ang)).addScaledVector(this.pf, Math.sin(ang)).normalize().clone();
    let why = '', dep = null;
    if (def.deposit) {
      let best = null, bd = 8 / this.Rs;
      for (const d of this.deposits) {
        if (!d.obj) continue;
        const a = d.u.angleTo(u);
        if (a < bd) { bd = a; best = d; }
      }
      if (!best) why = 'Point it at a deposit';
      else if (this.buildings.some(o => o.type === 'extractor' && o.data.dep === best.idx)) why = 'That deposit already has one';
      else { u.copy(best.u); dep = best; }
    } else {
      for (const o of this.objects) {
        if (o.u.angleTo(u) * this.Rs < (o.r || 1) + def.r + 0.3) { why = 'Too close to something'; break; }
      }
      if (!why && this.seaR > 0 && this.height(u) < this.seaR + 0.1) why = 'Can\'t build on liquid';
    }
    this.place(this.ghost, u, 0);
    // face the builder
    const fwd = tv.copy(this.playerPos()).sub(this.ghost.position);
    fwd.addScaledVector(u, -fwd.dot(u)).normalize();
    const right = new THREE.Vector3().crossVectors(u, fwd);
    tm.makeBasis(right, u, fwd);
    this.ghost.quaternion.setFromRotationMatrix(tm);
    this.ghost.userData.ghostMat.color.set(why ? '#ff4d61' : '#7dff9a');
    this.placement = { type, u: u.clone(), ok: !why, why, dep, q: this.ghost.quaternion.toArray() };
    return this.placement;
  }

  // ------------------------------------------------------------ per frame
  update(game, dt, input, opts) {
    const g = this.look.g;
    const run = input.is('ShiftLeft', 'ShiftRight') ? 1.75 : 1;
    const speed = 6.5 * run;
    // you can only steer with your feet on the ground: a jump keeps the heading and speed you
    // took off with (standing still, you go straight up and down) until you land again
    const onGround = this.alt <= 0.001;
    if (onGround) {
      const turn = (input.is('KeyA', 'ArrowLeft') ? 1 : 0) - (input.is('KeyD', 'ArrowRight') ? 1 : 0);
      const fwd = opts.frozen ? 0 : (input.is('KeyW', 'ArrowUp') ? 1 : 0) - (input.is('KeyS', 'ArrowDown') ? 1 : 0) * 0.6;
      if (turn && !opts.frozen) this.pf.applyAxisAngle(this.pu, turn * 2.4 * dt);
      this.airV = fwd * speed;
    }
    const v = this.airV;
    let moved = 0;
    if (v) {
      const r = this.ground(this.pu);
      const axis = tv.crossVectors(this.pu, this.pf).normalize();
      const ang = v * dt / r;
      this.pu.applyAxisAngle(axis, ang).normalize();
      this.pf.applyAxisAngle(axis, ang);
      this.reorth();
      moved = Math.abs(v) * dt;
    }
    // bump out of objects
    for (const o of this.objects) {
      const a = this.pu.angleTo(o.u) * this.Rs, min = (o.r || 1) + 0.55;
      if (a < min && a > 1e-4) {
        const away = tv.copy(this.pu).sub(o.u);
        away.addScaledVector(this.pu, -away.dot(this.pu)).normalize();
        const push = (min - a) / this.Rs;
        const axis = tv2.crossVectors(this.pu, away).normalize();
        this.pu.applyAxisAngle(axis, push).normalize();
        this.reorth();
      }
    }
    // jump: the small worlds are floaty and you clear 2 m; at Earth's 1 g it's a little hop
    const jumpH = this.look.jump ?? 2.0;
    if (onGround && input.hit('Space') && !opts.frozen) this.vAlt = Math.sqrt(2 * g * jumpH);
    this.vAlt -= g * dt;
    this.alt = Math.max(0, this.alt + this.vAlt * dt);
    if (this.alt === 0 && this.vAlt < 0) this.vAlt = 0;

    // astronaut pose
    const p = this.playerPos(new THREE.Vector3());
    const A = this.astro;
    A.group.position.copy(p);
    const right = tv.crossVectors(this.pu, this.pf).normalize();
    tm.makeBasis(right, this.pu, this.pf);
    A.group.quaternion.setFromRotationMatrix(tm);
    this.walkT += moved * 1.6;
    // walking swings the legs and bends the knee of the leg coming forward. In the air
    // the legs tuck (thighs up, shins back) and the arms lift; the bend eases out after
    // touchdown, which reads as a soft landing.
    const up = this.alt > 0.03;
    const air = this.air = lerp(this.air, up ? Math.min(1, jumpH) : 0, 1 - Math.exp(-dt * (up ? 9 : 6))), fly = 1 - air;
    const walk = moved > 0 && onGround ? 1 : 0;
    const sw = walk * Math.sin(this.walkT) * 0.6, cw = walk * Math.cos(this.walkT) * 0.9;
    A.legs[0].rotation.x = sw * fly - 0.85 * air; A.legs[1].rotation.x = -sw * fly - 0.35 * air;
    A.knees[0].rotation.x = Math.max(0, -cw) * fly + 1.35 * air; A.knees[1].rotation.x = Math.max(0, cw) * fly + 0.8 * air;
    A.arms[0].rotation.x = -sw * 0.8 * fly - 0.7 * air; A.arms[1].rotation.x = sw * 0.8 * fly - 0.5 * air;
    A.arms[0].rotation.z = -0.35 * air; A.arms[1].rotation.z = 0.35 * air;
    if (opts.mining) { A.arms[1].rotation.x = -1.3; }

    // camera
    this.zoom = lerp(this.zoom, this.zoomT, 1 - Math.exp(-dt * 6));
    const camTarget = tv2.copy(p).addScaledVector(this.pu, 1.4).addScaledVector(this.pf, 2.5);
    const want = new THREE.Vector3().copy(p).addScaledVector(this.pu, 2.2 + this.zoom * 0.45).addScaledVector(this.pf, -this.zoom);
    // keep the camera above the ground
    const wu = want.clone().normalize();
    const minR = this.ground(wu) + 1.2;
    if (want.length() < minR) want.copy(wu).multiplyScalar(minR);
    if (!this.camPos) this.camPos = want.clone();
    this.camPos.lerp(want, 1 - Math.exp(-dt * 5));
    this.camUp.lerp(this.pu, 1 - Math.exp(-dt * 5)).normalize();
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(camTarget);
    this.sky.position.copy(this.camPos);
    this.skyMat.uniforms.up.value.copy(this.pu);
    // the horizon as seen from the camera: sin of its (negative) elevation
    const cu = this.skyMat.uniforms.camUp.value.copy(this.camPos).normalize();
    const k = Math.min(1, this.ground(cu) / this.camPos.length());
    this.skyMat.uniforms.horizon.value = -Math.sqrt(1 - k * k);
    const day = this.look.dark ? 0 : clamp((this.pu.dot(this.sunDir) + 0.25) / 0.6, 0, 1);
    this.scene.fog.color.copy(this.fogDay).multiplyScalar(0.04 + 0.96 * day);
    A.lamp.intensity = (this.look.dark ? 30 : 0) + (1 - day) * 25;

    // Earth sounds like home (birds, breeze, the sea); everywhere else keeps the drone
    if (this.life) { this.life.update(dt, this.pu, this.pf); game.sfx.earth(true, this.life.seaNear, day); }
    else game.sfx.earth(false);

    // spin the moving parts
    for (const o of this.buildings) for (const s of o.obj.userData.spin || []) s.rotation.y += dt * 1.5;

    // what's in reach
    let focus = null, fd = Infinity;
    for (const o of this.objects) {
      const d = this.pu.angleTo(o.u) * this.Rs - (o.r || 1);
      if (d < 2.2 && d < fd) { fd = d; focus = o; }
    }
    this.focus = focus;
    if (focus && !this.ghost) {
      this.focusG.visible = true;
      if (this.ringFor !== focus) { this.ringFor = focus; this.fitRing(focus.u, (focus.r || 1) + 0.6); }
    } else { this.focusG.visible = false; this.ringFor = null; }

    // mining effect
    const fx = this.mineFx;
    fx.visible = !!(opts.mining && focus && focus.kind === 'deposit');
    if (fx.visible) {
      const now = performance.now() / 1000, col = RES[focus.type].color;
      const hand = fxHand.copy(p).addScaledVector(this.pu, 1.2).addScaledVector(this.pf, 0.4);
      const tgt = fxTgt.copy(focus.u).multiplyScalar(this.ground(focus.u) + 0.8);
      const dir = fxDir.subVectors(tgt, hand), len = dir.length();
      dir.divideScalar(len);
      fx.beam.position.copy(hand);
      fx.beam.quaternion.setFromUnitVectors(UP, dir);
      const w = 1 + Math.sin(now * 23) * 0.12 + Math.sin(now * 7) * 0.08;
      fx.beam.scale.set(w, len, w);
      fx.outer.material.color.set(col); fx.core.material.color.set(col).lerp(WHITE, 0.55);
      fx.outer.material.opacity = 0.24 + Math.sin(now * 31) * 0.06;
      // chunks: each loops from the deposit to the hand, spiralling around the beam and shrinking
      const side = fxSide.crossVectors(dir, this.pu).normalize(), up2 = fxUp.crossVectors(side, dir);
      fx.bits.forEach((m, i) => {
        const t = (now * 0.9 + i / fx.bits.length) % 1, a = now * 5 + i * 2.4, rad = 0.16 * (1 - t);
        m.position.copy(tgt).lerp(hand, t)
          .addScaledVector(side, Math.cos(a) * rad).addScaledVector(up2, Math.sin(a) * rad);
        m.scale.setScalar(Math.min(1, t * 6) * (1 - t * 0.7));
        m.rotation.set(a, a * 0.7, 0);
        m.material.color.set(col);
        m.material.opacity = Math.min(1, (1 - t) * 4);
      });
      if (focus.obj) focus.obj.scale.setScalar((0.7 + 0.5 * Math.min(1, focus.left / focus.amount)) * (1 + Math.sin(performance.now() / 30) * 0.03));
    }

    this.updatePlacement();
    return focus;
  }

  project(v, out) {
    tv.copy(v).project(this.camera);
    out.x = (tv.x + 1) / 2 * innerWidth;
    out.y = (1 - tv.y) / 2 * innerHeight;
    out.behind = tv.z > 1;
    return out;
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}
