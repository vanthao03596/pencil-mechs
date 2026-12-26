import { Mesh, Vector3, type BufferGeometry } from 'three';
import type { Battle } from '../game/battle';
import { MECHS } from '../mech/defs';
import { Mech } from '../mech/mech';
import { hash2, noise2 } from '../core/math';
import { makeCanvas } from './sketch';

export type RGB = [number, number, number];
const flat = { height: () => 0, normal: (_x: number, _z: number, o: Vector3) => o.set(0, 1, 0), waterDepth: () => 0 };
const stub = { headless: false, tick: 1, time: 0, world: { terrain: flat, surface: () => 0, ground: () => 0, onRoof: () => false, buildings: { rubbleAt: () => 0, surface: () => 0 }, surfaceAt: () => 'asphalt' } } as unknown as Battle;

/** A machine drawn on paper: made from the real 3D model with a tiny software rasterizer, so that every part can be coloured on its own. */
export class Portrait {
  part: Uint8Array; shade: Float32Array; ink: Float32Array; rgb: Uint8Array; img: ImageData; canvas: HTMLCanvasElement; private g: CanvasRenderingContext2D;
  constructor(id: string, public w: number, public h: number, yaw = 0, pitch = 0.06, look = id, twist = 0, mirror = false) {
    const S = 2, MX = mirror ? -1 : 1, W = w * S, H = h * S, z = new Float32Array(W * H).fill(1e9), pid = new Uint8Array(W * H), nx = new Float32Array(W * H), ny = new Float32Array(W * H), sh = new Float32Array(W * H), col = new Uint8Array(W * H * 3);
    const m = new Mech(stub, id, 0, 0, yaw, 1, look), d = MECHS[id]; m.torsoYaw = yaw + twist; m.twist = twist; m.ctl.aimYaw = yaw + twist; (m as unknown as { compute(p: unknown): void }).compute(m.cur); (m as unknown as { savePose(): void }).savePose(); m.render(1, 0); m.root.updateMatrixWorld(true);
    const cp = Math.cos(pitch), sp = Math.sin(pitch), tris: { g: BufferGeometry; m: Mesh; p: number }[] = []; m.model!.parts.forEach((l, p) => l.forEach((q) => tris.push({ g: q.geometry, m: q, p: p + 1 })));
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const v = new Vector3(), n = new Vector3(), pts: Float32Array[] = [];
    for (const t of tris) { const a = t.g.getAttribute('position'), o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(t.m.matrixWorld); const X = v.x * MX, Y = v.y * cp - v.z * sp * -1 * -1, Z = -(v.z * cp + v.y * sp); o[i * 3] = X; o[i * 3 + 1] = Y; o[i * 3 + 2] = Z; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } pts.push(o); }
    const k = Math.min((W - 10) / (x1 - x0), (H - 10) / (y1 - y0)), ox = W / 2 - ((x0 + x1) / 2) * k, oy = H - 5 + y0 * k;
    tris.forEach((t, ti) => {
      const o = pts[ti], N = t.g.getAttribute('normal'), C = t.g.getAttribute('color'), UV = t.g.getAttribute('uv'), ix = t.g.getIndex(), cnt = ix ? ix.count : N.count;
      for (let f = 0; f < cnt; f += 3) {
        const a = ix ? ix.getX(f) : f, b = ix ? ix.getX(f + 1) : f + 1, c = ix ? ix.getX(f + 2) : f + 2; if (UV.getX(a) > 0 || UV.getX(b) > 0) continue; n.fromBufferAttribute(N, a).transformDirection(t.m.matrixWorld); const NX = n.x * MX, NY = n.y * cp - n.z * sp, NZ = n.z * cp + n.y * sp; if (NZ < -0.02) continue;
        const ax = o[a * 3] * k + ox, ay = oy - o[a * 3 + 1] * k, az = o[a * 3 + 2], bx = o[b * 3] * k + ox, by = oy - o[b * 3 + 1] * k, bz = o[b * 3 + 2], cx = o[c * 3] * k + ox, cy = oy - o[c * 3 + 1] * k, cz = o[c * 3 + 2], ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(ar) < 1e-6) continue;
        const lit = Math.max(0, NX * -0.42 + NY * 0.62 + NZ * 0.66), r = C.getX(a) * 255, g = C.getY(a) * 255, B = C.getZ(a) * 255; const X0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), X1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), Y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), Y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
        for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const px = x + 0.5, py = y + 0.5, w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / ar, w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / ar, w2 = 1 - w0 - w1; if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue; const q = az * w0 + bz * w1 + cz * w2, i = y * W + x; if (q < z[i]) { z[i] = q; pid[i] = t.p; nx[i] = NX; ny[i] = NY; sh[i] = lit; col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = B; } }
      }
    });
    // pencil lines where something changes
    this.part = new Uint8Array(w * h); this.shade = new Float32Array(w * h); this.ink = new Float32Array(w * h); this.rgb = new Uint8Array(w * h * 3); const E = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; let e = 0; for (const j of [i + 1, i + W]) { if ((pid[i] === 0) !== (pid[j] === 0)) e = 1; else if (pid[i]) { const dz = Math.abs(z[i] - z[j]); if (pid[i] !== pid[j]) e = Math.max(e, 0.95); else if (dz > 0.35) e = Math.max(e, 0.8); else { const dn = Math.abs(nx[i] - nx[j]) + Math.abs(ny[i] - ny[j]); if (dn > 0.45) e = Math.max(e, 0.42); const dc = Math.abs(col[i * 3] - col[j * 3]) + Math.abs(col[i * 3 + 1] - col[j * 3 + 1]) + Math.abs(col[i * 3 + 2] - col[j * 3 + 2]); if (dc > 90) e = Math.max(e, 0.4); } } } if (e) { E[i] = Math.max(E[i], e); if (e > 0.7) { E[i + 1] = Math.max(E[i + 1], e * 0.8); E[i + W] = Math.max(E[i + W], e * 0.8); } } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * w + x, i = y * S * W + x * S; let best = 0; for (const j of [i, i + 1, i + W, i + W + 1]) { this.ink[o] += E[j] / 4; this.shade[o] += sh[j] / 4; if (pid[j]) best = pid[j]; } this.part[o] = best; for (let c = 0; c < 3; c++) { let s = 0, q = 0; for (const j of [i, i + 1, i + W, i + W + 1]) if (pid[j]) { s += col[j * 3 + c]; q++; } this.rgb[o * 3 + c] = q ? s / q : 0; } }
    [this.canvas, this.g] = makeCanvas(w, h); this.img = this.g.createImageData(w, h); void d;
  }
  /** Colours the drawing. Without `tint` the machine keeps its own colours. A tint of null means the part is gone. */
  paint(tint?: (part: number) => RGB | null, seed = 0): HTMLCanvasElement {
    const { w, h, part, shade, ink, rgb, img } = this, D = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = y * w + x, i = o * 4, p = part[o]; if (!p) { const e = Math.min(1, ink[o] * 1.3); D[i] = 43; D[i + 1] = 39; D[i + 2] = 48; D[i + 3] = e * 235; continue; }
      const c = tint ? tint(p - 1) : null, gone = tint && !c, s = shade[o], u = (x + y) * 0.42 + noise2(x * 0.07 + seed, y * 0.07, 3) * 2.2, st = Math.sin(u * 1.7) * 0.5 + 0.5, gr = hash2(x, y, 9 + seed); let r: number, g: number, b: number, a = 255;
      if (gone) { const hx = Math.abs(((x + y) % 7) - 3) < 1 ? 1 : 0; r = 150; g = 143; b = 145; a = hx ? 150 : 40; } else if (c) { const k = 0.62 + 0.5 * s; r = c[0] * k; g = c[1] * k; b = c[2] * k; } else { const k = 0.6 + 0.55 * s; r = rgb[o * 3] * k; g = rgb[o * 3 + 1] * k; b = rgb[o * 3 + 2] * k; }
      if (!gone) { const l = 0.1 * st + (gr > 0.72 ? 0.2 : 0) + 0.05; r += (246 - r) * l; g += (237 - g) * l; b += (219 - b) * l; if (s < 0.52 && Math.sin((x - y) * 1.25 + noise2(x * 0.1, y * 0.1, 5) * 2) > 0.35) { const q = 0.36 * (1 - s / 0.52) + 0.08; r *= 1 - q; g *= 1 - q; b *= 1 - q * 0.8; } }
      const e = Math.min(1, ink[o] * 1.35) * (0.82 + 0.18 * gr) * (gone ? 0.6 : 1); D[i] = r + (40 - r) * e; D[i + 1] = g + (36 - g) * e; D[i + 2] = b + (46 - b) * e; D[i + 3] = Math.max(a, e * 255);
    }
    this.g.putImageData(img, 0, 0); return this.canvas;
  }
}
const store = new Map<string, Portrait>();
export function portrait(id: string, w: number, h: number, look = id, mirror = false): Portrait { const k = `${id}|${look}|${w}|${h}|${mirror}`; let p = store.get(k); if (!p) { p = new Portrait(id, w, h, 0, 0.06, look, 0, mirror); store.set(k, p); } return p; }
/** Coloured copy that stays unchanged. */
export function sprite(id: string, w: number, h: number, yaw = 0.6, look = id, twist = 0): HTMLCanvasElement { const p = new Portrait(id, w, h, yaw, 0.06, look, twist), src = p.paint(), [c, g] = makeCanvas(w, h); g.drawImage(src, 0, 0); return c; }
/** From healthy green to broken red. */
export function healthColor(v: number): RGB { const S: [number, RGB][] = [[0, [196, 52, 40]], [0.3, [222, 88, 42]], [0.55, [236, 178, 52]], [0.8, [170, 188, 74]], [1, [92, 168, 88]]]; for (let i = 1; i < S.length; i++) if (v <= S[i][0]) { const [a, A] = S[i - 1], [b, B] = S[i], t = (v - a) / (b - a); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; } return S[S.length - 1][1]; }
