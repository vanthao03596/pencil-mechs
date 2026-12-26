import { Rng, TAU } from '../core/math';
import { text } from './font';

export type Ctx = CanvasRenderingContext2D;
export const INK = '#2b2730';
export const PAPER = '#f6eddb';
export const C = {
  ink: INK, paper: PAPER, grid: 'rgba(120,165,205,0.42)', blue: '#2f6fb5', red: '#c9402f', green: '#4f9a4a', yellow: '#f2c230', orange: '#e58a2c', grey: '#77727a', teal: '#2f8f8a', purple: '#7b57a8', pink: '#e58fa2',
};

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
}

let grainPat: HTMLCanvasElement | null = null;
/** Speckles of bare paper, used to make flat fills look like pigment on rough paper. */
function grainCanvas() {
  if (grainPat) return grainPat;
  const [c, g] = makeCanvas(256, 256), d = g.createImageData(256, 256), r = new Rng(5);
  const n = new Float32Array(256 * 256); for (let i = 0; i < n.length; i++) n[i] = r.next();
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const a = n[y * 256 + x] * 0.55 + n[(y >> 1) * 256 + (x >> 1)] * 0.45, i = (y * 256 + x) * 4;
    d.data[i] = 246; d.data[i + 1] = 237; d.data[i + 2] = 219; d.data[i + 3] = a > 0.62 ? Math.min(255, (a - 0.62) * 700) : 0;
  }
  g.putImageData(d, 0, 0); grainPat = c; return c;
}

/** Hand-drawn shapes on a 2D canvas. All randomness comes from the seed so that a drawing stays still. */
export class Sketch {
  r: Rng;
  constructor(public g: Ctx, seed = 1) { this.r = new Rng(seed); g.lineCap = 'round'; g.lineJoin = 'round'; }

  private wob(a: number) { return (this.r.next() - 0.5) * 2 * a; }
  linePath(p: Path2D, x1: number, y1: number, x2: number, y2: number, amp = 1.2, move = true) {
    const l = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.round(l / 60)), nx = -(y2 - y1) / (l || 1), ny = (x2 - x1) / (l || 1);
    if (move) p.moveTo(x1 + this.wob(amp * 0.6), y1 + this.wob(amp * 0.6));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, e = (i + 1) / n, w = this.wob(amp), w2 = i === n - 1 ? this.wob(amp * 0.5) : this.wob(amp * 0.7);
      p.quadraticCurveTo(x1 + (x2 - x1) * t + nx * w, y1 + (y2 - y1) * t + ny * w, x1 + (x2 - x1) * e + nx * w2, y1 + (y2 - y1) * e + ny * w2);
    }
    return p;
  }
  stroke(p: Path2D, color = INK, w = 1.6, alpha = 0.92) { const g = this.g; g.save(); g.globalAlpha *= alpha; g.strokeStyle = color; g.lineWidth = w; g.stroke(p); g.restore(); return this; }
  line(x1: number, y1: number, x2: number, y2: number, color = INK, w = 1.6, amp = 1.1) {
    this.stroke(this.linePath(new Path2D(), x1, y1, x2, y2, amp), color, w); return this;
  }
  /** Outline drawn twice with a slightly different hand. */
  outline(pts: number[][], closed = true, color = INK, w = 1.8, amp = 1.2) {
    for (let k = 0; k < 2; k++) {
      const p = new Path2D(), n = pts.length;
      for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; const ox = 1.5; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; this.linePath(p, a[0] - ((b[0] - a[0]) / l) * ox, a[1] - ((b[1] - a[1]) / l) * ox, b[0] + ((b[0] - a[0]) / l) * ox, b[1] + ((b[1] - a[1]) / l) * ox, amp); }
      this.stroke(p, color, k ? w * 0.6 : w, k ? 0.55 : 0.92);
    }
    return this;
  }
  polyPath(pts: number[][], smoothClosed = false) {
    const p = new Path2D();
    if (!smoothClosed) { pts.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); return p; }
    const n = pts.length; p.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2);
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    return p;
  }
  ellipsePts(cx: number, cy: number, rx: number, ry: number, n = 22, amp = 0.02) {
    const o: number[][] = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, k = 1 + this.wob(amp); o.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); } return o;
  }
  /** Colour a shape in: flat pigment, visible strokes, paper speckles. */
  fill(p: Path2D, color: string, box: [number, number, number, number], o: { angle?: number; gap?: number; dark?: number; alpha?: number; grain?: number } = {}) {
    const g = this.g, [x, y, w, h] = box, ang = o.angle ?? -0.75, gap = o.gap ?? 4;
    g.save(); g.clip(p); g.globalAlpha *= o.alpha ?? 1;
    g.fillStyle = color; g.globalAlpha *= 0.9; g.fillRect(x - 4, y - 4, w + 8, h + 8);
    const cx = x + w / 2, cy = y + h / 2, R = Math.hypot(w, h) / 2 + 4;
    g.translate(cx, cy); g.rotate(ang);
    g.lineWidth = gap * 0.42;
    for (const [col, al, off] of [['#ffffff', 0.2, 0], ['#1f1a2c', o.dark ?? 0.13, gap * 0.5]] as const) {
      g.strokeStyle = col; g.globalAlpha = al * (o.alpha ?? 1); g.beginPath();
      for (let v = -R; v < R; v += gap * (0.8 + this.r.next() * 0.5)) { const a = -R + this.r.next() * R * 0.3; g.moveTo(a, v + off + this.wob(1)); g.quadraticCurveTo(0, v + off + this.wob(2), R - this.r.next() * R * 0.3, v + off + this.wob(1)); }
      g.stroke();
    }
    g.restore();
    if ((o.grain ?? 1) > 0) { g.save(); g.clip(p); g.globalAlpha *= 0.5 * (o.grain ?? 1); const pt = g.createPattern(grainCanvas(), 'repeat')!; g.fillStyle = pt; g.fillRect(x - 4, y - 4, w + 8, h + 8); g.restore(); }
    return this;
  }
  /** Shading with parallel strokes only. */
  hatch(p: Path2D, box: [number, number, number, number], color = INK, gap = 5, ang = -0.8, w = 1, alpha = 0.5) {
    const g = this.g, [x, y, bw, h] = box, R = Math.hypot(bw, h) / 2 + 4;
    g.save(); g.clip(p); g.translate(x + bw / 2, y + h / 2); g.rotate(ang); g.strokeStyle = color; g.lineWidth = w; g.globalAlpha *= alpha; g.beginPath();
    for (let v = -R; v < R; v += gap * (0.75 + this.r.next() * 0.5)) { g.moveTo(-R + this.r.next() * 6, v + this.wob(0.8)); g.quadraticCurveTo(this.wob(8), v + this.wob(1.6), R - this.r.next() * 6, v + this.wob(0.8)); }
    g.stroke(); g.restore(); return this;
  }
  shape(pts: number[][], color: string | null, o: { smooth?: boolean; line?: string | null; w?: number; angle?: number; gap?: number; dark?: number; amp?: number; grain?: number; alpha?: number } = {}) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const p = this.polyPath(pts, o.smooth), box: [number, number, number, number] = [x0, y0, x1 - x0, y1 - y0];
    if (color) this.fill(p, color, box, { angle: o.angle, gap: o.gap, dark: o.dark, grain: o.grain, alpha: o.alpha });
    if (o.line !== null) {
      if (o.smooth) { this.stroke(p, o.line ?? INK, o.w ?? 1.8); const g = this.g; g.save(); g.translate(0.8, 0.6); this.stroke(p, o.line ?? INK, (o.w ?? 1.8) * 0.5, 0.45); g.restore(); }
      else this.outline(pts, true, o.line ?? INK, o.w ?? 1.8, o.amp ?? 0.9);
    }
    return this;
  }
  rect(x: number, y: number, w: number, h: number, color: string | null, o: Parameters<Sketch['shape']>[2] = {}) { return this.shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, o); }
  circle(cx: number, cy: number, r: number, color: string | null, o: Parameters<Sketch['shape']>[2] = {}, ry = r) { return this.shape(this.ellipsePts(cx, cy, r, ry), color, { smooth: true, ...o }); }

  /** Outline of a torn or cut sheet. */
  sheetPath(x: number, y: number, w: number, h: number, torn = 2.2) {
    const pts: number[][] = [], step = 13;
    const side = (x1: number, y1: number, x2: number, y2: number, nx: number, ny: number) => { const l = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(l / step)); for (let i = 0; i < n; i++) { const t = i / n, k = this.wob(torn); pts.push([x1 + (x2 - x1) * t + nx * k, y1 + (y2 - y1) * t + ny * k]); } };
    side(x, y, x + w, y, 0, 1); side(x + w, y, x + w, y + h, 1, 0); side(x + w, y + h, x, y + h, 0, 1); side(x, y + h, x, y, 1, 0);
    return this.polyPath(pts);
  }
  /** A piece of squared paper lying on the picture. */
  sheet(x: number, y: number, w: number, h: number, o: { color?: string; grid?: number; torn?: number; tape?: boolean; shadow?: boolean; alpha?: number } = {}) {
    const g = this.g, p = this.sheetPath(x, y, w, h, o.torn ?? 2.2);
    if (o.shadow !== false) { g.save(); g.translate(5, 6); this.hatch(p, [x, y, w, h], '#2b2436', 3.2, -0.8, 1.5, 0.42); g.restore(); }
    g.save(); g.globalAlpha *= o.alpha ?? 1; g.fillStyle = o.color ?? PAPER; g.fill(p); g.clip(p);
    const gs = o.grid ?? 14;
    if (gs) { g.strokeStyle = C.grid; g.lineWidth = 0.9; g.beginPath(); for (let i = x + gs * 0.6; i < x + w; i += gs) { g.moveTo(i + this.wob(0.5), y - 3); g.lineTo(i + this.wob(0.5), y + h + 3); } for (let j = y + gs * 0.6; j < y + h; j += gs) { g.moveTo(x - 3, j + this.wob(0.5)); g.lineTo(x + w + 3, j + this.wob(0.5)); } g.stroke(); }
    g.globalAlpha *= 0.25; g.fillStyle = g.createPattern(grainCanvas(), 'repeat')!; g.fillRect(x - 4, y - 4, w + 8, h + 8);
    g.restore();
    this.stroke(p, '#5b5257', 1.3, 0.75);
    if (o.tape) this.tape(x + w / 2, y + 1, 58, 17, this.wob(0.07));
    return this;
  }
  tape(cx: number, cy: number, w: number, h: number, ang = 0) {
    const g = this.g; g.save(); g.translate(cx, cy); g.rotate(ang); g.globalAlpha *= 0.72; g.fillStyle = '#efdc9f'; g.fillRect(-w / 2, -h / 2, w, h); g.globalAlpha *= 0.6; g.strokeStyle = '#a58f4e'; g.lineWidth = 1; g.strokeRect(-w / 2, -h / 2, w, h); g.restore();
  }
  star(cx: number, cy: number, r: number, on: boolean, tilt = 0) {
    const pts: number[][] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + tilt + (i * Math.PI) / 5, k = i % 2 ? r * 0.45 : r; pts.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k]); }
    this.shape(pts, on ? C.yellow : '#e9dfca', { w: Math.max(1.1, r * 0.09), line: on ? INK : '#8d8580', gap: Math.max(2.4, r * 0.2), amp: r * 0.03, dark: on ? 0.16 : 0.05 }); return this;
  }
  text(s: string, x: number, y: number, size: number, st: Parameters<typeof text>[5] = {}) { text(this.g, s, x, y, size, st); return this; }

  /** Player's emblem. */
  pencil(cx: number, cy: number, len: number, ang = -0.7) {
    const g = this.g, w = len * 0.17; g.save(); g.translate(cx, cy); g.rotate(ang); const L = len / 2;
    this.shape([[-L, -w / 2], [L - w * 1.3, -w / 2], [L - w * 1.3, w / 2], [-L, w / 2]], '#f3c434', { angle: 0, gap: Math.max(2, w * 0.25), w: Math.max(1, len * 0.03), amp: 0.4 });
    this.shape([[L - w * 1.3, -w / 2], [L, 0], [L - w * 1.3, w / 2]], '#f1d9b0', { w: Math.max(1, len * 0.03), amp: 0.4 });
    this.shape([[L - w * 0.42, -w * 0.17], [L, 0], [L - w * 0.42, w * 0.17]], C.blue, { w: 1, amp: 0.2 });
    this.shape([[-L, -w / 2], [-L + w * 0.55, -w / 2], [-L + w * 0.55, w / 2], [-L, w / 2]], '#b8b4b0', { w: 1, amp: 0.3 });
    this.shape([[-L - w * 0.55, -w * 0.44], [-L, -w / 2], [-L, w / 2], [-L - w * 0.55, w * 0.44]], '#e78d9d', { w: Math.max(1, len * 0.03), amp: 0.4 }); g.restore(); return this;
  }
  /** Enemy emblem. */
  blot(cx: number, cy: number, r: number, color = '#2c2440') {
    const pts: number[][] = [], n = 26; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, k = 0.62 + (i % 4 === 0 ? 0.38 : i % 2 ? 0 : 0.12) * (0.6 + this.r.next() * 0.6); pts.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]); }
    const p = this.polyPath(pts, true), g = this.g; g.save(); g.fillStyle = color; g.fill(p); g.beginPath(); for (const [a, d, s] of [[0.5, 1.15, 0.12], [2.2, 1.2, 0.09], [3.9, 1.1, 0.13], [5.2, 1.25, 0.07]]) { g.moveTo(cx + Math.cos(a) * r * d + r * s, cy + Math.sin(a) * r * d); g.arc(cx + Math.cos(a) * r * d, cy + Math.sin(a) * r * d, r * s, 0, TAU); } g.fill();
    g.globalAlpha *= 0.5; g.strokeStyle = '#8d82b8'; g.lineWidth = Math.max(1, r * 0.07); g.beginPath(); g.arc(cx - r * 0.12, cy - r * 0.12, r * 0.34, Math.PI * 1.05, Math.PI * 1.55); g.stroke(); g.restore(); return this;
  }
}
