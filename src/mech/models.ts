import { Group, Mesh, Object3D, type BufferGeometry, type RawShaderMaterial } from 'three';
import { GeoBuilder, type P2 } from '../gfx/geo';
import { castShadow, stdMaterial } from '../gfx/renderer';
import { decal } from '../gfx/atlas';
import { TAU } from '../core/math';
import { Part, type MechDef } from './defs';

export interface LegModel { thigh: Mesh; shin: Mesh; foot: Mesh; part: number; }
export interface MechModel {
  root: Group; torso: Group; pelvis: Mesh; legs: LegModel[]; arms: [Group | null, Group | null];
  /** every mesh that belongs to a body part */
  parts: Mesh[][]; spin: { node: Object3D; part: number }[]; lid: Object3D | null; mats: RawShaderMaterial[];
  /** extra moving pieces (shredder teeth, scissor blades) */ extra: Record<string, Object3D>;
}

const STEEL = 0xc5cace, DARK = 0x43444f, JOINT = 0x62656f, BRASS = 0xdcae3c, BLACK = 0x2e2c34, GLASS = 0x8fd0e8, GLOW = 0xffe27a, RED = 0xd0432f;

/* ------------------------------------------------------------------ shared war-machine pieces (front is +Z) */
function gatlingBody(b: GeoBuilder, x: number, y: number, z: number, s: number, col: number) {
  b.push(x, y, z, 0, 0, 0, s);
  b.color(col).cbox(0.95, 0.95, 1.5, 0, 0, -0.2, 0.1).color(DARK).cylZ(0.5, 0.5, 0.35, 12, 0, 0, 0.7).color(BRASS).cylX(0.42, 0.42, 1.12, 12, 0, 0.1, -0.35);
  b.color(DARK).box(0.3, 0.5, 0.5, 0, -0.6, -0.3).color(JOINT).box(1.05, 0.16, 0.5, 0, 0.42, 0.2); b.pop();
}
function gatlingBarrels(s: number, len = 2.2) {
  const b = new GeoBuilder(); b.color(0x6b6e78); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.cylZ(0.095 * s, 0.095 * s, len * s, 7, Math.cos(a) * 0.27 * s, Math.sin(a) * 0.27 * s, (len / 2) * s); }
  b.color(DARK).cylZ(0.42 * s, 0.42 * s, 0.16 * s, 12, 0, 0, len * 0.42 * s).cylZ(0.42 * s, 0.42 * s, 0.14 * s, 12, 0, 0, len * 0.93 * s).color(BRASS).cylZ(0.1 * s, 0.1 * s, len * 0.9 * s, 6, 0, 0, len * 0.45 * s); return b;
}
function cannon(b: GeoBuilder, x: number, y: number, z: number, s: number, len: number, col: number) {
  b.push(x, y, z, 0, 0, 0, s); b.color(col).cbox(1.15, 1.2, 2, 0, 0, -0.3, 0.13).color(DARK).cylZ(0.5, 0.42, 0.7, 12, 0, 0, 0.95).color(0x7c808a).cylZ(0.3, 0.27, len, 12, 0, 0, 1 + len / 2).color(DARK).cylZ(0.36, 0.36, 0.3, 12, 0, 0, 1.1 + len * 0.35);
  b.color(DARK).pipeZ(0.42, 0.25, 0.7, 12, 0, 0, 1 + len).color(JOINT).box(1.25, 0.2, 0.9, 0, 0.55, -0.5).box(0.18, 0.7, 1.2, 0.62, 0, -0.4).box(0.18, 0.7, 1.2, -0.62, 0, -0.4); b.bolt(0.35, 0.67, 0.3, 0.07).bolt(-0.35, 0.67, 0.3, 0.07); b.pop();
}
function laser(b: GeoBuilder, x: number, y: number, z: number, s: number, col = RED) {
  b.push(x, y, z, 0, 0, 0, s); b.color(DARK).cylZ(0.3, 0.3, 0.9, 10, 0, 0, 0).color(STEEL).cylZ(0.2, 0.16, 0.9, 10, 0, 0, 0.8).color(DARK).cylZ(0.24, 0.24, 0.14, 10, 0, 0, 0.75).cylZ(0.24, 0.24, 0.14, 10, 0, 0, 1.05); b.color(col, 0.9).cylZ(0.13, 0.13, 0.08, 10, 0, 0, 1.27); b.pop();
}
function rack(b: GeoBuilder, x: number, y: number, z: number, cols: number, rows: number, s: number, col: number, depth = 1.5, tilt = 0) {
  const p = 0.44 * s, w = cols * p + 0.22 * s, h = rows * p + 0.22 * s; b.push(x, y, z, -tilt); b.color(col).cbox(w, h, depth * s, 0, 0, 0, 0.07 * s).color(DARK).box(w * 0.94, h * 0.92, 0.06, 0, 0, (depth / 2) * s + 0.01);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const cx = (i - (cols - 1) / 2) * p, cy = (j - (rows - 1) / 2) * p; b.color(0xe9e2d0).pipeZ(0.19 * s, 0.15 * s, 0.2 * s, 9, cx, cy, (depth / 2) * s + 0.09 * s).color(RED).cylZ(0.13 * s, 0.02 * s, 0.2 * s, 7, cx, cy, (depth / 2) * s + 0.08 * s); } b.pop();
}
function vents(b: GeoBuilder, x: number, y: number, z: number, w: number, n: number, ry = 0, s = 1) { b.push(x, y, z, 0, ry, 0, s); b.color(DARK).box(w, n * 0.17 + 0.1, 0.06, 0, 0, 0).color(JOINT); for (let i = 0; i < n; i++) b.box(w * 0.92, 0.07, 0.12, 0, (i - (n - 1) / 2) * 0.17, 0.04, 0.5); b.pop(); }
function exhaust(b: GeoBuilder, x: number, y: number, z: number, h: number, r = 0.17) { b.color(DARK).cyl(r, r, h, 9, x, y + h / 2, z, -0.15).color(STEEL).cyl(r * 1.25, r * 1.25, 0.16, 9, x, y + h * 0.95, z - h * 0.13, -0.15); }

interface LegStyle { main: number; accent: number; heavy?: number; round?: boolean; }
/** Leg pieces: thigh and shin hang down from their joints, the foot sits below the ankle. */
function legPieces(d: MechDef, i: number, st: LegStyle): [GeoBuilder, GeoBuilder, GeoBuilder] {
  const L = d.legs[i], r = d.legR, t = new GeoBuilder(), s = new GeoBuilder(), f = new GeoBuilder(), k = st.heavy ?? 1, out = Math.sign(L.hip[0]) || 1, T = L.thigh, S = L.shin;
  // thigh
  t.color(JOINT).cylX(r * 1.05, r * 1.05, r * 1.7, 14, 0, 0, 0).color(DARK).cylX(r * 0.55, r * 0.55, r * 2.05, 10, 0, 0, 0);
  t.color(JOINT).box(r * 0.8, T * 0.92, r * 0.9, 0, -T / 2, 0);
  const tp: P2[] = [[-r * 1.05 * k, -T * 0.12], [-r * 0.85 * k, -T * 0.78], [r * 0.7 * k, -T * 0.84], [r * 1.2 * k, -T * 0.42], [r * 0.95 * k, -T * 0.06], [0, r * 0.35]];
  t.color(st.main).side(tp, r * 1.35, out * r * 0.12, 0, 0, r * 0.14); t.color(st.accent).box(r * 0.12, T * 0.34, r * 0.8, out * r * 0.86, -T * 0.42, r * 0.1, 0.1); t.color(STEEL).bolt(out * r * 0.85, -T * 0.16, 0, r * 0.13, 0, 0, Math.PI / 2);
  t.color(STEEL).cyl(r * 0.13, r * 0.13, T * 0.62, 7, -out * r * 0.45, -T * 0.5, -r * 0.85, 0.12).color(DARK).cyl(r * 0.2, r * 0.2, T * 0.3, 7, -out * r * 0.45, -T * 0.32, -r * 0.8, 0.12);
  // shin
  s.color(JOINT).cylX(r * 0.8, r * 0.8, r * 1.65, 14, 0, 0, 0).color(BRASS).cylX(r * 0.42, r * 0.42, r * 1.85, 8, 0, 0, 0).color(JOINT).box(r * 0.62, S * 0.95, r * 0.7, 0, -S / 2, 0);
  const sp: P2[] = [[-r * 0.95 * k, -S * 0.2], [-r * 0.6, -S * 0.86], [r * 0.55, -S * 0.9], [r * 0.95 * k, -S * 0.45], [r * 1.02 * k, -S * 0.1], [r * 0.3, r * 0.1]];
  s.color(st.main).side(sp, r * 1.18, 0, 0, 0, r * 0.13); s.color(st.accent).frustum(r * 0.85, r * 0.14, r * 1.0, r * 0.14, S * 0.42, 0, -S * 0.36, r * 1.0 * k, 0.02);
  s.color(STEEL).cyl(r * 0.12, r * 0.12, S * 0.5, 7, r * 0.42, -S * 0.6, -r * 0.78, -0.06).cyl(r * 0.12, r * 0.12, S * 0.5, 7, -r * 0.42, -S * 0.6, -r * 0.78, -0.06).color(DARK).cyl(r * 0.19, r * 0.19, S * 0.26, 7, r * 0.42, -S * 0.42, -r * 0.8, -0.06).cyl(r * 0.19, r * 0.19, S * 0.26, 7, -r * 0.42, -S * 0.42, -r * 0.8, -0.06);
  // foot
  const a = L.ankle, w = d.footW, l = d.footL; f.color(JOINT).cylX(r * 0.55, r * 0.55, w * 0.62, 12, 0, 0, 0).color(st.main).side([[-l * 0.3, -a * 0.55], [l * 0.26, -a * 0.6], [l * 0.1, -a * 0.02], [-l * 0.12, a * 0.1]], w * 0.52, 0, 0, 0, r * 0.1);
  f.color(DARK).box(w * 0.98, a * 0.36, l * 0.62, 0, -a * 0.82, -l * 0.08, 0, 0, 0, 0.05); for (const x of w > 1.4 ? [-0.34, 0, 0.34] : [-0.27, 0.27]) { f.color(st.main).side([[l * 0.18, -a], [l * 0.55, -a], [l * 0.55, -a * 0.78], [l * 0.18, -a * 0.4]], w * 0.28, x * w, 0, 0, 0.05).color(STEEL).box(w * 0.2, a * 0.2, l * 0.09, x * w, -a * 0.88, l * 0.57); }
  f.color(st.main).side([[-l * 0.46, -a], [-l * 0.2, -a], [-l * 0.2, -a * 0.45], [-l * 0.42, -a * 0.72]], w * 0.42, 0, 0, 0, 0.05); return [t, s, f];
}
function pelvis(d: MechDef, main: number, w: number) { const b = new GeoBuilder(), r = d.legR; b.color(JOINT).cylX(r * 0.8, r * 0.8, w * 2.02, 12, 0, 0, 0).color(main).cbox(w * 1.2, r * 1.5, r * 2.2, 0, 0.02, 0, 0.1).color(DARK).cyl(r * 1.25, r * 1.1, d.waist * 1.1, 14, 0, d.waist * 0.6, 0).color(STEEL).cyl(r * 1.32, r * 1.32, 0.12, 14, 0, d.waist * 0.95, 0); b.color(main).frustum(w * 0.5, 0.2, w * 0.75, 0.3, r * 1.4, 0, -r * 0.5, r * 1.1, 0.15); return b; }

/* ------------------------------------------------------------------ bodies */
type Torso = { head: GeoBuilder; center: GeoBuilder; left: GeoBuilder; right: GeoBuilder; armL: GeoBuilder; armR: GeoBuilder; spin?: [number, number, number, number, GeoBuilder][]; lid?: { b: GeoBuilder; at: [number, number, number] }; extra?: Record<string, { b: GeoBuilder; at: [number, number, number]; part: number; arm?: 0 | 1 }>; style: LegStyle; emblem?: boolean };
const T0 = (): Pick<Torso, 'head' | 'center' | 'left' | 'right' | 'armL' | 'armR'> => ({ head: new GeoBuilder(), center: new GeoBuilder(), left: new GeoBuilder(), right: new GeoBuilder(), armL: new GeoBuilder(), armR: new GeoBuilder() });
const sym = (t: ReturnType<typeof T0>, f: (b: GeoBuilder, s: 1 | -1) => void) => { f(t.left, 1); f(t.right, -1); };
const syma = (t: ReturnType<typeof T0>, f: (b: GeoBuilder, s: 1 | -1) => void) => { f(t.armL, 1); f(t.armR, -1); };

function sharpener(d: MechDef): Torso {
  const t = T0(), c = t.center, BL = 0x3f74c4, BD = 0x2f5899, LB = 0x79a7e0;
  // the wedge: a pencil sharpener lying on its base, hole to the front
  const sil: P2[] = [[-2.05, 0.35], [1.75, 0.35], [1.95, 0.6], [1.95, 2.5], [1.6, 2.82], [-2.0, 1.62], [-2.05, 1.4]];
  c.color(BL).side(sil, 1.75, 0, 0, 0, 0.1); 
  const sl = -Math.atan2(1.2, 3.6); // slope of the blade seat
  c.push(0, 2.24, -0.2, sl); c.color(BD).box(1.66, 0.1, 3.5, 0, 0.02, 0).color(0xcfd5da).box(1.16, 0.14, 3.3, -0.12, 0.14, 0.03, 0, 0.05).color(0xf6f8f8).box(0.26, 0.1, 3.3, 0.56, 0.12, 0.06, 0, 0.05, -0.25).color(0x7d838a); for (const z of [-1.1, 1.1]) c.box(0.62, 0.05, 0.16, -0.1, 0.22, z, 0, 0.05);
  c.color(BRASS).cyl(0.56, 0.56, 0.16, 20, -0.1, 0.28, 0).cyl(0.48, 0.38, 0.14, 20, -0.1, 0.42, 0).color(0x6b4f12).box(0.8, 0.08, 0.14, -0.1, 0.49, 0, 0, 0.6); c.pop();
  // wood shaving curling out of the slot
  for (let i = 0; i < 9; i++) { const a = i * 0.36; c.group(90 + i).color(0xeed3a2).push(0.86 + i * 0.045, 2.75 + Math.sin(a) * 0.42, 0.35 - Math.cos(a) * 0.45, a, 0, 0.2).box(0.62, 0.05, 0.3, 0, 0, 0).color(0xf2c230).box(0.09, 0.07, 0.32, 0.34, 0, 0).pop(); } c.ungroup();
  vents(c, 0, 0.9, -2.07, 1.3, 4, Math.PI); exhaust(c, 0.98, 1.2, -1.95, 1.0, 0.25); exhaust(c, -0.98, 1.2, -1.95, 1.0, 0.25);
  c.color(0xffffff).decal(decal('pencil'), 0.62, 0.62, 0, 0.72, 2.0);
  // cockpit in the pencil hole
  const h = t.head; h.color(BD).pipeZ(0.82, 0.66, 0.55, 22, 0, 1.35, 2.05).color(STEEL).torus(0.76, 0.07, 0, 1.35, 2.34, 0, 0, 0, 22, 6).color(GLASS, 0.25).sphere(0.6, 0, 1.35, 1.98, 16, 10, 1, 0.7).color(DARK).box(0.07, 1.16, 0.09, 0, 1.35, 2.38).box(1.16, 0.07, 0.09, 0, 1.5, 2.38).color(GLOW, 1).box(0.16, 0.1, 0.1, 0.62, 0.72, 2.0).box(0.16, 0.1, 0.1, -0.62, 0.72, 2.0);
  sym(t, (b, s) => { // ribbed finger grips turned into armour
    b.color(BL).side([[-1.75, 0.45], [1.45, 0.45], [1.6, 1.9], [1.3, 2.3], [-1.6, 1.4], [-1.75, 1.2]], 0.75, s * 1.22, 0, 0, 0.1); for (let i = 0; i < 7; i++) b.color(i % 2 ? LB : BD).box(0.16, 0.95 + i * 0.07, 0.2, s * 1.66, 0.98 + i * 0.04, -1.25 + i * 0.4);
    b.color(JOINT).cylX(0.42, 0.42, 0.9, 12, s * 1.95, 1.5, 0).color(BL).cbox(0.95, 0.9, 1.5, s * 2.0, 2.2, -0.15, 0.14, 0, 0, s * 0.18).color(LB).box(0.99, 0.14, 1.3, s * 2.02, 2.45, -0.15, 0, 0, s * 0.18); });
  rack(t.left, 1.5, 3.12, -0.2, 3, 2, 1, BL, 1.6, 0.08); t.left.color(JOINT).box(0.5, 0.5, 0.7, 1.5, 2.6, -0.3); t.right.color(BRASS).cylX(0.5, 0.5, 0.9, 14, -1.55, 2.75, -0.5).color(DARK).cylX(0.54, 0.54, 0.14, 14, -1.55, 2.75, -0.5); t.right.color(DARK).tube([[-1.55, 2.6, -0.1], [-2.0, 2.5, 0.3], [-2.4, 1.6, 0.6]], 0.13); t.right.color(DARK).cyl(0.04, 0.02, 2, 5, -1.2, 3.6, -1.3);
  syma(t, (b, s) => { b.color(JOINT).cylX(0.4, 0.4, 0.5, 12, s * 0.05, 0, 0).color(BL).side([[-0.6, -0.55], [0.6, -0.75], [0.75, -0.1], [0.3, 0.4], [-0.5, 0.35]], 0.62, s * 0.2, 0, 0, 0.09).color(DARK).cylZ(0.24, 0.24, 1.1, 8, s * 0.2, -0.42, 0.7); });
  gatlingBody(t.armR, -0.2, -0.45, 1.0, 0.85, BL); laser(t.armL, 0.0, -0.5, 1.5, 0.95); laser(t.armL, 0.45, -0.5, 1.5, 0.95); t.armL.color(BL).cbox(0.95, 0.6, 1.1, 0.22, -0.48, 1.0, 0.09).color(LB).box(0.6, 0.08, 0.9, 0.22, -0.16, 1.0);
  return { ...t, spin: [[-0.2, -0.45, 1.75, Part.ArmR, gatlingBarrels(0.8, 1.7)]], style: { main: BL, accent: LB, heavy: 0.95 } };
}

function stapler(d: MechDef): Torso {
  const t = T0(), c = t.center, G1 = 0x3f9150, GD = 0x2c6b3b, GL = 0x7fc08a;
  // lower jaw: the base plate
  c.color(GD).side([[-2.7, 0.3], [3.0, 0.3], [3.5, 0.5], [3.2, 0.82], [-2.7, 0.95]], 2.0, 0, 0, 0, 0.1).color(STEEL).box(1.3, 0.1, 0.8, 0, 0.86, 2.95).color(DARK).box(0.7, 0.06, 0.12, 0, 0.92, 2.95).box(0.12, 0.06, 0.4, 0.4, 0.92, 2.95).box(0.12, 0.06, 0.4, -0.4, 0.92, 2.95);
  // upper jaw: long arm hinged at the back, mouth open to the front
  c.push(0, 1.5, -2.3, -0.21); c.color(G1).side([[-0.5, 0.1], [4.6, 0.2], [5.75, 0.3], [6.0, 0.62], [5.75, 1.05], [4.6, 1.42], [0.6, 1.62], [-0.45, 1.3]], 1.7, 0, 0, 0, 0.2);
  c.color(STEEL).side([[0.2, -0.22], [5.7, -0.12], [5.7, 0.32], [0.2, 0.2]], 1.2, 0, 0, 0, 0.03).color(0xe9edf0).box(0.5, 0.42, 0.14, 0, 0.06, 5.74); 
  c.color(BLACK).cbox(1.15, 0.2, 2.5, 0, 1.42, 4.05, 0.08, 0.13).color(GL).box(1.2, 0.07, 0.24, 0, 1.6, 2.2, 0.03).box(1.2, 0.07, 0.24, 0, 1.62, 1.8, 0.03).color(0xf7f3e6).box(1.2, 0.05, 1.2, 0, 1.6, 0.9, 0.03); c.color(0xffffff).decal(decal('pencil'), 1.1, 1.1, 0, 1.66, 0.9, -Math.PI / 2, 0, 0);
  for (let i = 0; i < 7; i++) c.color(i % 2 ? 0xaab0b6 : 0xdfe4e8).box(0.95, 0.34, 0.16, 0, -0.02, 1.1 + i * 0.2); c.pop();
  c.color(JOINT).cylX(0.62, 0.62, 2.1, 16, 0, 1.55, -2.3).color(BRASS).cylX(0.3, 0.3, 2.2, 8, 0, 1.55, -2.3); // hinge
  c.color(STEEL); for (let i = 0; i < 5; i++) c.torus(0.34, 0.055, 0, 1.05 + i * 0.13, -1.3, Math.PI / 2, 0, 0, 14, 5); vents(c, 0, 0.62, -2.72, 1.4, 2, Math.PI); exhaust(c, 0.72, 1.7, -2.75, 1.5, 0.2); exhaust(c, -0.72, 1.7, -2.75, 1.5, 0.2);
  // cockpit glass between the jaws
  const h = t.head; h.color(GLASS, 0.25).side([[0.9, 1.0], [2.35, 1.02], [2.85, 1.85], [2.5, 2.4], [0.9, 2.0]], 1.4, 0, 0, 0, 0.12).color(DARK).side([[2.28, 1.0], [2.42, 1.0], [2.84, 1.78], [2.72, 1.82]], 1.45).box(0.1, 0.9, 0.12, 0.34, 1.45, 2.62, -0.5).box(0.1, 0.9, 0.12, -0.34, 1.45, 2.62, -0.5).box(1.46, 0.1, 1.5, 0, 1.03, 1.7).color(GLOW, 1).cylZ(0.13, 0.13, 0.1, 9, 0.72, 0.62, 2.86).cylZ(0.13, 0.13, 0.1, 9, -0.72, 0.62, 2.86);
  laser(c, 0, 0.35, 2.4, 0.85);
  sym(t, (b, s) => { b.color(G1).side([[-1.8, 0.6], [0.4, 0.6], [0.6, 1.5], [0.2, 2.6], [-1.5, 3.0], [-1.9, 2.4]], 1.05, s * 1.5, 0, 0, 0.14).color(GD).box(0.12, 1.2, 1.5, s * 2.05, 1.4, -0.5, 0, 0, 0, 0.05).color(GL).box(0.9, 0.09, 1.2, s * 1.5, 3.0, -0.5, 0.05); vents(b, s * 1.5, 1.1, 0.52, 0.7, 3); b.color(JOINT).cylX(0.55, 0.55, 1.0, 14, s * 2.25, 2.1, 0); b.color(G1).cbox(1.25, 1.3, 2.0, s * 2.75, 2.95, -0.05, 0.18, 0, 0, s * 0.14).color(GL).box(1.29, 0.16, 1.7, s * 2.78, 3.25, -0.05, 0, 0, s * 0.14); });
  rack(t.right, -1.72, 3.75, -0.4, 5, 2, 0.95, G1, 1.8, 0.1); t.right.color(JOINT).box(0.6, 0.6, 0.8, -1.6, 3.2, -0.5); t.left.color(DARK).cyl(0.05, 0.03, 2.4, 5, 1.2, 4.1, -1.3).color(RED, 0.8).sphere(0.1, 1.2, 5.3, -1.3, 8, 5); t.left.color(GD).cbox(0.8, 0.6, 1, 1.6, 3.3, -0.6, 0.08);
  syma(t, (b, s) => { b.color(JOINT).cylX(0.5, 0.5, 0.7, 12, s * 0.05, 0, 0).color(G1).side([[-0.75, -0.8], [0.7, -1.0], [0.95, -0.1], [0.4, 0.5], [-0.65, 0.45]], 0.85, s * 0.28, 0, 0, 0.12); });
  cannon(t.armR, -0.3, -0.75, 1.0, 0.95, 1.7, G1); gatlingBody(t.armL, 0.3, -0.75, 1.1, 1.05, G1); t.armL.color(DARK).tube([[0.3, -0.4, 0.6], [0.75, 0.2, 0.1], [0.4, 0.7, -0.5]], 0.15);
  return { ...t, spin: [[0.3, -0.75, 2.0, Part.ArmL, gatlingBarrels(1, 1.9)]], style: { main: G1, accent: GL, heavy: 1.05 } };
}

function typewriter(d: MechDef): Torso {
  const t = T0(), c = t.center, TL = 0x2f8f8a, TD = 0x226b68, LT = 0x86c9c0, CREAM = 0xf3ead6;
  const body: P2[] = [[-2.2, 0.2], [2.2, 0.2], [2.75, 0.55], [2.7, 1.1], [1.55, 2.05], [1.3, 3.1], [-1.5, 3.35], [-2.2, 2.9]];
  c.color(TL).side(body, 2.5, 0, 0, 0, 0.16).color(TD).box(2.0, 0.5, 0.2, 0, 0.5, 2.62);
  c.color(CREAM).box(1.5, 0.34, 0.08, 0, 0.52, 2.74); c.color(0xffffff).decal(decal('pencil'), 0.62, 0.62, 0, 0.55, 2.8); vents(c, 0, 1.4, -2.24, 1.8, 5, Math.PI, 1.1);
  // platen with a sheet of paper
  c.color(BLACK).cylX(0.42, 0.42, 4.7, 18, 0, 3.85, -0.75).color(TD).cbox(5.0, 0.42, 1.3, 0, 3.4, -0.85, 0.08).color(STEEL).box(4.4, 0.08, 0.12, 0, 4.12, -0.38).cylX(0.1, 0.1, 4.6, 8, 0, 4.2, -0.45);
  c.color(0xfbf6ea).box(2.7, 3.1, 0.06, 0, 5.35, -1.02, -0.16).color(0xffffff).decal(decal('page'), 2.62, 3.0, 0, 5.36, -0.975, -0.16).decal(decal('page'), 2.62, 3.0, 0, 5.343, -1.066, -0.16, Math.PI); 
  // type basket behind the visor
  for (let i = -6; i <= 6; i++) c.color(i % 2 ? STEEL : 0x9da2a8).box(0.07, 0.06, 0.95, i * 0.13, 2.98 - Math.abs(i) * 0.02, 0.95 - Math.abs(i) * 0.03, -0.35, i * -0.09);
  // cockpit
  const h = t.head; h.color(TD).side([[1.0, 2.45], [2.0, 2.3], [2.15, 2.75], [1.65, 3.4], [0.8, 3.45]], 2.0, 0, 0, 0, 0.12).color(GLASS, 0.3).side([[1.9, 2.52], [2.2, 2.74], [1.85, 3.16], [1.5, 3.2]], 1.7, 0, 0, 0, 0.04).color(DARK).box(0.09, 0.62, 0.1, 0, 2.95, 2.03, -0.7).box(0.09, 0.62, 0.1, 0.5, 2.95, 2.03, -0.7).box(0.09, 0.62, 0.1, -0.5, 2.95, 2.03, -0.7).color(GLOW, 1).cylZ(0.12, 0.12, 0.1, 9, 0.86, 2.5, 2.1).cylZ(0.12, 0.12, 0.1, 9, -0.86, 2.5, 2.1);
  // missile tubes that sit under the keys
  c.push(0, 1.68, 2.12, -0.86); c.color(DARK).box(2.3, 1.25, 0.1, 0, 0, 0); for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) c.color(0xe9e2d0).pipeZ(0.13, 0.1, 0.1, 8, (i - 2) * 0.42, (j - 1.5) * 0.3, 0.07).color(RED).cylZ(0.09, 0.01, 0.12, 6, (i - 2) * 0.42, (j - 1.5) * 0.3, 0.08); c.pop();
  const lid = new GeoBuilder(), keys = 'QWERTYUIOPASDFGHJKLZXCVBNM'; let n = 0; lid.push(0, -0.68, 0.18); lid.color(TD).box(2.4, 1.4, 0.12, 0, 0, 0, 0, 0, 0, 0.03);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const x = (i - 2.5) * 0.385 + (j % 2 ? 0.07 : -0.07), y = 0.5 - j * 0.33, big = 0.165; lid.color(JOINT).cylZ(0.05, 0.05, 0.2, 5, x, y, 0.14).color(STEEL).cylZ(big, big, 0.09, 14, x, y, 0.27).color(CREAM).cylZ(big * 0.84, big * 0.84, 0.1, 14, x, y, 0.285).color(0xffffff).decal(decal('key' + keys[n++ % 26]), 0.24, 0.24, x, y, 0.345); } lid.pop();
  sym(t, (b, s) => { // side towers with more keys, carriage knobs
    b.color(TL).side([[-2.1, 0.35], [2.1, 0.35], [2.3, 1.2], [1.4, 2.3], [1.2, 3.2], [-1.4, 3.35], [-2.1, 2.8]], 1.35, s * 1.98, 0, 0, 0.16).color(TD).box(0.1, 1.5, 2.2, s * 2.68, 1.7, -0.4, 0, 0, 0, 0.05).color(LT).box(1.1, 0.1, 2.0, s * 1.98, 3.34, -0.2, 0.05); vents(b, s * 1.98, 1.1, -2.14, 0.9, 4, Math.PI);
    b.push(s * 1.98, 1.85, 1.98, -0.86); for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.38 + (j % 2 ? 0.05 : -0.05), y = 0.42 - j * 0.33; b.color(JOINT).cylZ(0.05, 0.05, 0.2, 5, x, y, 0.1).color(STEEL).cylZ(0.165, 0.165, 0.09, 14, x, y, 0.22).color(i + j === 3 ? RED : CREAM).cylZ(0.14, 0.14, 0.1, 14, x, y, 0.235); } b.pop();
    laser(b, s * 2.2, 0.7, 2.15, 0.95); b.color(BLACK).cylX(0.62, 0.62, 0.5, 16, s * 2.75, 3.85, -0.75).color(STEEL).cylX(0.3, 0.3, 0.6, 10, s * 2.8, 3.85, -0.75);
    b.color(JOINT).cylX(0.7, 0.7, 1.1, 14, s * 2.95, 2.6, 0).color(TL).cbox(1.7, 1.6, 2.7, s * 3.8, 3.6, 0.0, 0.24, 0, 0, s * 0.12).color(LT).box(1.75, 0.18, 2.3, s * 3.84, 4.0, 0, 0, 0, s * 0.12).color(BRASS).bolt(s * 3.5, 4.45, 0.7, 0.13).bolt(s * 3.5, 4.45, -0.7, 0.13); });
  t.left.color(STEEL).tube([[2.9, 3.95, -0.6], [3.3, 4.5, 0.1], [3.25, 4.95, 0.7]], 0.09).color(BLACK).sphere(0.2, 3.25, 5.0, 0.75, 8, 6); exhaust(t.left, 1.6, 3.2, -1.9, 1.6, 0.24); exhaust(t.right, -1.6, 3.2, -1.9, 1.6, 0.24); t.right.color(BRASS).sphere(0.32, -1.7, 3.55, 0.7, 12, 6, 0.75).color(DARK).cyl(0.06, 0.06, 0.2, 6, -1.7, 3.85, 0.7);
  syma(t, (b, s) => { b.color(JOINT).cylX(0.62, 0.62, 0.9, 12, s * 0.1, 0, 0).color(TL).side([[-1.0, -1.05], [0.9, -1.3], [1.2, -0.1], [0.5, 0.6], [-0.8, 0.55]], 1.15, s * 0.45, 0, 0, 0.16).color(LT).box(0.1, 0.7, 1.0, s * 1.06, -0.35, 0.05); cannon(b, s * 0.45, -0.9, 1.25, 1.25, 1.8, TL); });
  return { ...t, lid: { b: lid, at: [0, 2.22, 1.72] }, style: { main: TL, accent: LT, heavy: 1.12 } };
}

function pushpin(d: MechDef): Torso {
  const t = T0(), c = t.center, R1 = 0xe8756c, RD = 0xb94f49, RL = 0xf4a79d;
  c.color(R1).lathe([[0.0, 0.55], [1.15, 0.55], [1.25, 0.7], [1.2, 0.95], [0.62, 1.15], [0.52, 1.8], [0.62, 2.35], [1.25, 2.6], [1.42, 2.85], [1.36, 3.12], [1.0, 3.28], [0, 3.32]], 24);
  c.color(RL).lathe([[1.0, 3.29], [0.72, 3.36], [0, 3.38]], 24).color(STEEL).lathe([[0.0, -1.7], [0.03, -1.6], [0.13, -0.6], [0.14, 0.56]], 9, 0, 0, -0.55, 0.12).color(DARK).cyl(0.35, 0.35, 0.3, 12, 0, 0.4, 0);
  c.color(0xffffff).decal(decal('blot'), 0.95, 0.95, 0, 3.4, 0, -Math.PI / 2); vents(c, 0, 1.75, -0.62, 0.7, 4, Math.PI);
  const h = t.head; h.color(RD).cbox(1.05, 0.72, 0.6, 0, 1.78, 0.72, 0.1).color(GLOW, 1).box(0.78, 0.22, 0.1, 0, 1.86, 1.02).color(DARK).box(0.06, 0.26, 0.12, 0, 1.86, 1.03).box(0.9, 0.1, 0.2, 0, 2.05, 1.0);
  sym(t, (b, s) => { b.color(RD).cbox(0.62, 1.1, 1.15, s * 0.98, 1.7, 0, 0.12).color(JOINT).cylX(0.3, 0.3, 0.6, 12, s * 1.4, 1.6, 0).color(R1).sphere(0.58, s * 1.72, 1.85, 0, 14, 8, 0.8).color(RL).torus(0.5, 0.05, s * 1.72, 1.72, 0, Math.PI / 2, 0, 0, 16, 5); }); t.right.color(DARK).cyl(0.04, 0.02, 1.4, 5, -0.8, 3.9, -0.4);
  syma(t, (b, s) => { b.color(JOINT).cylZ(0.2, 0.2, 0.9, 8, s * 0.25, -0.25, 0.35).color(R1).cbox(0.5, 0.55, 0.9, s * 0.25, -0.25, 0.5, 0.08); }); gatlingBody(t.armR, -0.25, -0.25, 1.05, 0.55, RD); laser(t.armL, 0.25, -0.25, 1.2, 0.8);
  return { ...t, spin: [[-0.25, -0.25, 1.5, Part.ArmR, gatlingBarrels(0.55, 1.6)]], style: { main: R1, accent: RL, heavy: 0.9 } };
}

function scissors(d: MechDef): Torso {
  const t = T0(), c = t.center, O1 = 0xec8a2c, OD = 0xb9641a, OL = 0xf7b56a;
  c.color(DARK).side([[-0.9, 0.3], [0.8, 0.3], [1.0, 1.2], [0.7, 2.6], [-0.7, 2.8], [-1.0, 1.8]], 1.35, 0, 0, 0, 0.12).color(O1).side([[-0.3, 0.6], [0.95, 0.6], [1.12, 1.3], [0.85, 2.1], [-0.3, 2.1]], 1.5, 0, 0, 0, 0.12);
  c.color(BRASS).cylZ(0.52, 0.52, 0.3, 20, 0, 1.35, 1.15).color(0x8a671c).box(0.76, 0.12, 0.08, 0, 1.35, 1.33, 0, 0, 0.5).color(DARK).cylZ(0.6, 0.6, 0.14, 20, 0, 1.35, 1.05); laser(c, 0, 0.62, 0.9, 0.7); vents(c, 0, 1.5, -1.02, 0.9, 5, Math.PI); c.color(0xffffff).decal(decal('blot'), 0.7, 0.7, 0, 2.2, -0.98, 0.15, Math.PI);
  const h = t.head; h.color(OD).side([[-0.1, 2.0], [1.1, 1.95], [1.45, 2.3], [1.0, 2.75], [-0.1, 2.8]], 1.05, 0, 0, 0, 0.1).color(GLOW, 1).box(0.34, 0.14, 0.1, 0.25, 2.36, 1.38, -0.5, 0, 0.25).box(0.34, 0.14, 0.1, -0.25, 2.36, 1.38, -0.5, 0, -0.25).color(DARK).box(1.0, 0.1, 0.4, 0, 2.62, 1.12, 0.6);
  sym(t, (b, s) => { // the finger loops rise over the shoulders
    b.color(O1).torus(1.02, 0.27, s * 1.42, 3.6, -0.2, 0.0, 0, s * -0.35, 28, 10, TAU, 1.35).color(OD).torus(0.78, 0.08, s * 1.42, 3.6, -0.2, 0, 0, s * -0.35, 26, 6, TAU, 1.42); b.color(O1).side([[-0.7, 0.9], [0.6, 0.9], [0.8, 1.8], [0.3, 2.6], [-0.7, 2.6]], 0.8, s * 1.05, 0, 0, 0.12).color(OL).box(0.08, 0.8, 0.8, s * 1.48, 1.7, 0).color(JOINT).cylX(0.42, 0.42, 0.7, 12, s * 1.6, 1.9, 0.2); });
  syma(t, (b, s) => { b.color(OD).sphere(0.6, s * 0.3, 0.05, 0, 14, 8).color(JOINT).cylZ(0.26, 0.3, 1.0, 9, s * 0.3, -0.2, 0.6); }); const blade = (s: number) => { const b = new GeoBuilder(); b.color(O1).cbox(0.42, 0.75, 1.0, 0, 0, 0.2, 0.1).color(0xd5dade).prism([[0.0, -0.34], [0.6, -0.46], [4.0, 0.16], [4.35, 0.42], [3.6, 0.46], [0.0, 0.4]], 0.16, 0, 0, 0.4, 0, -Math.PI / 2, 0, 0.05).color(0xf4f7f8).prism([[0.6, -0.5], [4.05, 0.14], [3.95, 0.24], [0.6, -0.3]], 0.05, 0, 0, 0.4, 0, -Math.PI / 2, 0).color(BRASS).cylX(0.17, 0.17, 0.5, 10, 0, 0.02, 0.35); void s; return b; };
  return { ...t, extra: { bladeL: { b: blade(1), at: [0.3, -0.25, 0.9], part: Part.ArmL, arm: 0 }, bladeR: { b: blade(-1), at: [-0.3, -0.25, 0.9], part: Part.ArmR, arm: 1 } }, style: { main: O1, accent: OL, heavy: 0.92 } };
}

function binder(d: MechDef): Torso {
  const t = T0(), c = t.center, P1 = 0x8059ae, PD = 0x5c3d85, PL = 0xb497d6;
  // pages between the covers, rings on top, spine with a finger hole in front
  c.color(0xfaf5e8).box(1.7, 4.5, 2.0, 0, 2.6, -0.1); for (let i = 0; i < 7; i++) c.color(i % 2 ? 0xd9d2c2 : 0xf3ecdb).box(0.05, 4.52, 2.02, -0.75 + i * 0.25, 2.6, -0.1);
  c.color(P1).cbox(1.9, 5.0, 0.28, 0, 2.6, 1.12, 0.07).color(0xfaf5e8).box(1.2, 1.35, 0.06, 0, 2.05, 1.29).color(0xffffff).decal(decal('signNOTES'), 1.1, 0.4, 0, 2.35, 1.335).decal(decal('blotRaw'), 0.62, 0.62, 0, 1.8, 1.335);
  c.color(STEEL); for (const z of [-0.65, 0.45]) c.torus(0.62, 0.075, 0, 5.05, z, 0, 0, 0, 18, 7, Math.PI); c.color(0x9da2a8).box(1.5, 0.12, 1.7, 0, 5.02, -0.1); vents(c, 0, 1.2, -1.18, 1.2, 4, Math.PI); c.color(DARK).cyl(0.6, 0.6, 0.4, 12, 0, 0.1, 0);
  const h = t.head; h.color(PD).pipeZ(0.56, 0.42, 0.4, 20, 0, 4.2, 1.35).color(STEEL).torus(0.5, 0.06, 0, 4.2, 1.56, 0, 0, 0, 20, 6).color(GLOW, 1).sphere(0.36, 0, 4.2, 1.3, 14, 8, 1, 0.7).color(DARK).box(0.86, 0.07, 0.08, 0, 4.3, 1.58);
  sym(t, (b, s) => { // covers swung open, missiles inside
    b.color(P1).cbox(0.24, 5.0, 2.6, s * 1.55, 2.6, 0.05, 0.07, 0, s * 0.3); b.color(PL).box(0.06, 4.4, 0.16, s * 1.75, 2.6, 0.9, 0, s * 0.3).color(BRASS).cylX(0.09, 0.09, 0.3, 8, s * 1.9, 4.8, 1.0).cylX(0.09, 0.09, 0.3, 8, s * 1.9, 0.5, 1.0); rack(b, s * 2.15, 3.35, 0.35, 2, 4, 1.05, PD, 1.9); b.color(JOINT).cylX(0.45, 0.45, 1.0, 12, s * 2.3, 2.3, -0.2).color(P1).cbox(0.9, 0.9, 1.4, s * 2.75, 2.2, -0.2, 0.12); });
  syma(t, (b, s) => { b.color(P1).cbox(0.75, 0.85, 1.3, s * 0.3, -0.45, 0.3, 0.1).color(PL).box(0.06, 0.4, 0.9, s * 0.7, -0.4, 0.3); }); gatlingBody(t.armR, -0.3, -0.7, 1.0, 0.75, PD); t.armL.color(DARK).cylZ(0.34, 0.3, 1.0, 10, 0.3, -0.6, 1.2).color(STEEL).cbox(0.9, 0.9, 0.4, 0.3, -0.6, 1.8, 0.08);
  return { ...t, spin: [[-0.3, -0.7, 1.6, Part.ArmR, gatlingBarrels(0.72, 1.7)]], style: { main: P1, accent: PL, heavy: 1.02 } };
}

function eraser(d: MechDef, ace = false): Torso {
  const t = T0(), c = t.center, PK = ace ? 0xd07a90 : 0xec94a8, PL = 0xf8c0cb, BU = ace ? 0x44659a : 0x5a8bc9, BD = 0x3a5f94;
  // slanted two-colour block, worn at the corner
  const pink: P2[] = [[-2.0, 2.55], [2.35, 2.75], [2.15, 4.4], [1.7, 5.1], [-1.5, 5.15], [-1.95, 4.7]], blue: P2[] = [[-2.15, 0.35], [2.05, 0.35], [2.5, 0.75], [2.38, 2.72], [-2.0, 2.52]];
  c.color(PK).side(pink, 2.3, 0, 0, 0, 0.2).color(BU).side(blue, 2.3, 0, 0, 0, 0.16).color(0xf7f1e2).box(2.36, 0.9, 0.1, 0, 1.75, 2.42, 0.06).color(0xffffff).decal(decal(ace ? 'signOLD ERASER' : 'blot'), ace ? 2.2 : 0.85, ace ? 0.55 : 0.85, 0, 1.76, 2.49, 0.06); vents(c, 0, 1.5, -2.14, 1.6, 5, Math.PI, 1.1); exhaust(c, 0.8, 4.6, -1.8, 1.5, 0.24); exhaust(c, -0.8, 4.6, -1.8, 1.5, 0.24);
  for (const [x, z] of [[0.4, 0.6], [-0.5, -0.3], [0.7, -0.9]]) c.color(0xb4596e).box(0.5, 0.05, 0.12, x, 5.16, z, 0, x * 2);
  const h = t.head; h.color(BD).side([[1.6, 3.0], [2.55, 3.05], [2.75, 3.45], [2.4, 3.95], [1.6, 3.95]], 1.75, 0, 0, 0, 0.12).color(GLOW, 1); if (ace) h.box(0.6, 0.2, 0.1, -0.4, 3.5, 2.72, -0.2).color(0xf7f1e2).box(0.72, 0.42, 0.1, 0.4, 3.5, 2.7, -0.2, 0, 0.4).box(0.72, 0.16, 0.12, 0.4, 3.5, 2.72, -0.2, 0, -0.5); else h.box(1.35, 0.2, 0.1, 0, 3.5, 2.72, -0.2); h.color(DARK).box(1.8, 0.14, 0.5, 0, 3.86, 2.45, 0.4).box(0.08, 0.3, 0.14, 0, 3.5, 2.74);
  sym(t, (b, s) => { b.color(PK).side(pink.map(([z, y]) => [z * 0.94, 2.62 + (y - 2.62) * 0.95] as P2), 1.2, s * 1.76, 0, 0, 0.18).color(BU).side(blue.map(([z, y]) => [z * 0.94, y] as P2), 1.2, s * 1.76, 0, 0, 0.14).color(BD).box(0.1, 1.2, 2.2, s * 2.38, 1.5, 0); laser(b, s * 1.9, 1.0, 2.1, 0.95); b.color(JOINT).cylX(0.7, 0.7, 1.0, 14, s * 2.75, 2.9, 0).color(PK).cbox(1.6, 1.5, 2.7, s * 3.5, 3.95, 0, 0.3, 0, 0, s * 0.16).color(PL).box(1.4, 0.12, 2.1, s * 3.62, 4.72, 0, 0, 0, s * 0.16); });
  if (ace) { t.left.color(0xffffff).decal(decal('scar'), 2.0, 0.9, 1.75, 4.35, 2.18, 0.1); t.right.color(0xc9402f).box(1.25, 0.24, 2.9, -3.55, 4.55, 0, 0, 0, -0.16); }
  syma(t, (b, s) => { b.color(BU).side([[-0.95, -1.1], [0.9, -1.3], [1.2, -0.1], [0.5, 0.6], [-0.8, 0.55]], 1.15, s * 0.45, 0, 0, 0.16); }); cannon(t.armR, -0.45, -0.9, 1.25, 1.2, 1.85, BU); gatlingBody(t.armL, 0.45, -0.9, 1.35, 1.2, BU);
  return { ...t, spin: [[0.45, -0.9, 2.3, Part.ArmL, gatlingBarrels(1.2, 1.8)]], style: { main: BU, accent: PL, heavy: 1.12 } };
}

function shredder(d: MechDef): Torso {
  const t = T0(), c = t.center, W1 = 0xc4c3c6, W2 = 0x8c8c94, W3 = 0xe6e3dd;
  // bin with a window full of paper strips
  c.color(W2).frustum(6.0, 7.6, 7.0, 8.8, 4.6, 0, 2.5, 0).color(W3).box(4.6, 2.5, 0.2, 0, 2.7, 4.22, -0.13).color(0x9fc3d6, 0.1).box(4.0, 2.0, 0.24, 0, 2.7, 4.26, -0.13); for (let i = 0; i < 17; i++) c.color([0xf7f0de, 0xf2d27a, 0xe9a9a0, 0x9fc3e0][i % 4]).box(0.17, 1.2 + (i * 7 % 5) * 0.16, 0.1, -1.8 + i * 0.225, 2.3 + (i * 3 % 4) * 0.08, 4.42, -0.13, 0, ((i * 5) % 7 - 3) * 0.05);
  // the head with the slot
  c.color(W1).cbox(7.4, 3.0, 9.6, 0, 6.3, 0, 0.45).color(W3).cbox(6.6, 0.8, 8.6, 0, 8.0, 0, 0.3).color(BLACK).box(5.4, 0.3, 1.7, 0, 8.42, 0.2).color(W2).box(6.0, 0.36, 0.4, 0, 8.45, 1.2).box(6.0, 0.36, 0.4, 0, 8.45, -0.8);
  c.color(0xffffff).decal(decal('signSHREDDER 9000'), 4.6, 0.88, 0, 5.5, 4.83).decal(decal('blot'), 2.4, 2.4, 0, 6.3, -4.83, 0, Math.PI); c.color(0xfbf6ea).box(3.2, 2.6, 0.08, 0.2, 9.8, 0.1, 0.12).color(0xffffff).decal(decal('page'), 2.3, 2.4, 0.2, 9.9, 0.16, 0.12);
  for (let i = 0; i < 20; i++) c.color([0xf7f0de, 0xf2d27a, 0xf7f0de, 0x9fc3e0][i % 4]).box(0.2, 1.5 + ((i * 7) % 5) * 0.3, 0.08, -2.85 + i * 0.3, -0.2, 0.8 - ((i * 3) % 5) * 0.4, 0, 0, ((i * 5) % 7 - 3) * 0.04); vents(c, 0, 3, -4.35, 3.6, 7, Math.PI, 1.3);
  rack(c, 2.2, 9.1, -2.9, 5, 3, 0.95, W2, 1.9, 0.35); rack(c, -2.2, 9.1, -2.9, 5, 3, 0.95, W2, 1.9, 0.35);
  const h = t.head; h.color(W2).cbox(5.4, 1.7, 1.2, 0, 8.6, 4.4, 0.2).color(RED, 1).cylZ(0.5, 0.5, 0.2, 16, 1.5, 8.7, 5.02).cylZ(0.5, 0.5, 0.2, 16, -1.5, 8.7, 5.02).color(DARK).torus(0.6, 0.1, 1.5, 8.7, 5.05, 0, 0, 0, 18, 6).torus(0.6, 0.1, -1.5, 8.7, 5.05, 0, 0, 0, 18, 6).color(0x5fbf5a, 1).box(0.7, 0.3, 0.1, 0, 8.85, 5.02).color(GLOW, 1).box(0.7, 0.3, 0.1, 0, 8.4, 5.02);
  h.color(DARK).cyl(0.6, 0.4, 0.8, 12, 0, 9.8, 3.4).color(BRASS); for (let i = 0; i < 4; i++) h.torus(0.5 - i * 0.07, 0.1, 0, 10.3 + i * 0.3, 3.4, Math.PI / 2, 0, 0, 16, 6); h.color(0x9fd4f5, 1).sphere(0.42, 0, 11.7, 3.4, 12, 8);
  sym(t, (b, s) => { b.color(W1).side([[-4.2, 1.8], [4.2, 1.8], [4.6, 3.2], [4.4, 7.2], [3.6, 7.9], [-3.8, 7.9], [-4.4, 7.0]], 2.0, s * 4.7, 0, 0, 0.3).color(W2).box(0.14, 2.6, 5.6, s * 5.72, 4.6, 0, 0, 0, 0, 0.06).color(0xffffff).decal(decal('hazard'), 3.4, 0.9, s * 5.82, 6.7, 0, 0, (s * Math.PI) / 2).color(JOINT).cylX(1.0, 1.0, 1.2, 14, s * 6.0, 6.8, 0); gatlingBody(b, s * 4.8, 2.6, 4.3, 1.1, W2); });
  syma(t, (b, s) => { b.color(W2).cbox(1.7, 1.9, 2.6, s * 0.6, -0.2, 0, 0.2); cannon(b, s * 0.6, -0.3, 1.4, 1.5, 1.9, W1); });
  const teeth = (n: number) => { const b = new GeoBuilder(); for (let i = 0; i < 13; i++) { b.color(i % 2 ? 0xdfe4e8 : 0xa5abb2); const p: P2[] = []; for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU + i * 0.3, r = k % 2 ? 0.62 : 0.4; p.push([Math.cos(a) * r, Math.sin(a) * r]); } b.prism(p, 0.34, -2.4 + i * 0.4, 0, 0, 0, Math.PI / 2, 0); } void n; return b; };
  return { ...t, spin: [[4.8, 2.6, 5.1, Part.Left, gatlingBarrels(1.1, 1.7)], [-4.8, 2.6, 5.1, Part.Right, gatlingBarrels(1.1, 1.7)]], extra: { teeth1: { b: teeth(1), at: [0, 8.35, 0.55], part: Part.Center }, teeth2: { b: teeth(2), at: [0, 8.35, -0.15], part: Part.Center } }, style: { main: W1, accent: 0xb0453a, heavy: 0.95 } };
}

const BODIES: Record<string, (d: MechDef) => Torso> = { sharpener, stapler, typewriter, pushpin, scissors, binder, eraser, ace: (d) => eraser(d, true), shredder };

const bodyCache = new Map<string, Torso>(), legCache = new Map<string, [GeoBuilder, GeoBuilder, GeoBuilder][]>(), geoCache = new Map<GeoBuilder, BufferGeometry>(), pelvisCache = new Map<string, GeoBuilder>();
const geoOf = (b: GeoBuilder) => { let g = geoCache.get(b); if (!g) { g = b.build(); geoCache.set(b, g); } return g; };
const cached = <T>(m: Map<string, T>, k: string, f: () => T) => { let v = m.get(k); if (!v) { v = f(); m.set(k, v); } return v; };
/** Geometry is built once per mech type; every machine gets its own materials. */
export function buildMechModel(d: MechDef, look = d.id): MechModel {
  const t = cached(bodyCache, look, () => BODIES[look](d)), root = new Group(), torso = new Group(), parts: Mesh[][] = d.armor.map(() => []), mats: RawShaderMaterial[] = [], extra: Record<string, Object3D> = {};
  const mesh = (b: GeoBuilder, part: number) => { const mt = stdMaterial(); mats[part] ??= mt; const m = castShadow(new Mesh(geoOf(b), mats[part])); if (part >= 0) parts[part].push(m); return m; };
  root.add(torso); torso.add(mesh(t.head, 0), mesh(t.center, 1), mesh(t.left, 2), mesh(t.right, 3));
  const arm = (b: GeoBuilder, part: number, s: number) => { const g = new Group(); g.position.set(d.armPivot[0] * s, d.armPivot[1], d.armPivot[2]); g.add(mesh(b, part)); torso.add(g); return g; }, arms: [Group, Group] = [arm(t.armL, 4, 1), arm(t.armR, 5, -1)];
  const spin = (t.spin ?? []).map(([x, y, z, part, b]) => { const n = new Group(); n.position.set(x, y, z); n.add(mesh(b, part)); (part === 4 ? arms[0] : part === 5 ? arms[1] : torso).add(n); return { node: n, part }; });
  let lid: Object3D | null = null; if (t.lid) { lid = new Group(); lid.position.set(...t.lid.at); lid.rotation.x = -0.86; const inner = new Group(); inner.add(mesh(t.lid.b, 1)); lid.add(inner); torso.add(lid); lid = inner; }
  for (const [k, e] of Object.entries(t.extra ?? {})) { const n = new Group(); n.position.set(...e.at); n.add(mesh(e.b, e.part)); (e.arm === undefined ? torso : arms[e.arm]).add(n); extra[k] = n; }
  const pm = castShadow(new Mesh(geoOf(cached(pelvisCache, look, () => pelvis(d, t.style.main, d.boss ? 3.4 : Math.abs(d.legs[0].hip[0])))), stdMaterial())); root.add(pm); parts[1].push(pm); if (d.boss) pm.scale.set(1, 1.1, 4.6);
  const lp = cached(legCache, look, () => d.legs.map((_, i) => legPieces(d, i, t.style)));
  const legs = d.legs.map((l, i) => { const [a, b, c] = lp[i], o = { thigh: mesh(a, l.part), shin: mesh(b, l.part), foot: mesh(c, l.part), part: l.part }; root.add(o.thigh, o.shin, o.foot); return o; });
  return { root, torso, pelvis: pm, legs, arms, parts, spin, lid, mats, extra };
}
