import { HALF, SIZE } from './terrain';
import { clamp } from '../core/math';

const CS = 5, W = SIZE / CS;

/** Walkability grid with A*. Cells store how open they are: 0 blocked, 1 tight, 2 near something, 3 free. */
export class Nav {
  free = new Uint8Array(W * W);
  /** 1 = connected with the main walkable area */ main = new Uint8Array(W * W);
  private raw = new Uint8Array(W * W);
  private g = new Float32Array(W * W); private from = new Int32Array(W * W); private mark = new Uint32Array(W * W); private closed = new Uint32Array(W * W); private run = 0;
  private heap: number[] = []; private key: Float32Array = new Float32Array(W * W);
  constructor(private blocked: (x: number, z: number) => boolean) {}
  ci(x: number) { return clamp(Math.floor((x + HALF) / CS), 0, W - 1); }
  cx(i: number) { return (i + 0.5) * CS - HALF; }
  rebuild(x0 = -HALF, z0 = -HALF, x1 = HALF, z1 = HALF) {
    const i0 = this.ci(x0), i1 = this.ci(x1), j0 = this.ci(z0), j1 = this.ci(z1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.raw[j * W + i] = this.blocked(this.cx(i), this.cx(j)) || i < 2 || j < 2 || i > W - 3 || j > W - 3 ? 1 : 0;
    for (let j = Math.max(0, j0 - 2); j <= Math.min(W - 1, j1 + 2); j++) for (let i = Math.max(0, i0 - 2); i <= Math.min(W - 1, i1 + 2); i++) {
      let v = 3; for (let b = -2; b <= 2 && v; b++) for (let a = -2; a <= 2; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= W || y >= W || !this.raw[y * W + x]) continue; const d = Math.max(Math.abs(a), Math.abs(b)); v = Math.min(v, d); }
      this.free[j * W + i] = v;
    }
    this.flood();
  }
  /** Marks the largest connected area, so that nothing gets placed on top of an isolated rock. */
  private flood() {
    const seen = new Uint8Array(W * W), st = new Int32Array(W * W); let best = 0; this.main.fill(0);
    for (let s = 0; s < W * W; s++) { if (!this.free[s] || seen[s]) continue; let n = 0, h = 0; st[n++] = s; seen[s] = 1; while (h < n) { const c = st[h++], x = c % W; for (const k of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]) if (k >= 0 && k < W * W && this.free[k] && !seen[k]) { seen[k] = 1; st[n++] = k; } } if (n > best) { best = n; this.main.fill(0); for (let i = 0; i < n; i++) this.main[st[i]] = 1; if (n > W * W * 0.5) break; } }
  }
  open(x: number, z: number, need = 1) { return this.free[this.ci(z) * W + this.ci(x)] >= need; }
  /** Nearest open spot. */
  nearest(x: number, z: number, need = 2, maxR = 40): [number, number] | null {
    const i0 = this.ci(x), j0 = this.ci(z); if (this.free[j0 * W + i0] >= need && this.main[j0 * W + i0]) return [x, z];
    for (let r = 1; r < maxR; r++) { let best: [number, number] | null = null, bd = 1e9; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const i = i0 + a, j = j0 + b; if (i < 0 || j < 0 || i >= W || j >= W || this.free[j * W + i] < need || !this.main[j * W + i]) continue; const d = a * a + b * b; if (d < bd) { bd = d; best = [this.cx(i), this.cx(j)]; } } if (best) return best; }
    return null;
  }
  private push(n: number) { const h = this.heap, k = this.key; let i = h.length; h.push(n); while (i > 0) { const p = (i - 1) >> 1; if (k[h[p]] <= k[n]) break; h[i] = h[p]; i = p; } h[i] = n; }
  private popMin() { const h = this.heap, k = this.key, top = h[0], last = h.pop()!; if (h.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && k[h[c + 1]] < k[h[c]]) c++; if (k[h[c]] >= k[last]) break; h[i] = h[c]; i = c; } h[i] = last; } return top; }

  /** Path as world points, or null. */
  path(ax: number, az: number, bx: number, bz: number, limit = 26000): [number, number][] | null {
    const s = this.nearest(ax, az, 1, 14), e = this.nearest(bx, bz, 1, 30); if (!s || !e) return null;
    const S = this.ci(s[1]) * W + this.ci(s[0]), E = this.ci(e[1]) * W + this.ci(e[0]); if (S === E) return [[bx, bz]];
    const run = ++this.run, ex = E % W, ey = (E / W) | 0; this.heap.length = 0; const H = (n: number) => { const dx = Math.abs((n % W) - ex), dy = Math.abs(((n / W) | 0) - ey); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    this.g[S] = 0; this.mark[S] = run; this.from[S] = -1; this.key[S] = H(S); this.push(S); let it = 0;
    while (this.heap.length && it++ < limit) {
      const n = this.popMin(); if (this.closed[n] === run) continue; this.closed[n] = run; if (n === E) return this.trace(E, bx, bz);
      const x = n % W, y = (n / W) | 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (!a && !b) continue; const i = x + a, j = y + b; if (i < 0 || j < 0 || i >= W || j >= W) continue; const m = j * W + i, f = this.free[m]; if (!f || this.closed[m] === run) continue;
        if (a && b && (!this.free[y * W + i] || !this.free[j * W + x])) continue;
        const c = this.g[n] + (a && b ? 1.414 : 1) * (f === 1 ? 2.6 : f === 2 ? 1.25 : 1);
        if (this.mark[m] !== run || c < this.g[m]) { this.mark[m] = run; this.g[m] = c; this.from[m] = n; this.key[m] = c + H(m) * 1.02; this.push(m); }
      }
    }
    return null;
  }
  clear(ax: number, az: number, bx: number, bz: number, need = 1) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 2.5); for (let i = 0; i <= n; i++) { const t = i / n; if (!this.open(ax + (bx - ax) * t, az + (bz - az) * t, need)) return false; } return true; }
  private trace(E: number, bx: number, bz: number) {
    const p: [number, number][] = []; for (let n = E; n >= 0; n = this.from[n]) p.push([this.cx(n % W), this.cx((n / W) | 0)]); p.reverse();
    if (this.open(bx, bz)) p[p.length - 1] = [bx, bz];
    const o: [number, number][] = []; let a = p[0], i = 1; // pull the string tight
    while (i < p.length) { let j = Math.min(p.length - 1, i + 24); while (j > i && !this.clear(a[0], a[1], p[j][0], p[j][1], 2)) j--; o.push(p[j]); a = p[j]; i = j + 1; }
    return o;
  }
}
