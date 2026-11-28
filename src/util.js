// Small shared helpers: maths, seeded randomness, value noise, number formatting.

export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

// xorshift32: fast, seedable, good enough for world generation
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function gauss(r) {
  return (r() + r() + r() + r() - 2) * 0.8660254;
}

export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// 3D value-noise fBm (same flavour as Borrowed Gravity's planet textures)
export function makeNoise(seed) {
  const r = rng(seed * 7919 + 13);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const val = new Float32Array(256).map(() => r());
  const fade = t => t * t * (3 - 2 * t);
  const n3 = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const g = (a, b, c) => val[p[p[p[X + a] + Y + b] + Z + c]];
    return lerp(
      lerp(lerp(g(0, 0, 0), g(1, 0, 0), u), lerp(g(0, 1, 0), g(1, 1, 0), u), v),
      lerp(lerp(g(0, 0, 1), g(1, 0, 1), u), lerp(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  return (x, y, z, oct = 4) => {
    let a = 0.5, f = 1, sum = 0;
    for (let i = 0; i < oct; i++) { sum += a * n3(x * f, y * f, z * f); f *= 2.03; a *= 0.5; }
    return sum / (1 - Math.pow(0.5, oct));
  };
}

export function fmtNum(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e4) return Math.round(n / 1e3) + 'k';
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  if (a >= 10 || a === 0) return Math.round(n).toString();
  return n.toFixed(1);
}

export function fmtDays(d) {
  if (!isFinite(d)) return 'never';
  if (d < 1) return 'under a day';
  if (d < 730) return `${Math.round(d)} days`;
  return `${(d / 365).toFixed(1)} years`;
}

export const pct = (x) => `${Math.round(x)}%`;
