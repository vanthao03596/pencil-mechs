import { BufferAttribute, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, Vector3 } from 'three';
import { rawMaterial, stdMaterial, type Light } from './renderer';
import { beamFrag, beamVert, partFrag, partVert } from './shaders';
import { GeoBuilder } from './geo';
import { InstSet } from './instances';
import { rnd, srnd, TAU, clamp } from '../core/math';

const MAXP = 2600, MAXB = 620;
export const enum P { Smoke = 0, Flame = 1, Spark = 2, Dust = 3, Chip = 4, Ring = 5, Zap = 6, Fleck = 7 }

interface Beam { a: Vector3; b: Vector3; w0: number; w1: number; col: number; kind: number; life: number; max: number; seed: number; }
interface Flash { pos: Vector3; radius: number; color: Vector3; power: number; life: number; max: number; }
interface Deb { h: number; vx: number; vy: number; vz: number; ax: number; ay: number; az: number; spin: number; life: number; rest: boolean; size: number; }

const Z = new Vector3(), _q = new Quaternion(), _ax = new Vector3();
const rgb = (h: number) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

/** Everything short-lived: smoke, fire, sparks, beams, flying bricks, footprints, light flashes. */
export class Effects {
  group = new Group();
  /** Off while the simulation is fast-forwarded without a picture. */
  enabled = true;
  private n = 0;
  private f = new Float32Array(MAXP * 20); // x y z vx vy vz s0 s1 life max kind seed rot vrot r g b stretch drag grav
  private line = new Float32Array(MAXP);
  private iA: InstancedBufferAttribute; private iB: InstancedBufferAttribute; private iC: InstancedBufferAttribute; private iV: InstancedBufferAttribute; private pg: InstancedBufferGeometry;
  beams: Beam[] = []; private bA: InstancedBufferAttribute; private bB: InstancedBufferAttribute; private bC: InstancedBufferAttribute; private bV: InstancedBufferAttribute; private bg: InstancedBufferGeometry;
  private flashes: Flash[] = [];
  private debris: Deb[] = []; private debSet: InstSet; private chipSet: InstSet; prints: InstSet; private craters: InstSet;
  /** Beams redrawn every frame (searchlights, tracers). */
  frameBeams: Beam[] = [];
  ground: (x: number, z: number, y: number) => number = () => 0;
  wind = new Vector3(0.7, 0, 0.3);

  constructor() {
    const quad = () => new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3);
    const at = (n: number) => { const a = new InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(DynamicDrawUsage); return a; };
    this.pg = new InstancedBufferGeometry(); this.pg.setAttribute('position', quad());
    this.iA = at(MAXP); this.iB = at(MAXP); this.iC = at(MAXP); this.iV = at(MAXP);
    this.pg.setAttribute('iA', this.iA); this.pg.setAttribute('iB', this.iB); this.pg.setAttribute('iC', this.iC); this.pg.setAttribute('iV', this.iV); this.pg.instanceCount = 0;
    const pm = new Mesh(this.pg, rawMaterial(partVert, partFrag, {}, true)); pm.frustumCulled = false; this.group.add(pm);
    this.bg = new InstancedBufferGeometry(); this.bg.setAttribute('position', quad());
    this.bA = at(MAXB); this.bB = at(MAXB); this.bC = at(MAXB); this.bV = at(MAXB);
    this.bg.setAttribute('iA', this.bA); this.bg.setAttribute('iB', this.bB); this.bg.setAttribute('iC', this.bC); this.bg.setAttribute('iV', this.bV); this.bg.instanceCount = 0;
    const bm = new Mesh(this.bg, rawMaterial(beamVert, beamFrag, {}, true)); bm.frustumCulled = false; this.group.add(bm);

    const brick = new GeoBuilder(); brick.color(0xff00ff).frustum(1, 1, 0.8, 0.7, 1, 0, 0, 0, 0, 0, 0, 0.06, -0.05);
    this.debSet = new InstSet(brick.build(), stdMaterial({ inst: true }), { capacity: 420 });
    const chip = new GeoBuilder(); chip.color(0xff00ff).frustum(1, 0.5, 0.4, 0.9, 0.22, 0, 0, 0, 0, 0, 0, 0.1, 0);
    this.chipSet = new InstSet(chip.build(), stdMaterial({ inst: true, line: 0.67 }), { capacity: 420, shadow: false });
    const pr = new GeoBuilder(); // a big square foot with a toe bar
    pr.group(3).color(0xff00ff).weight(0.33).box(1, 0.02, 0.62, 0, 0, -0.12).box(0.3, 0.02, 0.3, -0.34, 0, 0.36).box(0.3, 0.02, 0.3, 0, 0, 0.39).box(0.3, 0.02, 0.3, 0.34, 0, 0.36);
    this.prints = new InstSet(pr.build(), stdMaterial({ inst: true, bias: true, solid: 0.72, layer: 0 }), { capacity: 700, shadow: false });
    const cr = new GeoBuilder(); cr.group(5).color(0x4d453f).weight(0.33);
    const pts: [number, number][] = []; for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU, r = i % 2 ? 1 : 0.72; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    cr.prism(pts, 0.02, 0, 0, 0, Math.PI / 2);
    this.craters = new InstSet(cr.build(), stdMaterial({ inst: true, bias: true, solid: 0.9, layer: 1 }), { capacity: 160, shadow: false });
    this.group.add(this.debSet.group, this.chipSet.group, this.prints.group, this.craters.group);
  }

  part(kind: P, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, col: number, o: { drag?: number; grav?: number; stretch?: number; line?: number; spin?: number } = {}) {
    if (!this.enabled) return;
    let i = this.n; if (i >= MAXP) { i = (Math.random() * MAXP) | 0; } else this.n++;
    const k = i * 20, c = rgb(col);
    this.f.set([x, y, z, vx, vy, vz, s0, s1, 0, life, kind, Math.random(), rnd(TAU), o.spin ?? srnd(0.6), c[0], c[1], c[2], o.stretch ?? 0, o.drag ?? 0.8, o.grav ?? 0], k);
    this.line[i] = o.line ?? 0.67;
  }

  flash(pos: Vector3, radius: number, col: number, power: number, life: number) {
    if (!this.enabled) return; if (this.flashes.length > 24) this.flashes.shift();
    const c = rgb(col); this.flashes.push({ pos: pos.clone(), radius, color: new Vector3(c[0], c[1], c[2]), power, life, max: life });
  }

  smoke(p: Vector3, n: number, size: number, col = 0x6d6870, up = 2.2, spread = 0.6, life = 2.6) {
    for (let i = 0; i < n; i++) this.part(P.Smoke, p.x + srnd(size * spread), p.y + rnd(size * 0.4), p.z + srnd(size * spread), srnd(0.9) + this.wind.x, rnd(up * 0.6, up * 1.3), srnd(0.9) + this.wind.z, size * rnd(0.35, 0.6), size * rnd(1, 1.7), life * rnd(0.7, 1.3), col, { drag: 0.5 });
  }
  fire(p: Vector3, n: number, size: number, up = 3) {
    for (let i = 0; i < n; i++) this.part(P.Flame, p.x + srnd(size * 0.5), p.y + rnd(size * 0.3), p.z + srnd(size * 0.5), srnd(0.7), rnd(up * 0.5, up), srnd(0.7), size * rnd(0.5, 0.9), size * rnd(0.15, 0.4), rnd(0.35, 0.8), 0xff9020);
  }
  dust(p: Vector3, n: number, size: number, col = 0xd9c7a4, speed = 3) {
    for (let i = 0; i < n; i++) { const a = rnd(TAU), v = rnd(0.3, 1) * speed; this.part(P.Dust, p.x + Math.cos(a) * size * 0.35, p.y + rnd(0.1, 0.4) * size, p.z + Math.sin(a) * size * 0.35, Math.cos(a) * v, rnd(0.3, 1.2), Math.sin(a) * v, size * rnd(0.3, 0.5), size * rnd(0.8, 1.35), rnd(0.8, 1.7), col, { drag: 1.9, line: 0.33 }); }
  }
  sparks(p: Vector3, n: number, dir: Vector3 = Z, col = 0xffa030, speed = 12, size = 0.13) {
    for (let i = 0; i < n; i++) this.part(P.Spark, p.x, p.y, p.z, dir.x * speed * 0.4 + srnd(speed * 0.6), dir.y * speed * 0.4 + rnd(-0.1, 0.8) * speed * 0.6, dir.z * speed * 0.4 + srnd(speed * 0.6), size, size * 0.3, rnd(0.18, 0.5), col, { grav: 14, stretch: 4, drag: 0.4 });
  }
  /** The big one. scale 1 is about a cannon shell. */
  explosion(p: Vector3, scale = 1, smoke = true) {
    if (!this.enabled) return;
    this.flash(p, 16 * Math.sqrt(scale), 0xffb050, 1.5, 0.35);
    const n = Math.round(7 + 6 * scale);
    for (let i = 0; i < n; i++) { const a = rnd(TAU), e = rnd(-0.2, 1), v = rnd(2, 7) * Math.sqrt(scale); this.part(P.Flame, p.x, p.y, p.z, Math.cos(a) * v, e * v + 1, Math.sin(a) * v, rnd(0.6, 1.1) * scale, rnd(1.3, 2.2) * scale, rnd(0.25, 0.6), 0xff9020, { drag: 3.5 }); }
    this.part(P.Flame, p.x, p.y, p.z, 0, 0.5, 0, 1.6 * scale, 2.9 * scale, 0.28, 0xff9020, { drag: 4 });
    if (smoke) for (let i = 0; i < n; i++) { const a = rnd(TAU), v = rnd(1, 4) * Math.sqrt(scale); this.part(P.Smoke, p.x + srnd(scale * 0.5), p.y + rnd(scale), p.z + srnd(scale * 0.5), Math.cos(a) * v, rnd(1, 4), Math.sin(a) * v, rnd(0.5, 1) * scale, rnd(1.6, 2.8) * scale, rnd(1, 2.4), i % 3 ? 0x5f5a63 : 0x8b8488, { drag: 1.5 }); }
    this.sparks(p, Math.round(8 + 8 * scale), Z, 0xffb040, 15 * Math.sqrt(scale), 0.16);
  }
  muzzle(p: Vector3, d: Vector3, scale: number) {
    if (!this.enabled) return;
    this.flash(p, 13 * scale, 0xffc060, 0.9, 0.09);
    this.part(P.Flame, p.x + d.x * scale * 0.7, p.y + d.y * scale * 0.7, p.z + d.z * scale * 0.7, d.x * 5, d.y * 5, d.z * 5, scale * 0.75, scale * 0.5, 0.09, 0xffc040);
    this.part(P.Flame, p.x + d.x * scale * 1.5, p.y + d.y * scale * 1.5, p.z + d.z * scale * 1.5, d.x * 9, d.y * 9, d.z * 9, scale * 0.45, scale * 0.25, 0.08, 0xffc040);
    if (scale > 0.7) for (let i = 0; i < 4; i++) this.part(P.Smoke, p.x + d.x * i * 0.6, p.y + d.y * i * 0.6, p.z + d.z * i * 0.6, d.x * 6 + srnd(1), d.y * 6 + rnd(0.4, 1.4), d.z * 6 + srnd(1), scale * 0.35, scale * rnd(0.8, 1.3), rnd(0.5, 1), 0xb9b2ae, { drag: 3 });
  }
  jet(p: Vector3, scale: number) {
    this.part(P.Flame, p.x + srnd(0.2), p.y, p.z + srnd(0.2), srnd(1), rnd(-14, -9), srnd(1), scale * rnd(0.5, 0.8), scale * 0.25, rnd(0.12, 0.24), 0xffb040);
    if (Math.random() < 0.4) this.part(P.Smoke, p.x, p.y - 1.5, p.z, srnd(1.5), rnd(-6, -3), srnd(1.5), scale * 0.4, scale * rnd(0.9, 1.6), rnd(0.6, 1.2), 0xd0c8c0, { drag: 2 });
  }
  splash(p: Vector3, s: number) { for (let i = 0; i < 9; i++) { const a = rnd(TAU), v = rnd(1, 4) * s; this.part(P.Smoke, p.x, p.y + 0.2, p.z, Math.cos(a) * v, rnd(3, 7) * s, Math.sin(a) * v, 0.25 * s, 0.6 * s, rnd(0.4, 0.8), 0xcfe3ee, { grav: 11, drag: 0.4 }); } }
  ring(p: Vector3, size: number, col = 0xe8dcc0) { this.part(P.Ring, p.x, p.y + 0.25, p.z, 0, 0, 0, size * 0.3, size, 0.55, col, { drag: 0, line: 0 }); }
  zap(p: Vector3, size: number, n = 3) { for (let i = 0; i < n; i++) this.part(P.Zap, p.x + srnd(size), p.y + srnd(size), p.z + srnd(size), srnd(2), srnd(2), srnd(2), size * rnd(0.3, 0.7), size * 0.2, rnd(0.08, 0.2), 0x6db8ff, { line: 1 }); }
  steam(p: Vector3, n = 1, s = 1) { for (let i = 0; i < n; i++) this.part(P.Smoke, p.x + srnd(s), p.y, p.z + srnd(s), srnd(1), rnd(2, 5), srnd(1), 0.3 * s, rnd(0.9, 1.5) * s, rnd(0.6, 1.3), 0xe6e2da, { drag: 1 }); }

  chunk(p: Vector3, v: Vector3, size: number, col: number, big = true) {
    if (!this.enabled) return;
    const set = big ? this.debSet : this.chipSet;
    _q.setFromAxisAngle(_ax.set(srnd(), srnd(), srnd()).normalize(), rnd(TAU));
    const h = set.add(p.x, p.y, p.z, 0, size * rnd(0.6, 1.2), size * rnd(0.4, 0.9), size * rnd(0.6, 1.1), col, Math.random(), _q);
    const i = this.debris.findIndex((d) => d.h === (big ? h : -h - 1)); if (i >= 0) this.debris.splice(i, 1);
    this.debris.push({ h: big ? h : -h - 1, vx: v.x, vy: v.y, vz: v.z, ax: srnd(), ay: srnd(), az: srnd(), spin: rnd(2, 9), life: rnd(14, 30), rest: false, size });
  }
  /** Pieces thrown out of a broken thing. */
  burst(p: Vector3, n: number, size: number, col: number, speed: number, spread = 1, big = true) {
    if (!this.enabled) return;
    for (let i = 0; i < n; i++) this.chunk(new Vector3(p.x + srnd(spread), p.y + srnd(spread), p.z + srnd(spread)), new Vector3(srnd(speed), rnd(-0.1, 1) * speed, srnd(speed)), size * rnd(0.5, 1.2), col, big);
  }

  beam(a: Vector3, b: Vector3, width: number, col: number, life: number, kind = 0) {
    if (!this.enabled) return; if (this.beams.length > 120) this.beams.shift();
    this.beams.push({ a: a.clone(), b: b.clone(), w0: width, w1: width, col, kind, life, max: life, seed: Math.random() });
  }
  frameBeam(a: Vector3, b: Vector3, w0: number, w1: number, col: number, kind: number, seed: number) { if (this.enabled && this.frameBeams.length < 480) this.frameBeams.push({ a, b, w0, w1, col, kind, life: 1, max: 1, seed }); }

  footprint(p: Vector3, q: Quaternion, w: number, l: number, col: number) { if (this.enabled) this.prints.add(p.x, p.y + 0.04, p.z, 0, w, 1, l, col, 0, q); }
  crater(p: Vector3, r: number, normal: Vector3) { if (!this.enabled) return; _q.setFromUnitVectors(_ax.set(0, 1, 0), normal); this.craters.add(p.x, p.y + 0.05, p.z, 0, r, 1, r, 0xffffff, 0, _q); }

  update(dt: number) {
    const f = this.f; let i = 0;
    while (i < this.n) {
      const k = i * 20; f[k + 8] += dt;
      if (f[k + 8] >= f[k + 9]) { this.n--; if (i !== this.n) { f.copyWithin(k, this.n * 20, this.n * 20 + 20); this.line[i] = this.line[this.n]; } continue; }
      const dr = Math.exp(-f[k + 18] * dt); f[k + 3] *= dr; f[k + 4] = f[k + 4] * dr - f[k + 19] * dt; f[k + 5] *= dr;
      f[k] += f[k + 3] * dt; f[k + 1] += f[k + 4] * dt; f[k + 2] += f[k + 5] * dt; f[k + 12] += f[k + 13] * dt; i++;
    }
    for (let j = this.beams.length - 1; j >= 0; j--) if ((this.beams[j].life -= dt) <= 0) this.beams.splice(j, 1);
    for (let j = this.flashes.length - 1; j >= 0; j--) if ((this.flashes[j].life -= dt) <= 0) this.flashes.splice(j, 1);
    for (let j = this.debris.length - 1; j >= 0; j--) {
      const d = this.debris[j], set = d.h >= 0 ? this.debSet : this.chipSet, h = d.h >= 0 ? d.h : -d.h - 1; d.life -= dt;
      if (d.life <= 0) { set.hide(h); this.debris.splice(j, 1); continue; }
      if (d.rest) continue;
      const it = set.get(h); d.vy -= 13 * dt; it.x += d.vx * dt; it.y += d.vy * dt; it.z += d.vz * dt;
      _q.setFromAxisAngle(_ax.set(d.ax, d.ay, d.az).normalize(), d.spin * dt); it.q.premultiply(_q);
      const g = this.ground(it.x, it.z, it.y + 1) + it.sy * 0.4;
      if (it.y < g) { it.y = g; if (Math.abs(d.vy) < 2.2) d.rest = true; d.vy = Math.abs(d.vy) * 0.28; d.vx *= 0.5; d.vz *= 0.5; d.spin *= 0.45; }
      set.update(h);
    }
  }

  /** Uploads particles; light flashes are appended to the light list. */
  draw(lights: Light[]) {
    const f = this.f, n = this.n, A = this.iA.array as Float32Array, B = this.iB.array as Float32Array, Cc = this.iC.array as Float32Array, W = this.iV.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const k = i * 20, j = i * 4, t = f[k + 8] / f[k + 9], e = 1 - (1 - t) * (1 - t);
      A[j] = f[k]; A[j + 1] = f[k + 1]; A[j + 2] = f[k + 2]; A[j + 3] = f[k + 6] + (f[k + 7] - f[k + 6]) * e;
      B[j] = f[k + 10]; B[j + 1] = t; B[j + 2] = f[k + 11]; B[j + 3] = f[k + 12];
      Cc[j] = f[k + 14]; Cc[j + 1] = f[k + 15]; Cc[j + 2] = f[k + 16]; Cc[j + 3] = f[k + 17];
      W[j] = f[k + 3]; W[j + 1] = f[k + 4]; W[j + 2] = f[k + 5]; W[j + 3] = this.line[i];
    }
    this.pg.instanceCount = n; for (const a of [this.iA, this.iB, this.iC, this.iV]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(4, n * 4)); a.needsUpdate = true; }
    let m = 0;
    for (const list of [this.beams, this.frameBeams]) for (const b of list) {
      if (m >= MAXB) break; const j = m * 4, c = rgb(b.col), t = 1 - b.life / b.max, w = b.kind === 0 ? 1 - t * 0.5 : 1;
      this.bA.array.set([b.a.x, b.a.y, b.a.z, b.w0 * w], j); this.bB.array.set([b.b.x, b.b.y, b.b.z, b.w1 * w], j); this.bC.array.set([c[0], c[1], c[2], b.kind], j); this.bV.array.set([b.seed, b.kind === 0 ? clamp(t * 1.3 - 0.3, 0, 1) : 0, 0, 0], j); m++;
    }
    this.frameBeams.length = 0;
    this.bg.instanceCount = m; for (const a of [this.bA, this.bB, this.bC, this.bV]) a.needsUpdate = true;
    for (const l of this.flashes) lights.push({ pos: l.pos, radius: l.radius, color: l.color, power: l.power * (l.life / l.max) });
  }
  clear() { this.n = 0; this.beams.length = 0; this.flashes.length = 0; this.debris.length = 0; }
  dispose() { this.pg.dispose(); this.bg.dispose(); this.debSet.dispose(); this.chipSet.dispose(); this.prints.dispose(); this.craters.dispose(); }
}
