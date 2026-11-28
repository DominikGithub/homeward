// Earth is home, so walking on it should feel unlike every world before it: palms on
// the beaches leaning out to sea, leafy trees and pines inland, flowers in the grass,
// and (the easter egg) rabbits hopping about and gulls circling overhead.
// Everything is instanced (one draw call per kind); the animals move in update().
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, hashStr } from './util.js';

const UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1);
const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3(), tv4 = new THREE.Vector3();
const tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), ts = new THREE.Vector3();
const tm = new THREE.Matrix4(), tm2 = new THREE.Matrix4(), tm3 = new THREE.Matrix4();
const te = new THREE.Euler(), tc = new THREE.Color();

// ---------------------------------------------------------------- models
// every part is painted with vertex colours and merged, so a model is one geometry
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  tc.set(color);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = tc.r; a[i * 3 + 1] = tc.g; a[i * 3 + 2] = tc.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.applyMatrix4(tm.compose(tv.set(x, y, z), tq.setFromEuler(te.set(rx, ry, rz)), ts.set(sx, sy, sz)));
}

// a drooping leaf along +x: cross-sections that rise a little and then hang down, each a
// shallow V so the flat shading picks out the midrib
function frond(len, width) {
  const N = 5, P = [];
  const sec = (i) => {
    const s = i / N, x = s * len, y = len * (0.32 * s - 0.78 * s * s), w = width * Math.sin(Math.PI * (0.12 + 0.88 * s));
    return [[x, y - w * 0.35, -w], [x, y, 0], [x, y - w * 0.35, w]];
  };
  for (let i = 0; i < N; i++) {
    const a = sec(i), b = sec(i + 1);
    for (const [p, q] of [[0, 1], [1, 2]]) P.push(...a[p], ...b[p], ...b[q], ...a[p], ...b[q], ...a[q]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

// a ringed trunk curving over towards +x, a crown of fronds and three coconuts
function palmGeo() {
  const parts = [];
  let x = 0, y = 0, a = 0.05;
  for (let i = 0; i < 6; i++) {
    const len = 0.8, r0 = 0.19 - i * 0.016;
    const seg = new THREE.CylinderGeometry(r0 - 0.016, r0, len, 6, 1).translate(0, len / 2, 0);
    parts.push(part(seg, i % 2 ? '#8e6d47' : '#7a5b3b', x, y, 0, 0, 0, -a));
    x += Math.sin(a) * len; y += Math.cos(a) * len; a += 0.075;
  }
  const greens = ['#3d9440', '#4caa48', '#378a3a'];
  for (let k = 0; k < 8; k++) {
    const yaw = k / 8 * Math.PI * 2 + (k % 2) * 0.2;
    parts.push(part(frond(k % 2 ? 2.1 : 2.4, 0.42), greens[k % 3], x, y, 0, 0, yaw, (k % 3 - 1) * 0.12));
  }
  for (let k = 0; k < 3; k++) parts.push(part(new THREE.IcosahedronGeometry(0.13, 0), '#6b4a2a', x + Math.cos(k * 2.1) * 0.17, y - 0.12, Math.sin(k * 2.1) * 0.17));
  return mergeGeometries(parts);
}

function leafyGeo() {
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.13, 0.2, 1.8, 6), '#77583a', 0, 0.9, 0),
    part(new THREE.IcosahedronGeometry(1.15, 0), '#4a8f3c', 0, 2.55, 0),
    part(new THREE.IcosahedronGeometry(0.9, 0), '#57a145', 0.65, 2.2, 0.3, 0.4, 0.3, 0),
    part(new THREE.IcosahedronGeometry(0.85, 0), '#427f35', -0.55, 2.3, -0.4, 0.2, 1.1, 0.3),
    part(new THREE.IcosahedronGeometry(0.75, 0), '#5cab4b', 0.1, 3.2, -0.15, 0.7, 0.2, 0.5),
  ]);
}

function pineGeo() {
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.09, 0.14, 1.0, 5), '#6b4f35', 0, 0.5, 0),
    part(new THREE.ConeGeometry(1.0, 1.7, 7), '#2d6a3b', 0, 1.6, 0),
    part(new THREE.ConeGeometry(0.78, 1.4, 7), '#33733f', 0, 2.4, 0, 0, 0.4, 0),
    part(new THREE.ConeGeometry(0.52, 1.15, 7), '#3a7d45', 0, 3.15, 0, 0, 0.9, 0),
  ]);
}

// a little clump of blossoms on a leafy tuft; the blossoms are white so the instance
// colour picks the flower (and only lightly tints the leaves)
function flowerGeo() {
  return mergeGeometries([
    part(new THREE.ConeGeometry(0.16, 0.22, 5), '#4f8a3c', 0, 0.11, 0),
    part(new THREE.IcosahedronGeometry(0.085, 0), '#ffffff', 0.05, 0.26, 0.02),
    part(new THREE.IcosahedronGeometry(0.075, 0), '#ffffff', -0.07, 0.22, 0.05),
    part(new THREE.IcosahedronGeometry(0.07, 0), '#ffffff', 0.01, 0.21, -0.08),
  ]);
}

// faces +z, sits on y = 0
function rabbitGeo() {
  const fur = '#a2815e';
  return mergeGeometries([
    part(new THREE.SphereGeometry(0.25, 8, 6), fur, 0, 0.24, -0.02, 0, 0, 0, 0.82, 0.78, 1.15),
    part(new THREE.SphereGeometry(0.15, 8, 6), '#a98864', 0, 0.42, 0.25),
    part(new THREE.SphereGeometry(0.05, 6, 4), '#d99a9a', 0, 0.41, 0.39),
    part(new THREE.CylinderGeometry(0.03, 0.05, 0.32, 5), fur, 0.06, 0.66, 0.2, -0.3, 0, -0.2, 1, 1, 0.5),
    part(new THREE.CylinderGeometry(0.03, 0.05, 0.32, 5), fur, -0.06, 0.66, 0.2, -0.3, 0, 0.2, 1, 1, 0.5),
    part(new THREE.SphereGeometry(0.08, 6, 4), '#f6f3ec', 0, 0.3, -0.29),
    part(new THREE.BoxGeometry(0.1, 0.06, 0.2), '#93734f', 0.12, 0.04, 0.02),
    part(new THREE.BoxGeometry(0.1, 0.06, 0.2), '#93734f', -0.12, 0.04, 0.02),
  ]);
}

// a gull: white body along +z with a yellow beak; each wing reaches out along ±x
function gullBodyGeo() {
  return mergeGeometries([
    part(new THREE.SphereGeometry(0.16, 8, 5), '#f4f4f0', 0, 0, 0, 0, 0, 0, 0.75, 0.7, 2.1),
    part(new THREE.SphereGeometry(0.1, 6, 4), '#f4f4f0', 0, 0.06, 0.32),
    part(new THREE.ConeGeometry(0.035, 0.12, 4), '#f0b23c', 0, 0.05, 0.45, Math.PI / 2, 0, 0),
    part(new THREE.ConeGeometry(0.1, 0.22, 4), '#e8e8e4', 0, 0, -0.38, -Math.PI / 2, 0, 0, 1, 1, 0.35),
  ]);
}
function gullWingGeo(s) {
  // grey from the body out, swept back to a black tip
  const P = [
    0, 0, 0.16, 0.55 * s, 0.03, 0.02, 0, 0, -0.16,
    0.55 * s, 0.03, 0.02, 0.55 * s, 0.03, -0.2, 0, 0, -0.16,
    0.55 * s, 0.03, 0.02, 0.95 * s, -0.02, -0.18, 0.55 * s, 0.03, -0.2,
  ];
  const C = [];
  for (let i = 0; i < 9; i++) { tc.set(i < 6 ? '#d6dade' : '#34373d'); C.push(tc.r, tc.g, tc.b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  return g;
}

const mat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, ...o });

// a unit vector `dist` (surface units) from u in the direction `ang`, on a world of radius Rs
function around(u, dist, ang, Rs, out) {
  const e1 = tv3.set(1, 0, 0).addScaledVector(u, -u.x);
  if (e1.lengthSq() < 1e-6) e1.set(0, 0, 1).addScaledVector(u, -u.z);
  e1.normalize();
  const e2 = tv4.crossVectors(u, e1), d = dist / Rs;
  return out.copy(u).multiplyScalar(Math.cos(d)).addScaledVector(e1, Math.sin(d) * Math.cos(ang)).addScaledVector(e2, Math.sin(d) * Math.sin(ang)).normalize();
}

// ---------------------------------------------------------------- the living world
export class EarthLife {
  // sv: the SurfaceView entering Earth (height(), ground(), shoreD(), seaR, Rs, objects)
  constructor(sv, scene, deposits) {
    this.sv = sv;
    const Rs = this.Rs = sv.Rs, r = this.r = rng(hashStr('earth:life'));
    const nearDeposit = (u, min) => deposits.some(d => d.u.distanceTo(u) * Rs < min);
    const randUnit = () => {
      const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      return new THREE.Vector3(Math.cos(a) * s, z, Math.sin(a) * s);
    };
    const turn = (q, a) => q.multiply(tq2.setFromAxisAngle(UP, a));
    // scatter n of a model wherever accept(height above the sea) agrees
    const plant = (geo, material, n, accept, setup) => {
      const im = new THREE.InstancedMesh(geo, material, n);
      let k = 0;
      for (let i = 0; i < n * 80 && k < n; i++) {
        const u = randUnit();
        if (u.y > 0.985 || nearDeposit(u, 2.4)) continue;     // keep the pad and the deposits clear
        const d = sv.shoreD(u);
        if (!accept(d)) continue;
        tq.setFromUnitVectors(UP, u);
        setup(u, tq, ts);
        tm.compose(tv.copy(u).multiplyScalar(sv.height(u) - 0.05), tq, ts);
        im.setMatrixAt(k++, tm);
      }
      im.count = k;
      scene.add(im);
      return im;
    };

    // palms on the beach, each leaning out over the water
    plant(palmGeo(), mat({ side: THREE.DoubleSide }), 80, (d) => d > 0.05 && d < 1.2, (u, q, s) => {
      // find the downhill side (towards the sea) and turn the trunk's +x lean that way
      let best = 0, low = Infinity;
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2, h = sv.height(around(u, 1.5, a, Rs, tv2));
        if (h < low) { low = h; best = a; }
      }
      around(u, 1.5, best, Rs, tv2).sub(u);                      // the downhill direction
      const lx = tv.set(1, 0, 0).applyQuaternion(q), lz = tv3.set(0, 0, 1).applyQuaternion(q);
      // turning by θ about the local up takes +x to cos θ·x − sin θ·z
      turn(q, Math.atan2(-tv2.dot(lz), tv2.dot(lx)) + (r() - 0.5) * 0.7);
      const sc = 0.8 + r() * 0.5; s.set(sc, sc * (0.9 + r() * 0.25), sc);
    });
    // leafy trees on the green lowlands, pines up into the snow
    const leafy = plant(leafyGeo(), mat(), 150, (d) => d > 1.1 && d < 2.6, (u, q, s) => {
      turn(q, r() * 6.3);
      const sc = 0.75 + r() * 0.6; s.set(sc, sc * (0.85 + r() * 0.3), sc);
    });
    for (let i = 0; i < leafy.count; i++) leafy.setColorAt(i, tc.setRGB(0.85 + r() * 0.3, 0.9 + r() * 0.2, 0.8 + r() * 0.2));
    plant(pineGeo(), mat(), 80, (d) => d > 2.1, (u, q, s) => {
      turn(q, r() * 6.3);
      const sc = 0.8 + r() * 0.6; s.set(sc, sc * (0.9 + r() * 0.4), sc);
    });

    // flowers in the grass, thickest around the landing pad
    const fl = new THREE.InstancedMesh(flowerGeo(), mat({ roughness: 0.7 }), 420);
    const petals = ['#ff5a5a', '#ffd23f', '#ffffff', '#c58cff', '#ff8ad0', '#ffffff'];
    let k = 0;
    for (let i = 0; i < 12000 && k < 420; i++) {
      const u = k < 180 ? around(UP, 5 + r() * 45, r() * 6.3, Rs, new THREE.Vector3()) : randUnit();
      if (u.y > 0.997 || nearDeposit(u, 1.4)) continue;
      const d = sv.shoreD(u);
      if (d < 0.8 || d > 2.1) continue;
      tq.setFromUnitVectors(UP, u);
      const sc = 0.8 + r() * 0.7;
      tm.compose(tv.copy(u).multiplyScalar(sv.height(u) - 0.03), tq, ts.set(sc, sc, sc));
      fl.setMatrixAt(k, tm);
      fl.setColorAt(k, tc.set(petals[(r() * petals.length) | 0]));
      k++;
    }
    fl.count = k;
    scene.add(fl);

    // rabbits: they nibble, hop about in little bursts, and bolt when you come close
    const NR = 16;
    this.rabbitMesh = new THREE.InstancedMesh(rabbitGeo(), mat({ roughness: 0.95 }), NR);
    this.rabbitMesh.frustumCulled = false;
    this.rabbits = [];
    const start = new THREE.Vector3(0.18, 1, 0.12).normalize();
    for (let i = 0; i < NR; i++) {
      const b = { u: new THREE.Vector3(), f: new THREE.Vector3(), hop: -1, rest: 0, burst: 0, flee: 0, hidden: true };
      this.respawn(b, start, 7, 40);
      this.rabbits.push(b);
      const v = 0.8 + r() * 0.35;
      this.rabbitMesh.setColorAt(i, tc.setRGB(v, v * 0.97, v * 0.92));
    }
    scene.add(this.rabbitMesh);

    // gulls: a loose flock circling over the ground ahead of you, flapping and gliding
    const gm = mat({ side: THREE.DoubleSide, roughness: 0.7, emissive: '#3a3c40' });   // seen from below they'd be all shadow
    const NG = 9;
    this.gullBody = new THREE.InstancedMesh(gullBodyGeo(), gm, NG);
    this.gullWingR = new THREE.InstancedMesh(gullWingGeo(1), gm, NG);
    this.gullWingL = new THREE.InstancedMesh(gullWingGeo(-1), gm, NG);
    for (const m of [this.gullBody, this.gullWingR, this.gullWingL]) { m.frustumCulled = false; scene.add(m); }
    this.gulls = [];
    for (let i = 0; i < NG; i++) this.gulls.push({
      ph: r() * Math.PI * 2, rad: 5 + r() * 11, alt: 3 + r() * 5, dir: r() < 0.7 ? 1 : -1,
      speed: 5 + r() * 2.5, t: r() * 10, glide: r() * 3, beats: 0, flap: 0, bob: r() * 6,
    });
    this.flockU = start.clone();
    this.flockE1 = new THREE.Vector3(1, 0, 0);
    this.flockE2 = new THREE.Vector3();
    this.t = 0;
    this.seaNear = 0; this.seaT = 0;   // how close the water is (0..1), for the sound of the waves
  }

  // put a rabbit on dry land, between min and max (surface units) away from u
  respawn(b, u, min, max) {
    const sv = this.sv, r = this.r;
    for (let k = 0; k < 10; k++) {
      const p = around(u, min + r() * (max - min), r() * 6.3, this.Rs, tv);
      if (p.y > 0.9985 || sv.height(p) - sv.seaR < 0.5 || this.blocked(p)) continue;
      b.u.copy(p);
      b.f.set(1, 0, 0).addScaledVector(p, -p.x);
      if (b.f.lengthSq() < 1e-6) b.f.set(0, 0, 1).addScaledVector(p, -p.z);
      b.f.normalize().applyAxisAngle(p, r() * 6.3);
      b.hidden = false; b.hop = -1; b.rest = r() * 1.5; b.burst = 0; b.flee = 0;
      return;
    }
    b.hidden = true;
  }

  // the ship, buildings and deposits are in the way
  blocked(u) {
    const Rs = this.Rs;
    return this.sv.objects.some(o => o.u.angleTo(u) * Rs < (o.r || 1) + 0.35);
  }

  update(dt, pu, pf) {
    const sv = this.sv, Rs = this.Rs, r = this.r;
    this.t += dt;
    // ---- the nearest water, looked for on rings around you a few times a second
    if ((this.seaT -= dt) <= 0) {
      this.seaT = 0.3;
      let near = sv.height(pu) < sv.seaR ? 0 : 40;
      for (const R of [3, 7, 12, 18, 26, 36]) {
        if (near < 40) break;
        for (let k = 0; k < 12; k++) if (sv.height(around(pu, R, k / 12 * Math.PI * 2 + R, Rs, tv)) < sv.seaR) { near = R; break; }
      }
      this.seaNear = Math.pow(1 - near / 40, 1.5);
    }
    // ---- rabbits
    const m = this.rabbitMesh;
    for (let i = 0; i < this.rabbits.length; i++) {
      const b = this.rabbits[i];
      let dist = b.u.angleTo(pu) * Rs;
      // ones you've left far behind turn up again somewhere around you, out of sight
      if (b.hidden || dist > 95) {
        this.respawn(b, pu, 35, 70);
        if (b.hidden) { m.setMatrixAt(i, tm.makeScale(0, 0, 0)); continue; }
        dist = b.u.angleTo(pu) * Rs;
      }
      if (dist < 6 && b.flee <= 0) {
        // run! away from you
        b.flee = 2.2 + r();
        b.f.copy(b.u).sub(pu);
        b.f.addScaledVector(b.u, -b.f.dot(b.u));
        if (b.f.lengthSq() < 1e-9) b.f.copy(pf);
        b.f.normalize().applyAxisAngle(b.u, (r() - 0.5) * 0.8);
        if (b.hop < 0) b.rest = 0;
      }
      b.flee -= dt;
      const fleeing = b.flee > 0;
      if (b.hop >= 0) {
        const T = fleeing ? 0.26 : 0.34, len = fleeing ? 1.5 : 0.75;
        b.hop += dt / T;
        // hop along the surface; turn back at the water's edge and in front of things
        const ang = len / T * dt / Rs;
        const axis = tv.crossVectors(b.u, b.f).normalize();
        const next = tv2.copy(b.u).applyAxisAngle(axis, ang);
        if (sv.height(next) < sv.seaR + 0.25 || this.blocked(next)) b.f.negate().applyAxisAngle(b.u, (r() - 0.5) * 1.5);
        else { b.u.copy(next).normalize(); b.f.applyAxisAngle(axis, ang); }
        b.f.addScaledVector(b.u, -b.f.dot(b.u)).normalize();
        if (b.hop >= 1) {
          b.hop = -1;
          if (fleeing) b.rest = 0.03;
          else if (--b.burst > 0) b.rest = 0.12 + r() * 0.15;
          else { b.rest = 0.8 + r() * 3; b.burst = 2 + ((r() * 4) | 0); }
        }
      } else if ((b.rest -= dt) <= 0) {
        b.hop = 0;
        if (!fleeing && b.burst <= 1) b.f.applyAxisAngle(b.u, (r() - 0.5) * 2.4);   // a new idea where to go
      }
      const hopT = Math.max(0, b.hop);
      const lift = b.hop >= 0 ? Math.sin(Math.PI * hopT) * (fleeing ? 0.4 : 0.28) : 0;
      const right = tv.crossVectors(b.u, b.f).normalize();
      tm.makeBasis(right, b.u, b.f);
      tq.setFromRotationMatrix(tm);
      // nose up as it takes off, down as it lands; a little nod while it nibbles
      tq.multiply(tq2.setFromAxisAngle(AX, b.hop >= 0 ? -0.35 * Math.cos(Math.PI * hopT) : 0.08 * Math.sin(this.t * 9 + i)));
      tm.compose(tv2.copy(b.u).multiplyScalar(sv.ground(b.u) + lift), tq, ts.set(1.15, 1.15, 1.15));
      m.setMatrixAt(i, tm);
    }
    m.instanceMatrix.needsUpdate = true;

    // ---- gulls: the flock's centre drifts to a point some way ahead of you
    const ahead = tv.copy(pu).multiplyScalar(Math.cos(26 / Rs)).addScaledVector(pf, Math.sin(26 / Rs));
    const c = this.flockU.lerp(ahead, 1 - Math.exp(-dt * 0.25)).normalize();
    const e1 = this.flockE1.addScaledVector(c, -this.flockE1.dot(c));
    if (e1.lengthSq() < 1e-6) e1.set(0, 0, 1).addScaledVector(c, -c.z);
    e1.normalize();
    const e2 = this.flockE2.crossVectors(c, e1);
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      g.ph += g.dir * g.speed / g.rad * dt;
      g.t += dt;
      // a few strong beats, then a glide on held-up wings
      if (g.glide > 0) { g.glide -= dt; g.flap = 0.28 + 0.06 * Math.sin(g.t * 2); if (g.glide <= 0) g.beats = 1.2 + r() * 1.5; }
      else { g.beats -= dt; g.flap = 0.62 * Math.sin(g.t * 11); if (g.beats <= 0) g.glide = 1.5 + r() * 3; }
      const cs = Math.cos(g.ph), sn = Math.sin(g.ph);
      const upv = tv.copy(c).multiplyScalar(Rs).addScaledVector(e1, cs * g.rad).addScaledVector(e2, sn * g.rad).normalize();
      const pos = tv3.copy(upv).multiplyScalar(Rs + 3.5 + g.alt + Math.sin(g.t * 0.7 + g.bob) * 0.8);
      const fwd = tv2.copy(e1).multiplyScalar(-sn * g.dir).addScaledVector(e2, cs * g.dir);
      fwd.addScaledVector(upv, -fwd.dot(upv)).normalize();
      const right = tv4.crossVectors(upv, fwd).normalize();
      tm.makeBasis(right, upv, fwd);
      tq.setFromRotationMatrix(tm).multiply(tq2.setFromAxisAngle(AZ, -0.38 * g.dir));   // bank into the turn
      tm.compose(pos, tq, ts.set(1.35, 1.35, 1.35));
      this.gullBody.setMatrixAt(i, tm);
      this.gullWingR.setMatrixAt(i, tm2.multiplyMatrices(tm, tm3.makeRotationZ(g.flap)));
      this.gullWingL.setMatrixAt(i, tm2.multiplyMatrices(tm, tm3.makeRotationZ(-g.flap)));
    }
    for (const mm of [this.gullBody, this.gullWingR, this.gullWingL]) mm.instanceMatrix.needsUpdate = true;
  }
}
