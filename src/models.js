// Low-poly models built from primitives: the ship (it grows with every module you
// install), the astronaut, base buildings and resource deposits.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RES } from './config.js';
import { glowTexture } from './textures.js';
import { rng } from './util.js';

const M = (o) => new THREE.MeshStandardMaterial(o);
const mats = {};
function mat(name) {
  if (mats[name]) return mats[name];
  const defs = {
    hull: { color: '#aab3c6', metalness: 0.45, roughness: 0.5 },
    dark: { color: '#2a3142', metalness: 0.6, roughness: 0.5 },
    mid: { color: '#7d8799', metalness: 0.55, roughness: 0.45 },
    chrome: { color: '#d8dee8', metalness: 0.9, roughness: 0.18 },
    cyan: { color: '#5fe3ff', emissive: '#5fe3ff', emissiveIntensity: 1.0 },
    amber: { color: '#ffb24a', emissive: '#ffb24a', emissiveIntensity: 1.8 },
    pink: { color: '#ff7ad9', emissive: '#ff7ad9', emissiveIntensity: 2 },
    violet: { color: '#b98cff', emissive: '#b98cff', emissiveIntensity: 1.6 },
    green: { color: '#7dff9a', emissive: '#7dff9a', emissiveIntensity: 1.2 },
    glass: { color: '#0d1d2e', emissive: '#5fe3ff', emissiveIntensity: 0.22, metalness: 0.9, roughness: 0.08 },
    garden: { color: '#3fae6a', emissive: '#2a8a4a', emissiveIntensity: 0.6, transparent: true, opacity: 0.75, roughness: 0.2 },
    tank: { color: '#e6e9f0', metalness: 0.3, roughness: 0.4 },
    jacket: { color: '#7fa9cf', metalness: 0.2, roughness: 0.6 },
    white: { color: '#f2f4f8', roughness: 0.6 },
    rust: { color: '#a85a3a', roughness: 0.8 },
    paint: { color: '#e3a93c', metalness: 0.3, roughness: 0.5 },     // machinery yellow
    concrete: { color: '#6b6f7a', roughness: 0.95 },
    window: { color: '#1a3346', emissive: '#7fd8ff', emissiveIntensity: 0.55, metalness: 0.6, roughness: 0.2 },
    soil: { color: '#4a3626', roughness: 1 },
    leaf: { color: '#4f9d4a', emissive: '#1d5a26', emissiveIntensity: 0.35, roughness: 0.8, flatShading: true },
    fruit: { color: '#e2513b', emissive: '#5a1408', emissiveIntensity: 0.3, roughness: 0.5 },
    domeGlass: { color: '#bfffe0', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false },
    uglow: { color: '#c8ff4a', emissive: '#c8ff4a', emissiveIntensity: 2 },
  };
  mats[name] = M(defs[name]);
  return mats[name];
}

function add(g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geo, typeof m === 'string' ? mat(m) : m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  g.add(mesh);
  return mesh;
}

// a closed prism: a 2D outline (x/y points) pushed out `depth` along z, centred on z = 0
function prism(pts, depth) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
  return geo.translate(0, 0, -depth / 2);
}

// Merges a group's direct child meshes that share a material into one mesh each, so a
// detailed model costs a handful of draw calls instead of dozens. Sub-groups, lone
// meshes and the parts listed in `keep` (the ones that turn) are left alone.
function bake(g, keep = []) {
  const byMat = new Map();
  for (const o of g.children) if (o.isMesh && !keep.includes(o)) (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(o);
  for (const [m, list] of byMat) {
    if (list.length < 2) continue;
    const geos = list.map(o => {
      o.updateMatrix();
      const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix);
      for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      return geo;
    });
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    for (const o of list) g.remove(o);
    g.add(new THREE.Mesh(merged, m));
  }
}

const FLAME = { chem: '#ffb24a', fusion: '#ff7ad9', lattice: '#9fe8ff' };
export function flameColor(f) { return FLAME[f] || FLAME.chem; }

// Nose along +x, up +y. opts.landed adds the landing gear (feet GEAR_H below the
// centre). Returns { group, nozzleX, spin[] (parts that rotate), glow (throat material) }
export function buildShip(mod, opts = {}) {
  const g = new THREE.Group();
  const spin = [];
  const len = 2.0 + mod.cargo * 0.35 + mod.tank * 0.3;
  const back = -len / 2, front = len / 2 - 0.12;   // the hull runs back..front, the nose cone beyond
  // the core: a nose cone, a hull in panelled sections with seam rings, a dorsal spine
  // and a keel, side hatches, RCS thruster blocks and a ribbed service section ahead
  // of the engines. Armour plates show the hull upgrade.
  add(g, new THREE.CylinderGeometry(0.42, 0.42, front - back, 28), 'hull', (front + back) / 2, 0, 0, 0, 0, Math.PI / 2);
  add(g, new THREE.SphereGeometry(0.42, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), 'white', front, 0, 0, 0, 0, -Math.PI / 2).scale.y = 1.5;
  add(g, new THREE.SphereGeometry(0.34, 16, 10), 'glass', len / 2 - 0.05, 0.18, 0).scale.set(1.3, 0.7, 0.85);
  const ring = (x, r, t) => add(g, new THREE.TorusGeometry(r, t, 6, 32), 'dark', x, 0, 0, 0, Math.PI / 2, 0);
  ring(front, 0.43, 0.025);
  for (let x = front - 0.7; x > back + 0.75; x -= 0.7) ring(x, 0.422, 0.012);
  const sA = back + 0.6, sB = front - 0.4;
  for (const s of [1, -1]) add(g, new THREE.BoxGeometry(sB - sA, 0.05, 0.08), 'cyan', (sA + sB) / 2, 0.12, s * 0.42);
  add(g, new THREE.BoxGeometry(front - back - 1.0, 0.06, 0.16), 'dark', (front + back) / 2 + 0.05, 0.43, 0);   // spine
  add(g, new THREE.BoxGeometry(front - back - 0.6, 0.05, 0.12), 'dark', (front + back) / 2, -0.425, 0);       // keel
  add(g, new THREE.CylinderGeometry(0.445, 0.445, 0.5, 28), 'mid', back + 0.25, 0, 0, 0, 0, Math.PI / 2);     // service section
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4;
    add(g, new THREE.BoxGeometry(0.46, 0.035, 0.035), 'dark', back + 0.25, Math.sin(a) * 0.455, Math.cos(a) * 0.455);
  }
  const rcs = new THREE.CylinderGeometry(0.03, 0.016, 0.06, 6);   // a small nozzle, wide end up
  for (const s of [1, -1]) {
    add(g, new THREE.BoxGeometry(0.3, 0.26, 0.03), 'mid', front - 0.5, -0.1, s * 0.405);      // hatch
    add(g, new THREE.BoxGeometry(0.24, 0.2, 0.03), 'dark', front - 0.5, -0.1, s * 0.418);
    add(g, new THREE.BoxGeometry(0.04, 0.04, 0.02), 'amber', front - 0.32, -0.02, s * 0.42);
    for (const x of [front - 0.15, back + 0.7]) {                                             // RCS blocks
      add(g, new THREE.BoxGeometry(0.14, 0.12, 0.08), 'mid', x, -0.02, s * 0.43);
      add(g, rcs, 'dark', x, 0.07, s * 0.43);
      add(g, rcs, 'dark', x, -0.11, s * 0.43, Math.PI, 0, 0);
    }
    add(g, rcs, 'dark', front - 0.15, -0.02, s * 0.49, s * Math.PI / 2, 0, 0);
  }
  if (mod.hull > 0) {   // armour plates along the flanks: bigger and darker with each hull level
    const w = mod.hull > 2 ? 0.7 : 0.45, pr = 0.448 + mod.hull * 0.006, pm = mod.hull > 1 ? 'dark' : 'mid';
    for (const s of [1, -1]) for (let x = front - 1.0; x - 0.25 > back + 0.85; x -= 0.72) {
      add(g, new THREE.CylinderGeometry(pr, pr, 0.5, 10, 1, false, (s > 0 ? 0 : Math.PI) - w, 2 * w), pm, x, 0, 0, 0, 0, Math.PI / 2);
    }
  }
  if (!mod.scoop) {   // a probe on the nose tip
    add(g, new THREE.CylinderGeometry(0.012, 0.02, 0.3, 6), 'chrome', front + 0.7, 0, 0, 0, 0, Math.PI / 2);
    add(g, new THREE.SphereGeometry(0.03, 8, 6), 'amber', front + 0.86, 0, 0);
  }
  // swept wings
  const wing = new THREE.BufferGeometry();
  const wv = new Float32Array([0.5, 0, 0, -0.7, 0, 1.25, -1.0, 0, 1.25, -0.9, 0, 0]);
  wing.setAttribute('position', new THREE.BufferAttribute(wv, 3));
  wing.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
  wing.computeVertexNormals();
  for (const s of [1, -1]) {
    const w = add(g, wing, 'mid', back * 0.2, -0.05, s * 0.2);
    w.scale.z = s;
    add(g, new THREE.BoxGeometry(0.4, 0.06, 0.06), 'amber', back * 0.2 - 0.8, -0.02, s * 1.42);
  }
  // engines: a tapered thrust section closes off the hull's rounded tail, and the
  // nozzles bolt onto its flat back face
  const e = mod.engine;
  const mountX = back - 0.44;
  add(g, new THREE.CylinderGeometry(0.36, 0.42, 0.44, 20), 'mid', back - 0.22, 0, 0, 0, 0, Math.PI / 2);
  add(g, new THREE.TorusGeometry(0.405, 0.025, 6, 28), 'dark', back - 0.06, 0, 0, 0, Math.PI / 2, 0);
  const glow = new THREE.MeshStandardMaterial({ color: '#1a1410', emissive: flameColor(e >= 3 ? 'lattice' : e === 2 ? 'fusion' : 'chem'), emissiveIntensity: 0.5, side: THREE.DoubleSide });
  const N = e === 0 ? [{ z: 0, rC: 0.17, c: 0.09, rT: 0.1, rE: 0.25, L: 0.4 }]
    : e === 1 ? [-0.19, 0.19].map(z => ({ z, rC: 0.12, c: 0.08, rT: 0.075, rE: 0.17, L: 0.34 }))
    : [{ z: 0, rC: 0.25, c: 0.1, rT: 0.15, rE: 0.42, L: 0.55 }];
  let nozzleX = mountX;
  for (const n of N) nozzleX = Math.min(nozzleX, addNozzle(g, mountX, n, glow));
  if (e >= 2) {
    add(g, new THREE.TorusGeometry(N[0].rE + 0.05, 0.05, 8, 28), e === 2 ? 'pink' : 'cyan', nozzleX + 0.04, 0, 0, 0, Math.PI / 2, 0);
    if (e === 3) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        add(g, new THREE.OctahedronGeometry(0.28), 'violet', back + 0.2, Math.cos(a) * 0.7, Math.sin(a) * 0.7).scale.set(2.2, 0.5, 0.5);
      }
    }
  }
  // fuel tanks along the flanks
  for (let i = 0; i < mod.tank; i++) {
    for (const s of [1, -1]) add(g, new THREE.SphereGeometry(0.3, 14, 10), 'tank', -0.1 - i * 0.62, 0.05, s * 0.78);
  }
  // cargo pods on the spine
  for (let i = 0; i < mod.cargo; i++) add(g, new THREE.BoxGeometry(0.5, 0.32, 0.5), 'mid', 0.3 - i * 0.6, 0.45, 0);
  // habitat wheel (seen from above, it is a ring around the ship)
  if (mod.hab > 0) {
    const ring = new THREE.Group();
    const R = 1.15 + mod.hab * 0.35;
    add(ring, new THREE.TorusGeometry(R, 0.13 + mod.hab * 0.03, 8, 48), 'hull', 0, 0, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 4; i++) add(ring, new THREE.BoxGeometry(R * 2, 0.05, 0.05), 'mid', 0, 0, 0, 0, (i / 4) * Math.PI, 0);
    for (let i = 0; i < 6 * mod.hab; i++) {
      const a = (i / (6 * mod.hab)) * Math.PI * 2;
      add(ring, new THREE.BoxGeometry(0.08, 0.06, 0.08), 'amber', Math.cos(a) * R, 0.14, Math.sin(a) * R);
    }
    ring.position.x = 0.1;
    g.add(ring);
    spin.push(ring);
  }
  if (mod.garden > 0) {
    add(g, new THREE.SphereGeometry(0.42 + mod.garden * 0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 'garden', -0.55, 0.28, 0);
  }
  if (mod.rad > 0) {
    const j = add(g, new THREE.CylinderGeometry(0.62, 0.62, 1.1 + mod.rad * 0.25, 18, 1, true), 'jacket', 0.15, 0, 0, 0, 0, Math.PI / 2);
    j.material.side = THREE.DoubleSide;
  }
  if (mod.deflector > 0) {
    const R = 2.4 + mod.hab * 0.4;
    const dm = new THREE.MeshBasicMaterial({ color: '#5fe3ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    const d = add(g, new THREE.TorusGeometry(R, 0.03, 6, 64), dm, 0, 0, 0, Math.PI / 2, 0, 0);
    spin.push(d);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      add(g, new THREE.ConeGeometry(0.08, 0.5, 6), 'cyan', Math.cos(a) * 0.6, 0.35, Math.sin(a) * 0.6);
    }
  }
  if (mod.scoop > 0) add(g, new THREE.CylinderGeometry(0.55, 0.25, 0.5, 14, 1, true), 'mid', len / 2 + 0.55, 0, 0, 0, 0, Math.PI / 2).material.side = THREE.DoubleSide;
  if (mod.sensors > 0) {
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.5), 'mid', back * 0.5, 0.55, 0);
    add(g, new THREE.SphereGeometry(0.22 + mod.sensors * 0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3.2), 'hull', back * 0.5, 0.8, 0, Math.PI, 0, 0);
  }
  if (opts.landed) addLandingGear(g, len, back);
  bake(g, spin);
  return { group: g, nozzleX, spin, glow, size: Math.max(len / 2 + 0.5, -nozzleX * 0.85, mod.hab ? 1.4 + mod.hab * 0.35 : 1.3) };
}

// A bell nozzle as one closed solid: combustion chamber, throat, bell, a rim with
// real wall thickness and a glowing plate in the throat. Drawn from both sides,
// so you never look through it from any angle. Returns the x of its exit plane.
const nozzleMat = () => mats.nozzle || (mats.nozzle = M({ color: '#3a4254', metalness: 0.75, roughness: 0.35, side: THREE.DoubleSide }));
function addNozzle(g, mountX, { z, rC, c, rT, rE, L }, glow) {
  const t = 0.022, steps = 10, pts = [];
  const bell = (u) => rT + (rE - rT) * (1 - (1 - u) * (1 - u));
  pts.push(new THREE.Vector2(0, -c), new THREE.Vector2(rC, -c), new THREE.Vector2(rC, -c * 0.35));
  for (let i = 0; i <= steps; i++) pts.push(new THREE.Vector2(bell(i / steps) + t, (i / steps) * L));
  for (let i = steps; i >= 0; i--) pts.push(new THREE.Vector2(bell(i / steps), (i / steps) * L - (i === steps ? 0.004 : 0)));
  pts.push(new THREE.Vector2(0, 0));
  // the lathe's +y is the exhaust direction; turn it to point backwards (-x)
  const x0 = mountX - c;
  add(g, new THREE.LatheGeometry(pts, 20), nozzleMat(), x0, 0, z, 0, 0, Math.PI / 2);
  add(g, new THREE.CircleGeometry(rT * 1.05, 16), glow, x0 - 0.006, 0, z, 0, -Math.PI / 2, 0);
  // two small ribs from the chamber to the thrust section, like gimbal actuators
  for (const s of [1, -1]) add(g, new THREE.BoxGeometry(c + 0.12, 0.035, 0.035), 'dark', mountX - c * 0.5 - 0.04, s * (rC + 0.02), z, 0, 0, s * 0.35);
  return x0 - L;
}

// Landing gear for the ship on a world: four tripod legs, each a telescoping
// shock strut braced by two struts, ending in a flat footpad. The ship's
// centre sits GEAR_H above the ground.
export const GEAR_H = 1.1;
function strut(g, a, b, r, m) {
  const d = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), mat(m));
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.add(mesh);
  return mesh;
}
function addLandingGear(g, len, back) {
  const gear = new THREE.Group();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const ground = -GEAR_H;
  const hull = (z) => -Math.sqrt(Math.max(0, 0.42 * 0.42 - z * z));   // underside of the hull at side offset z
  const front = len / 2 + 0.25, rear = back - 0.35;
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const mx = sx * (len * 0.3 + 0.12);
    const hip = V(mx, hull(0.3) + 0.02, sz * 0.3);
    const foot = V(mx + sx * 0.5, ground + 0.13, sz * 1.05);
    // hull bracket and hinge
    add(gear, new THREE.BoxGeometry(0.26, 0.1, 0.14), 'dark', hip.x, hip.y + 0.02, hip.z);
    add(gear, new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10), 'mid', hip.x, hip.y, hip.z, 0, 0, Math.PI / 2);
    // shock strut: thick cylinder, collar, polished piston
    const knee = hip.clone().lerp(foot, 0.6);
    strut(gear, hip, knee, 0.062, 'mid');
    strut(gear, knee.clone().lerp(hip, 0.06), knee.clone().lerp(foot, 0.06), 0.08, 'dark');
    strut(gear, knee, foot, 0.036, 'chrome');
    // two braces from the collar back to the keel make a rigid tripod
    const keelA = V(mx - sx * 0.45, hull(0.12), sz * 0.12);
    const keelB = V(Math.max(rear, Math.min(front, mx + sx * 0.42)), hull(0.12), sz * 0.12);
    for (const k of [keelA, keelB]) {
      strut(gear, knee, k, 0.024, 'mid');
      add(gear, new THREE.BoxGeometry(0.08, 0.06, 0.08), 'dark', k.x, k.y + 0.01, k.z);
    }
    // ankle joint and footpad
    add(gear, new THREE.SphereGeometry(0.065, 12, 8), 'dark', foot.x, foot.y, foot.z);
    add(gear, new THREE.CylinderGeometry(0.2, 0.26, 0.07, 18), 'dark', foot.x, ground + 0.035, foot.z);
    add(gear, new THREE.CylinderGeometry(0.1, 0.16, 0.06, 14), 'mid', foot.x, ground + 0.095, foot.z);
    add(gear, new THREE.BoxGeometry(0.1, 0.03, 0.03), 'amber', foot.x, ground + 0.075, foot.z + sz * 0.21);
  }
  bake(gear);
  g.add(gear);
}

export function buildAstronaut() {
  const g = new THREE.Group();
  const suit = mat('white');
  const torso = add(g, new THREE.CapsuleGeometry(0.3, 0.45, 4, 10), suit, 0, 0.95, 0);
  const helm = add(g, new THREE.SphereGeometry(0.28, 16, 12), suit, 0, 1.5, 0);
  add(g, new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI, 0, Math.PI), 'glass', 0, 1.5, 0.12, 0, 0, 0).scale.set(1, 0.8, 0.9);
  add(g, new THREE.BoxGeometry(0.42, 0.5, 0.22), 'mid', 0, 1.0, -0.3);
  add(g, new THREE.BoxGeometry(0.06, 0.06, 0.04), 'cyan', 0.12, 1.15, -0.42);
  // legs bend at the knee (thigh group at the hip, shin group at the knee) so a jump can tuck them
  const legs = [], knees = [], arms = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.14, 0.62, 0);
    add(leg, new THREE.CapsuleGeometry(0.11, 0.14, 4, 8), suit, 0, -0.16, 0);
    const knee = new THREE.Group();
    knee.position.set(0, -0.3, 0);
    add(knee, new THREE.CapsuleGeometry(0.1, 0.12, 4, 8), suit, 0, -0.14, 0);
    add(knee, new THREE.BoxGeometry(0.17, 0.09, 0.27), 'mid', 0, -0.275, 0.04);   // boot
    leg.add(knee);
    g.add(leg); legs.push(leg); knees.push(knee);
    const arm = new THREE.Group();
    arm.position.set(s * 0.38, 1.18, 0);
    add(arm, new THREE.CapsuleGeometry(0.08, 0.34, 4, 8), suit, 0, -0.24, 0);
    g.add(arm); arms.push(arm);
  }
  const lamp = new THREE.SpotLight('#dff4ff', 0, 40, 0.6, 0.5, 1.2);
  lamp.position.set(0, 1.55, 0.2);
  lamp.target.position.set(0, 0.5, 6);
  g.add(lamp, lamp.target);
  return { group: g, legs, knees, arms, torso, helm, lamp };
}

// ---------------------------------------------------------------- buildings
// a screw thread around the y axis, for the extractor's auger
class Helix extends THREE.Curve {
  constructor(r, h, turns) { super(); this.r = r; this.h = h; this.turns = turns; }
  getPoint(t, out = new THREE.Vector3()) {
    const a = t * this.turns * Math.PI * 2;
    return out.set(Math.cos(a) * this.r, t * this.h, Math.sin(a) * this.r);
  }
}

export function buildBuilding(type) {
  const g = new THREE.Group();
  const spin = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  switch (type) {
    case 'hub': {
      // the base's habitat: a round two-storey module on an octagonal pad, an airlock
      // with its door facing +z, two silos for what the extractors dig, a solar array,
      // a cupola on the dome and a radar that turns on its mast. Angles a are measured
      // from +z towards +x.
      const base = 0.2, R = 1.9, at = (a, r) => [Math.sin(a) * r, Math.cos(a) * r];
      const busy = [0, -1.9, -2.6, 2.0];   // airlock, silos, solar array: no windows there
      const free = (a) => busy.every(b => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > 0.38);
      add(g, new THREE.CylinderGeometry(2.7, 2.8, 0.5, 8), 'concrete', 0, base - 0.25, 0, 0, Math.PI / 8, 0);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        const [x, z] = at(a, 2.3);
        if (i) add(g, new THREE.BoxGeometry(0.8, 0.02, 0.1), 'paint', x, base + 0.01, z, 0, a, 0);   // pad markings
        if (i % 2) { const [x, z] = at(a + Math.PI / 8, 2.5); add(g, new THREE.BoxGeometry(0.12, 0.08, 0.12), 'amber', x, base + 0.04, z); }
      }
      // ground floor: wall, plinth, windows in dark frames, pillars between them
      add(g, new THREE.CylinderGeometry(R, R + 0.05, 1.0, 36), 'hull', 0, base + 0.5, 0);
      add(g, new THREE.TorusGeometry(R + 0.06, 0.05, 6, 40), 'dark', 0, base + 0.05, 0, Math.PI / 2, 0, 0);
      add(g, new THREE.TorusGeometry(R + 0.02, 0.06, 6, 40), 'mid', 0, base + 1.0, 0, Math.PI / 2, 0, 0);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, w = a + Math.PI / 12;
        if (free(a)) { const [x, z] = at(a, R + 0.04); add(g, new THREE.BoxGeometry(0.09, 0.95, 0.08), 'mid', x, base + 0.5, z, 0, a, 0); }
        if (free(w)) {
          let [x, z] = at(w, R + 0.02);
          add(g, new THREE.BoxGeometry(0.5, 0.4, 0.04), 'dark', x, base + 0.58, z, 0, w, 0);
          [x, z] = at(w, R + 0.045);
          add(g, new THREE.BoxGeometry(0.42, 0.32, 0.03), 'window', x, base + 0.58, z, 0, w, 0);
        }
      }
      // upper floor: a squashed dome with ribs, and a glazed cupola with a beacon
      const sy = 0.62;
      add(g, new THREE.SphereGeometry(R, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2), 'white', 0, base + 1.0, 0).scale.y = sy;
      for (let i = 0; i < 4; i++) add(g, new THREE.TorusGeometry(R + 0.015, 0.035, 6, 36, Math.PI), 'mid', 0, base + 1.0, 0, 0, i * Math.PI / 4, 0).scale.y = sy;
      const top = base + 1.0 + R * sy;
      add(g, new THREE.CylinderGeometry(0.5, 0.52, 0.3, 16), 'glass', 0, top + 0.08, 0);
      add(g, new THREE.CylinderGeometry(0.58, 0.58, 0.07, 16), 'white', 0, top + 0.26, 0);
      add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.18, 8), 'mid', 0, top + 0.38, 0);
      add(g, new THREE.SphereGeometry(0.09, 10, 8), 'cyan', 0, top + 0.5, 0);
      // airlock tunnel to the front door, with a step, a door window and a lamp
      const zA = R - 0.1, zB = 2.42, yA = base + 0.58, rA = 0.55;
      add(g, new THREE.CylinderGeometry(rA, rA, zB - zA, 22), 'hull', 0, yA, (zA + zB) / 2, Math.PI / 2, 0, 0);
      for (const z of [zA + 0.25, zB - 0.02]) add(g, new THREE.TorusGeometry(rA + 0.01, 0.045, 6, 24), z > 2 ? 'paint' : 'mid', 0, yA, z);
      add(g, new THREE.BoxGeometry(0.6, 0.7, 0.05), 'dark', 0, yA - 0.05, zB + 0.01);
      add(g, new THREE.BoxGeometry(0.26, 0.14, 0.02), 'window', 0, yA + 0.12, zB + 0.04);
      add(g, new THREE.BoxGeometry(0.3, 0.07, 0.04), 'amber', 0, yA + 0.42, zB + 0.01);
      add(g, new THREE.BoxGeometry(0.8, 0.12, 0.32), 'dark', 0, base + 0.06, zB + 0.17);
      // storage silos against the wall, each piped up into the dome
      for (const a of [-1.9, -2.6]) {
        const [x, z] = at(a, 2.15);
        add(g, new THREE.CylinderGeometry(0.4, 0.42, 0.12, 18), 'dark', x, base + 0.06, z);
        add(g, new THREE.CylinderGeometry(0.36, 0.36, 1.5, 18), 'tank', x, base + 0.75, z);
        add(g, new THREE.SphereGeometry(0.36, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'tank', x, base + 1.5, z);
        add(g, new THREE.CylinderGeometry(0.37, 0.37, 0.12, 18), 'paint', x, base + 1.15, z);
        add(g, new THREE.CylinderGeometry(0.37, 0.37, 0.04, 18), 'dark', x, base + 0.5, z);
        const [px, pz] = at(a, 1.55);
        strut(g, V(x, base + 1.8, z), V(px, base + 1.72, pz), 0.045, 'mid');
      }
      // solar array on two posts, tilted up and away from the wall, battery at its foot
      const sol = new THREE.Group();
      const [sx, sz] = at(2.0, 2.4);
      sol.position.set(sx, base, sz);
      sol.rotation.y = 2.0;
      for (const x of [-0.45, 0.45]) add(sol, new THREE.BoxGeometry(0.06, 0.95, 0.06), 'mid', x, 0.475, 0);
      const panel = new THREE.Group();
      panel.position.y = 1.0; panel.rotation.x = 0.6;
      add(panel, new THREE.BoxGeometry(1.36, 0.03, 0.76), 'mid', 0, -0.025, 0);
      add(panel, new THREE.BoxGeometry(1.3, 0.03, 0.7), 'glass', 0, 0, 0);
      for (const x of [-0.22, 0.22]) add(panel, new THREE.BoxGeometry(0.02, 0.04, 0.7), 'mid', x, 0.005, 0);
      sol.add(panel);
      add(sol, new THREE.BoxGeometry(0.5, 0.34, 0.26), 'dark', 0, 0.17, -0.3);
      add(sol, new THREE.BoxGeometry(0.1, 0.05, 0.02), 'cyan', 0.12, 0.25, -0.165);
      g.add(sol);
      // radar mast on the dome; the dish turns
      const [mx, mz] = [-0.6, 0.7];
      add(g, new THREE.CylinderGeometry(0.045, 0.06, 1.3, 8), 'mid', mx, base + 2.45, mz);
      add(g, new THREE.SphereGeometry(0.06, 8, 6), 'amber', mx, base + 3.14, mz);
      const radar = new THREE.Group();
      radar.position.set(mx, base + 3.0, mz);
      add(radar, new THREE.BoxGeometry(0.06, 0.06, 0.3), 'dark', 0, 0.02, 0.1);
      add(radar, new THREE.CylinderGeometry(0.34, 0.07, 0.1, 18), 'hull', 0, 0.12, 0.26, Math.PI / 2 - 0.35, 0, 0);
      add(radar, new THREE.CylinderGeometry(0.015, 0.015, 0.34, 6), 'mid', 0, 0.18, 0.42, Math.PI / 2 - 0.35, 0, 0);
      g.add(radar); spin.push(radar);
      break;
    }
    case 'extractor': {
      // a drilling rig that straddles the deposit: a four-legged derrick, a drive head
      // on top, and an auger that turns and bores down through the middle
      const H = 3.0, foot = 1.05, top = 0.3;
      const corner = (i, y) => {
        const a = Math.PI / 4 + i * Math.PI / 2, r = foot + (top - foot) * (y / H);
        return V(Math.cos(a) * r, y, Math.sin(a) * r);
      };
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, f = corner(i, 0);
        strut(g, f, corner(i, H), 0.075, 'paint');                      // leg
        add(g, new THREE.BoxGeometry(0.36, 0.14, 0.36), 'dark', f.x, 0.05, f.z);   // footpad
        for (const y of [1.0, 2.0]) strut(g, corner(i, y), corner(j, y), 0.035, 'dark');   // brace rings
        strut(g, corner(i, 0.12), corner(j, 1.0), 0.025, 'dark');        // zigzag lattice
        strut(g, corner(j, 1.0), corner(i, 2.0), 0.025, 'dark');
      }
      // crown and drive head
      add(g, new THREE.BoxGeometry(0.95, 0.14, 0.95), 'dark', 0, H + 0.07, 0);
      add(g, new THREE.BoxGeometry(0.62, 0.42, 0.62), 'paint', 0, H + 0.35, 0);
      add(g, new THREE.BoxGeometry(0.64, 0.07, 0.64), 'dark', 0, H + 0.3, 0);     // hazard band
      add(g, new THREE.CylinderGeometry(0.17, 0.17, 0.5, 12), 'mid', 0, H + 0.72, 0, 0, 0, Math.PI / 2);   // motor
      add(g, new THREE.SphereGeometry(0.08, 10, 8), 'amber', 0.24, H + 0.62, 0.24);   // beacon
      // the turning part: rotary table, drill pipe, auger flights
      const drill = new THREE.Group();
      add(drill, new THREE.CylinderGeometry(0.3, 0.3, 0.1, 10), 'dark', 0, 2.3, 0);
      add(drill, new THREE.BoxGeometry(0.12, 0.12, 0.12), 'amber', 0.24, 2.3, 0);    // shows the spin
      add(drill, new THREE.CylinderGeometry(0.065, 0.065, H + 0.4, 8), 'chrome', 0, (H - 0.4) / 2, 0);
      add(drill, new THREE.TubeGeometry(new Helix(0.15, 1.6, 5), 90, 0.045, 6), 'mid', 0, -0.1, 0);   // auger screw
      add(drill, new THREE.ConeGeometry(0.13, 0.3, 8), 'chrome', 0, -0.2, 0, Math.PI, 0, 0);
      g.add(drill); spin.push(drill);
      // diesel power unit, its cable runs up the nearest leg to the head
      add(g, new THREE.BoxGeometry(0.6, 0.45, 0.38), 'mid', 0, 0.3, -1.22);
      add(g, new THREE.BoxGeometry(0.4, 0.22, 0.02), 'dark', 0, 0.32, -1.02);       // grille
      add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), 'dark', 0.2, 0.65, -1.3); // exhaust
      const leg = (y) => corner(1, y).add(V(0.09, 0, 0.09));
      strut(g, V(-0.25, 0.4, -1.03), leg(0.4), 0.025, 'dark');
      strut(g, leg(0.4), leg(H - 0.05), 0.025, 'dark');
      // ore hopper on short legs, fed by a small conveyor from the borehole
      const hop = new THREE.Group();
      hop.position.set(1.28, 0, 0);
      add(hop, new THREE.CylinderGeometry(0.4, 0.2, 0.42, 4), 'paint', 0, 0.78, 0, 0, Math.PI / 4, 0);
      for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) add(hop, new THREE.BoxGeometry(0.05, 0.6, 0.05), 'dark', x, 0.3, z);
      g.add(hop);
      const belt = add(g, new THREE.BoxGeometry(1.0, 0.06, 0.2), 'dark', 0.62, 0.68, 0, 0, 0, 0.62);
      for (const dz of [-0.11, 0.11]) add(belt, new THREE.BoxGeometry(1.0, 0.1, 0.03), 'paint', 0, 0.03, dz);
      break;
    }
    case 'electrolyzer': {
      // ice is melted in a tank under an ice hopper, split in a glowing stack of
      // cells, and the gases go to an oxygen tank and a hydrogen sphere on legs
      const base = 0.2;
      add(g, new THREE.BoxGeometry(3.0, 0.5, 2.6), 'concrete', 0, base - 0.25, 0);
      // melt tank with a hopper full of ice
      const [tx, tz] = [-0.95, 0.4];
      add(g, new THREE.CylinderGeometry(0.42, 0.44, 1.1, 18), 'mid', tx, base + 0.55, tz);
      add(g, new THREE.CylinderGeometry(0.45, 0.45, 0.06, 18), 'dark', tx, base + 0.82, tz);
      add(g, new THREE.CylinderGeometry(0.38, 0.14, 0.34, 4), 'paint', tx, base + 1.27, tz, 0, Math.PI / 4, 0);
      for (const [x, z, s] of [[0.06, 0.04, 1], [-0.1, -0.02, 0.8], [0.02, -0.12, 0.7]]) add(g, new THREE.IcosahedronGeometry(0.12 * s, 0), depMat('ice'), tx + x, base + 1.42, tz + z);
      // electrolysis stack: end plates squeezing a row of glowing cells
      const [cx, cz] = [0.2, 0.55];
      add(g, new THREE.BoxGeometry(1.0, 0.5, 0.46), 'dark', cx, base + 0.37, cz);
      for (let i = 0; i < 7; i++) add(g, new THREE.BoxGeometry(0.035, 0.46, 0.5), 'cyan', cx - 0.39 + i * 0.13, base + 0.37, cz);
      for (const x of [-0.52, 0.52]) add(g, new THREE.BoxGeometry(0.08, 0.62, 0.58), 'mid', cx + x, base + 0.37, cz);
      for (const z of [-0.2, 0.2]) add(g, new THREE.BoxGeometry(1.12, 0.04, 0.04), 'chrome', cx, base + 0.66, cz + z);   // tie rods
      // oxygen tank and hydrogen sphere
      const [ox, oz] = [-0.55, -0.75], [hx, hz, hy] = [0.8, -0.4, base + 1.15];
      add(g, new THREE.CylinderGeometry(0.3, 0.3, 1.4, 16), 'jacket', ox, base + 0.7, oz);
      add(g, new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'jacket', ox, base + 1.4, oz);
      add(g, new THREE.CylinderGeometry(0.31, 0.31, 0.05, 16), 'dark', ox, base + 1.0, oz);
      add(g, new THREE.SphereGeometry(0.6, 22, 14), 'tank', hx, hy, hz);
      add(g, new THREE.TorusGeometry(0.61, 0.03, 6, 32), 'cyan', hx, hy, hz, Math.PI / 2, 0, 0);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2, s = Math.sin(a), c = Math.cos(a);
        strut(g, V(hx + s * 0.5, hy - 0.1, hz + c * 0.5), V(hx + s * 0.62, base, hz + c * 0.62), 0.04, 'paint');
        add(g, new THREE.BoxGeometry(0.14, 0.05, 0.14), 'dark', hx + s * 0.62, base + 0.025, hz + c * 0.62);
      }
      // pipes: melt tank → stack → both tanks
      strut(g, V(tx + 0.4, base + 0.45, tz + 0.1), V(cx - 0.5, base + 0.45, cz), 0.04, 'mid');
      strut(g, V(cx + 0.3, base + 0.6, cz - 0.1), V(hx - 0.05, hy - 0.25, hz + 0.3), 0.045, 'mid');
      strut(g, V(cx - 0.3, base + 0.6, cz - 0.1), V(ox + 0.1, base + 0.95, oz + 0.15), 0.045, 'mid');
      break;
    }
    case 'smelter': {
      // a small blast furnace: brick-red shaft with a ring main feeding glowing
      // tuyeres, an enclosed conveyor carrying ore up to its top, a flue to a tall
      // stack, and a caster rolling glowing plates out at the front (+z)
      const base = 0.2, fx = -0.4, fz = -0.15;
      const shaftR = (y) => 0.75 - 0.15 * (y / 1.7);
      add(g, new THREE.BoxGeometry(3.0, 0.5, 2.6), 'concrete', 0, base - 0.25, 0);
      add(g, new THREE.CylinderGeometry(0.6, 0.75, 1.7, 18), 'rust', fx, base + 0.85, fz);
      for (const y of [0.3, 1.0, 1.6]) add(g, new THREE.TorusGeometry(shaftR(y) + 0.01, 0.035, 6, 28), 'dark', fx, base + y, fz, Math.PI / 2, 0, 0);
      add(g, new THREE.CylinderGeometry(0.28, 0.6, 0.5, 18), 'dark', fx, base + 1.95, fz);
      add(g, new THREE.CylinderGeometry(0.3, 0.3, 0.12, 14), 'mid', fx, base + 2.26, fz);
      // ring main and tuyeres, glowing with the hot blast
      add(g, new THREE.TorusGeometry(0.88, 0.06, 8, 32), 'mid', fx, base + 0.75, fz, Math.PI / 2, 0, 0);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + Math.PI / 8, s = Math.sin(a), c = Math.cos(a);
        strut(g, V(fx + s * 0.88, base + 0.73, fz + c * 0.88), V(fx + s * 0.72, base + 0.5, fz + c * 0.72), 0.03, 'dark');
        add(g, new THREE.SphereGeometry(0.05, 8, 6), 'amber', fx + s * 0.725, base + 0.48, fz + c * 0.725);
      }
      // tap hole under a hood, and a runner of molten iron to the caster
      add(g, new THREE.BoxGeometry(0.26, 0.2, 0.06), 'amber', fx, base + 0.22, fz + 0.72);
      add(g, new THREE.BoxGeometry(0.5, 0.07, 0.32), 'dark', fx, base + 0.42, fz + 0.8);
      add(g, new THREE.BoxGeometry(0.82, 0.08, 0.2), 'dark', 0, base + 0.04, 0.72);
      add(g, new THREE.BoxGeometry(0.78, 0.03, 0.1), 'amber', 0, base + 0.075, 0.72);
      // caster: rollers squeezing a glowing slab into plates
      add(g, new THREE.BoxGeometry(0.9, 0.42, 0.62), 'mid', 0.75, base + 0.21, 0.72);
      add(g, new THREE.BoxGeometry(0.84, 0.025, 0.4), 'amber', 0.75, base + 0.435, 0.72);
      for (const x of [0.45, 1.05]) add(g, new THREE.CylinderGeometry(0.07, 0.07, 0.56, 10), 'dark', x, base + 0.48, 0.72, Math.PI / 2, 0, 0);
      add(g, new THREE.BoxGeometry(0.06, 0.3, 0.66), 'paint', 0.3, base + 0.5, 0.72);
      // finished plates stacked on a pallet
      add(g, new THREE.BoxGeometry(0.46, 0.08, 0.42), 'dark', 1.22, base + 0.04, 0.0);
      for (let i = 0; i < 5; i++) add(g, new THREE.BoxGeometry(0.42, 0.035, 0.36), 'chrome', 1.22, base + 0.1 + i * 0.045, 0.0, 0, (i % 2 ? 0.05 : -0.04), 0);
      // ore hopper on legs and the conveyor gallery up to the furnace top
      const [kx, kz] = [0.95, -0.8];
      add(g, new THREE.CylinderGeometry(0.42, 0.14, 0.5, 4), 'paint', kx, base + 0.95, kz, 0, Math.PI / 4, 0);
      add(g, new THREE.IcosahedronGeometry(0.24, 0), 'rust', kx, base + 1.18, kz).scale.y = 0.45;
      for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) add(g, new THREE.BoxGeometry(0.05, 0.72, 0.05), 'dark', kx + x, base + 0.36, kz + z);
      const g0 = V(0.85, base + 0.7, -0.75), g1 = V(-0.15, base + 2.1, -0.25);
      strut(g, g0, g1, 0.1, 'mid');
      for (const t of [0.3, 0.55, 0.8]) strut(g, g0.clone().lerp(g1, t), g0.clone().lerp(g1, t + 0.035), 0.115, 'paint');   // bands
      const t = g0.clone().lerp(g1, 0.25);
      strut(g, t, V(t.x, base, t.z), 0.04, 'dark');
      // flue from the furnace top to the stack
      const [sx, sz] = [-1.22, -1.02];
      add(g, new THREE.BoxGeometry(0.6, 0.2, 0.6), 'dark', sx, base + 0.1, sz);
      add(g, new THREE.CylinderGeometry(0.17, 0.24, 3.0, 14), 'mid', sx, base + 1.5, sz);
      for (const y of [2.45, 2.75]) add(g, new THREE.CylinderGeometry(0.19, 0.19, 0.13, 14), 'paint', sx, base + y, sz);
      add(g, new THREE.CylinderGeometry(0.2, 0.18, 0.08, 14), 'dark', sx, base + 3.02, sz);
      add(g, new THREE.SphereGeometry(0.06, 8, 6), 'amber', sx + 0.12, base + 3.1, sz);
      strut(g, V(fx - 0.12, base + 2.05, fz - 0.15), V(sx, base + 2.2, sz), 0.1, 'dark');
      break;
    }
    case 'fabricator': {
      // a chip fab: a white clean-room hall under a glazed sawtooth roof, an airlock
      // and a circuit emblem at the front (+z), process-gas cylinders on the side, a
      // loading door, and two air handlers with turning fans at the back
      const base = 0.2, hx = -0.1, hz = -0.1, W = 2.2, D = 1.6, Hh = 1.0;
      const front = hz + D / 2, backZ = hz - D / 2, right = hx + W / 2, left = hx - W / 2;
      add(g, new THREE.BoxGeometry(3.0, 0.5, 2.8), 'concrete', 0, base - 0.25, 0);
      add(g, new THREE.BoxGeometry(W, Hh, D), 'white', hx, base + Hh / 2, hz);
      add(g, new THREE.BoxGeometry(W + 0.04, 0.12, D + 0.04), 'dark', hx, base + 0.06, hz);   // plinth
      add(g, new THREE.BoxGeometry(W + 0.06, 0.08, D + 0.06), 'mid', hx, base + Hh, hz);      // eave
      add(g, new THREE.BoxGeometry(W - 0.2, 0.04, 0.02), 'cyan', hx, base + Hh - 0.14, front + 0.01);
      // sawtooth roof: three teeth, their glazing facing the front
      const n = 3, d = D / n, h = 0.4;
      for (let i = 0; i < n; i++) {
        const z0 = backZ + i * d;
        add(g, prism([[0, 0], [d, 0], [d, h]], W), 'mid', hx, base + Hh, z0, 0, -Math.PI / 2, 0);
        add(g, new THREE.BoxGeometry(W - 0.1, h * 0.72, 0.03), 'window', hx, base + Hh + h * 0.46, z0 + d + 0.005);
      }
      // airlock vestibule with a glass door
      const [vx, vz] = [0.45, front + 0.22];
      add(g, new THREE.BoxGeometry(0.7, 0.8, 0.44), 'hull', vx, base + 0.4, vz);
      add(g, new THREE.BoxGeometry(0.76, 0.05, 0.5), 'dark', vx, base + 0.82, vz);
      add(g, new THREE.BoxGeometry(0.5, 0.68, 0.02), 'dark', vx, base + 0.34, vz + 0.225);
      add(g, new THREE.BoxGeometry(0.4, 0.6, 0.02), 'window', vx, base + 0.32, vz + 0.235);
      add(g, new THREE.BoxGeometry(0.5, 0.05, 0.03), 'cyan', vx, base + 0.73, vz + 0.23);
      // circuit emblem: a chip with three pins on each side
      const [ex, ey] = [-0.55, base + 0.52];
      add(g, new THREE.BoxGeometry(0.46, 0.46, 0.02), 'dark', ex, ey, front + 0.01);
      add(g, new THREE.BoxGeometry(0.24, 0.24, 0.02), 'mid', ex, ey, front + 0.02);
      for (const s of [-1, 1]) for (const k of [-1, 0, 1]) add(g, new THREE.BoxGeometry(0.06, 0.035, 0.02), 'cyan', ex + s * 0.16, ey + k * 0.07, front + 0.02);
      // process-gas cylinders on a manifold along the right wall
      for (const [z, cap] of [[-0.5, 'paint'], [-0.2, 'jacket'], [0.1, 'rust']]) {
        add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.85, 12), 'tank', right + 0.22, base + 0.425, z);
        add(g, new THREE.SphereGeometry(0.11, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap, right + 0.22, base + 0.85, z);
      }
      strut(g, V(right + 0.08, base + 0.78, -0.62), V(right + 0.08, base + 0.78, 0.22), 0.03, 'mid');
      strut(g, V(right + 0.08, base + 0.78, -0.2), V(right, base + 0.78, -0.2), 0.03, 'mid');
      add(g, new THREE.BoxGeometry(0.06, 0.06, 0.9), 'dark', right + 0.22, base + 0.55, -0.2);
      // loading door on the left wall
      add(g, new THREE.BoxGeometry(0.03, 0.6, 0.76), 'dark', left - 0.015, base + 0.3, hz);
      add(g, new THREE.BoxGeometry(0.05, 0.07, 0.86), 'paint', left - 0.02, base + 0.64, hz);
      // air handlers with fans at the back, a clean-exhaust stack on the roof
      for (const x of [-0.55, 0.25]) {
        add(g, new THREE.BoxGeometry(0.62, 0.42, 0.42), 'mid', x, base + 0.21, backZ - 0.23);
        add(g, new THREE.TorusGeometry(0.17, 0.025, 6, 20), 'dark', x, base + 0.43, backZ - 0.23, Math.PI / 2, 0, 0);
        const fan = new THREE.Group();
        fan.position.set(x, base + 0.43, backZ - 0.23);
        for (const a of [0, Math.PI / 2]) add(fan, new THREE.BoxGeometry(0.3, 0.015, 0.06), 'dark', 0, 0, 0, 0, a, 0);
        add(fan, new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), 'chrome', 0, 0.01, 0);
        g.add(fan); spin.push(fan);
      }
      add(g, new THREE.CylinderGeometry(0.06, 0.07, 0.7, 10), 'chrome', left + 0.25, base + Hh + 0.35, backZ + 0.2);
      add(g, new THREE.SphereGeometry(0.05, 8, 6), 'cyan', left + 0.25, base + Hh + 0.74, backZ + 0.2);
      break;
    }
    case 'greenhouse': {
      // a ribbed glass dome on a raised planting floor: three planter rows (bushes
      // with fruit, dwarf trees in the middle), pink grow lights on two beams, an
      // airlock at the front (+z), a turning vent fan on top, a water tank outside
      const base = 0.2, R = 2.0, fl = base + 0.3;   // fl: the planting floor
      add(g, new THREE.CylinderGeometry(2.25, 2.3, 0.5, 16), 'concrete', 0, base - 0.25, 0);
      add(g, new THREE.CylinderGeometry(R + 0.04, R + 0.06, 0.3, 40), 'hull', 0, base + 0.15, 0);
      add(g, new THREE.CylinderGeometry(R - 0.03, R - 0.03, 0.02, 40), 'soil', 0, fl + 0.01, 0);
      add(g, new THREE.TorusGeometry(R + 0.02, 0.06, 6, 48), 'dark', 0, fl, 0, Math.PI / 2, 0, 0);
      add(g, new THREE.SphereGeometry(R, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), 'domeGlass', 0, fl, 0).renderOrder = 2;
      for (let i = 0; i < 6; i++) add(g, new THREE.TorusGeometry(R + 0.01, 0.028, 5, 32, Math.PI), 'mid', 0, fl, 0, 0, i * Math.PI / 6, 0);
      for (const p of [0.5, 0.98]) add(g, new THREE.TorusGeometry(R * Math.cos(p) + 0.01, 0.026, 5, 40), 'mid', 0, fl + R * Math.sin(p), 0, Math.PI / 2, 0, 0);
      add(g, new THREE.CylinderGeometry(0.3, 0.34, 0.12, 16), 'hull', 0, fl + R - 0.01, 0);
      const vent = new THREE.Group();
      vent.position.set(0, fl + R + 0.07, 0);
      for (const a of [0, Math.PI / 3, -Math.PI / 3]) add(vent, new THREE.BoxGeometry(0.5, 0.02, 0.07), 'dark', 0, 0, 0, 0, a, 0);
      add(vent, new THREE.CylinderGeometry(0.05, 0.05, 0.05, 8), 'chrome', 0, 0.01, 0);
      g.add(vent); spin.push(vent);
      // planter rows along x
      for (const [k, z] of [[0, -0.85], [1, 0], [2, 0.85]]) {
        const L = 2 * Math.sqrt(1.6 * 1.6 - z * z);
        add(g, new THREE.BoxGeometry(L, 0.22, 0.42), 'rust', 0, fl + 0.11, z);
        add(g, new THREE.BoxGeometry(L - 0.04, 0.02, 0.36), 'soil', 0, fl + 0.225, z);
        if (k === 1) {
          for (const x of [-0.9, 0, 0.9]) {   // dwarf fruit trees
            add(g, new THREE.CylinderGeometry(0.04, 0.06, 0.5, 6), 'soil', x, fl + 0.48, z);
            add(g, new THREE.IcosahedronGeometry(0.32, 0), 'leaf', x, fl + 0.86, z, 0, x, 0);
            for (let f = 0; f < 3; f++) {
              const a = f * 2.1 + x;
              add(g, new THREE.SphereGeometry(0.05, 8, 6), 'fruit', x + Math.sin(a) * 0.27, fl + 0.78 + (f % 2) * 0.12, z + Math.cos(a) * 0.27);
            }
          }
          for (const x of [-1.35, -0.45, 0.45, 1.35]) add(g, new THREE.ConeGeometry(0.1, 0.3, 6), 'leaf', x, fl + 0.38, z);
        } else {
          const nb = Math.floor(L / 0.42);
          for (let i = 0; i < nb; i++) {   // bushes, every other one with fruit
            const x = -L / 2 + 0.21 + i * (L - 0.42) / Math.max(1, nb - 1), s = 0.85 + ((i * 7 + k) % 3) * 0.12;
            add(g, new THREE.IcosahedronGeometry(0.17 * s, 0), 'leaf', x, fl + 0.24 + 0.14 * s, z, i, i * 1.3, 0);
            if (i % 2 === k % 2) for (const dz of [-0.1, 0.12]) add(g, new THREE.SphereGeometry(0.04, 8, 6), 'fruit', x + dz * 0.6, fl + 0.36, z + dz);
          }
        }
      }
      // grow lights hanging from two beams
      for (const x of [-0.7, 0.7]) add(g, new THREE.BoxGeometry(0.06, 0.06, 2.4), 'dark', x, fl + 1.42, 0);
      for (const z of [-0.85, 0, 0.85]) add(g, new THREE.BoxGeometry(2.0, 0.04, 0.08), 'pink', 0, fl + 1.36, z);
      // airlock to the front door
      const zA = R - 0.45, zB = 2.2, yA = base + 0.45, rA = 0.42;
      add(g, new THREE.CylinderGeometry(rA, rA, zB - zA, 18), 'hull', 0, yA, (zA + zB) / 2, Math.PI / 2, 0, 0);
      add(g, new THREE.TorusGeometry(rA + 0.01, 0.04, 6, 22), 'paint', 0, yA, zB - 0.02);
      add(g, new THREE.BoxGeometry(0.46, 0.54, 0.05), 'dark', 0, yA - 0.05, zB + 0.01);
      add(g, new THREE.BoxGeometry(0.2, 0.12, 0.02), 'window', 0, yA + 0.08, zB + 0.04);
      add(g, new THREE.BoxGeometry(0.22, 0.05, 0.04), 'green', 0, yA + 0.31, zB + 0.01);
      // water tank (melted ice) piped into the base
      const [wx, wz] = [Math.sin(-2.3) * 2.3, Math.cos(-2.3) * 2.3];
      add(g, new THREE.CylinderGeometry(0.28, 0.3, 0.9, 14), 'tank', wx, base + 0.45, wz);
      add(g, new THREE.SphereGeometry(0.28, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 'tank', wx, base + 0.9, wz);
      add(g, new THREE.CylinderGeometry(0.29, 0.29, 0.1, 14), 'jacket', wx, base + 0.6, wz);
      strut(g, V(wx * 0.92, base + 0.2, wz * 0.92), V(wx * 0.84, base + 0.2, wz * 0.84), 0.04, 'mid');
      break;
    }
    case 'enricher': {
      // a shielded tower with glowing rings and a hot core on top, a cascade of six
      // gas centrifuges on a shared header, and a shielded cask for finished rods
      const base = 0.2, [tx, tz] = [-0.55, -0.2];
      add(g, new THREE.BoxGeometry(3.0, 0.5, 2.6), 'concrete', 0, base - 0.25, 0);
      for (let i = 0; i < 4; i++) {   // hazard markings at the slab corners
        const sx = i % 2 ? 1 : -1, sz = i < 2 ? 1 : -1;
        add(g, new THREE.BoxGeometry(0.5, 0.02, 0.1), 'paint', sx * 1.2, base + 0.01, sz * 1.2, 0, sx * sz * Math.PI / 4, 0);
      }
      add(g, new THREE.CylinderGeometry(0.62, 0.72, 2.6, 20), 'mid', tx, base + 1.3, tz);
      for (let i = 0; i < 3; i++) add(g, new THREE.TorusGeometry(0.7 - i * 0.035, 0.05, 6, 28), 'green', tx, base + 0.6 + i * 0.8, tz, Math.PI / 2, 0, 0);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        add(g, new THREE.BoxGeometry(0.16, 1.0, 0.42), 'dark', tx + Math.sin(a) * 0.72, base + 0.5, tz + Math.cos(a) * 0.72, 0, a, 0);
      }
      add(g, new THREE.CylinderGeometry(0.5, 0.62, 0.2, 20), 'dark', tx, base + 2.7, tz);
      add(g, new THREE.SphereGeometry(0.3, 14, 10), 'uglow', tx, base + 2.95, tz);
      for (let i = 0; i < 3; i++) {
        const a = i * 2 * Math.PI / 3;
        strut(g, V(tx + Math.sin(a) * 0.45, base + 2.78, tz + Math.cos(a) * 0.45), V(tx + Math.sin(a) * 0.12, base + 3.3, tz + Math.cos(a) * 0.12), 0.03, 'dark');
      }
      // centrifuge cascade: two rows of three
      for (const z of [-0.7, -0.25]) for (const x of [0.45, 0.8, 1.15]) {
        add(g, new THREE.CylinderGeometry(0.13, 0.13, 0.06, 12), 'dark', x, base + 0.03, z);
        add(g, new THREE.CylinderGeometry(0.1, 0.1, 1.2, 12), 'chrome', x, base + 0.66, z);
        add(g, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), 'green', x, base + 1.3, z);
      }
      for (const z of [-0.7, -0.25]) strut(g, V(0.3, base + 1.38, z), V(1.3, base + 1.38, z), 0.035, 'mid');
      strut(g, V(0.3, base + 1.38, -0.7), V(0.3, base + 1.38, -0.25), 0.035, 'mid');
      strut(g, V(0.3, base + 1.38, -0.47), V(tx + 0.6, base + 1.38, tz), 0.04, 'mid');
      // shielded cask on a cradle, with hazard bands
      const [kx, kz] = [0.6, 0.75];
      add(g, new THREE.CylinderGeometry(0.28, 0.28, 0.9, 16), 'dark', kx, base + 0.4, kz, 0, 0, Math.PI / 2);
      for (const x of [-0.28, 0.28]) {
        add(g, new THREE.CylinderGeometry(0.295, 0.295, 0.1, 16), 'paint', kx + x, base + 0.4, kz, 0, 0, Math.PI / 2);
        add(g, new THREE.BoxGeometry(0.12, 0.2, 0.5), 'mid', kx + x, base + 0.1, kz);
      }
      add(g, new THREE.SphereGeometry(0.05, 8, 6), 'uglow', kx + 0.46, base + 0.4, kz);
      break;
    }
    case 'forge': {
      // a stepped hexagonal platform with a glowing emitter plate, three pylons whose
      // heads beam violet light onto a floating crystal (it turns, with a tilted ring
      // around it), and a control console at the front (+z)
      const base = 0.2, cy = base + 1.95;
      add(g, new THREE.CylinderGeometry(1.75, 1.85, 0.5, 6), 'concrete', 0, base - 0.25, 0);
      add(g, new THREE.CylinderGeometry(1.35, 1.45, 0.2, 6), 'dark', 0, base + 0.1, 0);
      add(g, new THREE.CylinderGeometry(0.85, 0.95, 0.16, 6), 'mid', 0, base + 0.28, 0);
      add(g, new THREE.CylinderGeometry(0.5, 0.55, 0.06, 6), 'violet', 0, base + 0.38, 0);
      for (let i = 0; i < 6; i++) {   // light strips on the step edges
        const a = i * Math.PI / 3 + Math.PI / 6;
        add(g, new THREE.BoxGeometry(0.5, 0.04, 0.03), 'violet', Math.sin(a) * 1.19, base + 0.17, Math.cos(a) * 1.19, 0, a, 0);
      }
      for (let i = 0; i < 3; i++) {
        const a = i * 2 * Math.PI / 3 + Math.PI / 3, s = Math.sin(a), c = Math.cos(a);
        const foot = V(s * 1.15, base + 0.2, c * 1.15), head = V(s * 0.95, base + 2.55, c * 0.95);
        strut(g, foot, head, 0.09, 'mid');
        strut(g, foot.clone().lerp(head, 0.1), foot.clone().lerp(head, 0.4), 0.11, 'dark');
        add(g, new THREE.BoxGeometry(0.3, 0.22, 0.3), 'dark', head.x, head.y, head.z, 0, a, 0);
        const tip = V(s * 0.75, base + 2.45, c * 0.75);
        add(g, new THREE.OctahedronGeometry(0.08), 'violet', tip.x, tip.y, tip.z);
        strut(g, tip, V(0, cy, 0), 0.015, 'violet');   // the beam
      }
      const c = add(g, new THREE.OctahedronGeometry(0.6), 'violet', 0, cy, 0);
      c.scale.set(0.8, 1.8, 0.8);
      spin.push(c);
      const ring = new THREE.Group();
      ring.position.y = cy;
      add(ring, new THREE.TorusGeometry(0.64, 0.035, 6, 40), 'chrome', 0, 0, 0, Math.PI / 2 - 0.35, 0, 0);
      g.add(ring); spin.push(ring);
      // control console
      add(g, new THREE.BoxGeometry(0.6, 0.45, 0.3), 'hull', 0, base + 0.43, 1.25);
      add(g, new THREE.BoxGeometry(0.5, 0.22, 0.03), 'cyan', 0, base + 0.58, 1.1, -0.5, 0, 0);
      break;
    }
    case 'workshop': {
      // an arched hall: half a cylinder lying on its flat side (closed at both ends, so
      // it looks solid from every side), on a slab, door facing +z
      const R = 1.35, L = 3.2, base = 0.2;
      add(g, new THREE.BoxGeometry(3.2, 0.5, 4.3), 'concrete', 0, base - 0.25, 0.3);
      add(g, new THREE.CylinderGeometry(R, R, L, 24, 1, false, Math.PI / 2, Math.PI), 'hull', 0, base, 0, Math.PI / 2, 0, 0);
      for (const z of [-1.56, -0.78, 0, 0.78, 1.56]) add(g, new THREE.TorusGeometry(R + 0.02, 0.045, 6, 24, Math.PI), 'mid', 0, base, z);
      add(g, new THREE.BoxGeometry(0.34, 0.05, L * 0.8), 'glass', 0, base + R + 0.005, 0);     // skylight
      for (const side of [1, -1]) for (const z of [-1.17, -0.39, 0.39, 1.17]) {
        const f = 0.95;   // windows on the curved walls, at ~55° from the top
        add(g, new THREE.BoxGeometry(0.34, 0.03, 0.44), 'window', side * Math.sin(f) * (R + 0.01), base + Math.cos(f) * (R + 0.01), z, 0, 0, -side * f);
      }
      // front: roll-up door in a yellow frame, lamp bar above
      const zf = L / 2;
      add(g, new THREE.BoxGeometry(1.3, 1.0, 0.06), 'dark', 0, base + 0.5, zf + 0.02);
      for (const y of [0.25, 0.5, 0.75]) add(g, new THREE.BoxGeometry(1.26, 0.03, 0.03), 'mid', 0, base + y, zf + 0.06);
      for (const x of [-0.7, 0.7]) add(g, new THREE.BoxGeometry(0.1, 1.08, 0.1), 'paint', x, base + 0.54, zf + 0.04);
      add(g, new THREE.BoxGeometry(1.5, 0.1, 0.1), 'paint', 0, base + 1.08, zf + 0.04);
      add(g, new THREE.BoxGeometry(0.8, 0.07, 0.05), 'amber', 0, base + 1.22, zf + 0.03);
      add(g, new THREE.BoxGeometry(1.3, 0.012, 0.08), 'paint', 0, base + 0.006, zf + 0.5);   // line on the apron
      // back: a small door and a vent stack on the roof
      add(g, new THREE.BoxGeometry(0.5, 0.8, 0.05), 'dark', 0.4, base + 0.4, -zf - 0.02);
      add(g, new THREE.CylinderGeometry(0.12, 0.14, 0.7, 10), 'mid', -0.6, base + 1.45, -0.9);
      add(g, new THREE.CylinderGeometry(0.17, 0.17, 0.06, 10), 'dark', -0.6, base + 1.82, -0.9);
      // robot arm on its own pad: it swings round over the roof
      add(g, new THREE.CylinderGeometry(0.5, 0.55, 0.5, 14), 'concrete', 2.0, base - 0.25, -0.7);
      const arm = new THREE.Group();
      arm.position.set(2.0, base, -0.7);
      add(arm, new THREE.CylinderGeometry(0.3, 0.36, 0.25, 12), 'dark', 0, 0.125, 0);
      add(arm, new THREE.CylinderGeometry(0.09, 0.11, 1.2, 10), 'paint', 0, 0.85, 0);
      add(arm, new THREE.SphereGeometry(0.13, 10, 8), 'dark', 0, 1.45, 0);
      add(arm, new THREE.BoxGeometry(1.3, 0.12, 0.12), 'paint', -0.55, 1.6, 0, 0, 0, -0.2);
      add(arm, new THREE.BoxGeometry(0.16, 0.16, 0.16), 'dark', -1.19, 1.68, 0);
      for (const dz of [-0.06, 0.06]) add(arm, new THREE.BoxGeometry(0.1, 0.22, 0.04), 'mid', -1.19, 1.52, dz);
      add(arm, new THREE.SphereGeometry(0.06, 8, 6), 'amber', 0, 1.6, 0);
      g.add(arm); spin.push(arm);
      // a finished robot by the door, and crates of parts
      addBot(g, 0.95, base, zf + 0.6, 0.4);
      add(g, new THREE.BoxGeometry(0.42, 0.42, 0.42), 'mid', -1.0, base + 0.21, zf + 0.55);
      add(g, new THREE.BoxGeometry(0.3, 0.3, 0.3), 'rust', -0.98, base + 0.57, zf + 0.52, 0, 0.5, 0);
      break;
    }
    case 'depot': {
      add(g, new THREE.CylinderGeometry(1.6, 1.8, 0.3, 8), 'dark', 0, 0.15, 0);
      add(g, new THREE.CylinderGeometry(0.5, 0.5, 1.6, 12), 'tank', -0.6, 1.0, 0);
      add(g, new THREE.CylinderGeometry(0.5, 0.5, 1.6, 12), 'tank', 0.6, 1.0, 0);
      add(g, new THREE.CylinderGeometry(0.04, 0.04, 3.4), 'mid', 0, 1.9, -0.8);
      const beacon = add(g, new THREE.SphereGeometry(0.16, 8, 6), 'amber', 0, 3.6, -0.8);
      spin.push(beacon);
      addBot(g, 1.6, 0.1, 1.0, 0.3);   // the little robot that built it
      break;
    }
  }
  bake(g, spin);
  g.userData.spin = spin;
  return g;
}

// a small construction robot on tracks, feet at y, visor facing +z (turned by ry)
function addBot(g, x, y, z, ry = 0) {
  const bot = new THREE.Group();
  bot.position.set(x, y, z);
  bot.rotation.y = ry;
  for (const s of [-1, 1]) add(bot, new THREE.BoxGeometry(0.12, 0.16, 0.48), 'dark', s * 0.2, 0.08, 0);
  add(bot, new THREE.BoxGeometry(0.4, 0.34, 0.36), 'paint', 0, 0.33, 0);
  add(bot, new THREE.BoxGeometry(0.3, 0.06, 0.02), 'amber', 0, 0.38, 0.185);
  add(bot, new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8), 'mid', 0, 0.55, 0);
  add(bot, new THREE.SphereGeometry(0.15, 12, 8), 'hull', 0, 0.68, 0);
  add(bot, new THREE.BoxGeometry(0.2, 0.06, 0.06), 'cyan', 0, 0.7, 0.13);
  for (const s of [-1, 1]) add(bot, new THREE.BoxGeometry(0.06, 0.26, 0.06), 'mid', s * 0.24, 0.3, 0.06, 0.4, 0, 0);
  g.add(bot);
  return bot;
}

// ---------------------------------------------------------------- deposits
const DEP_MAT = {};
function depMat(type) {
  if (DEP_MAT[type]) return DEP_MAT[type];
  const c = RES[type].color;
  const o = {
    ice: { color: '#cfeeff', emissive: '#4fb8ff', emissiveIntensity: 0.35, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.88 },
    iron: { color: '#8a4f35', roughness: 0.85, metalness: 0.4 },
    silicon: { color: '#f2ead0', emissive: '#8c7a4a', emissiveIntensity: 0.2, roughness: 0.25, metalness: 0.1 },
    carbon: { color: '#3fa860', emissive: '#2fff8a', emissiveIntensity: 0.45, roughness: 0.7 },
    uranium: { color: '#c8ff4a', emissive: '#a8ff2a', emissiveIntensity: 1.6, roughness: 0.4 },
    crystal: { color: '#c9a8ff', emissive: '#9f6bff', emissiveIntensity: 1.1, roughness: 0.1, metalness: 0.3 },
    helium3: { color: c },
  }[type];
  DEP_MAT[type] = M(o);
  return DEP_MAT[type];
}

export function buildDeposit(type, seed) {
  const g = new THREE.Group();
  const r = rng(seed);
  const m = depMat(type);
  switch (type) {
    case 'ice':
    case 'crystal':
      for (let i = 0; i < 5; i++) {
        const s = add(g, new THREE.OctahedronGeometry(0.4), m, (r() - 0.5) * 1.2, 0.5, (r() - 0.5) * 1.2, (r() - 0.5) * 0.6, r() * 3, (r() - 0.5) * 0.6);
        s.scale.set(0.6 + r() * 0.4, 1.6 + r() * 1.6 * (type === 'crystal' ? 1.6 : 1), 0.6 + r() * 0.4);
      }
      break;
    case 'iron':
      for (let i = 0; i < 4; i++) {
        const s = add(g, new THREE.DodecahedronGeometry(0.5 + r() * 0.4), m, (r() - 0.5) * 1.4, 0.35, (r() - 0.5) * 1.4, r() * 3, r() * 3, 0);
        s.scale.y = 0.7;
      }
      add(g, new THREE.DodecahedronGeometry(0.22), 'amber', 0.1, 0.75, 0.2);
      break;
    case 'silicon':
      for (let i = 0; i < 6; i++) {
        const h = 0.8 + r() * 1.4;
        add(g, new THREE.CylinderGeometry(0.16, 0.2, h, 6), m, (r() - 0.5) * 1.1, h / 2, (r() - 0.5) * 1.1, (r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5);
      }
      break;
    case 'carbon':
      for (let i = 0; i < 4; i++) {
        const x = (r() - 0.5) * 1.3, z = (r() - 0.5) * 1.3, h = 0.8 + r() * 1.2;
        add(g, new THREE.CylinderGeometry(0.06, 0.1, h, 6), 'dark', x, h / 2, z);
        add(g, new THREE.SphereGeometry(0.3 + r() * 0.25, 10, 8), m, x, h, z);
      }
      break;
    case 'uranium':
      for (let i = 0; i < 3; i++) add(g, new THREE.DodecahedronGeometry(0.55), 'dark', (r() - 0.5) * 1.3, 0.3, (r() - 0.5) * 1.3, r() * 3, r() * 3, 0).scale.y = 0.6;
      for (let i = 0; i < 4; i++) add(g, new THREE.OctahedronGeometry(0.22), m, (r() - 0.5) * 1.1, 0.6, (r() - 0.5) * 1.1, r(), r(), 0).scale.y = 2;
      break;
  }
  if (type === 'uranium' || type === 'crystal' || type === 'ice') {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: RES[type].color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(4);
    s.position.y = 1;
    g.add(s);
  }
  return g;
}

// a tinted see-through copy, for build placement previews
export function ghostOf(obj) {
  const g = obj.clone(true);
  const ok = new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.4, depthWrite: false });
  g.traverse(o => { if (o.isMesh) o.material = ok; if (o.isSprite) o.visible = false; });
  g.userData.ghostMat = ok;
  return g;
}
