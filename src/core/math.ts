import { Vector3 } from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const smoothstep = (a: number, b: number, v: number) => smooth(clamp01((v - a) / (b - a)));
/** Frame-rate independent exponential approach. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const approach = (a: number, b: number, step: number) => (a < b ? Math.min(b, a + step) : Math.max(b, a - step));

export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
export const angleDiff = (from: number, to: number) => wrapAngle(to - from);
export const lerpAngle = (a: number, b: number, t: number) => a + angleDiff(a, b) * t;
export const approachAngle = (a: number, b: number, step: number) => {
  const d = angleDiff(a, b);
  return Math.abs(d) <= step ? a + d : a + Math.sign(d) * step;
};
/** Yaw 0 looks along +Z; yaw grows towards +X. */
export const yawOf = (x: number, z: number) => Math.atan2(x, z);
export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

export class Rng {
  private s: number;
  constructor(seed = 1) { this.s = (seed * 2654435761) >>> 0 || 1; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number) { return this.next() < p; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
}

/** Shared non-deterministic generator for effects. */
export const rnd = (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const srnd = (a = 1) => (Math.random() * 2 - 1) * a;

export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 974634777);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise, 0..1 */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  return lerp(
    lerp(hash2(xi, yi, seed), hash2(xi + 1, yi, seed), u),
    lerp(hash2(xi, yi + 1, seed), hash2(xi + 1, yi + 1, seed), u), v);
}
export function fbm2(x: number, y: number, oct = 4, seed = 0): number {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 17); n += a;
    x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; a *= 0.5;
  }
  return s / n;
}

/** Ray against an axis-aligned box. Returns entry distance (0 if inside) or -1. */
export function rayBox(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, maxT: number,
): number {
  let t0 = 0, t1 = maxT;
  const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
  let a = (x0 - ox) * ix, b = (x1 - ox) * ix;
  if (a > b) { const c = a; a = b; b = c; }
  if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1;
  a = (y0 - oy) * iy; b = (y1 - oy) * iy;
  if (a > b) { const c = a; a = b; b = c; }
  if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1;
  a = (z0 - oz) * iz; b = (z1 - oz) * iz;
  if (a > b) { const c = a; a = b; b = c; }
  if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1;
  return t0;
}

/** Ray against a sphere; returns distance or -1. */
export function raySphere(o: Vector3, d: Vector3, c: Vector3, r: number, maxT: number): number {
  const lx = c.x - o.x, ly = c.y - o.y, lz = c.z - o.z;
  const tca = lx * d.x + ly * d.y + lz * d.z;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  if (d2 > r * r) return -1;
  const h = Math.sqrt(r * r - d2);
  const t = tca - h;
  if (t > maxT || tca + h < 0) return -1;
  return Math.max(0, t);
}

/** Ray against a capsule a-b with radius r; approximate (closest approach of lines). */
export function rayCapsule(o: Vector3, d: Vector3, a: Vector3, b: Vector3, r: number, maxT: number): number {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = o.x - a.x, oay = o.y - a.y, oaz = o.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * d.x + bay * d.y + baz * d.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = d.x * oax + d.y * oay + d.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba;
  let h = B * B - A * C;
  if (h >= 0 && A > 1e-8) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 && t <= maxT ? t : -1;
    const cx = y <= 0 ? oax : o.x - b.x, cy = y <= 0 ? oay : o.y - b.y, cz = y <= 0 ? oaz : o.z - b.z;
    const bb = d.x * cx + d.y * cy + d.z * cz;
    const cc = cx * cx + cy * cy + cz * cz - r * r;
    h = bb * bb - cc;
    if (h > 0) { const t2 = -bb - Math.sqrt(h); return t2 >= 0 && t2 <= maxT ? t2 : -1; }
  }
  return -1;
}

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
