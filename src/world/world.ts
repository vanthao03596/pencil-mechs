import { Group, Vector3 } from 'three';
import { Effects } from '../gfx/effects';
import type { Env } from '../gfx/renderer';
import { Buildings, type Building, type CollapseEvents } from './buildings';
import { Nav } from './nav';
import { Props } from './props';
import { HALF, Terrain, type Surface } from './terrain';
import { clamp } from '../core/math';

export interface SoundSink { play(name: string, x: number, y: number, z: number, vol?: number, rate?: number): void; }
export interface WorldHit { t: number; kind: 'none' | 'ground' | 'building' | 'water'; b?: Building; cell?: number; nx: number; ny: number; nz: number; }

const _p = new Vector3();

export class World {
  group = new Group();
  fx = new Effects();
  terrain!: Terrain; buildings!: Buildings; props!: Props; nav!: Nav; env!: Env;
  map = '';
  /** Named places that missions refer to. */
  spots: Record<string, [number, number]> = {};
  surfaceAt: (x: number, z: number) => Surface = () => 'grass';
  crush: CollapseEvents['crush'] = () => {};
  onFallen: (b: Building) => void = () => {};
  navDirty: Building[] = [];
  hit: WorldHit = { t: 0, kind: 'none', nx: 0, ny: 1, nz: 0 };
  constructor(public sound: SoundSink) {
    this.props = new Props(this.fx, (k, x, y, z, v) => this.sound.play(k, x, y, z, v));
    this.fx.ground = (x, z, y) => this.surface(x, z, y);
  }
  initBuildings() {
    this.buildings = new Buildings(this.fx, this.props.set('mound'), {
      crush: (x, y, z, r, d) => { this.props.trample(x, z, r, 0, 0, true); this.crush(x, y, z, r, d); },
      sound: (k, x, y, z, v) => this.sound.play(k, x, y, z, v),
      changed: (b) => { if (!this.navDirty.includes(b)) this.navDirty.push(b); },
      fallen: (b) => this.onFallen(b),
    }, (x, z) => this.terrain.height(x, z));
  }
  finish() {
    this.group.add(this.terrain.build(), this.buildings.finish()); this.props.finish(); this.group.add(this.props.group, this.fx.group);
    this.nav = new Nav((x, z) => this.blockedForWalking(x, z)); this.nav.rebuild();
  }
  private blockedForWalking(x: number, z: number) {
    const h = this.terrain.height(x, z);
    for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) if (Math.abs(this.terrain.height(x + a, z + b) - h) > 3.3) return true;
    if (this.terrain.waterDepth(x, z) > 3.4) return true;
    for (const [a, b] of [[0, 0], [2, 2], [-2, 2], [2, -2], [-2, -2]]) if (this.buildings.surface(x + a, z + b, 1e9) > h + 2.6) return true;
    return false;
  }

  /** Terrain plus rubble. */
  ground(x: number, z: number) { return this.terrain.height(x, z) + this.buildings.rubbleAt(x, z); }
  /** Highest thing to stand on that is not above yRef. */
  surface(x: number, z: number, yRef: number) { const g = this.ground(x, z), s = this.buildings.surface(x, z, yRef); return s > g ? s : g; }
  onRoof(x: number, z: number, y: number) { return this.buildings.surface(x, z, y + 0.5) > this.ground(x, z) + 1; }

  raycast(o: Vector3, d: Vector3, maxT: number): WorldHit {
    const h = this.hit; h.kind = 'none'; h.t = maxT; h.b = undefined;
    if (this.buildings.raycast(o, d, maxT)) { const b = this.buildings.hit; h.t = b.t; h.kind = 'building'; h.b = b.b; h.cell = b.cell; h.nx = b.nx; h.ny = b.ny; h.nz = b.nz; }
    // terrain march
    let t = 0, y = o.y, prev = 0; const wl = this.terrain.waterLevel; const T = h.t;
    while (t < T) {
      const x = o.x + d.x * t, z = o.z + d.z * t; y = o.y + d.y * t; const g = this.terrain.height(x, z), c = y - g;
      if (c <= 0) { let a = prev, b = t; for (let i = 0; i < 7; i++) { const m = (a + b) / 2; if (o.y + d.y * m > this.terrain.height(o.x + d.x * m, o.z + d.z * m)) a = m; else b = m; } h.t = b; h.kind = 'ground'; this.terrain.normal(o.x + d.x * b, o.z + d.z * b, _p); h.nx = _p.x; h.ny = _p.y; h.nz = _p.z; break; }
      if (d.y >= 0 && c > 70) break; prev = t; t += clamp(c * 0.6, 0.8, 30);
    }
    if (d.y < 0 && o.y > wl) { const w = (wl - o.y) / d.y; if (w < h.t) { h.t = w; h.kind = 'water'; h.nx = 0; h.ny = 1; h.nz = 0; } }
    return h;
  }
  /** Is there a clear line between two points? */
  los(a: Vector3, b: Vector3): boolean {
    _d.subVectors(b, a); const l = _d.length(); _d.divideScalar(l || 1); return this.raycast(a, _d, l - 0.5).kind === 'none';
  }
  update(dt: number) {
    this.buildings.update(dt); this.props.update(dt); this.fx.update(dt);
    if (this.navDirty.length) { const b = this.navDirty.shift()!; if (!this.buildings.falling.some((f) => f.b === b)) this.nav.rebuild(b.x - b.radius - 4, b.z - b.radius - 4, b.x + b.radius + 4, b.z + b.radius + 4); else this.navDirty.push(b); }
  }
  inside(x: number, z: number, m = 0) { return Math.abs(x) < HALF - 14 - m && Math.abs(z) < HALF - 14 - m; }
  dispose() { this.terrain.dispose(); this.buildings.dispose(); this.props.dispose(); this.fx.dispose(); }
}
const _d = new Vector3();
