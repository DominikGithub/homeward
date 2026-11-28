// The 3D flight scene. Everything is drawn relative to the ship (floating origin), so
// positions 100 000 units from the start stay precise on the GPU.
// Galaxies are glowing disks far below the flight plane; you fly over them.
import * as THREE from 'three';
import { SYSTEMS, GALAXIES, bodyPos, spiralPoints } from './universe.js';
import { planetTexture, glowTexture, rimTexture, hazeTexture, galaxyTexture, lookOf, PALETTES } from './textures.js';
import { CLOUDS, HAZE } from './sim.js';
import { buildShip, flameColor } from './models.js';
import { RES } from './config.js';
import { rockRadius } from './rocks.js';
import { rng, hashStr, clamp, lerp, wrapAngle } from './util.js';

const P = [0, 0], Q = [0, 0];
const V3 = new THREE.Vector3();
const additive = (o) => ({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, ...o });

function circle(radius, seg = 128) {
  const pts = [];
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius)); }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export class FlightView {
  constructor() {
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#03040a');
    this.camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.3, 700000);
    this.zoom = 70; this.zoomT = 70; this.yaw = 0; this.chase = false; this.shake = 0;
    this.ambient = new THREE.AmbientLight('#5a6890', 0.5);
    this.sunBase = 2.4;
    this.sun = new THREE.PointLight('#fff2dc', this.sunBase, 0, 0);
    this.fill = new THREE.DirectionalLight('#8fa8ff', 0.3);
    this.fill.position.set(-0.6, 0.7, -0.3);
    scene.add(this.ambient, this.sun, this.fill);
    this.sysObjs = {};
    this.buildSky();
    this.buildGalaxies();
    this.buildDust();
    this.buildRocks();
    this.buildPath();
    this.buildNav();
    this.buildExhaust();
    this.buildProbes();
    this.shipRoot = new THREE.Group();
    scene.add(this.shipRoot);
    this.flame = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTexture(), color: '#ffb24a', opacity: 0 })));
    this.shipRoot.add(this.flame);
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial(additive({ color: '#5fe3ff', opacity: 0 })));
    this.shipRoot.add(this.bubble);
    const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
    this.beam = new THREE.Line(beamGeo, new THREE.LineDashedMaterial({ color: '#5fe3ff', dashSize: 2, gapSize: 1.5, transparent: true, opacity: 0 }));
    scene.add(this.beam);
    this.shipModel = null;
    this.bubbleT = 0;
    this.flameLevel = 0;
  }

  setShip(modules) {
    if (this.shipModel) this.shipRoot.remove(this.shipModel.group);
    this.shipModel = buildShip(modules);
    this.shipRoot.add(this.shipModel.group);
    this.flameCol = flameColor(this.shipModel && modules.engine >= 3 ? 'lattice' : modules.engine === 2 ? 'fusion' : 'chem');
    this.flame.material.color.set(this.flameCol);
    this.exhaustCol.set(this.flameCol);
  }

  // ------------------------------------------------------------ static scenery
  buildSky() {
    const r = rng(42), n = 5000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * s * 300000, u * 300000, Math.sin(a) * s * 300000], i * 3);
      c.setHSL(0.55 + (r() - 0.5) * 0.25, 0.4, 0.4 + r() * 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.sky = new THREE.Points(g, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  buildGalaxies() {
    this.gals = GALAXIES.map(g => {
      const unit = g.radius * 1.1;
      const disk = new THREE.Mesh(new THREE.PlaneGeometry(unit * 2.27, unit * 2.27),
        new THREE.MeshBasicMaterial(additive({ map: galaxyTexture(g), opacity: 0.7 })));
      disk.rotation.x = -Math.PI / 2;
      disk.renderOrder = -8;
      const r = rng(g.seed * 31), pts = spiralPoints(g, g.id === 'andara' ? 6000 : 9000, r);
      const pos = new Float32Array(pts.length * 3), col = new Float32Array(pts.length * 3);
      const cs = g.colors.map(h => new THREE.Color(h));
      pts.forEach(([x, z, t, q], i) => {
        pos.set([x * unit, -g.depth * (0.08 + r() * 0.5), z * unit], i * 3);
        const cc = q < 0.15 ? cs[2] : t < 0.4 ? cs[0] : cs[1];
        col.set([cc.r, cc.g, cc.b], i * 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
      stars.renderOrder = -7;
      this.scene.add(disk, stars);
      return { g, disk, stars };
    });
  }

  buildDust() {
    const n = 320;
    this.dust = { n, off: new Float32Array(n * 3), box: 300 };
    const r = rng(9);
    for (let i = 0; i < n * 3; i++) this.dust.off[i] = r() - 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    this.dustLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#9fb8e8', transparent: true, opacity: 0.35, depthWrite: false }));
    this.dustLines.frustumCulled = false;
    this.scene.add(this.dustLines);
  }

  buildRocks() {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p = geo.attributes.position, r = rng(5);
    const seen = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!seen.has(k)) seen.set(k, 0.75 + r() * 0.45);
      const s = seen.get(k);
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.85, p.getZ(i) * s);
    }
    geo.computeVertexNormals();
    this.rockMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.15, flatShading: true }), 700);
    this.rockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rockMesh.setColorAt(0, new THREE.Color());
    this.rockMesh.frustumCulled = false;
    this.rockMesh.count = 0;
    this.scene.add(this.rockMesh);
    this.rockCols = {
      iron: new THREE.Color('#9a6a52'), ice: new THREE.Color('#bfe4ff'), silicon: new THREE.Color('#d8cba0'),
      crystal: new THREE.Color('#b98cff'), uranium: new THREE.Color('#a8d860'), carbon: new THREE.Color('#5f9a6a'),
    };
  }

  buildPath() {
    const max = 1000;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    this.path = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#5fe3ff', dashSize: 3, gapSize: 2, transparent: true, opacity: 0.9 }));
    this.path.frustumCulled = false;
    this.scene.add(this.path);
    this.pathEnd = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTexture(), color: '#ff4d61', opacity: 0 })));
    this.scene.add(this.pathEnd);
    this.ghost = new THREE.LineLoop(circle(1, 64), new THREE.LineDashedMaterial({ color: '#ffb24a', dashSize: 0.15, gapSize: 0.1, transparent: true, opacity: 0 }));
    this.ghost.computeLineDistances();
    this.scene.add(this.ghost);
  }

  // Ship OS overlays: the course a suggested burn sets up (green dashes) and an arrow
  // beside the ship pointing where to burn
  buildNav() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1000 * 3), 3));
    this.navPath = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#7dff9a', dashSize: 3, gapSize: 2, transparent: true, opacity: 0 }));
    this.navPath.frustumCulled = false;
    this.scene.add(this.navPath);
    const sh = new THREE.Shape();
    sh.moveTo(1.3, 0); sh.lineTo(-0.7, 0.85); sh.lineTo(-0.25, 0); sh.lineTo(-0.7, -0.85); sh.closePath();
    const geo = new THREE.ShapeGeometry(sh);
    geo.rotateX(-Math.PI / 2);
    this.navArrow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.navArrow.renderOrder = 5;
    this.scene.add(this.navArrow);
  }

  updateNav(g, info, ox, oz, scale) {
    const nav = info.nav, v = nav && nav.view;
    // arrow: where to point for the burn; brighter once you're lined up
    if (v && v.arrow != null && v.left > 0.8) {
      const d = scale * 4.2, s = g.ship;
      this.navArrow.position.set(Math.cos(v.arrow) * d, 0.6, Math.sin(v.arrow) * d);
      this.navArrow.rotation.y = -v.arrow;
      this.navArrow.scale.setScalar(scale * 0.9);
      const aligned = Math.abs(wrapAngle(v.arrow - s.heading)) < 0.1;
      this.navArrow.material.opacity = aligned ? 0.95 : 0.55 + 0.3 * Math.sin(g.real * 6) ** 2;
    } else this.navArrow.material.opacity = 0;
    // the planned course, while there's still a burn to make
    const n = v && v.path ? Math.min(nav.n, 1000) : 0;
    if (n > 1) {
      const a = this.navPath.geometry.attributes.position;
      for (let i = 0; i < n; i++) a.setXYZ(i, nav.pts[i * 2] - ox, 0.25, nav.pts[i * 2 + 1] - oz);
      a.needsUpdate = true;
      this.navPath.geometry.setDrawRange(0, n);
      this.navPath.computeLineDistances();
      const m = this.navPath.material;
      m.dashSize = Math.max(0.8, this.zoom * 0.03);
      m.gapSize = Math.max(0.6, this.zoom * 0.03);
      m.opacity = 0.85;
    } else this.navPath.material.opacity = 0;
  }

  buildExhaust() {
    const n = 600;
    this.ex = { n, x: new Float64Array(n), z: new Float64Array(n), vx: new Float32Array(n), vz: new Float32Array(n), life: new Float32Array(n), i: 0 };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.exhaustCol = new THREE.Color('#ffb24a');
    this.exPts = new THREE.Points(g, new THREE.PointsMaterial(additive({ size: 0.5, vertexColors: true, map: glowTexture() })));
    this.exPts.frustumCulled = false;
    this.scene.add(this.exPts);
  }

  buildProbes() {
    this.probeSprites = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTexture(), color: '#ffd98a', opacity: 0.95 })));
      s.visible = false;
      this.scene.add(s);
      this.probeSprites.push(s);
    }
  }

  // ------------------------------------------------------------ star systems (built on demand)
  ensureSystem(sys) {
    if (this.sysObjs[sys.id]) return this.sysObjs[sys.id];
    const root = new THREE.Group();
    const objs = { root, bodies: [] };
    for (const b of sys.all) {
      const grp = new THREE.Group();
      const o = { b, grp };
      if (b.kind === 'star') {
        o.mesh = new THREE.Mesh(new THREE.SphereGeometry(b.R, 48, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).multiplyScalar(1.6) }));
        grp.add(o.mesh);
        for (const [s, op] of [[5, 0.9], [16, 0.35], [40, 0.12]]) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTexture(), color: b.glow, opacity: op })));
          sp.scale.setScalar(b.R * s);
          grp.add(sp);
        }
      } else {
        const L = lookOf(b);
        o.mesh = new THREE.Mesh(new THREE.SphereGeometry(b.R, 64, 40), new THREE.MeshStandardMaterial({ map: planetTexture(b), roughness: 0.92, metalness: 0 }));
        o.mesh.rotation.z = 0.25;
        grp.add(o.mesh);
        if (b.kind === 'giant') {
          // the helium layer: a half-opaque haze from the cloud tops out to HAZE·R
          const col = (PALETTES[L.pal] || PALETTES.amber)[2];
          o.haze = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: hazeTexture(CLOUDS, HAZE), color: col, opacity: 0.55 })));
          o.haze.scale.setScalar(b.R * 4);
          grp.add(o.haze);
        } else if (L.atmo) {
          const rim = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: rimTexture(), color: L.atmo, opacity: 0.55 })));
          rim.scale.setScalar(b.R * 2.68);
          grp.add(rim);
          const halo = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTexture(), color: L.atmo, opacity: 0.18 })));
          halo.scale.setScalar(b.R * 4);
          grp.add(halo);
        }
        if (b.rings) {
          const rg = new THREE.Mesh(new THREE.RingGeometry(b.R * 1.45, b.R * 2.3, 96),
            new THREE.MeshBasicMaterial({ color: '#e8c89a', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
          rg.rotation.x = -Math.PI / 2 + 0.35;
          grp.add(rg);
        }
        // the dashed gravity ring: inside it, Shift borrows this body's pull and L lands
        o.ring = new THREE.LineLoop(circle(b.ring), new THREE.LineDashedMaterial({ color: '#5fe3ff', dashSize: b.ring * 0.06, gapSize: b.ring * 0.045, transparent: true, opacity: 0.28 }));
        o.ring.computeLineDistances();
        grp.add(o.ring);
        if (b.parent) {
          o.orbit = new THREE.LineLoop(circle(b.orbitR, 256), new THREE.LineBasicMaterial({ color: '#41507a', transparent: true, opacity: 0.35, depthWrite: false }));
          root.add(o.orbit);
        }
      }
      root.add(grp);
      objs.bodies.push(o);
    }
    this.scene.add(root);
    this.sysObjs[sys.id] = objs;
    return objs;
  }

  // ------------------------------------------------------------ per frame
  update(g, dt, info) {
    const s = g.ship, ox = s.x, oz = s.z, t = g.t;
    // camera
    this.zoom = lerp(this.zoom, this.zoomT, 1 - Math.exp(-dt * 7));
    const pitch = this.chase ? 0.62 : 1.05;
    const targetYaw = this.chase ? Math.atan2(-Math.cos(s.heading), -Math.sin(s.heading)) : 0;
    this.yaw += wrapAngle(targetYaw - this.yaw) * (1 - Math.exp(-dt * 3));
    const hd = this.zoom * Math.cos(pitch);
    const sh = this.shake > 0 ? this.shake * this.zoom * 0.02 : 0;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.camera.position.set(Math.sin(this.yaw) * hd + (Math.random() - 0.5) * sh, this.zoom * Math.sin(pitch), Math.cos(this.yaw) * hd + (Math.random() - 0.5) * sh);
    this.camera.lookAt(0, 0, 0);
    this.sky.position.copy(this.camera.position);

    // ship
    const scale = Math.max(1.3, this.zoom / 36);
    this.shipRoot.rotation.y = -s.heading;
    this.shipRoot.scale.setScalar(scale);
    for (const sp of this.shipModel.spin) sp.rotation.y += dt * 0.4;
    const burn = g.burning ? 1 : 0;
    this.flameLevel = lerp(this.flameLevel || 0, burn, 1 - Math.exp(-dt * 14));
    this.flame.position.set(this.shipModel.nozzleX - (g.burning < 0 ? -0.4 : 0.5), 0, 0);
    this.flame.scale.setScalar(1.6 + this.flameLevel * (1.6 + Math.random() * 0.6));
    this.flame.material.opacity = this.flameLevel * 0.95;
    this.shipModel.glow.emissiveIntensity = 0.5 + this.flameLevel * 3;
    this.bubble.scale.setScalar(this.shipModel.size * 1.6);
    this.bubble.material.opacity = Math.max(0, (this.bubbleT || 0)) * 0.5;
    this.bubbleT = Math.max(0, (this.bubbleT || 0) - dt * 1.5);

    // lights: the nearest star lights you; in the void only the galaxies do
    let star = null, starD = Infinity;
    for (const sys of SYSTEMS) {
      if (!sys.star) continue;
      const d = Math.hypot(sys.cx - ox, sys.cz - oz);
      if (d < starD) { starD = d; star = sys; }
    }
    if (star) {
      this.sun.position.set(star.cx - ox, 30, star.cz - oz);
      this.sun.color.set(star.star.color).lerp(new THREE.Color('#ffffff'), 0.5);
      this.sun.intensity = this.sunBase * clamp(1.6 - starD / (star.helio * 1.6), 0, 1);
    }
    this.ambient.intensity = 0.4 + (1 - Math.min(1, this.sun.intensity / this.sunBase)) * 0.55;

    // galaxies
    for (const G of this.gals) {
      const cx = G.g.center[0] - ox, cz = G.g.center[1] - oz;
      G.disk.position.set(cx, -G.g.depth * 1.15, cz);
      // from inside a galaxy the disk is hugely magnified: keep it a faint glow underfoot
      const inside = Math.hypot(cx, cz) < G.g.radius * 1.3;
      G.disk.material.opacity = inside ? 0.7 * clamp(this.zoom / 4000, 0.22, 1) : 0.7;
      G.stars.position.set(cx, 0, cz);
    }

    // star systems near enough to matter
    for (const sys of SYSTEMS) {
      const d = Math.hypot(sys.cx - ox, sys.cz - oz);
      const lim = sys.rogue ? 9000 : sys.helio * 7;
      if (d > lim) { if (this.sysObjs[sys.id]) this.sysObjs[sys.id].root.visible = false; continue; }
      const so = this.ensureSystem(sys);
      so.root.visible = true;
      for (const o of so.bodies) {
        bodyPos(o.b, t, P);
        o.grp.position.set(P[0] - ox, 0, P[1] - oz);
        if (o.mesh && o.b.kind !== 'star') o.mesh.rotation.y += dt * 0.05;
        if (o.orbit) {
          bodyPos(o.b.parent, t, Q);
          o.orbit.position.set(Q[0] - ox, -0.5, Q[1] - oz);
          o.orbit.material.opacity = clamp(this.zoom / 900, 0.12, 0.4);
        }
        if (o.haze) {
          // brighter (and breathing) while you're inside the layer with a scoop
          const d = Math.hypot(P[0] - ox, P[1] - oz) / o.b.R;
          o.haze.material.opacity = g.st.scoop && d >= CLOUDS && d < HAZE ? 0.72 + 0.12 * Math.sin(g.real * 4) : 0.55;
        }
        if (o.ring) {
          const active = info.borrowBody === o.b;
          const inside = info.ringBody === o.b;
          o.ring.material.opacity = active ? 0.95 : inside ? 0.6 : clamp(0.35 - this.zoom / 8000, 0.08, 0.3);
          o.ring.material.color.set(active ? '#bff4ff' : '#5fe3ff');
        }
      }
    }

    // borrow beam
    if (info.borrowBody) {
      bodyPos(info.borrowBody, t, P);
      const a = this.beam.geometry.attributes.position;
      a.setXYZ(1, P[0] - ox, 0, P[1] - oz);
      a.needsUpdate = true;
      this.beam.computeLineDistances();
      this.beam.material.opacity = 0.7;
      this.beam.material.dashSize = Math.max(1, this.zoom * 0.03);
      this.beam.material.gapSize = Math.max(0.6, this.zoom * 0.02);
    } else this.beam.material.opacity = 0;

    this.updatePath(g, info, ox, oz);
    this.updateNav(g, info, ox, oz, scale);
    this.updateDust(g, dt);
    this.updateExhaust(g, dt, ox, oz, scale);
    this.updateRocks(g, ox, oz, t);
    this.updateProbes(g, ox, oz);
  }

  updatePath(g, info, ox, oz) {
    const pr = info.pred;
    const a = this.path.geometry.attributes.position;
    const n = Math.min(pr ? pr.n : 0, 1000);
    for (let i = 0; i < n; i++) a.setXYZ(i, pr.pts[i * 2] - ox, 0.2, pr.pts[i * 2 + 1] - oz);
    a.needsUpdate = true;
    this.path.geometry.setDrawRange(0, n);
    this.path.computeLineDistances();
    const m = this.path.material;
    m.dashSize = Math.max(0.8, this.zoom * 0.035);
    m.gapSize = Math.max(0.5, this.zoom * 0.025);
    const end = pr?.end;
    m.color.set(info.borrowBody ? '#bff4ff' : '#5fe3ff');
    if (end && n > 0) {
      const col = end.kind === 'star' || end.kind === 'giant' ? '#ff4d61' : info.landRisk ? '#ff4d61' : '#ffb24a';
      this.pathEnd.material.color.set(col);
      this.pathEnd.material.opacity = 0.95;
      this.pathEnd.position.set(pr.pts[(n - 1) * 2] - ox, 0.3, pr.pts[(n - 1) * 2 + 1] - oz);
      this.pathEnd.scale.setScalar(Math.max(3, this.zoom * 0.06));
    } else this.pathEnd.material.opacity = 0;
    if (pr && pr.closest < Infinity && g.waypointBody) {
      const b = g.waypointBody;
      this.ghost.position.set(pr.cx - ox, 0.2, pr.cz - oz);
      this.ghost.scale.setScalar(b.R * 1.5);
      this.ghost.material.opacity = 0.75;
    } else this.ghost.material.opacity = 0;
  }

  updateDust(g, dt) {
    const s = g.ship, D = this.dust;
    const box = D.box = clamp(this.zoom * 3.5, 120, 9000);
    const v = Math.hypot(s.vx, s.vz);
    const ux = v > 0.01 ? s.vx / v : 0, uz = v > 0.01 ? s.vz / v : 0;
    const len = clamp(v * 0.045, 0.05, box * 0.12) / box;
    const mx = (s.x - (this.lastX ?? s.x)) / box, mz = (s.z - (this.lastZ ?? s.z)) / box;
    this.lastX = s.x; this.lastZ = s.z;
    const a = this.dustLines.geometry.attributes.position;
    for (let i = 0; i < D.n; i++) {
      let x = D.off[i * 3] - mx, y = D.off[i * 3 + 1], z = D.off[i * 3 + 2] - mz;
      x -= Math.round(x); z -= Math.round(z);
      D.off[i * 3] = x; D.off[i * 3 + 2] = z;
      const yy = (y - 0.5) * box * 0.5;
      a.setXYZ(i * 2, x * box, yy, z * box);
      a.setXYZ(i * 2 + 1, (x - ux * len) * box, yy, (z - uz * len) * box);
    }
    a.needsUpdate = true;
    this.dustLines.material.opacity = clamp(0.15 + v / 600, 0.15, 0.6);
  }

  updateExhaust(g, dt, ox, oz, scale) {
    const E = this.ex, s = g.ship;
    if (g.burning) {
      const dir = g.burning > 0 ? -1 : 1;
      const hx = Math.cos(s.heading), hz = Math.sin(s.heading);
      const k = Math.ceil(dt * 160);
      for (let j = 0; j < k; j++) {
        const i = E.i = (E.i + 1) % E.n;
        const back = (this.shipModel.nozzleX - 0.2) * scale;
        E.x[i] = s.x + hx * back * (dir < 0 ? 1 : -0.6); E.z[i] = s.z + hz * back * (dir < 0 ? 1 : -0.6);
        const sp = (8 + Math.random() * 6) * scale;
        E.vx[i] = s.vx + hx * dir * sp + (Math.random() - 0.5) * 3 * scale;
        E.vz[i] = s.vz + hz * dir * sp + (Math.random() - 0.5) * 3 * scale;
        E.life[i] = 0.5 + Math.random() * 0.3;
      }
    }
    const pa = this.exPts.geometry.attributes.position, ca = this.exPts.geometry.attributes.color;
    for (let i = 0; i < E.n; i++) {
      if (E.life[i] <= 0) { pa.setXYZ(i, 0, -1e5, 0); continue; }
      E.life[i] -= dt;
      E.x[i] += E.vx[i] * dt; E.z[i] += E.vz[i] * dt;
      pa.setXYZ(i, E.x[i] - ox, 0, E.z[i] - oz);
      const f = Math.max(0, E.life[i] / 0.8);
      ca.setXYZ(i, this.exhaustCol.r * f, this.exhaustCol.g * f, this.exhaustCol.b * f);
    }
    pa.needsUpdate = true; ca.needsUpdate = true;
    this.exPts.material.size = 0.9 * scale;
  }

  updateRocks(g, ox, oz, t) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
    let n = 0;
    for (const rk of g.rocks.near) {
      if (n >= 700) break;
      const x = rk.x - ox, z = rk.z - oz;
      if (Math.abs(x) > 4000 || Math.abs(z) > 4000) continue;
      e.set(rk.spin + t * 0.2, rk.spin * 2 + t * 0.13, 0);
      q.setFromEuler(e);
      const r = rockRadius(rk);
      sc.set(r, r, r);
      V3.set(x, 0, z);
      m.compose(V3, q, sc);
      this.rockMesh.setMatrixAt(n, m);
      this.rockMesh.setColorAt(n, this.rockCols[rk.type] || this.rockCols.iron);
      n++;
    }
    this.rockMesh.count = n;
    this.rockMesh.instanceMatrix.needsUpdate = true;
    if (this.rockMesh.instanceColor) this.rockMesh.instanceColor.needsUpdate = true;
  }

  updateProbes(g, ox, oz) {
    const ps = g.colony.probes;
    this.probeSprites.forEach((sp, i) => {
      const p = ps[i];
      if (!p || Math.abs(p.x - ox) > 40000 || Math.abs(p.z - oz) > 40000) { sp.visible = false; return; }
      sp.visible = true;
      sp.position.set(p.x - ox, 0.5, p.z - oz);
      sp.scale.setScalar(Math.max(3, this.zoom * 0.04));
    });
  }

  flashShield() { this.bubbleT = 1; }

  project(x, z, ox, oz, out) {
    V3.set(x - ox, 0, z - oz).project(this.camera);
    out.x = (V3.x + 1) / 2 * innerWidth;
    out.y = (1 - V3.y) / 2 * innerHeight;
    out.behind = V3.z > 1;
    return out;
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}
