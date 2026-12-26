import { Group, Quaternion, Vector3, type BufferGeometry } from 'three';
import { GeoBuilder } from '../gfx/geo';
import { InstSet, type Handle } from '../gfx/instances';
import { stdMaterial } from '../gfx/renderer';
import { SIGNS, decal } from '../gfx/atlas';
import type { Effects } from '../gfx/effects';
import { Rng, TAU, noise2, rnd, srnd } from '../core/math';

const TINT = 0xff00ff;

/** Lumpy ball for tree crowns and rocks. */
function lump(g: GeoBuilder, r: number, x: number, y: number, z: number, seed: number, amp: number, seg = 9, rings = 6, sy = 0.9) {
  const t = new GeoBuilder(); t.group(20 + seed).color(0xff00ff).sphere(r, 0, 0, 0, seg, rings, sy);
  for (let i = 0; i < t.pos.length; i += 3) { const nx = t.nor[i], ny = t.nor[i + 1], nz = t.nor[i + 2], k = 1 + (noise2(nx * 2.1 + seed * 3 + 20, ny * 2.1 + nz * 2.7 + 20, seed) - 0.5) * amp; t.pos[i] = t.pos[i] * k + x; t.pos[i + 1] = t.pos[i + 1] * k + y; t.pos[i + 2] = t.pos[i + 2] * k + z; }
  g.append(t);
}

function flatten(g: GeoBuilder) { // facet normals for rocks
  for (let i = 0; i < g.pos.length; i += 9) {
    const a = new Vector3(g.pos[i], g.pos[i + 1], g.pos[i + 2]), b = new Vector3(g.pos[i + 3], g.pos[i + 4], g.pos[i + 5]), c = new Vector3(g.pos[i + 6], g.pos[i + 7], g.pos[i + 8]);
    const n = b.sub(a).cross(c.sub(a)).normalize(); for (let k = 0; k < 9; k += 3) { g.nor[i + k] = n.x; g.nor[i + k + 1] = n.y; g.nor[i + k + 2] = n.z; }
  }
  return g;
}

/** Models of everything small on the maps. */
const MODELS: Record<string, () => BufferGeometry> = {
  oak: () => { const g = new GeoBuilder(); g.color(0x7a5a40).cyl(0.34, 0.2, 3.4, 7, 0, 1.7, 0).cyl(0.13, 0.08, 1.8, 5, 0.6, 3.1, 0, 0, 0, -0.8); lump(g, 2.3, 0, 4.9, 0, 1, 0.55); lump(g, 1.7, 1.3, 4.1, 0.6, 2, 0.5, 8, 5); lump(g, 1.6, -1.2, 4.4, -0.7, 3, 0.5, 8, 5); lump(g, 1.4, -0.2, 6.4, 0.3, 4, 0.5, 8, 5); return g.build(); },
  poplar: () => { const g = new GeoBuilder(); g.color(0x7a5a40).cyl(0.26, 0.16, 2.4, 6, 0, 1.2, 0); lump(g, 1.3, 0, 3.6, 0, 5, 0.4, 8, 5, 1.5); lump(g, 1.1, 0.15, 6, 0.1, 6, 0.45, 8, 5, 1.7); lump(g, 0.7, 0, 8, 0, 7, 0.4, 7, 5, 1.7); return g.build(); },
  fir: () => { const g = new GeoBuilder(); g.color(0x6b4c36).cyl(0.28, 0.2, 1.6, 6, 0, 0.8, 0); g.color(TINT); for (const [r, y, h] of [[2.3, 2.3, 2.9], [1.85, 4, 2.7], [1.35, 5.6, 2.5], [0.8, 7.1, 2.2]]) { const t = new GeoBuilder(); t.group(30 + y).color(TINT); const p: [number, number][] = [[r * 0.35, -h * 0.42], [r, -h * 0.5], [0.05, h * 0.5]]; t.lathe(p, 9, 0, y, 0); for (let i = 0; i < t.pos.length; i += 3) { const a = Math.atan2(t.pos[i], t.pos[i + 2]), rr = Math.hypot(t.pos[i], t.pos[i + 2]); if (rr > r * 0.8) { const k = 1 + 0.16 * Math.sin(a * 4.5 + y); t.pos[i] *= k; t.pos[i + 2] *= k; t.pos[i + 1] -= 0.18 * Math.cos(a * 4.5 + y); } } g.append(t); } return g.build(); },
  firSnow: () => { const g = new GeoBuilder(); g.color(0x6b4c36).cyl(0.28, 0.2, 1.6, 6, 0, 0.8, 0); for (const [r, y, h] of [[2.3, 2.3, 2.9], [1.85, 4, 2.7], [1.35, 5.6, 2.5], [0.8, 7.1, 2.2]]) { g.group(30 + y).color(TINT).lathe([[r * 0.35, -h * 0.42], [r, -h * 0.5], [r * 0.62, -h * 0.13]], 9, 0, y, 0); g.group(60 + y).color(0xf4f6f8).lathe([[r * 0.7, -h * 0.16], [0.05, h * 0.52]], 9, 0, y, 0); } return g.ungroup().build(); },
  bush: () => { const g = new GeoBuilder(); lump(g, 0.9, 0, 0.6, 0, 1, 0.5, 7, 5, 0.8); lump(g, 0.65, 0.8, 0.45, 0.2, 2, 0.5, 7, 4, 0.8); return g.build(); },
  cactus: () => { const g = new GeoBuilder(); g.color(TINT).group(20).cyl(0.42, 0.36, 4.6, 8, 0, 2.3, 0).sphere(0.36, 0, 4.6, 0, 8, 4).ungroup(); g.color(TINT).group(31).cyl(0.24, 0.24, 1.1, 7, 0.75, 2.2, 0, 0, 0, 1.45).cyl(0.24, 0.2, 1.5, 7, 1.25, 2.95, 0).sphere(0.2, 1.25, 3.7, 0, 7, 4); g.group(37).cyl(0.22, 0.22, 0.9, 7, -0.65, 1.7, 0, 0, 0, -1.4).cyl(0.22, 0.18, 1.1, 7, -1.05, 2.2, 0).sphere(0.18, -1.05, 2.75, 0, 7, 4); return g.build(); },
  rock: () => { const g = new GeoBuilder(); lump(g, 1, 0, 0.35, 0, 3, 0.8, 7, 5, 0.75); return flatten(g).build(); },
  tuft: () => { const g = new GeoBuilder(); g.group(3).weight(0).color(TINT); const r = new Rng(4); for (let i = 0; i < 6; i++) { const a = r.range(0, TAU), l = r.range(0.5, 0.95), x = r.range(-0.3, 0.3), z = r.range(-0.3, 0.3); g.cyl(0.045, 0.004, l, 3, x + Math.cos(a) * 0.14, l * 0.45, z + Math.sin(a) * 0.14, Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); } return g.build(); },
  car: () => { const g = new GeoBuilder(); g.color(TINT).side([[-2.15, 0.35], [2.1, 0.35], [2.18, 0.75], [1.25, 0.95], [0.6, 1.5], [-1.05, 1.52], [-1.7, 1.02], [-2.18, 0.95]], 1.72, 0, 0, 0, 0.09); g.color(0x5d7f96).side([[1.05, 1.0], [0.52, 1.42], [-0.98, 1.43], [-1.48, 1.02]], 1.76); g.color(TINT).box(1.78, 0.5, 0.1, 0, 1.22, -0.2); g.color(0x9db7c4).side([[1.13, 1.0], [0.6, 1.44], [0.54, 1.44], [1.0, 1.0]], 1.45); g.color(0x2f2c33); for (const x of [-0.8, 0.8]) for (const z of [-1.3, 1.32]) g.cylX(0.34, 0.34, 0.24, 9, x, 0.34, z); g.color(0xf7e6a8).box(0.34, 0.16, 0.06, -0.58, 0.74, 2.16).box(0.34, 0.16, 0.06, 0.58, 0.74, 2.16); g.color(0xc23a2c).box(0.3, 0.14, 0.06, -0.62, 0.8, -2.18).box(0.3, 0.14, 0.06, 0.62, 0.8, -2.18); g.color(0xcfcac2).box(1.6, 0.14, 0.1, 0, 0.42, 2.16).box(1.6, 0.14, 0.1, 0, 0.42, -2.16); return g.build(); },
  van: () => { const g = new GeoBuilder(); g.color(TINT).side([[-2.5, 0.42], [2.4, 0.42], [2.5, 1.0], [1.95, 1.25], [1.45, 2.2], [-2.45, 2.25]], 1.95, 0, 0, 0, 0.1); g.color(0x5d7f96).side([[1.75, 1.3], [1.36, 2.02], [0.7, 2.02], [0.7, 1.3]], 1.99).side([[2.02, 1.27], [1.54, 2.1], [1.45, 2.1], [1.92, 1.27]], 1.7); g.color(0x2f2c33); for (const x of [-0.88, 0.88]) for (const z of [-1.55, 1.5]) g.cylX(0.4, 0.4, 0.26, 9, x, 0.4, z); g.color(0xf7e6a8).box(0.34, 0.2, 0.06, -0.68, 0.86, 2.47).box(0.34, 0.2, 0.06, 0.68, 0.86, 2.47); return g.build(); },
  lamp: () => { const g = new GeoBuilder(); g.color(0x4a4d55).cyl(0.16, 0.1, 6.2, 7, 0, 3.1, 0).cyl(0.26, 0.2, 0.7, 7, 0, 0.35, 0).cyl(0.07, 0.07, 1.7, 6, 0, 6.2, 0.75, Math.PI / 2 - 0.12); g.color(0x4a4d55).frustum(0.55, 0.8, 0.3, 0.5, 0.25, 0, 6.42, 1.6); g.color(0xffe08a, 1).box(0.42, 0.12, 0.62, 0, 6.26, 1.6); return g.build(); },
  signal: () => { const g = new GeoBuilder(); g.color(0x4a4d55).cyl(0.12, 0.1, 4.2, 7, 0, 2.1, 0).cbox(0.5, 1.25, 0.4, 0, 4.3, 0, 0.05); g.color(0xd0402e, 0.8).cylZ(0.15, 0.15, 0.1, 8, 0, 4.68, 0.22).color(0xf0c040, 0.8).cylZ(0.15, 0.15, 0.1, 8, 0, 4.3, 0.22).color(0x4fae5a, 0.8).cylZ(0.15, 0.15, 0.1, 8, 0, 3.92, 0.22); return g.build(); },
  fence: () => { const g = new GeoBuilder(); g.color(TINT); for (let i = -2; i <= 2; i++) g.box(0.16, 1.15, 0.06, i * 0.62, 0.57, 0); g.box(3.1, 0.12, 0.07, 0, 0.36, -0.06).box(3.1, 0.12, 0.07, 0, 0.85, -0.06); return g.build(); },
  wall: () => { const g = new GeoBuilder(); g.color(TINT).cbox(3.2, 1.1, 0.5, 0, 0.55, 0, 0.06).color(0xd9d2c4).box(3.3, 0.16, 0.62, 0, 1.15, 0); return g.build(); },
  pole: () => { const g = new GeoBuilder(); g.color(0x7d5e44).cyl(0.17, 0.12, 8, 7, 0, 4, 0).box(2.2, 0.16, 0.16, 0, 7.3, 0).box(1.6, 0.14, 0.14, 0, 6.6, 0); g.color(0xdfe5e2); for (const x of [-0.95, -0.4, 0.4, 0.95]) g.cyl(0.08, 0.06, 0.22, 6, x, 7.5, 0); return g.build(); },
  bench: () => { const g = new GeoBuilder(); g.color(0xb07a45).box(1.8, 0.1, 0.5, 0, 0.5, 0).box(1.8, 0.45, 0.08, 0, 0.85, -0.24, -0.15).color(0x4a4d55).box(0.1, 0.5, 0.5, -0.75, 0.25, 0).box(0.1, 0.5, 0.5, 0.75, 0.25, 0); return g.build(); },
  hay: () => { const g = new GeoBuilder(); g.color(0xe2bd5c).cylX(0.95, 0.95, 1.4, 14, 0, 0.93, 0).color(0xc99c3f).cylX(0.5, 0.5, 1.42, 10, 0, 0.93, 0); return g.build(); },
  roll: () => { const g = new GeoBuilder(); g.color(0xf7f0e0).cylX(1.3, 1.3, 2.8, 18, 0, 1.3, 0).color(0xb98a56).cylX(0.35, 0.35, 2.86, 10, 0, 1.3, 0).color(0x8a5c36).cylX(0.2, 0.2, 2.9, 8, 0, 1.3, 0); return g.build(); },
  crate: () => { const g = new GeoBuilder(); g.color(0xc79a5e).box(1.6, 1.6, 1.6, 0, 0.8, 0).color(0x9a703d); for (const s of [-1, 1]) { g.box(1.7, 0.18, 1.7, 0, 0.8 + s * 0.72, 0).box(0.16, 1.4, 1.72, s * 0.72, 0.8, 0); } return g.build(); },
  barrel: () => { const g = new GeoBuilder(); g.color(TINT).cyl(0.42, 0.42, 1.15, 12, 0, 0.58, 0).color(0x55565c).cyl(0.45, 0.45, 0.07, 12, 0, 0.35, 0).cyl(0.45, 0.45, 0.07, 12, 0, 0.8, 0); return g.build(); },
  mound: () => { const g = new GeoBuilder(), r = new Rng(9); const t = new GeoBuilder(); t.group(41).color(0xb8a99a).sphere(1, 0, 0, 0, 14, 8, 1); for (let i = 0; i < t.pos.length; i += 3) { const k = 1 + (noise2(t.pos[i] * 3 + 9, t.pos[i + 2] * 3 + 9, 3) - 0.5) * 0.3; t.pos[i] *= k; t.pos[i + 2] *= k; t.pos[i + 1] = Math.max(-0.1, t.pos[i + 1]) * k; } g.append(flatten(t)); for (let i = 0; i < 26; i++) { const a = r.range(0, TAU), d = Math.sqrt(r.next()) * 0.95, h = Math.sqrt(Math.max(0, 1 - d * d)); g.color(i % 3 === 0 ? 0xb9705a : i % 3 === 1 ? TINT : 0xd9d2c4).box(r.range(0.12, 0.34), r.range(0.14, 0.4), r.range(0.1, 0.26), Math.cos(a) * d, h * 0.95, Math.sin(a) * d, r.range(-0.7, 0.7), r.range(0, 3), r.range(-0.7, 0.7)); } return g.build(); },
  /* decorations fixed to buildings (unit sized, scaled per instance) */
  gable: () => { const g = new GeoBuilder(); g.color(TINT).prism([[-0.58, -0.08], [0.58, -0.08], [0, 1.02]], 1); return g.build(); },
  gableEnd: () => { const g = new GeoBuilder(); g.color(TINT).prism([[-0.5, 0], [0.5, 0], [0, 0.92]], 1); return g.build(); },
  slab: () => { const g = new GeoBuilder(); g.color(TINT).box(1, 1, 1, 0, 0.5, 0); return g.build(); },
  chimney: () => { const g = new GeoBuilder(); g.color(TINT).box(0.8, 2.2, 0.8, 0, 1.1, 0).color(0x6b5a55).box(1, 0.25, 1, 0, 2.25, 0).color(0x3a3436).box(0.5, 0.3, 0.5, 0, 2.45, 0); return g.build(); },
  stack: () => { const g = new GeoBuilder(); g.color(0xc9704e).cyl(2.1, 1.35, 22, 16, 0, 11, 0).color(0xf3ead6).cyl(1.62, 1.55, 2, 16, 0, 16.5, 0).cyl(1.44, 1.4, 1.4, 16, 0, 20.8, 0).color(0x3a3436).cyl(1.1, 1.1, 0.4, 14, 0, 22.1, 0); return g.build(); },
  balcony: () => { const g = new GeoBuilder(); g.color(0xd9d2c4).box(2.7, 0.16, 1.1, 0, 0, 0.55); g.color(TINT).box(2.7, 0.9, 0.07, 0, 0.5, 1.07).box(0.07, 0.9, 1.05, -1.32, 0.5, 0.55).box(0.07, 0.9, 1.05, 1.32, 0.5, 0.55); g.color(0x5f9a53).box(0.8, 0.3, 0.24, -0.6, 1.05, 1.0); return g.build(); },
  awning: () => { const g = new GeoBuilder(); const n = 7; for (let i = 0; i < n; i++) g.color(i % 2 ? 0xf6ecd8 : TINT).push((i - (n - 1) / 2) / n, 0, 0).prism([[-0.5 / n, 0], [0.5 / n, 0], [0.5 / n, 0.08], [-0.5 / n, 0.08]], 1.6, 0, -0.25, 0.75, 0.5).box(1 / n, 0.24, 0.05, 0, -0.72, 1.44).pop(); return g.build(); },
  ac: () => { const g = new GeoBuilder(); g.color(0xb9bdbd).cbox(1.7, 1.1, 1.3, 0, 0.6, 0, 0.06).color(0x5b5e64).cyl(0.42, 0.42, 0.12, 12, 0.2, 1.2, 0).box(0.05, 0.7, 1.0, 0.87, 0.6, 0); return g.build(); },
  tank: () => { const g = new GeoBuilder(); g.color(0x9a7247).cyl(1.25, 1.25, 2.2, 12, 0, 2.7, 0).color(0x6e5240).cyl(1.42, 0.05, 1, 12, 0, 4.3, 0).color(0x4a4d55); for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) g.cyl(0.08, 0.08, 1.6, 5, x, 0.8, z); g.color(0x4a4d55).cyl(1.29, 1.29, 0.08, 12, 0, 2.1, 0).cyl(1.29, 1.29, 0.08, 12, 0, 3.2, 0); return g.build(); },
  antenna: () => { const g = new GeoBuilder(); g.color(0x55565c).cyl(0.05, 0.03, 3.4, 5, 0, 1.7, 0).box(1.3, 0.05, 0.05, 0, 2.6, 0).box(0.9, 0.05, 0.05, 0, 3, 0); return g.build(); },
  column: () => { const g = new GeoBuilder(); g.color(TINT).cyl(0.46, 0.4, 1, 14, 0, 0.5, 0).box(1.2, 0.06, 1.2, 0, 0.03, 0).box(1.2, 0.06, 1.2, 0, 0.97, 0); return g.build(); },
  spire: () => { const g = new GeoBuilder(); g.color(TINT).cyl(0.78, 0.01, 1, 4, 0, 0.5, 0, 0, Math.PI / 4); g.color(0xe0b84a).sphere(0.05, 0, 1.02, 0, 8, 6, 0.6); return g.build(); },
  dome: () => { const g = new GeoBuilder(); g.color(TINT).lathe([[0.55, 0], [0.55, 0.08], [0.5, 0.1], [0.47, 0.3], [0.33, 0.48], [0.1, 0.6], [0.07, 0.62], [0.07, 0.75], [0.0, 0.9]], 14); return g.build(); },
  clock: () => { const g = new GeoBuilder(); g.color(0xffffff).decal(decal('clock'), 1, 1, 0, 0, 0.02); g.color(0xe9dfca).cylZ(0.5, 0.5, 0.06, 18, 0, 0, -0.03); return g.build(); },
  flag: () => { const g = new GeoBuilder(); g.color(0x8a8d92).cyl(0.07, 0.05, 6, 6, 0, 3, 0); g.color(TINT).prism([[0, 0], [1.1, 0.12], [2.3, -0.05], [2.3, 1.35], [1.1, 1.5], [0, 1.4]], 0.05, 0.05, 4.4, 0); g.color(0xe0b84a).sphere(0.14, 0, 6.05, 0, 8, 5); return g.build(); },
  steps: () => { const g = new GeoBuilder(); g.color(0xe0d8c8); for (let i = 0; i < 4; i++) g.box(1, 0.25, 0.5 * (4 - i), 0, 0.125 + i * 0.25, 0.25 * (4 - i)); return g.build(); },
  /* flat road paint */
  mark: () => { const g = new GeoBuilder(); g.group(9).weight(0).color(TINT).box(1, 0.02, 1, 0, 0, 0); return g.build(); },
  walk: () => { const g = new GeoBuilder(); g.color(TINT).box(1, 0.24, 1, 0, 0.12, 0); return g.build(); },
  lawn: () => { const g = new GeoBuilder(); g.color(TINT).weight(0.67).box(1, 0.3, 1, 0, 0.15, 0); return g.build(); },
  fountain: () => { const g = new GeoBuilder(); g.color(0xd9d2c4).lathe([[5, 0], [5, 0.9], [4.5, 0.9], [4.5, 0.4], [0, 0.4]], 22); g.color(0x8cc0d8).cyl(4.5, 4.5, 0.1, 22, 0, 0.6, 0); g.color(0xd9d2c4).lathe([[0.7, 0.4], [0.5, 2.2], [2, 2.6], [2, 2.9], [0.4, 2.9], [0.35, 4], [0.9, 4.3], [0, 4.4]], 14); return g.build(); },
};
for (const s of SIGNS) MODELS['sign' + s] = () => new GeoBuilder().color(0x4a4d55).box(3.3, 1.12, 0.1, 0, 0, -0.06).color(0xffffff).decal(decal('sign' + s), 3.2, 1.02, 0, 0, 0.01).build();
MODELS.signTOWN = () => new GeoBuilder().color(0x4a4d55).box(9.4, 1.9, 0.14, 0, 0, -0.08).color(0xffffff).decal(decal('signTOWN HALL'), 9.2, 1.75, 0, 0, 0.01).build();
MODELS.signMILL = () => new GeoBuilder().color(0x4a4d55).box(12.4, 2.5, 0.14, 0, 0, -0.08).color(0xffffff).decal(decal('signPAPER MILL'), 12.1, 2.3, 0, 0, 0.01).build();

/** Simpler trees for the distance. */
const FAR: Record<string, () => BufferGeometry> = {
  oak: () => { const g = new GeoBuilder(); g.color(0x7a5a40).cyl(0.34, 0.2, 3.4, 4, 0, 1.7, 0); lump(g, 2.3, 0, 4.9, 0, 1, 0.55, 6, 4); lump(g, 1.75, 1.3, 4.1, 0.6, 2, 0.5, 5, 3); lump(g, 1.65, -1.2, 4.4, -0.7, 3, 0.5, 5, 3); lump(g, 1.45, -0.2, 6.4, 0.3, 4, 0.5, 5, 3); return g.build(); },
  poplar: () => { const g = new GeoBuilder(); g.color(0x7a5a40).cyl(0.26, 0.16, 2.4, 3, 0, 1.2, 0); lump(g, 1.3, 0, 3.6, 0, 5, 0.4, 5, 4, 1.5); lump(g, 1.1, 0.15, 6, 0.1, 6, 0.45, 5, 4, 1.7); lump(g, 0.72, 0, 8, 0, 7, 0.4, 5, 3, 1.7); return g.build(); },
  fir: () => { const g = new GeoBuilder(); g.color(0x6b4c36).cyl(0.28, 0.2, 1.6, 3, 0, 0.8, 0); for (const [r, y, h] of [[2.3, 2.3, 2.9], [1.85, 4, 2.7], [1.35, 5.6, 2.5], [0.8, 7.1, 2.2]]) g.group(30 + y).color(TINT).lathe([[r * 1.04, -h * 0.5], [0.05, h * 0.5]], 6, 0, y, 0); return g.ungroup().build(); },
  firSnow: () => { const g = new GeoBuilder(); g.color(0x6b4c36).cyl(0.28, 0.2, 1.6, 3, 0, 0.8, 0); for (const [r, y, h] of [[2.3, 2.3, 2.9], [1.85, 4, 2.7], [1.35, 5.6, 2.5], [0.8, 7.1, 2.2]]) { g.group(30 + y).color(TINT).lathe([[r, -h * 0.5], [r * 0.62, -h * 0.13]], 6, 0, y, 0); g.group(60 + y).color(0xf4f6f8).lathe([[r * 0.7, -h * 0.16], [0.05, h * 0.52]], 6, 0, y, 0); } return g.ungroup().build(); },
};
type Opt = NonNullable<ConstructorParameters<typeof InstSet>[2]>;
interface Kind { mat?: Parameters<typeof stdMaterial>[0]; set?: Opt; r?: number; fall?: 'topple' | 'flat'; crush?: 'wood' | 'metal'; }
const K: Record<string, Kind> = {
  oak: { mat: { sway: true, layer: 1, line: 0.85 }, r: 1.5, fall: 'topple', crush: 'wood' }, poplar: { mat: { sway: true, layer: 1, line: 0.85 }, r: 1.1, fall: 'topple', crush: 'wood' },
  fir: { mat: { sway: true, layer: 2, line: 0.85 }, r: 1.3, fall: 'topple', crush: 'wood' }, firSnow: { mat: { sway: true, layer: 2, line: 0.85 }, r: 1.3, fall: 'topple', crush: 'wood' },
  bush: { mat: { layer: 1, line: 0.67 }, set: { range: 420, shadow: false }, r: 0.8, fall: 'flat' }, cactus: { mat: { layer: 2 }, r: 0.8, fall: 'topple', crush: 'wood' }, rock: { mat: { layer: 0 } },
  tuft: { mat: { layer: 2, solid: 0.8 }, set: { range: 130, shadow: false, chunk: 80 } },
  car: { set: { range: 430 }, r: 1.9, fall: 'flat', crush: 'metal' }, van: { set: { range: 430 }, r: 2.1, fall: 'flat', crush: 'metal' },
  lamp: { mat: { nightGlow: true }, set: { range: 420 }, r: 0.6, fall: 'topple', crush: 'metal' }, signal: { set: { range: 420 }, r: 0.6, fall: 'topple', crush: 'metal' }, pole: { set: { range: 700 }, r: 0.6, fall: 'topple', crush: 'wood' },
  fence: { set: { range: 380 }, r: 1.4, fall: 'topple', crush: 'wood' }, wall: { set: { range: 480 }, r: 1.4, fall: 'flat', crush: 'wood' }, bench: { set: { range: 260 }, r: 0.9, fall: 'flat', crush: 'wood' }, hay: { set: { range: 480 }, r: 1, fall: 'flat' },
  roll: { r: 1.6, fall: 'flat' }, crate: { set: { range: 480 }, r: 1, fall: 'flat', crush: 'wood' }, barrel: { set: { range: 420 }, r: 0.6, fall: 'flat', crush: 'metal' },
  mark: { mat: { bias: true, layer: 3, solid: 0.85, line: 0 }, set: { range: 460, shadow: false } }, walk: { mat: { layer: 3, solid: 0.9 }, set: { shadow: false } }, lawn: { mat: { layer: 2, solid: 0.75 }, set: { shadow: false } },
  mound: { set: { capacity: 900 } }, balcony: { set: { range: 480 } }, ac: { set: { range: 420 } }, antenna: { set: { range: 420, shadow: false } }, awning: { set: { range: 340 } },
};
for (const s of SIGNS) K['sign' + s] = { set: { range: 420, shadow: false } };

export interface Prop { kind: string; x: number; z: number; r: number; h: Handle; set: InstSet; alive: boolean; }
interface Fall { p: Prop; ang: number; v: number; ax: number; az: number; q0: Quaternion; max: number; }
const _q = new Quaternion(), _a = new Vector3();

export class Props {
  group = new Group();
  sets = new Map<string, InstSet>();
  private hash = new Map<number, Prop[]>();
  private falls: Fall[] = [];
  lamps: Prop[] = [];
  constructor(private fx: Effects, private sound: (kind: 'tree' | 'crush' | 'wood', x: number, y: number, z: number, v: number) => void) {}
  set(kind: string): InstSet {
    let s = this.sets.get(kind);
    if (!s) { const k = K[kind] ?? {}; s = new InstSet(MODELS[kind](), stdMaterial({ inst: true, ...(k.mat ?? {}) }), FAR[kind] ? { chunk: 150, ...(k.set ?? {}), far: FAR[kind](), farAt: 120 } : k.set ?? {}); this.sets.set(kind, s); this.group.add(s.group); }
    return s;
  }
  private key(x: number, z: number) { return Math.floor((x + 1000) / 16) * 200 + Math.floor((z + 1000) / 16); }
  add(kind: string, x: number, y: number, z: number, yaw = 0, sx = 1, tint = 0xffffff, sy = sx, sz = sx): Prop {
    const s = this.set(kind), h = s.add(x, y, z, yaw, sx, sy, sz, tint), p: Prop = { kind, x, z, r: (K[kind]?.r ?? 0) * Math.min(sx, sz), h, set: s, alive: true };
    if (p.r > 0) { const k = this.key(x, z), l = this.hash.get(k); if (l) l.push(p); else this.hash.set(k, [p]); }
    if (kind === 'lamp') this.lamps.push(p); return p;
  }
  finish() { for (const s of this.sets.values()) s.finish(); this.set('mound'); }
  private each(x: number, z: number, r: number, f: (p: Prop, d: number) => void) {
    for (let i = Math.floor((x - r + 1000) / 16); i <= Math.floor((x + r + 1000) / 16); i++) for (let j = Math.floor((z - r + 1000) / 16); j <= Math.floor((z + r + 1000) / 16); j++) {
      const l = this.hash.get(i * 200 + j); if (l) for (const p of l) if (p.alive) { const d = Math.hypot(p.x - x, p.z - z); if (d < r + p.r) f(p, d); }
    }
  }
  /** A mech walks through: tall things fall over, small ones are flattened under a foot. Returns crushed vehicles. */
  trample(x: number, z: number, r: number, dx: number, dz: number, foot: boolean): number {
    let cars = 0;
    this.each(x, z, r, (p) => {
      const tall = K[p.kind].fall === 'topple'; if (!foot && !tall) return;
      if (p.kind === 'car' || p.kind === 'van') cars++;
      this.knock(p, (p.x - x) * 0.4 + dx, (p.z - z) * 0.4 + dz);
    }); return cars;
  }
  blast(x: number, z: number, r: number) { this.each(x, z, r * 0.8, (p) => { this.knock(p, p.x - x, p.z - z); if (p.kind === 'car' || p.kind === 'van') { const it = p.set.get(p.h), v = new Vector3(it.x, it.y + 0.8, it.z); this.fx.explosion(v, 0.8); } }); }
  private knock(p: Prop, dx: number, dz: number) {
    p.alive = false; const it = p.set.get(p.h), at = new Vector3(it.x, it.y + 0.5, it.z), k = K[p.kind];
    if (k.fall === 'topple') {
      const l = Math.hypot(dx, dz) || 1; this.falls.push({ p, ang: 0, v: 0.35, ax: dz / l, az: -dx / l, q0: it.q.clone(), max: p.kind === 'fence' ? 1.45 : 1.38 + rnd(0.12) });
      if (k.crush === 'wood') { this.sound(p.kind === 'fence' ? 'wood' : 'tree', p.x, it.y, p.z, 0.7); this.fx.burst(at, 3, 0.35, 0xa9824f, 4, 0.4, false); } else { this.sound('crush', p.x, it.y, p.z, 0.4); this.fx.sparks(at, 6); }
      if (p.kind === 'lamp') { const i = this.lamps.indexOf(p); if (i >= 0) this.lamps.splice(i, 1); }
    } else {
      it.sy *= p.kind === 'car' || p.kind === 'van' ? 0.24 : 0.18; it.sx *= 1.12; it.sz *= 1.06; const car = p.kind === 'car' || p.kind === 'van';
      if (car) { it.tint = ((it.tint >> 1) & 0x7f7f7f) + 0x1a1a1a; it.q.multiply(_q.setFromAxisAngle(_a.set(0, 1, 0), srnd(0.2))); this.fx.sparks(at, 12); this.fx.burst(at, 6, 0.4, it.tint, 6, 0.8, false); this.fx.burst(at, 3, 0.3, 0x9db7c4, 5, 0.8, false); this.fx.smoke(at, 2, 1.1, 0x77727a); }
      this.sound(k.crush === 'metal' ? 'crush' : 'wood', p.x, it.y, p.z, car ? 1 : 0.5); p.set.update(p.h);
    }
  }
  update(dt: number) {
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i]; f.v += (0.6 + 3.2 * Math.sin(f.ang)) * dt; f.ang += f.v * dt; let done = false; if (f.ang >= f.max) { f.ang = f.max; done = true; }
      const it = f.p.set.get(f.p.h); it.q.setFromAxisAngle(_a.set(f.ax, 0, f.az), f.ang).multiply(f.q0); f.p.set.update(f.p.h);
      if (done) { if (f.p.kind !== 'fence') { const L = 3; this.fx.dust(new Vector3(it.x - f.az * L, it.y, it.z + f.ax * L), 3, 1.6); } this.falls.splice(i, 1); }
    }
  }
  cull(x: number, z: number, far: number) { for (const s of this.sets.values()) s.cull(x, z, far); }
  dispose() { for (const s of this.sets.values()) s.dispose(); }
}
