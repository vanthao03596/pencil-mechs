import { Group, Mesh, Vector3, type BufferGeometry, type RawShaderMaterial } from 'three';
import { clamp01, lerpAngle, rayBox, rnd } from '../core/math';
import { castShadow, stdMaterial } from '../gfx/renderer';
import { GeoBuilder } from '../gfx/geo';
import type { Battle } from '../game/battle';
import { Unit, type HitInfo } from '../game/unit';

const geos = new Map<string, BufferGeometry>();
export const geoFor = (key: string, make: (g: GeoBuilder) => void) => { let g = geos.get(key); if (!g) { const b = new GeoBuilder(); make(b); g = b.build(); geos.set(key, g); } return g; };

/** A simple machine with one pool of hit points and an upright hit box. */
export abstract class Machine extends Unit {
  hp = 20; maxHp = 20; hitBy: Unit | null = null; flash = 0; yaw = 0; oldYaw = 0; half: [number, number, number] = [1.5, 1.2, 2.5]; mats: RawShaderMaterial[] = []; deadT = 0; hot = false; protected smokeT = 0; protected color = 0x7b7f6a;
  constructor(b: Battle, public model: string, x: number, z: number, yaw: number, team: 0 | 1, hp: number) { super(b); this.team = team; this.hp = this.maxHp = hp; this.yaw = this.oldYaw = yaw; this.pos.set(x, b.world.surface(x, z, 1e6), z); this.prev.copy(this.pos); }
  protected mesh(key: string, make: (g: GeoBuilder) => void, parent: Group = this.root, line = 1) { if (this.battle.headless) return new Group() as unknown as Mesh; const m = stdMaterial({ line }); this.mats.push(m); const o = castShadow(new Mesh(geoFor(key, make), m)); parent.add(o); return o; }
  override get health() { return clamp01(this.hp / this.maxHp); }
  override ray(o: Vector3, d: Vector3, maxT: number, fat: number): number {
    const [hx, hh, hz] = this.half, px = o.x - this.pos.x, py = o.y - this.pos.y, pz = o.z - this.pos.z, r = Math.hypot(hx, hh * 2, hz) + 2, tca = -(px * d.x + py * d.y + pz * d.z); if (px * px + py * py + pz * pz - tca * tca > r * r || tca < -r) return -1;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return rayBox(px * c - pz * s, py, px * s + pz * c, d.x * c - d.z * s, d.y, d.x * s + d.z * c, -hx - fat, -fat, -hz - fat, hx + fat, hh * 2 + fat, hz + fat, maxT);
  }
  override damage(n: number, hit: HitInfo) {
    if (!this.alive) return; if (hit.from) { this.hitBy = hit.from; if (hit.from.team !== this.team) this.battle.countDamage(hit.from, this, Math.min(n, this.hp)); } this.hp -= n; this.flash = 1; this.onHit(n, hit); if (this.hp <= 0) this.die(hit);
  }
  protected onHit(_n: number, _h: HitInfo) {}
  die(hit: HitInfo) { if (!this.alive) return; this.alive = false; this.hp = 0; this.onDie(hit); this.battle.killed(this); }
  protected onDie(_h: HitInfo) { const p = this.aimPoint(new Vector3()); this.battle.bigBang(p, 1.3, 10, null, this); this.battle.fx.burst(p, 10, 0.7, this.color, 11, 1); }
  /** Squashed into the ground. */
  override crushedBy(m: Unit) { if (!this.alive) return; this.hitBy = m; const p = this.aimPoint(new Vector3()); this.alive = false; this.hp = 0; this.flat = 1; this.battle.fx.sparks(p, 16); this.battle.fx.burst(p, 8, 0.6, this.color, 7, 1); this.battle.fx.smoke(p, 4, 1.4); this.battle.fx.explosion(p, 0.7); this.battle.sound.play('crush', p.x, p.y, p.z, 1, 0.7); this.battle.killed(this); this.battle.event('stomped', this); }
  flat = 0;
  protected tail(dt: number) { // burning wreck
    this.flash = Math.max(0, this.flash - dt * 5); const bt = this.battle; this.smokeT -= dt; if (this.smokeT > 0) return; this.smokeT = 0.15;
    if (!this.alive) { this.deadT += 0.15; if (this.deadT < 40 && Math.random() < 0.6) { const p = new Vector3(this.pos.x + rnd(-1, 1), this.pos.y + this.half[1] * (this.flat ? 0.3 : 1), this.pos.z + rnd(-1, 1)); bt.fx.smoke(p, 1, 1.1, 0x4d4952, 2.8, 0.4, 2.4); if (this.deadT < 24) bt.fx.fire(p, 1, 1.1); } } else if (this.health < 0.45 && Math.random() < 0.5) bt.fx.smoke(this.aimPoint(new Vector3()), 1, 0.7, 0x77727a, 2.4, 0.4, 1.5);
  }
  protected place(alpha: number) { this.root.position.lerpVectors(this.prev, this.pos, alpha); this.root.rotation.y = lerpAngle(this.oldYaw, this.yaw, alpha); if (this.flat) this.root.scale.set(1.12, 0.22, 1.08); for (const m of this.mats) { m.uniforms.uFlash.value = this.flash * 0.5; m.uniforms.uDamage.value = this.alive ? (1 - this.health) * 0.7 : 0.85; } }
  render(alpha: number, _dt: number) { this.place(alpha); }
}
