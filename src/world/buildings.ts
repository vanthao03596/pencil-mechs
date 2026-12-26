import { BufferAttribute, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, Sphere, Vector3 } from 'three';
import { castShadow, cellDepth, rawMaterial } from '../gfx/renderer';
import { cellFrag, cellVert } from '../gfx/shaders';
import type { InstSet } from '../gfx/instances';
import type { Effects } from '../gfx/effects';
import { clamp, hash2, rnd, srnd } from '../core/math';

/** Facade looks; the numbers match the cell shader. */
export const STYLE = { flats: 0, shop: 1, office: 2, wood: 3, village: 4, factory: 5, hall: 6, blank: 7, church: 8, metal: 9 } as const;

export interface BuildingSpec {
  x: number; z: number; yaw?: number; nx: number; ny: number; nz: number;
  cw?: number; ch?: number; cd?: number; style: number; ground?: number; wall: number; trim: number; hp?: number; lit?: number; y?: number;
  /** Peaked roof height; 0 = flat. The ridge runs along local Z. */
  gable?: number; tag?: string; name?: string;
}

interface Attach { set: InstSet; h: number; cells: number[]; color: number; }
interface Falling { b: Building; cells: number[]; atts: Attach[]; delay: number; y: number; vy: number; tilt: number; tiltV: number; ax: number; az: number; px: number; pz: number; dirty: boolean; }

const FACE = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const _v = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _a = new Vector3();
const UP = new Vector3(0, 1, 0);

export class Building {
  id = 0; x: number; z: number; y: number; yaw: number; c: number; s: number;
  nx: number; ny: number; nz: number; cw: number; ch: number; cd: number; n: number;
  state: Uint8Array; hp: Float32Array; inst: Int32Array; batch = 0; maxHp: number; hx: number; hz: number; H: number; gable: number; radius: number;
  alive: number; ground0: number; atts: Attach[] = []; collapsed = false; q: Quaternion;
  tag: string; name: string;
  constructor(public spec: BuildingSpec, y: number) {
    this.x = spec.x; this.z = spec.z; this.y = spec.y ?? y; this.yaw = spec.yaw ?? 0; this.c = Math.cos(this.yaw); this.s = Math.sin(this.yaw);
    this.nx = spec.nx; this.ny = spec.ny; this.nz = spec.nz; this.cw = spec.cw ?? 6; this.ch = spec.ch ?? 3.5; this.cd = spec.cd ?? 6; this.n = this.nx * this.ny * this.nz;
    this.state = new Uint8Array(this.n).fill(1); this.maxHp = spec.hp ?? 46; this.hp = new Float32Array(this.n).fill(this.maxHp); this.inst = new Int32Array(this.n);
    this.hx = (this.nx * this.cw) / 2; this.hz = (this.nz * this.cd) / 2; this.H = this.ny * this.ch; this.gable = spec.gable ?? 0; this.radius = Math.hypot(this.hx, this.hz);
    this.alive = this.n; this.ground0 = this.nx * this.nz; this.q = new Quaternion().setFromAxisAngle(UP, this.yaw); this.tag = spec.tag ?? ''; this.name = spec.name ?? '';
  }
  idx(i: number, j: number, k: number) { return (j * this.nz + k) * this.nx + i; }
  cell(i: number): [number, number, number] { const x = i % this.nx, r = (i / this.nx) | 0; return [x, (r / this.nz) | 0, r % this.nz]; }
  /** World to local (yaw only). */
  lx(x: number, z: number) { return (x - this.x) * this.c - (z - this.z) * this.s; }
  lz(x: number, z: number) { return (x - this.x) * this.s + (z - this.z) * this.c; }
  wx(lx: number, lz: number) { return this.x + lx * this.c + lz * this.s; }
  wz(lx: number, lz: number) { return this.z - lx * this.s + lz * this.c; }
  center(i: number, out = new Vector3()) {
    const [a, j, k] = this.cell(i), lx = (a + 0.5) * this.cw - this.hx, lz = (k + 0.5) * this.cd - this.hz;
    return out.set(this.wx(lx, lz), this.y + (j + 0.5) * this.ch, this.wz(lx, lz));
  }
  get health() { return this.alive / this.n; }
  roofAt(lx: number) { return this.gable * (1 - Math.min(1, Math.abs(lx) / this.hx)); }
  /** Highest standing top in the column at local (lx, lz) not above yRef, or -Infinity. */
  topAt(lx: number, lz: number, yRef: number): number {
    if (Math.abs(lx) >= this.hx || Math.abs(lz) >= this.hz) return -Infinity;
    const i = clamp(((lx + this.hx) / this.cw) | 0, 0, this.nx - 1), k = clamp(((lz + this.hz) / this.cd) | 0, 0, this.nz - 1);
    for (let j = this.ny - 1; j >= 0; j--) if (this.state[this.idx(i, j, k)] === 1) {
      let t = this.y + (j + 1) * this.ch; if (j === this.ny - 1 && this.gable) t += this.roofAt(lx) * 0.9;
      if (t <= yRef) return t;
    }
    return -Infinity;
  }
}

export interface RayHit { t: number; b: Building; cell: number; nx: number; ny: number; nz: number; }
export interface CollapseEvents {
  /** A chunk of masonry came down here. */
  crush(x: number, y: number, z: number, r: number, dmg: number): void;
  sound(kind: 'brick' | 'glass' | 'collapse' | 'creak' | 'wood', x: number, y: number, z: number, vol: number): void;
  changed(b: Building): void;
  fallen(b: Building): void;
}

interface Batch { list: [Building, number][]; geo: InstancedBufferGeometry; a: InstancedBufferAttribute[]; mesh: Mesh; }
interface Mound { x: number; z: number; y: number; r: number; h: number; handle: number; b: number; color: number; }

const HC = 30, HN = 60, HO = 900; // spatial hash

export class Buildings {
  list: Building[] = [];
  group = new Group();
  private hash: Building[][] = Array.from({ length: HN * HN }, () => []);
  private batches: Batch[] = [];
  private batchKey = new Map<string, number>(); private pending: [Building, number][][] = [];
  falling: Falling[] = [];
  mounds: Mound[] = []; private moundHash = new Map<number, Mound[]>();
  private stamp = 0; private seen = new Map<number, number>();
  hit: RayHit = { t: 0, b: null as never, cell: 0, nx: 0, ny: 1, nz: 0 };
  constructor(private fx: Effects, private rubble: InstSet, private ev: CollapseEvents, private groundY: (x: number, z: number) => number) {}

  add(spec: BuildingSpec): Building {
    const b = new Building(spec, this.groundY(spec.x, spec.z)); b.id = this.list.length; this.list.push(b);
    const key = Math.floor(b.x / 250) + ',' + Math.floor(b.z / 250); let bi = this.batchKey.get(key); if (bi === undefined) { bi = this.pending.length; this.pending.push([]); this.batchKey.set(key, bi); }
    b.batch = bi; const l = this.pending[bi]; for (let i = 0; i < b.n; i++) { b.inst[i] = l.length; l.push([b, i]); }
    const r = b.radius, i0 = Math.floor((b.x - r + HO) / HC), i1 = Math.floor((b.x + r + HO) / HC), j0 = Math.floor((b.z - r + HO) / HC), j1 = Math.floor((b.z + r + HO) / HC);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (i >= 0 && j >= 0 && i < HN && j < HN) this.hash[j * HN + i].push(b);
    return b;
  }
  /** Fixes a decoration to a building; it falls with the listed cells. Position is local to the building's base centre. */
  attach(b: Building, set: InstSet, cells: number[], lx: number, ly: number, lz: number, yaw: number, sx: number, sy: number, sz: number, color: number) {
    const h = set.add(b.wx(lx, lz), b.y + ly, b.wz(lx, lz), b.yaw + yaw, sx, sy, sz, color); b.atts.push({ set, h, cells, color }); return h;
  }

  finish() {
    const pos: number[] = [], nor: number[] = [], face: number[] = [], idx: number[] = [];
    FACE.forEach((f, fi) => {
      const n = new Vector3(...f), u = Math.abs(n.y) > 0.5 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0), w = new Vector3().crossVectors(n, u), o = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push((n.x + u.x * a + w.x * b) / 2, (n.y + u.y * a + w.y * b) / 2, (n.z + u.z * a + w.z * b) / 2); nor.push(...f); face.push(fi); }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    const P = new BufferAttribute(new Float32Array(pos), 3), No = new BufferAttribute(new Float32Array(nor), 3), F = new BufferAttribute(new Float32Array(face), 1);
    const mat = rawMaterial(cellVert, cellFrag, {}, true);
    this.pending.forEach((list) => {
      const g = new InstancedBufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', No); g.setAttribute('face', F); g.setIndex(idx);
      const a = ['iA', 'iQ', 'iS', 'iT', 'iU', 'iM'].map((k) => { const t = new InstancedBufferAttribute(new Float32Array(list.length * 4), 4); t.setUsage(DynamicDrawUsage); g.setAttribute(k, t); return t; });
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
      const batch: Batch = { list, geo: g, a, mesh: castShadow(new Mesh(g, mat), cellDepth) };
      list.forEach(([b, i], n) => { this.writeCell(batch, b, i, n); const c = b.center(i, _v); x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); });
      g.instanceCount = list.length; g.boundingSphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 12);
      this.batches.push(batch); this.group.add(batch.mesh);
    });
    return this.group;
  }

  private mask(b: Building, i: number) {
    const [x, y, z] = b.cell(i); let m = 0;
    if (x === b.nx - 1) m |= 1; if (x === 0) m |= 2; if (y === b.ny - 1) m |= 4; if (y === 0) m |= 8; if (z === b.nz - 1) m |= 16; if (z === 0) m |= 32; return m;
  }
  private writeCell(t: Batch, b: Building, i: number, n: number) {
    const k = n * 4, [x, y, z] = b.cell(i), s = b.spec, c = b.center(i, _v), seed = hash2(b.id * 7 + x, y * 13 + z, 5);
    const col = (h: number, v = 1) => [(((h >> 16) & 255) / 255) * v, (((h >> 8) & 255) / 255) * v, ((h & 255) / 255) * v];
    const w = col(s.wall), tr = col(s.trim), st = y === 0 && s.ground !== undefined ? s.ground : s.style;
    t.a[0].array.set([c.x, c.y, c.z, seed], k); t.a[1].array.set([b.q.x, b.q.y, b.q.z, b.q.w], k); t.a[2].array.set([b.cw, b.ch, b.cd, st], k);
    t.a[3].array.set([w[0], w[1], w[2], 0], k); t.a[4].array.set([tr[0], tr[1], tr[2], y / 255], k);
    const door = y === 0 && ((x + z * 3 + b.id) % Math.max(2, b.nx) === 0) ? 1 : 0; t.a[5].array.set([this.mask(b, i), door, (x + z) & 1, s.lit ?? 0.42], k);
  }
  private touch(t: Batch, attr: number, n: number) { const a = t.a[attr]; a.addUpdateRange(n * 4, 4); a.needsUpdate = true; }

  /* ---------------------------------------------------------------- queries */
  private bucket(x: number, z: number) { const i = Math.floor((x + HO) / HC), j = Math.floor((z + HO) / HC); return i < 0 || j < 0 || i >= HN || j >= HN ? null : this.hash[j * HN + i]; }
  near(x: number, z: number, r: number, out: Building[] = []): Building[] {
    this.stamp++; const i0 = Math.floor((x - r + HO) / HC), i1 = Math.floor((x + r + HO) / HC), j0 = Math.floor((z - r + HO) / HC), j1 = Math.floor((z + r + HO) / HC);
    for (let j = Math.max(0, j0); j <= Math.min(HN - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(HN - 1, i1); i++) for (const b of this.hash[j * HN + i]) {
      if (b.alive === 0 || this.seen.get(b.id) === this.stamp) continue; this.seen.set(b.id, this.stamp); if (Math.hypot(b.x - x, b.z - z) < r + b.radius) out.push(b);
    }
    return out;
  }
  /** Highest walkable surface (roofs and rubble) not above yRef; -Infinity if there is none. */
  surface(x: number, z: number, yRef: number): number {
    let y = -Infinity; const l = this.bucket(x, z); if (l) for (const b of l) if (b.alive > 0) { const t = b.topAt(b.lx(x, z), b.lz(x, z), yRef); if (t > y) y = t; }
    return y;
  }
  rubbleAt(x: number, z: number): number {
    const l = this.moundHash.get(this.mk(x, z)); let y = 0; if (l) for (const m of l) { const d = ((x - m.x) ** 2 + (z - m.z) ** 2) / (m.r * m.r); if (d < 1) y = Math.max(y, m.h * (1 - d)); } return y;
  }
  /** Pushes a vertical cylinder out of walls. Returns the cells it touched through cb. */
  push(p: Vector3, r: number, y0: number, y1: number, cb?: (b: Building, cell: number, nx: number, nz: number, depth: number) => void): boolean {
    let touched = false; const l = this.near(p.x, p.z, r, []);
    for (const b of l) {
      const lx = b.lx(p.x, p.z), lz = b.lz(p.x, p.z); if (Math.abs(lx) > b.hx + r || Math.abs(lz) > b.hz + r) continue;
      const j0 = Math.max(0, Math.floor((y0 - b.y) / b.ch + 0.02)), j1 = Math.min(b.ny - 1, Math.floor((y1 - b.y) / b.ch)); if (j1 < j0) continue;
      const i0 = clamp(Math.floor((lx - r + b.hx) / b.cw), 0, b.nx - 1), i1 = clamp(Math.floor((lx + r + b.hx) / b.cw), 0, b.nx - 1), k0 = clamp(Math.floor((lz - r + b.hz) / b.cd), 0, b.nz - 1), k1 = clamp(Math.floor((lz + r + b.hz) / b.cd), 0, b.nz - 1);
      const solid = (i: number, k: number) => { if (i < 0 || k < 0 || i >= b.nx || k >= b.nz) return -1; for (let j = j0; j <= j1; j++) { const c = b.idx(i, j, k); if (b.state[c] === 1) return c; } return -1; };
      let ox = lx, oz = lz;
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        const c = solid(i, k); if (c < 0) continue;
        const x0 = i * b.cw - b.hx, x1 = x0 + b.cw, z0 = k * b.cd - b.hz, z1 = z0 + b.cd, qx = clamp(ox, x0, x1), qz = clamp(oz, z0, z1); let dx = ox - qx, dz = oz - qz, d = Math.hypot(dx, dz);
        if (d >= r) continue; let pen = r - d;
        if (d < 1e-4) { // centre inside the wall: leave through the nearest open side
          const o = [[ox - x0, -1, 0, solid(i - 1, k)], [x1 - ox, 1, 0, solid(i + 1, k)], [oz - z0, 0, -1, solid(i, k - 1)], [z1 - oz, 0, 1, solid(i, k + 1)]].sort((a, e) => (a[3] >= 0 ? 100 : 0) + a[0] - ((e[3] >= 0 ? 100 : 0) + e[0]))[0]; dx = o[1]; dz = o[2]; pen = Math.min(o[0] + r, 1.2); d = 1;
        }
        dx /= d; dz /= d; ox += dx * pen; oz += dz * pen; touched = true; cb?.(b, c, dx * b.c + dz * b.s, -dx * b.s + dz * b.c, pen);
      }
      if (ox !== lx || oz !== lz) { p.x = b.wx(ox, oz); p.z = b.wz(ox, oz); }
    }
    return touched;
  }

  /** Closest standing cell along a ray. Fills this.hit. */
  raycast(o: Vector3, d: Vector3, maxT: number): boolean {
    this.stamp++; let best = maxT, found = false;
    // 2D walk through the hash
    let i = Math.floor((o.x + HO) / HC), j = Math.floor((o.z + HO) / HC); const si = d.x > 0 ? 1 : -1, sj = d.z > 0 ? 1 : -1;
    const dx = Math.abs(d.x) < 1e-9 ? 1e9 : HC / Math.abs(d.x), dz = Math.abs(d.z) < 1e-9 ? 1e9 : HC / Math.abs(d.z);
    let tx = Math.abs(d.x) < 1e-9 ? 1e9 : ((i + (d.x > 0 ? 1 : 0)) * HC - HO - o.x) / d.x, tz = Math.abs(d.z) < 1e-9 ? 1e9 : ((j + (d.z > 0 ? 1 : 0)) * HC - HO - o.z) / d.z, t = 0;
    for (let g = 0; g < 130 && t <= best; g++) {
      if (i >= 0 && j >= 0 && i < HN && j < HN) for (const b of this.hash[j * HN + i]) {
        if (b.alive === 0 || this.seen.get(b.id) === this.stamp) continue; this.seen.set(b.id, this.stamp);
        const r = this.rayBuilding(b, o, d, best); if (r) { best = this.hit.t; found = true; }
      }
      if (tx < tz) { t = tx; tx += dx; i += si; } else { t = tz; tz += dz; j += sj; }
    }
    return found;
  }
  private rayBuilding(b: Building, o: Vector3, d: Vector3, maxT: number): boolean {
    const ox = b.lx(o.x, o.z) + b.hx, oz = b.lz(o.x, o.z) + b.hz, oy = o.y - b.y, dx = d.x * b.c - d.z * b.s, dz = d.x * b.s + d.z * b.c, dy = d.y;
    const W = b.hx * 2, D = b.hz * 2, H = b.H + b.gable; let t0 = 0, t1 = maxT, ax = 1;
    const slab = (oo: number, dd: number, hi: number, axis: number) => { if (Math.abs(dd) < 1e-9) return oo >= 0 && oo <= hi; let a = -oo / dd, c = (hi - oo) / dd; if (a > c) { const e = a; a = c; c = e; } if (a > t0) { t0 = a; ax = axis; } if (c < t1) t1 = c; return t0 <= t1; };
    if (!slab(ox, dx, W, 0) || !slab(oy, dy, H, 1) || !slab(oz, dz, D, 2)) return false;
    // roof wedge
    if (b.gable) {
      for (let t = t0; t < t1; t += 0.35) {
        const y = oy + dy * t; if (y < b.H) { if (dy <= 0) break; continue; }
        const x = ox + dx * t, z = oz + dz * t; if (y < b.H + b.roofAt(x - b.hx)) { const i = clamp((x / b.cw) | 0, 0, b.nx - 1), k = clamp((z / b.cd) | 0, 0, b.nz - 1), c = b.idx(i, b.ny - 1, k); if (b.state[c] === 1) return this.setHit(t, b, c, 1, dx, dy, dz); }
      }
    }
    const e = 1e-4; let i = clamp(((ox + dx * (t0 + e)) / b.cw) | 0, 0, b.nx - 1), j = Math.floor((oy + dy * (t0 + e)) / b.ch), k = clamp(((oz + dz * (t0 + e)) / b.cd) | 0, 0, b.nz - 1);
    if (j < 0) j = 0; const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const nxt = (oo: number, dd: number, c: number, sz2: number) => (Math.abs(dd) < 1e-9 ? 1e9 : ((c + (dd > 0 ? 1 : 0)) * sz2 - oo) / dd); let tx = nxt(ox, dx, i, b.cw), ty = nxt(oy, dy, j, b.ch), tz = nxt(oz, dz, k, b.cd), t = t0;
    while (t <= t1 && i >= 0 && k >= 0 && i < b.nx && k < b.nz && (j < b.ny || dy < 0) && j >= 0) {
      if (j < b.ny && b.state[b.idx(i, j, k)] === 1) return this.setHit(t, b, b.idx(i, j, k), ax, dx, dy, dz);
      if (tx < ty && tx < tz) { t = tx; tx += Math.abs(b.cw / dx); i += sx; ax = 0; } else if (ty < tz) { t = ty; ty += Math.abs(b.ch / dy); j += sy; ax = 1; } else { t = tz; tz += Math.abs(b.cd / dz); k += sz; ax = 2; }
    }
    return false;
  }
  private setHit(t: number, b: Building, cell: number, ax: number, dx: number, dy: number, dz: number) {
    const h = this.hit; h.t = t; h.b = b; h.cell = cell; const lx = ax === 0 ? -Math.sign(dx) : 0, lz = ax === 2 ? -Math.sign(dz) : 0; h.ny = ax === 1 ? -Math.sign(dy) || 1 : 0; h.nx = lx * b.c + lz * b.s; h.nz = -lx * b.s + lz * b.c; return true;
  }

  /* ---------------------------------------------------------------- damage */
  damageCell(b: Building, i: number, dmg: number, dir?: Vector3) {
    if (b.state[i] !== 1) return; b.hp[i] -= dmg; const t = this.batches[b.batch], n = b.inst[i];
    if (b.hp[i] > 0) { if (t) { t.a[3].array[n * 4 + 3] = clamp(1 - b.hp[i] / b.maxHp, 0, 1); this.touch(t, 3, n); } return; }
    this.breakCell(b, i, dir); this.check(b);
  }
  /** Damage to every section inside a sphere. */
  blast(p: Vector3, r: number, dmg: number, dir?: Vector3) {
    for (const b of this.near(p.x, p.z, r, [])) {
      if (p.y - r > b.y + b.H + b.gable) continue; const hits: [number, number][] = [];
      for (let i = 0; i < b.n; i++) if (b.state[i] === 1) { const [x, y, z] = b.cell(i); const lx = b.lx(p.x, p.z), lz = b.lz(p.x, p.z), x0 = x * b.cw - b.hx, z0 = z * b.cd - b.hz, y0 = b.y + y * b.ch; const d = Math.hypot(lx - clamp(lx, x0, x0 + b.cw), p.y - clamp(p.y, y0, y0 + b.ch), lz - clamp(lz, z0, z0 + b.cd)); if (d < r) hits.push([i, dmg * (1 - (d / r) * 0.7)]); }
      for (const [i, k] of hits) this.damageCell(b, i, k, dir);
    }
  }

  private setInst(b: Building, i: number, attr: number, comp: number, v: number) { const t = this.batches[b.batch]; if (!t) return; const n = b.inst[i]; t.a[attr].array[n * 4 + comp] = v; this.touch(t, attr, n); }
  private vanish(b: Building, i: number) { for (let c = 0; c < 3; c++) this.setInst(b, i, 2, c, 0); }
  private breakCell(b: Building, i: number, dir?: Vector3) {
    b.state[i] = 0; b.alive--; this.vanish(b, i); const c = b.center(i), col = b.spec.wall, sz = Math.min(b.cw, b.ch);
    this.debrisAt(b, c, dir, 7); this.ev.sound(b.spec.style === STYLE.wood ? 'wood' : 'brick', c.x, c.y, c.z, 0.9); if (b.spec.style !== STYLE.blank && b.spec.style !== STYLE.metal) this.ev.sound('glass', c.x, c.y, c.z, 0.7);
    this.fx.dust(c, 6, sz * 0.75, 0xd8ccba, 4); this.fx.smoke(c, 2, sz * 0.6, 0xa39b98, 1.2);
    this.dropAtts(b, i, true); void col; this.ev.changed(b);
  }
  private debrisAt(b: Building, c: Vector3, dir: Vector3 | undefined, n: number) {
    const s = b.spec, wood = s.style === STYLE.wood, inner = wood ? 0xa9824f : s.style === STYLE.factory || s.style === STYLE.metal ? 0x9a9a9c : 0xb9705a;
    for (let k = 0; k < n; k++) this.fx.chunk(new Vector3(c.x + srnd(b.cw * 0.4), c.y + srnd(b.ch * 0.4), c.z + srnd(b.cd * 0.4)), new Vector3((dir?.x ?? 0) * -5 + srnd(5), rnd(1, 6), (dir?.z ?? 0) * -5 + srnd(5)), rnd(0.5, 1.5), k % 3 ? s.wall : inner, k % 2 === 0);
    this.fx.burst(c, 4, 0.5, 0xbfd8e2, 6, 1.5, false);
  }
  private dropAtts(b: Building, cell: number, debris: boolean) {
    for (let k = b.atts.length - 1; k >= 0; k--) { const a = b.atts[k]; if (!a.cells.includes(cell)) continue; const it = a.set.get(a.h); if (debris) this.fx.burst(new Vector3(it.x, it.y + 0.5, it.z), 3, 0.7, a.color, 5, 1); a.set.hide(a.h); b.atts.splice(k, 1); }
  }

  /** Finds sections that are no longer held up from below and lets them fall. */
  private check(b: Building) {
    if (b.collapsed) return; const { nx, ny, nz } = b, SPAN = 2, cost = new Uint8Array(b.n).fill(255), lay = nx * nz; let g = 0; const q: number[][] = [[], [], []];
    for (let i = 0; i < lay; i++) if (b.state[i] === 1) { g++; cost[i] = 0; q[0].push(i); }
    const total = g < b.ground0 * 0.42 && ny > 1;
    if (!total) for (let c = 0; c <= SPAN; c++) for (let h = 0; h < q[c].length; h++) {
      const i = q[c][h]; if (cost[i] !== c) continue; const [x, y, z] = b.cell(i);
      const go = (k: number, nc: number) => { if (b.state[k] === 1 && nc <= SPAN && cost[k] > nc) { cost[k] = nc; q[nc].push(k); } };
      if (y < ny - 1) go(i + lay, c); if (x > 0) go(i - 1, c + 1); if (x < nx - 1) go(i + 1, c + 1); if (z > 0) go(i - nx, c + 1); if (z < nz - 1) go(i + nx, c + 1); if (y > 0) go(i - lay, c + 1);
    }
    const loose: number[] = []; for (let i = total ? lay : 0; i < b.n; i++) if (b.state[i] === 1 && (total || cost[i] === 255)) loose.push(i);
    if (total) for (let i = 0; i < lay; i++) if (b.state[i] === 1) { b.hp[i] = Math.min(b.hp[i], b.maxHp * 0.3); }
    if (loose.length) this.drop(b, loose);
    if (b.alive < b.n * 0.25 && !b.collapsed) { b.collapsed = true; this.ev.fallen(b); }
  }
  private drop(b: Building, cells: number[]) {
    let px = 0, pz = 0; const atts: Attach[] = [];
    for (const i of cells) { b.state[i] = 2; b.alive--; const c = b.center(i, _v); px += c.x; pz += c.z; }
    px /= cells.length; pz /= cells.length;
    for (let k = b.atts.length - 1; k >= 0; k--) if (b.atts[k].cells.some((c) => cells.includes(c))) atts.push(...b.atts.splice(k, 1));
    // lean towards the side that lost its support
    const dx = px - b.x + srnd(1), dz = pz - b.z + srnd(1), l = Math.hypot(dx, dz) || 1;
    this.falling.push({ b, cells, atts, delay: cells.length > 3 ? 0.35 : 0.08, y: 0, vy: 0, tilt: 0, tiltV: rnd(0.01, 0.05) * (cells.length > 6 ? 1 : 3), ax: dz / l, az: -dx / l, px, pz, dirty: true });
    const c = b.center(cells[0], _v); this.ev.sound(cells.length > 5 ? 'collapse' : 'creak', px, c.y, pz, clamp(cells.length / 14, 0.4, 1)); this.ev.changed(b);
    if (cells.length > 4) for (let k = 0; k < Math.min(10, cells.length); k++) this.fx.dust(b.center(cells[(k * 7) % cells.length]), 2, 2.4, 0xd8ccba, 2);
  }

  /** World position of a falling cell. */
  private fallPos(f: Falling, c: Vector3) {
    if (f.tilt) { _q.setFromAxisAngle(_a.set(f.ax, 0, f.az), f.tilt); c.x -= f.px; c.z -= f.pz; c.y -= f.b.y; c.applyQuaternion(_q); c.x += f.px; c.z += f.pz; c.y += f.b.y; } c.y += f.y; return c;
  }
  update(dt: number) {
    for (let fi = this.falling.length - 1; fi >= 0; fi--) {
      const f = this.falling[fi], b = f.b; if (f.delay > 0) { f.delay -= dt; f.tilt += f.tiltV * dt * 0.4; f.dirty = true; continue; }
      f.vy = Math.min(26, f.vy + 11 * dt); f.y -= f.vy * dt; f.tiltV += 0.05 * dt; f.tilt += f.tiltV * dt; f.dirty = true; let hits = 0;
      for (let k = f.cells.length - 1; k >= 0; k--) {
        const i = f.cells[k], c = this.fallPos(f, b.center(i)), bot = c.y - b.ch / 2; let g = this.groundY(c.x, c.z); const s = this.surface(c.x, c.z, bot + b.ch * 0.8); if (s > g) g = s;
        if (bot > g + 0.2) continue;
        // this section hits the ground and bursts
        f.cells.splice(k, 1); b.state[i] = 0; hits++; this.vanish(b, i); const at = new Vector3(c.x, g + 0.5, c.z);
        if (hits < 9) { this.debrisAt(b, at, undefined, 4); this.fx.dust(at, 4, 3.6, 0xd4c8b5, 8); if (hits < 4) this.fx.smoke(at, 1, 3, 0xb5aca6, 1.5); }
        this.ev.crush(c.x, g, c.z, Math.max(b.cw, b.cd) * 0.62, 5 + f.vy * 0.9); if (s >= g) { const l = this.near(c.x, c.z, 0.5, []); for (const o of l) { const lx = o.lx(c.x, c.z), lz = o.lz(c.x, c.z); if (Math.abs(lx) < o.hx && Math.abs(lz) < o.hz) { const a = clamp(((lx + o.hx) / o.cw) | 0, 0, o.nx - 1), z = clamp(((lz + o.hz) / o.cd) | 0, 0, o.nz - 1); for (let j = o.ny - 1; j >= 0; j--) { const q = o.idx(a, j, z); if (o.state[q] === 1) { this.damageCell(o, q, 14 + f.vy * 2.2); break; } } } } }
        if (g < this.groundY(c.x, c.z) + 0.6 + this.rubbleAt(c.x, c.z)) this.pile(b, c.x, c.z);
        for (let q = f.atts.length - 1; q >= 0; q--) if (f.atts[q].cells.includes(i)) { const a = f.atts[q]; const it = a.set.get(a.h); this.fx.burst(new Vector3(it.x, it.y, it.z), 3, 0.8, a.color, 5, 1); a.set.hide(a.h); f.atts.splice(q, 1); }
      }
      if (hits) { f.vy *= Math.max(0.55, 1 - hits * 0.06); if (Math.random() < 0.5) this.ev.sound('brick', f.px, b.y, f.pz, 0.8); }
      if (!f.cells.length) { this.falling.splice(fi, 1); this.ev.changed(b); }
    }
  }
  /** Copies falling transforms to the GPU (once per drawn frame). */
  sync() {
    for (const f of this.falling) {
      if (!f.dirty) continue; f.dirty = false; const b = f.b, t = this.batches[b.batch]; if (!t) continue; _q.setFromAxisAngle(_a.set(f.ax, 0, f.az), f.tilt); _q2.multiplyQuaternions(_q, b.q);
      for (const i of f.cells) { const n = b.inst[i] * 4, c = this.fallPos(f, b.center(i, _v)); t.a[0].array[n] = c.x; t.a[0].array[n + 1] = c.y; t.a[0].array[n + 2] = c.z; (t.a[1].array as Float32Array).set([_q2.x, _q2.y, _q2.z, _q2.w], n); this.touch(t, 0, n / 4); this.touch(t, 1, n / 4); }
      for (const a of f.atts) { const it = a.set.get(a.h) as ReturnType<InstSet['get']> & { by?: number }; if (it.by === undefined) it.by = it.y; it.y = it.by + f.y; a.set.update(a.h); }
    }
  }
  private mk(x: number, z: number) { return Math.floor((x + HO) / 12) * 1000 + Math.floor((z + HO) / 12); }
  private pile(b: Building, x: number, z: number) {
    let m = this.mounds.find((q) => q.b === b.id && Math.hypot(q.x - x, q.z - z) < 4.6);
    if (!m) { const col = b.spec.wall; m = { x: x + srnd(0.8), z: z + srnd(0.8), y: this.groundY(x, z), r: 4.4, h: 0.7, handle: 0, b: b.id, color: col }; this.mounds.push(m); m.handle = this.rubble.add(m.x, m.y - 0.15, m.z, rnd(6.28), m.r, m.h, m.r, col);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = this.mk(m.x + i * m.r * 1.3, m.z + j * m.r * 1.3), l = this.moundHash.get(k); if (l) { if (!l.includes(m)) l.push(m); } else this.moundHash.set(k, [m]); }
    } else if (m.h < 2.5) { m.h += 0.32; m.r = Math.min(5.6, m.r + 0.12); const it = this.rubble.get(m.handle); it.sx = it.sz = m.r; it.sy = m.h; this.rubble.update(m.handle); }
  }
  dispose() { for (const b of this.batches) b.geo.dispose(); }
}
