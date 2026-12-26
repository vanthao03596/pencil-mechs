import { DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { Rng, clamp01, hash2, smooth, lerp, TAU } from '../core/math';

/** Value noise that repeats every `period` cells. */
function tileNoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const m = (a: number) => ((a % period) + period) % period;
  return lerp(
    lerp(hash2(m(xi), m(yi), seed), hash2(m(xi + 1), m(yi), seed), u),
    lerp(hash2(m(xi), m(yi + 1), seed), hash2(m(xi + 1), m(yi + 1), seed), u), v);
}

/** Remaps values so that every tone 0..1 is equally common: "tone > strokes" then gives exact coverage. */
function equalize(a: Float32Array) {
  const bins = 4096, h = new Uint32Array(bins);
  let mn = Infinity, mx = -Infinity;
  for (const v of a) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = (bins - 1) / (mx - mn || 1);
  for (const v of a) h[((v - mn) * k) | 0]++;
  const cdf = new Float32Array(bins);
  let s = 0;
  for (let i = 0; i < bins; i++) { cdf[i] = (s + h[i] * 0.5) / a.length; s += h[i]; }
  for (let i = 0; i < a.length; i++) a[i] = cdf[((a[i] - mn) * k) | 0];
}

const S = 512;

class StrokeCanvas {
  data = new Float32Array(S * S);
  constructor(private rng: Rng) {
    for (let i = 0; i < this.data.length; i++) this.data[i] = rng.next() * 0.05;
  }
  private dab(x: number, y: number, r: number, p: number) {
    const x0 = Math.floor(x - r - 1), x1 = Math.ceil(x + r + 1), y0 = Math.floor(y - r - 1), y1 = Math.ceil(y + r + 1);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot(i - x, j - y);
      const a = clamp01(r + 0.6 - d) * p;
      if (a <= 0) continue;
      const k = (((j % S) + S) % S) * S + (((i % S) + S) % S);
      if (a > this.data[k]) this.data[k] = a + (this.data[k] * 0.25);
    }
  }
  /** A pencil stroke with pressure that swells and fades. */
  stroke(x: number, y: number, ang: number, len: number, width: number, pressure: number, bend: number) {
    const n = Math.max(2, Math.ceil(len / 1.2));
    let a = ang - bend * 0.5;
    const seed = this.rng.int(0, 9999);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const env = Math.min(1, t * 7) * Math.min(1, (1 - t) * 4);
      const p = pressure * env * (0.72 + 0.28 * hash2(i >> 2, seed));
      this.dab(x, y, width * (0.6 + 0.4 * env), p);
      x += Math.cos(a) * 1.2; y += Math.sin(a) * 1.2; a += bend / n;
    }
  }
}

/**
 * Four tileable stroke patterns (one per layer):
 * 0 long parallel hatching, 1 scribbled loops (foliage, smoke), 2 short tufts (grass), 3 loose dashes (sand, snow, asphalt).
 * R and G hold two independent drawings of the same kind.
 */
export function makeHatchTexture(): DataArrayTexture {
  const layers = 4;
  const out = new Uint8Array(S * S * 4 * layers);
  for (let l = 0; l < layers; l++) {
    for (let ch = 0; ch < 2; ch++) {
      const rng = new Rng(100 + l * 10 + ch), c = new StrokeCanvas(rng);
      if (l === 0) {
        for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 230; i++) {
          c.stroke(rng.range(0, S), (i / 230) * S * (1 + pass) + rng.range(-3, 3), rng.range(-0.05, 0.05) + (pass - 1) * 0.02,
            rng.range(110, 330), rng.range(0.9, 1.9), rng.range(0.35, 1), rng.range(-0.08, 0.08));
        }
      } else if (l === 1) {
        for (let i = 0; i < 260; i++) {
          const r = rng.range(8, 22), x = rng.range(0, S), y = rng.range(0, S), p = rng.range(0.4, 1), turns = rng.range(1.5, 3.2);
          const seg = Math.ceil(turns * 14);
          let a = rng.range(0, TAU), px = x, py = y; const drift = rng.range(0, TAU);
          for (let k = 0; k < seg; k++) {
            const step = (TAU / 14) * r;
            c.stroke(px, py, a, step * 1.1, 1.2, p * (0.7 + 0.3 * Math.sin((k / seg) * Math.PI)), TAU / 14);
            px += Math.cos(a) * step + Math.cos(drift) * 1.4; py += Math.sin(a) * step + Math.sin(drift) * 1.4; a += TAU / 14 + rng.range(-0.1, 0.1);
          }
        }
      } else if (l === 2) {
        for (let i = 0; i < 2100; i++) c.stroke(rng.range(0, S), rng.range(0, S), Math.PI / 2 + rng.range(-0.42, 0.42), rng.range(16, 44), rng.range(0.7, 1.7), rng.range(0.35, 1), rng.range(-0.4, 0.4));
      } else {
        for (let i = 0; i < 1500; i++) c.stroke(rng.range(0, S), rng.range(0, S), rng.range(-0.2, 0.2), rng.range(8, 60), rng.range(0.7, 1.5), rng.range(0.25, 1), rng.range(-0.25, 0.25));
      }
      equalize(c.data);
      for (let i = 0; i < S * S; i++) out[(l * S * S + i) * 4 + ch] = Math.round(c.data[i] * 255);
    }
    for (let i = 0; i < S * S; i++) out[(l * S * S + i) * 4 + 3] = 255;
  }
  const t = new DataArrayTexture(out, S, S, layers);
  t.format = RGBAFormat; t.type = UnsignedByteType;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** R: paper tooth, G: soft blotches, B: medium wobble noise, A: second wobble noise. All tileable. */
export function makePaperTexture(): DataTexture {
  const n = S * S, tooth = new Float32Array(n), blot = new Float32Array(n), w1 = new Float32Array(n), w2 = new Float32Array(n);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    tooth[i] = hash2(x, y, 1) * 0.42 + tileNoise(x / 2, y / 2, S / 2, 2) * 0.62 + tileNoise(x / 4, y / 4, S / 4, 3) * 0.34 + tileNoise(x / 16, y / 2, S / 2, 9) * 0.1;
    blot[i] = tileNoise(x / 64, y / 64, 8, 4) * 0.5 + tileNoise(x / 32, y / 32, 16, 5) * 0.3 + tileNoise(x / 16, y / 16, 32, 6) * 0.2;
    w1[i] = tileNoise(x / 32, y / 32, 16, 7) * 0.6 + tileNoise(x / 12.8, y / 12.8, 40, 8) * 0.28 + tileNoise(x / 6.4, y / 6.4, 80, 18) * 0.12;
    w2[i] = tileNoise(x / 32, y / 32, 16, 11) * 0.6 + tileNoise(x / 12.8, y / 12.8, 40, 12) * 0.28 + tileNoise(x / 6.4, y / 6.4, 80, 19) * 0.12;
  }
  equalize(tooth); equalize(blot); equalize(w1); equalize(w2);
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { out[i * 4] = tooth[i] * 255; out[i * 4 + 1] = blot[i] * 255; out[i * 4 + 2] = w1[i] * 255; out[i * 4 + 3] = w2[i] * 255; }
  const t = new DataTexture(out, S, S, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
