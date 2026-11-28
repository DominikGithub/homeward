// Procedural textures: planet maps, soft glows, spiral galaxies. No image assets.
import * as THREE from 'three';
import { makeNoise, rng, hashStr, TAU } from './util.js';
import { spiralPoints } from './universe.js';

export const PALETTES = {
  ice: ['#2f5a88', '#86bdea', '#eaf7ff'],
  sand: ['#5e4c30', '#c2a064', '#f6e2b3'],
  rust: ['#4a1d14', '#b5502f', '#f0a26a'],
  mint: ['#1d4d3c', '#4fb48f', '#d9fff0'],
  teal: ['#123f4a', '#2f9c94', '#b6f5dc'],
  violet: ['#2c205c', '#6d4bc0', '#d8c2ff'],
  amber: ['#6c3410', '#dd8636', '#ffd9a0'],
  rose: ['#5c1e3c', '#cc5d8c', '#ffc6dc'],
  storm: ['#1a2650', '#4a6bc0', '#c6d6ff'],
  moon: ['#3e434d', '#8a909c', '#dfe2e8'],
  ash: ['#1e1c1b', '#4f4a45', '#9a9088'],
  lava: ['#120705', '#3d1610', '#7a3420'],
  stone: ['#33302d', '#7a6e63', '#cdbfb1'],
};

// look of each planet type: texture style, palette, atmosphere, surface sky + sea, and walking:
// g sets how quickly a jump rises and falls, jump how high it goes (2 m unless set), and gee
// is the gravity the HUD shows, in Earth gravities. The small worlds are floaty; Earth is 1 g,
// where a jump is only a little hop.
export const LOOK = {
  ice:      { tex: 'ice',   pal: 'ice',    atmo: '#9fdcff', sky: ['#3f74b8', '#a9cdec'], g: 7, gee: 0.25 },
  desert:   { tex: 'rock',  pal: 'sand',   atmo: '#ffd9a0', sky: ['#9a6a40', '#e0b88a'], g: 9, gee: 0.3 },
  lush:     { tex: 'lush',  pal: 'mint',   atmo: '#7dffd0', sky: ['#2a7cb0', '#9fd4ee'], sea: '#1d5f8a', g: 9, gee: 0.3 },
  volcanic: { tex: 'lava',  pal: 'lava',   atmo: '#ff6a3a', sky: ['#2a0e0b', '#8f3a1e'], sea: '#ff5a1a', glowSea: true, g: 10, gee: 0.35 },
  crystal:  { tex: 'rock',  pal: 'violet', atmo: '#cdb0ff', sky: ['#22184a', '#8f78d8'], g: 8, gee: 0.28 },
  rock:     { tex: 'rock',  pal: 'stone',  atmo: null,      sky: ['#0c0e14', '#3a4052'], g: 9, gee: 0.3 },
  moon:     { tex: 'moon',  pal: 'moon',   atmo: null,      sky: ['#020308', '#0d0f17'], g: 4, gee: 0.15 },
  rogue:    { tex: 'ice',   pal: 'storm',  atmo: '#4a6bc0', sky: ['#010207', '#070b1c'], g: 8, gee: 0.28, dark: true },
  giant:    { tex: 'giant', pal: 'amber',  atmo: '#ffd9a0' },
  earth:    { tex: 'earth', pal: 'mint',   atmo: '#7fc4ff', sky: ['#2a6fc8', '#a6d2fa'], sea: '#1b5fa8', g: 9.8, gee: 1, jump: 0.25 },
};

export function lookOf(b) {
  const L = LOOK[b.type] || LOOK.rock;
  return { ...L, pal: b.pal || L.pal };
}

const tmp = new THREE.Color();
function ramp(cols, t, out) {
  const [A, B, C] = cols;
  if (t < 0.5) out.copy(A).lerp(B, t * 2); else out.copy(B).lerp(C, (t - 0.5) * 2);
  return out;
}

// height field shared by the flight globe and the walkable surface, so they match
export function terrainFn(b) {
  const fbm = makeNoise(hashStr(b.id));
  const L = lookOf(b);
  return (x, y, z) => {
    if (L.tex === 'ice') { const n = fbm(x * 2.6 + 3, y * 2.6, z * 2.6, 5); return n; }
    if (L.tex === 'moon') {
      const n = fbm(x * 3, y * 3, z * 3, 5), cr = fbm(x * 7 + 10, y * 7, z * 7, 2);
      return 0.55 * n + 0.2 - (cr > 0.64 ? (cr - 0.64) * 2.2 : 0);
    }
    return fbm(x * 2.2, y * 2.2, z * 2.2, 5);
  };
}

export function seaLevel(b) {
  const L = lookOf(b);
  return L.sea ? (b.type === 'volcanic' ? 0.4 : 0.47) : -1;
}

const PALC = {};
function palColors(name) {
  return PALC[name] || (PALC[name] = PALETTES[name].map(c => new THREE.Color(c)));
}

export function surfaceColor(b, h, lat, out) {
  const L = b._look || (b._look = lookOf(b));
  const P = palColors(L.pal);
  if (L.tex === 'earth' || L.tex === 'lush') {
    const sea = seaLevel(b);
    if (h < sea) return out.set(L.sea).lerp(tmp.set('#0a2a4a'), (sea - h) * 3);
    const t = (h - sea) / (1 - sea);
    if (L.tex === 'earth') {
      if (Math.abs(lat) > 0.82 || t > 0.62) return out.set('#f2f6fa');
      out.set('#3f8a3a').lerp(tmp.set('#a58e5a'), Math.max(0, Math.min(1, (t - 0.16) * 2.2)));   // green lowlands, brown hills
      return out;
    }
    return ramp(P, 0.25 + t * 0.75, out);
  }
  if (L.tex === 'lava') {
    const sea = seaLevel(b);
    if (h < sea) return out.set('#ff6a2a').lerp(tmp.set('#ffd28a'), (sea - h) * 4);
    return ramp(P, Math.min(1, (h - sea) * 2.2 + 0.25), out);
  }
  if (L.tex === 'ice') {
    const ridge = 1 - Math.abs(h * 2 - 1);
    return ramp(P, Math.min(1, 0.55 + 0.45 * h - (ridge > 0.93 ? 0.4 : 0)), out);
  }
  return ramp(P, Math.max(0, Math.min(1, h * 1.25 - 0.1)), out);
}

// Earth's coast, by height above the sea d (surface units): sand on the beach, and wet
// sand under the shallows, which tints the water there paler
const SAND = new THREE.Color('#e8d394'), WET = new THREE.Color('#d6c182'), SHALLOW = new THREE.Color('#3a9cc4');
export function shoreColor(out, d) {
  if (d < 0) return out.lerp(WET, Math.max(0, 1 + d / 1.8) * 0.9);
  return out.lerp(SAND, Math.max(0, Math.min(1, 1 - (d - 0.35) / 0.55)));
}

export function planetTexture(b) {
  const W = 384, H = 192;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const L = lookOf(b);
  const col = new THREE.Color();
  if (L.tex === 'giant') {
    const fbm = makeNoise(hashStr(b.id));
    const P = palColors(L.pal);
    for (let j = 0; j < H; j++) {
      const lat = (j / (H - 1) - 0.5) * Math.PI;
      for (let i = 0; i < W; i++) {
        const lon = (i / W) * TAU;
        const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
        const n = fbm(x * 2.2, y * 2.2, z * 2.2, 4);
        let t = 0.5 + 0.5 * Math.sin(y * 16 + n * 6.0);
        t = t * 0.78 + fbm(x * 6, y * 34, z * 6, 2) * 0.22;
        ramp(P, t, col);
        const k = (j * W + i) * 4;
        img.data[k] = col.r * 255; img.data[k + 1] = col.g * 255; img.data[k + 2] = col.b * 255; img.data[k + 3] = 255;
      }
    }
  } else {
    const hf = terrainFn(b);
    const cloud = L.tex === 'earth' ? makeNoise(hashStr(b.id) + 99) : null;
    for (let j = 0; j < H; j++) {
      const lat = (j / (H - 1) - 0.5) * Math.PI;
      for (let i = 0; i < W; i++) {
        const lon = (i / W) * TAU;
        const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
        const h = hf(x, y, z);
        surfaceColor(b, h, y, col);
        if (L.tex === 'earth') {
          // seen from space: a sandy rim on every coast and paler shallows off it
          const d = (h - seaLevel(b)) * 7;
          if (d >= 0) col.lerp(SAND, Math.max(0, Math.min(1, 1 - (d - 0.1) / 0.35)) * 0.85);
          else col.lerp(SHALLOW, Math.max(0, 1 + d / 0.7) * 0.55);
        }
        if (cloud) {
          const c = cloud(x * 3, y * 6, z * 3, 4);
          if (c > 0.55) col.lerp(tmp.set('#ffffff'), Math.min(0.85, (c - 0.55) * 4));
        }
        const k = (j * W + i) * 4;
        img.data[k] = col.r * 255; img.data[k + 1] = col.g * 255; img.data[k + 2] = col.b * 255; img.data[k + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(cv);
  return glowTex;
}

// a thin soft ring (atmosphere rim seen from above)
let rimTex = null;
export function rimTexture() {
  if (rimTex) return rimTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0)');
  g.addColorStop(0.77, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.84, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  rimTex = new THREE.CanvasTexture(cv);
  return rimTex;
}

// a gas giant from above (the sprite spans 2 R): the bright limb, a faint line at the
// cloud tops (clouds R) and the half-opaque helium layer out to haze R, with a clear edge
const hazeTex = {};
export function hazeTexture(clouds, haze) {
  const key = clouds + ':' + haze;
  if (hazeTex[key]) return hazeTex[key];
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  const f = (x) => clamp01(x / 2);
  for (const [x, a] of [[0, 0], [0.97, 0], [1, 0.45], [1.1, 0.22], [clouds - 0.02, 0.17], [clouds, 0.36], [clouds + 0.02, 0.14],
    [haze - 0.03, 0.11], [haze, 0.4], [haze + 0.02, 0.07], [2, 0]]) g.addColorStop(f(x), `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  return (hazeTex[key] = new THREE.CanvasTexture(cv));
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function galaxyTexture(g) {
  const S = 1024;
  const out = document.createElement('canvas');
  out.width = out.height = S;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.globalCompositeOperation = 'lighter';
  const c = g.colors.map(h => new THREE.Color(h));
  const bulge = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.2);
  bulge.addColorStop(0, 'rgba(255,244,226,0.85)');
  bulge.addColorStop(0.3, `rgba(${c[0].r * 255 | 0},${c[0].g * 255 | 0},${c[0].b * 255 | 0},0.3)`);
  bulge.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bulge;
  ctx.fillRect(0, 0, S, S);
  const r = rng(g.seed);
  const pts = spiralPoints(g, 30000, r);
  for (const [x, z, t, q] of pts) {
    const cc = q < 0.15 ? c[2] : t < 0.4 ? c[0] : c[1];
    const a = (0.05 + 0.12 * (1 - t)) * (q < 0.05 ? 3 : 1);
    ctx.fillStyle = `rgba(${cc.r * 255 | 0},${cc.g * 255 | 0},${cc.b * 255 | 0},${a})`;
    const sz = q < 0.03 ? 3 : 2;
    ctx.fillRect(S / 2 + x * S * 0.44, S / 2 + z * S * 0.44, sz, sz);
  }
  // a few soft star-forming knots along the arms
  for (let i = 0; i < 40; i++) {
    const [x, z] = pts[(r() * pts.length) | 0];
    const px = S / 2 + x * S * 0.44, pz = S / 2 + z * S * 0.44, rad = 6 + r() * 14;
    const k = ctx.createRadialGradient(px, pz, 0, px, pz, rad);
    const cc = c[2];
    k.addColorStop(0, `rgba(${cc.r * 255 | 0},${cc.g * 255 | 0},${cc.b * 255 | 0},0.35)`);
    k.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = k;
    ctx.fillRect(px - rad, pz - rad, rad * 2, rad * 2);
  }
  // blur, so the disk stays soft even when you fly right over it
  const octx = out.getContext('2d');
  octx.filter = 'blur(3px)';
  octx.drawImage(cv, 0, 0);
  octx.filter = 'none';
  octx.globalAlpha = 0.5;
  octx.drawImage(cv, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
