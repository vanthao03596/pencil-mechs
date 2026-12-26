import { BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, Sphere, Vector3, type Material } from 'three';
import { castShadow, stdInstDepth } from './renderer';

export interface InstItem { x: number; y: number; z: number; q: Quaternion; sx: number; sy: number; sz: number; tint: number; seed: number; flag: number; }

class Chunk {
  items: InstItem[] = [];
  mesh!: Mesh; a!: InstancedBufferAttribute; q!: InstancedBufferAttribute; s!: InstancedBufferAttribute; t!: InstancedBufferAttribute;
  cx = 0; cz = 0; r = 0; near: InstancedBufferGeometry | null = null; far: InstancedBufferGeometry | null = null;
}
export type Handle = number;

const UP = new Vector3(0, 1, 0);

/** Many copies of one small model, split into map chunks so that far ones can be skipped. */
export class InstSet {
  group = new Group();
  private chunks: Chunk[] = [];
  private map = new Map<string, number>();
  constructor(private geo: BufferGeometry, private mat: Material, private o: { chunk?: number; shadow?: boolean; range?: number; capacity?: number; far?: BufferGeometry; farAt?: number } = {}) {
    if (o.capacity) { // one dynamic chunk that can grow at run time
      const c = new Chunk(); this.chunks.push(c); this.alloc(c, o.capacity); c.mesh.frustumCulled = false; c.r = 1e9; (c.mesh.geometry as InstancedBufferGeometry).instanceCount = 0;
    }
  }
  add(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, tint = 0xffffff, seed = Math.random(), q?: Quaternion): Handle {
    const it: InstItem = { x, y, z, q: q ? q.clone() : new Quaternion().setFromAxisAngle(UP, yaw), sx, sy, sz, tint, seed, flag: 1 };
    let ci = 0;
    if (!this.o.capacity) {
      const cs = this.o.chunk ?? 250, key = Math.floor(x / cs) + ',' + Math.floor(z / cs);
      const f = this.map.get(key); if (f === undefined) { ci = this.chunks.length; this.chunks.push(new Chunk()); this.map.set(key, ci); } else ci = f;
    }
    const c = this.chunks[ci]; let i = c.items.length;
    if (this.o.capacity && i >= this.o.capacity) { i = this.ring = (this.ring + 1) % this.o.capacity; c.items[i] = it; } else c.items.push(it);
    if (c.mesh) { this.write(c, i); (c.mesh.geometry as InstancedBufferGeometry).instanceCount = c.items.length; }
    return ci * 65536 + i;
  }
  private ring = -1;
  get(h: Handle) { return this.chunks[h >> 16].items[h & 65535]; }
  get count() { let n = 0; for (const c of this.chunks) n += c.items.length; return n; }
  forEach(f: (it: InstItem, h: Handle) => void) { this.chunks.forEach((c, ci) => c.items.forEach((it, i) => f(it, ci * 65536 + i))); }
  /** Push changes of one item to the GPU. */
  update(h: Handle) { const c = this.chunks[h >> 16]; if (c.mesh) this.write(c, h & 65535, true); }
  hide(h: Handle) { const it = this.get(h); it.sx = it.sy = it.sz = 0; this.update(h); }

  private alloc(c: Chunk, n: number) {
    const g = new InstancedBufferGeometry(); g.index = this.geo.index;
    for (const k of Object.keys(this.geo.attributes)) g.setAttribute(k, this.geo.attributes[k]);
    const f = () => { const a = new InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(DynamicDrawUsage); return a; };
    c.a = f(); c.q = f(); c.s = f(); c.t = f(); g.setAttribute('iA', c.a); g.setAttribute('iQ', c.q); g.setAttribute('iS', c.s); g.setAttribute('iT', c.t);
    c.mesh = new Mesh(g, this.mat); if (this.o.shadow !== false) castShadow(c.mesh, stdInstDepth);
    this.group.add(c.mesh);
  }
  private write(c: Chunk, i: number, range = false) {
    const it = c.items[i], k = i * 4;
    c.a.array.set([it.x, it.y, it.z, it.seed], k); c.q.array.set([it.q.x, it.q.y, it.q.z, it.q.w], k); c.s.array.set([it.sx, it.sy, it.sz, it.flag], k);
    c.t.array.set([((it.tint >> 16) & 255) / 255, ((it.tint >> 8) & 255) / 255, (it.tint & 255) / 255, 1], k);
    for (const a of [c.a, c.q, c.s, c.t]) { if (range || this.o.capacity) a.addUpdateRange(k, 4); a.needsUpdate = true; }
  }
  /** Creates the GPU buffers once every item is in place. */
  finish() {
    if (this.o.capacity) return this.group;
    this.geo.computeBoundingSphere(); const gr = this.geo.boundingSphere!.radius + this.geo.boundingSphere!.center.length();
    for (const c of this.chunks) {
      if ((c as { mesh?: Mesh }).mesh !== undefined) continue;
      this.alloc(c, c.items.length); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9, ms = 0;
      c.items.forEach((it, i) => { this.write(c, i); x0 = Math.min(x0, it.x); x1 = Math.max(x1, it.x); y0 = Math.min(y0, it.y); y1 = Math.max(y1, it.y); z0 = Math.min(z0, it.z); z1 = Math.max(z1, it.z); ms = Math.max(ms, it.sx, it.sy, it.sz); });
      const g = (c as Chunk).mesh.geometry as InstancedBufferGeometry; g.instanceCount = c.items.length;
      c.cx = (x0 + x1) / 2; c.cz = (z0 + z1) / 2; c.r = Math.hypot(x1 - x0, z1 - z0) / 2 + gr * ms;
      g.boundingSphere = new Sphere(new Vector3(c.cx, (y0 + y1) / 2, c.cz), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + gr * ms + 4);
      if (this.o.far) { const f = new InstancedBufferGeometry(), n = c as Chunk; f.index = this.o.far.index; for (const k of Object.keys(this.o.far.attributes)) f.setAttribute(k, this.o.far.attributes[k]); f.setAttribute('iA', n.a); f.setAttribute('iQ', n.q); f.setAttribute('iS', n.s); f.setAttribute('iT', n.t); f.instanceCount = c.items.length; f.boundingSphere = g.boundingSphere; n.near = g; n.far = f; }
    }
    return this.group;
  }
  cull(x: number, z: number, far = 1) {
    const range = (this.o.range ?? 1e9) * far;
    for (const c of this.chunks) if (c.mesh) { const d = Math.hypot(c.cx - x, c.cz - z) - c.r; c.mesh.visible = d < range; if (c.far) c.mesh.geometry = d > this.o.farAt! * Math.max(1, far) ? c.far : c.near!; }
  }
  dispose() { for (const c of this.chunks) { c.mesh?.geometry.dispose(); c.near?.dispose(); c.far?.dispose(); } }
}
