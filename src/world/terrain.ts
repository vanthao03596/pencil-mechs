import { BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, RGBAFormat, UnsignedByteType, Vector3 } from 'three';
import { castShadow, rawMaterial, stdDepth } from '../gfx/renderer';
import { terrainFrag, terrainVert, waterFrag } from '../gfx/shaders';
import { clamp } from '../core/math';

export const SIZE = 1500, HALF = SIZE / 2, CELL = 5, N = SIZE / CELL + 1;
const GT = 1024; // ground texture resolution

export type Surface = 'grass' | 'snow' | 'sand' | 'asphalt' | 'water' | 'stone';

export interface TerrainStyle {
  base: Surface; layer: number; solid: number; road: [number, number, number]; rock: [number, number, number]; rockAt: number; strata: number; dash: number;
  water?: { level: number; color: [number, number, number]; ice?: boolean };
}

const _n = new Vector3();

export class Terrain {
  h = new Float32Array(N * N);
  /** RGB ground colour + road distance field in alpha. */
  private paint = new Uint8Array(GT * GT * 4);
  group = new Group();
  private tex!: DataTexture;
  constructor(public style: TerrainStyle, height: (x: number, z: number) => number, color: (x: number, z: number, h: number, slope: number, out: number[]) => void, roadDist: (x: number, z: number) => number) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.h[j * N + i] = height(i * CELL - HALF, j * CELL - HALF);
    const out = [0, 0, 0];
    for (let j = 0; j < GT; j++) for (let i = 0; i < GT; i++) {
      const x = ((i + 0.5) / GT - 0.5) * SIZE, z = ((j + 0.5) / GT - 0.5) * SIZE, k = (j * GT + i) * 4;
      const h = this.height(x, z), s = Math.abs(this.height(x + 2, z) - h) + Math.abs(this.height(x, z + 2) - h);
      color(x, z, h, s / 2, out);
      this.paint[k] = clamp(out[0], 0, 1) * 255; this.paint[k + 1] = clamp(out[1], 0, 1) * 255; this.paint[k + 2] = clamp(out[2], 0, 1) * 255;
      this.paint[k + 3] = clamp(Math.round(128 + roadDist(x, z) * 8), 0, 255);
    }
  }

  height(x: number, z: number): number {
    const fx = clamp((x + HALF) / CELL, 0, N - 1.001), fz = clamp((z + HALF) / CELL, 0, N - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i, h = this.h;
    // Matches the triangle split of the mesh.
    return u + v < 1 ? h[k] + (h[k + 1] - h[k]) * u + (h[k + N] - h[k]) * v : h[k + N + 1] + (h[k + N] - h[k + N + 1]) * (1 - u) + (h[k + 1] - h[k + N + 1]) * (1 - v);
  }
  normal(x: number, z: number, out = new Vector3()): Vector3 {
    const e = 1.5; return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
  }
  /** Metres to the road edge, negative on the road. */
  roadDist(x: number, z: number) {
    const i = clamp(((x / SIZE + 0.5) * GT) | 0, 0, GT - 1), j = clamp(((z / SIZE + 0.5) * GT) | 0, 0, GT - 1);
    return (this.paint[(j * GT + i) * 4 + 3] - 128) / 8;
  }
  colorAt(x: number, z: number, out: number[]) {
    const i = clamp(((x / SIZE + 0.5) * GT) | 0, 0, GT - 1), j = clamp(((z / SIZE + 0.5) * GT) | 0, 0, GT - 1), k = (j * GT + i) * 4;
    out[0] = this.paint[k] / 255; out[1] = this.paint[k + 1] / 255; out[2] = this.paint[k + 2] / 255; return out;
  }
  get waterLevel() { return this.style.water?.level ?? -1e9; }
  waterDepth(x: number, z: number) { return Math.max(0, this.waterLevel - this.height(x, z)); }

  build() {
    this.tex = new DataTexture(this.paint, GT, GT, RGBAFormat, UnsignedByteType);
    this.tex.minFilter = LinearMipmapLinearFilter; this.tex.magFilter = LinearFilter; this.tex.generateMipmaps = true; this.tex.anisotropy = 8; this.tex.needsUpdate = true;
    const st = this.style, v = (a: [number, number, number]) => ({ value: new Vector3(...a) });
    const mat = rawMaterial(terrainVert, terrainFrag, {
      uGround: { value: this.tex }, uSize: { value: SIZE }, uRoad: v(st.road), uRock: v(st.rock), uRockAt: { value: st.rockAt }, uLayer: { value: st.layer }, uSolid: { value: st.solid }, uStrata: { value: st.strata }, uDash: { value: st.dash },
    }, true);
    const CH = 10, per = (N - 1) / CH;
    for (let cj = 0; cj < CH; cj++) for (let ci = 0; ci < CH; ci++) {
      const n = per + 1, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), idx = new Uint16Array(per * per * 6);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const gi = ci * per + i, gj = cj * per + j, k = j * n + i, x = gi * CELL - HALF, z = gj * CELL - HALF;
        pos[k * 3] = x; pos[k * 3 + 1] = this.h[gj * N + gi]; pos[k * 3 + 2] = z; this.normalGrid(gi, gj, _n); nor[k * 3] = _n.x; nor[k * 3 + 1] = _n.y; nor[k * 3 + 2] = _n.z;
      }
      let q = 0;
      for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) { const a = j * n + i; idx[q++] = a; idx[q++] = a + n; idx[q++] = a + 1; idx[q++] = a + 1; idx[q++] = a + n; idx[q++] = a + n + 1; }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 3)); g.setIndex(new BufferAttribute(idx, 1)); g.computeBoundingSphere();
      this.group.add(castShadow(new Mesh(g, mat), stdDepth));
    }
    this.buildSkirt(mat);
    if (st.water) {
      const w = rawMaterial(terrainVert, waterFrag, { uWater: v(st.water.color), uIce: { value: st.water.ice ? 1 : 0 } }, true), g = new BufferGeometry(), S = 3000;
      g.setAttribute('position', new BufferAttribute(new Float32Array([-S, st.water.level, -S, -S, st.water.level, S, S, st.water.level, S, S, st.water.level, -S]), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeBoundingSphere();
      this.group.add(new Mesh(g, w));
    }
    return this.group;
  }
  private normalGrid(i: number, j: number, out: Vector3) {
    const h = (a: number, b: number) => this.h[clamp(b, 0, N - 1) * N + clamp(a, 0, N - 1)];
    return out.set(h(i - 1, j) - h(i + 1, j), 2 * CELL, h(i, j - 1) - h(i, j + 1)).normalize();
  }
  /** Rolling land beyond the playable page, so that the horizon is never empty. */
  private buildSkirt(mat: ReturnType<typeof rawMaterial>) {
    const seg = 96, rings = [0, 60, 180, 420, 900], pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const lv = this.style.water?.level ?? -50;
    for (let r = 0; r < rings.length; r++) for (let i = 0; i < seg; i++) {
      const t = (i / seg) * 4, s = Math.floor(t), f = (t - s) * 2 - 1; let x = 0, z = 0;
      if (s === 0) { x = f; z = -1; } else if (s === 1) { x = 1; z = f; } else if (s === 2) { x = -f; z = 1; } else { x = -1; z = -f; }
      const ex = x * HALF, ez = z * HALF, base = this.height(ex, ez), k = HALF + rings[r], l = Math.hypot(x, z);
      const px = x * k * (r ? 1 + (l - 1) * -0.1 * (r / 4) : 1), pz = z * k * (r ? 1 + (l - 1) * -0.1 * (r / 4) : 1);
      const rise = r === 0 ? 0 : (Math.sin(i * 0.9 + r * 2) * 0.5 + Math.sin(i * 0.37 + 1) * 0.6 + 0.9) * [0, 3, 12, 34, 70][r];
      pos.push(px, r === 0 ? base : Math.max(lv + 1, base * (1 - r * 0.2)) + rise, pz); nor.push(0, 1, 0);
    }
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < seg; i++) { const a = r * seg + i, b = r * seg + ((i + 1) % seg); idx.push(a, b, a + seg, b, b + seg, a + seg); }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); g.setIndex(idx); g.computeVertexNormals();
    const na = g.getAttribute('normal'); for (let i = 0; i < na.count; i++) if (na.getY(i) < 0) na.setXYZ(i, -na.getX(i), -na.getY(i), -na.getZ(i));
    g.computeBoundingSphere(); this.group.add(new Mesh(g, mat));
  }
  dispose() { this.tex?.dispose(); this.group.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.geometry.dispose(); }); }
}
