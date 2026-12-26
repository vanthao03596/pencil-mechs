import { Group, Quaternion, Vector3 } from 'three';
import { TAU, clamp, clamp01, hash2, rnd, srnd } from '../core/math';
import { GeoBuilder } from '../gfx/geo';
import { decal } from '../gfx/atlas';
import { castShadow, stdDepth, stdMaterial, type Light } from '../gfx/renderer';
import { P } from '../gfx/effects';
import { Mech } from '../mech/mech';
import { WEAPONS } from '../mech/defs';
import type { World, SoundSink } from '../world/world';
import { Unit, type HitInfo } from './unit';
import { Mesh, type BufferGeometry } from 'three';

export { Unit } from './unit';
export interface Shot { p: Vector3; prev: Vector3; d: Vector3; v: number; dmg: number; splash: number; left: number; from: Unit; kind: 'bullet' | 'shell' | 'heavy' | 'missile' | 'bolt'; target: Unit | null; goal: Vector3; age: number; seed: number; dead: boolean; near: number; whiz: boolean; }
export interface Crate { p: Vector3; kind: 'repair' | 'ammo'; mesh: Mesh | null; vy: number; age: number; gone: boolean; }
interface Loose { g: Group; p: Vector3; q: Quaternion; v: Vector3; ax: Vector3; w: number; rest: boolean; smoke: number; }
export interface Hurt { dir: number; t: number; power: number; }
export interface Stats { dealt: number; taken: number; kills: number; mechs: number; crushed: number; shots: number; hits: number; value: number; lost: number; }

const UP = new Vector3(0, 1, 0), _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _q = new Quaternion();
const DUST: Record<string, number> = { grass: 0xd3c69c, snow: 0xf2f5f9, sand: 0xe8b782, asphalt: 0xcfc8bd, stone: 0xd8cdbb, water: 0xcfe3ee };
const PRINT: Record<string, number> = { grass: 0x8d8350, snow: 0xa3b4cd, sand: 0xc07f4a, asphalt: 0x89838a, stone: 0xa0917f, water: 0x7ba0b4 };
let crateGeo: Record<string, BufferGeometry> | null = null;

export const DIFF = [{ dmg: 0.2, aim: 1.7, hp: 1, react: 1.4 }, { dmg: 0.31, aim: 1.05, hp: 1.25, react: 1 }, { dmg: 0.45, aim: 0.8, hp: 1.55, react: 0.8 }];

/** All machines, shells and damage of one mission. Runs at a fixed step and never looks at the picture. */
export class Battle {
  units: Unit[] = []; mechs: Mech[] = []; player: Mech | null = null; root = new Group();
  shots: Shot[] = []; crates: Crate[] = []; private loose: Loose[] = [];
  time = 0; tick = 0; headless = false; sound: SoundSink; stats: Stats = { dealt: 0, taken: 0, kills: 0, mechs: 0, crushed: 0, shots: 0, hits: 0, value: 0, lost: 0 };
  hurts: Hurt[] = []; hurtFlash = 0; shakeAmt = 0; hitMark = 0; killMark = 0; incoming = 0; incomingDist = 999; lastBreaker: Unit | null = null; bus: (name: string, u: Unit | null) => void = () => {}; onPick: (c: Crate) => void = () => {};
  /** Enemies hold their fire (training). */ peaceful = false;
  constructor(public world: World, public difficulty = 1) {
    this.sound = world.sound; world.crush = (x, y, z, r, dmg) => this.masonry(x, y, z, r, dmg);
  }
  get fx() { return this.world.fx; }
  get diff() { return DIFF[this.difficulty]; }
  add<T extends Unit>(u: T): T { this.units.push(u); if (u instanceof Mech) this.mechs.push(u); this.root.add(u.root); return u; }
  remove(u: Unit) { u.gone = true; this.root.remove(u.root); u.dispose(); this.units = this.units.filter((x) => x !== u); this.mechs = this.mechs.filter((x) => x !== (u as Mech)); }
  setPlayer(m: Mech) { this.player = m; m.isPlayer = true; m.dmgMul = this.diff.dmg; }
  enemiesOf(u: Unit) { return this.units.filter((x) => x.alive && x.team !== u.team); }

  dustColor(x: number, z: number) { return DUST[this.world.surfaceAt(x, z)] ?? 0xd3c69c; }
  printColor(x: number, z: number) { return PRINT[this.world.surfaceAt(x, z)] ?? 0x6f6f3e; }
  event(n: string, u: Unit | null = null) { this.bus(n, u); }

  /* ---------------------------------------------------------------- camera shake */
  shake(v: number) { this.shakeAmt = Math.min(1.6, Math.max(this.shakeAmt, v)); }
  shakeAt(p: Vector3, v: number) { if (!this.player) return; const d = p.distanceTo(this.player.pos); this.shake(v * clamp01(1.15 - d / 90)); }
  stepShake(m: Mech, s: number) { if (m.isPlayer) this.shake(0.09 + 0.13 * s); else this.shakeAt(m.pos, 0.16 * s); }

  /* ---------------------------------------------------------------- damage book-keeping */
  countDamage(from: Unit, to: Unit, n: number) { if (from === this.player) { this.stats.dealt += n; this.stats.hits++; this.hitMark = 0.18; } if (to === this.player) this.stats.taken += n; }
  playerHit(dir: Vector3, _part: number) { const a = Math.atan2(-dir.x, -dir.z), h = this.hurts.find((x) => Math.abs(Math.atan2(Math.sin(x.dir - a), Math.cos(x.dir - a))) < 0.35); if (h) { h.t = 0; h.power = Math.min(1, h.power + 0.12); h.dir = a; } else this.hurts.push({ dir: a, t: 0, power: 0.5 }); this.hurtFlash = Math.min(1, this.hurtFlash + 0.16); }
  onPart(m: Mech, p: number) { if (m.isPlayer) { this.stats.lost++; this.shake(0.9); } this.event('part' + p, m); }
  killed(u: Unit) {
    const by = u instanceof Mech ? u.hitBy : (u as Unit & { hitBy?: Unit | null }).hitBy ?? null; if (u.team === 1) { this.stats.kills++; if (u instanceof Mech) this.stats.mechs++; if (by === this.player) { this.stats.value += u.value; this.killMark = 0.7; } else this.stats.value += u.value * 0.5; } this.event('killed', u);
  }

  /* ---------------------------------------------------------------- shooting */
  /** Shells must not start on the far side of a wall. */
  private start(from: Unit, p: Vector3) { if (this.world.buildings.near(from.pos.x, from.pos.z, 9, []).length === 0) return p; from.aimPoint(_c); _c.x = from.pos.x; _c.z = from.pos.z; _c.y = p.y; _d.subVectors(p, _c); const l = _d.length(); if (l < 0.1) return p; _d.divideScalar(l); if (this.world.buildings.raycast(_c, _d, l + 0.4)) p.copy(_c).addScaledVector(_d, Math.max(0, this.world.buildings.hit.t - 0.5)); return p; }
  private shot(from: Unit, p: Vector3, d: Vector3, kind: Shot['kind'], v: number, dmg: number, splash: number, range: number, target: Unit | null = null, goal?: Vector3) {
    this.start(from, p); if (from === this.player) this.stats.shots++; this.shots.push({ p: p.clone(), prev: p.clone(), d: d.clone(), v, dmg, splash, left: range, from, kind, target, goal: goal ? goal.clone() : new Vector3(), age: 0, seed: Math.random(), dead: false, near: 1e9, whiz: false });
  }
  bullet(from: Unit, p: Vector3, d: Vector3, dmg: number, v: number, range: number) { this.shot(from, p, d, 'bullet', v, dmg, 0, range); }
  shell(from: Unit, p: Vector3, d: Vector3, dmg: number, v: number, splash: number, heavy: boolean) { this.shot(from, p, d, heavy ? 'heavy' : 'shell', v, dmg, splash, 640); }
  missile(from: Unit, p: Vector3, d: Vector3, dmg: number, v: number, target: Unit | null, goal: Vector3) { this.shot(from, p, d, 'missile', v, dmg, WEAPONS.missiles.splash!, 760, target, goal); }
  bolt(from: Unit, p: Vector3, d: Vector3, dmg: number, v: number, target: Unit | null) { this.shot(from, p, d, 'bolt', v, dmg, WEAPONS.bolt.splash!, 480, target); }
  laser(from: Unit, p: Vector3, d: Vector3, dmg: number, range: number) {
    this.start(from, p); if (from === this.player) this.stats.shots++; const w = this.world.raycast(p, d, range), kind = w.kind, wt = w.t, b = w.b, cell = w.cell; const u = this.rayUnits(p, d, wt, from, 0); const t = u ? u.t : wt, e = _a.copy(p).addScaledVector(d, t).clone();
    this.fx.beam(p, e, 0.17, from.team === 0 ? 0xe23a2e : 0xd6399a, 0.3); this.fx.flash(e, 9, 0xff6040, 0.8, 0.2);
    if (u) { u.u.damage(dmg, { part: u.part, dir: d.clone(), point: e, from, kind: 'laser' }); this.fx.sparks(e, 7, _b.copy(d).negate(), 0xff8a50, 9); this.fx.smoke(e, 1, 0.5, 0x8d888c, 1.4); this.sound.play('sizzle', e.x, e.y, e.z, 0.6); }
    else if (kind === 'building' && b) { this.lastBreaker = from; this.world.buildings.damageCell(b, cell!, dmg * 1.5, d); this.fx.sparks(e, 6, _b.copy(d).negate(), 0xffa060, 8); this.fx.smoke(e, 1, 0.8); }
    else if (kind === 'ground') { this.fx.dust(e, 2, 0.9, this.dustColor(e.x, e.z), 2); this.fx.sparks(e, 5, UP, 0xffa060, 6); if (Math.random() < 0.6) this.fx.crater(e, 0.6, _b.set(this.world.hit.nx, this.world.hit.ny, this.world.hit.nz)); } else if (kind === 'water') { this.fx.splash(e, 0.6); this.fx.steam(e, 3, 1.2); }
  }
  /** Closest machine on a ray; own side never blocks a shot. */
  rayUnits(o: Vector3, d: Vector3, maxT: number, from: Unit | null, fat: number): { t: number; u: Unit; part: number } | null {
    let best = maxT, r: Unit | null = null, part = 0;
    for (const u of this.units) { if (!u.alive || u === from || (from && u.team === from.team)) continue; const t = u.ray(o, d, best, fat); if (t >= 0 && t < best) { best = t; r = u; part = u.hitPart; } }
    return r ? { t: best, u: r, part } : null;
  }

  private flyShots(dt: number) {
    const W = this.world, pl = this.player; this.incoming = 0; this.incomingDist = 999;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; if (s.dead) { this.shots.splice(i, 1); continue; } s.prev.copy(s.p); s.age += dt; let v = s.v;
      if (s.kind === 'missile') {
        v = s.v * clamp(0.42 + s.age * 1.1, 0, 1); let has = false; const t = s.target;
        if (t && !t.gone && (t.alive || s.near < 40)) { t.aimPoint(_a); const dist = _a.distanceTo(s.p); _a.addScaledVector(t.vel, clamp(dist / s.v, 0, 1.4) * 0.8); has = true; } else if (!t) { _a.copy(s.goal); has = true; }
        if (has && s.age > 0.16) { _b.subVectors(_a, s.p); const l = _b.length(); if (l < s.near) s.near = l; if (!t && l < 14) { s.target = null; s.goal.copy(s.p).addScaledVector(s.d, 400); } _b.divideScalar(l || 1); const turn = (2.4 + s.age * 2.2 + (l < 60 ? 1.6 : 0)) * dt, dot = clamp(s.d.dot(_b), -1, 1), ang = Math.acos(dot); if (ang > 1e-3) { const k = Math.min(1, turn / ang); s.d.lerp(_b, k).normalize(); } if (t && l > s.near + 7 && s.near < 16) { this.boom(s, s.p); continue; } }
        const wob = Math.min(1, s.age * 2) * 0.012; s.d.x += Math.sin(s.age * 9 + s.seed * 50) * wob; s.d.y += Math.cos(s.age * 8 + s.seed * 70) * wob; s.d.normalize();
        if (((this.tick + i) & 3) === 0) this.fx.part(P.Smoke, s.p.x, s.p.y, s.p.z, srnd(0.6), rnd(0.2, 0.9), srnd(0.6), 0.22, rnd(0.55, 0.95), rnd(0.6, 1.1), 0xcfc8c2, { drag: 1.5, line: 0.33 });
        if (s.target === pl && pl) { this.incoming++; this.incomingDist = Math.min(this.incomingDist, s.p.distanceTo(pl.pos)); }
      } else if (s.kind === 'bolt') {
        const t = s.target; if (t && t.alive) { t.aimPoint(_a); _b.subVectors(_a, s.p).normalize(); s.d.lerp(_b, 1.15 * dt).normalize(); } if (this.tick % 3 === 0) this.fx.zap(s.p, 1.3, 2);
      }
      const step = v * dt; s.left -= step; const w = W.raycast(s.p, s.d, step), kind = w.kind, wt = w.t, b = w.b, cell = w.cell, nx = w.nx, ny = w.ny, nz = w.nz; const u = this.rayUnits(s.p, s.d, wt, s.from, s.kind === 'bullet' ? 0 : s.kind === 'missile' || s.kind === 'bolt' ? 0.45 : 0.12);
      if (u) { s.p.addScaledVector(s.d, u.t); this.impactUnit(s, u.u, u.part); continue; }
      if (kind !== 'none') { s.p.addScaledVector(s.d, wt); this.impactWorld(s, kind, b, cell, nx, ny, nz); continue; }
      s.p.addScaledVector(s.d, step); if (pl && !s.whiz && s.from.team === 1 && s.kind !== 'missile') { const d = s.p.distanceToSquared(pl.cur.tp); if (d < 100) { s.whiz = true; if (s.kind !== 'bullet' || Math.random() < 0.12) this.sound.play('whiz', s.p.x, s.p.y, s.p.z, s.kind === 'bullet' ? 0.3 : 0.7); } }
      if (s.left <= 0) { if (s.kind === 'missile' || s.kind === 'bolt') this.boom(s, s.p); s.dead = true; }
      if (s.p.y > 400 || Math.abs(s.p.x) > 900 || Math.abs(s.p.z) > 900) s.dead = true;
    }
  }
  private impactUnit(s: Shot, u: Unit, part: number) {
    s.dead = true; const hit: HitInfo = { part, dir: s.d.clone(), point: s.p.clone(), from: s.from, kind: s.kind };
    if (s.kind === 'bullet') { u.damage(s.dmg, hit); this.fx.sparks(s.p, 3, _b.copy(s.d).negate(), 0xffc060, 8, 0.1); if (Math.random() < 0.3) this.sound.play('ping', s.p.x, s.p.y, s.p.z, 0.4, rnd(0.8, 1.3)); return; }
    u.damage(s.dmg, hit); if (s.kind === 'bolt' && u instanceof Mech) u.heat = Math.min(99, u.heat + 24); this.boom(s, s.p, u);
  }
  private impactWorld(s: Shot, kind: string, b: import('../world/buildings').Building | undefined, cell: number | undefined, nx: number, ny: number, nz: number) {
    s.dead = true; const p = s.p;
    if (s.kind === 'bullet') {
      if (kind === 'building' && b) { this.lastBreaker = s.from; this.world.buildings.damageCell(b, cell!, s.dmg * 0.9, s.d); if (Math.random() < 0.6) { this.fx.dust(p, 1, 0.55, 0xcfc4b4, 1.6); this.fx.burst(p, 1, 0.22, b.spec.wall, 4, 0.1, false); } if (Math.random() < 0.16) this.sound.play('chip', p.x, p.y, p.z, 0.4, rnd(0.8, 1.3)); }
      else if (kind === 'ground') { if (Math.random() < 0.55) this.fx.dust(p, 1, 0.6, this.dustColor(p.x, p.z), 1.4); if (Math.random() < 0.1) this.sound.play('ricochet', p.x, p.y, p.z, 0.25, rnd(0.8, 1.3)); } else this.fx.splash(p, 0.3); return;
    }
    if (kind === 'building' && b) { this.lastBreaker = s.from; this.world.buildings.damageCell(b, cell!, s.dmg * (s.kind === 'missile' ? 1.7 : 1.45), s.d); }
    if (kind === 'ground') { this.fx.crater(p, s.splash * 0.55, _b.set(nx, ny, nz)); this.fx.dust(p, 7, s.splash * 0.6, this.dustColor(p.x, p.z), 6); this.fx.burst(p, 4, 0.35, PRINT[this.world.surfaceAt(p.x, p.z)] ?? 0x6f6f3e, 7, 0.4, false); }
    if (kind === 'water') { this.fx.splash(p, 1.6); this.sound.play('splash', p.x, p.y, p.z, 0.8); return; } p.x += nx * 0.3; p.y += ny * 0.3; p.z += nz * 0.3; this.boom(s, p);
  }
  private boom(s: Shot, p: Vector3, direct: Unit | null = null) { s.dead = true; const sc = s.kind === 'missile' ? 0.62 : s.kind === 'heavy' ? 1.35 : 1.05; if (s.kind === 'bolt') { this.fx.zap(p, 3, 16); this.fx.flash(p, 22, 0x70b0ff, 1.8, 0.3); this.fx.ring(p, 7, 0x9fc8f0); this.sound.play('zaphit', p.x, p.y, p.z, 1); } else { this.fx.explosion(p, sc, s.kind !== 'missile' || Math.random() < 0.5); this.sound.play(s.kind === 'missile' ? 'pop' : 'explosion', p.x, p.y, p.z, s.kind === 'missile' ? 0.6 : 0.95, rnd(0.88, 1.14)); } this.blast(p, s.splash, s.dmg * (s.kind === 'missile' ? 0.45 : 0.5), s.from, direct); }
  /** Splash damage to machines, walls and street furniture. */
  blast(p: Vector3, r: number, dmg: number, from: Unit | null, skip: Unit | null = null) {
    for (const u of this.units) { if (!u.alive || u === skip || (from && u.team === from.team && u !== from)) continue; const dx = u.pos.x - p.x, dz = u.pos.z - p.z, dy = clamp(p.y, u.pos.y, u.pos.y + u.height) - p.y, d = Math.max(0, Math.hypot(dx, dz, dy) - u.radius); if (d < r) u.damage(dmg * (1 - (d / r) * 0.7), { part: u.nearestPart(p), dir: new Vector3(dx, 0.2, dz).normalize(), point: p.clone(), from, kind: 'blast' }); }
    if (from) this.lastBreaker = from; this.world.buildings.blast(p, r, dmg * 1.5); if (r > 2.4) this.world.props.blast(p.x, p.z, r); this.shakeAt(p, clamp(dmg * 0.025, 0.1, 1.2));
  }
  /** Something heavy blows up: tank, tower, generator. */
  bigBang(p: Vector3, scale: number, dmg: number, from: Unit | null, skip: Unit | null) { this.fx.explosion(p, scale); this.fx.smoke(p, 5, scale, 0x5a555e, 3, 0.8, 3); this.sound.play('explosion', p.x, p.y, p.z, 1, rnd(0.7, 0.9)); this.fx.crater(_a.set(p.x, this.world.ground(p.x, p.z), p.z), scale * 1.6, UP); this.blast(p, scale * 3.2, dmg, from, skip); this.shakeAt(p, 0.6 * scale); }

  /** Falling masonry. */
  private masonry(x: number, y: number, z: number, r: number, dmg: number) {
    for (const u of this.units) { if (!u.alive || u.air) continue; if (Math.hypot(u.pos.x - x, u.pos.z - z) > r + u.radius + 2.2 || u.pos.y > y + 9 || u.pos.y + u.height < y - 2) continue; const parts = [0, 1, 1, 2, 3, 2, 3, 4, 5, 6, 7]; u.damage(dmg * (u.isMech() ? 0.55 : 1.6), { part: parts[(Math.random() * parts.length) | 0], dir: new Vector3(srnd(0.4), -1, srnd(0.4)).normalize(), point: new Vector3(x, u.pos.y + u.height * 0.7, z), from: this.lastBreaker, kind: 'masonry' }); if (u === this.player) this.shake(0.8); }
  }

  /* ---------------------------------------------------------------- close combat */
  punch(m: Mech) {
    const yaw = m.torsoYaw, sx = Math.sin(yaw), sz = Math.cos(yaw), reach = m.radius + 5; const dmg = m.def.punch; let hit = false; const h = m.def.hipY + 1.6;
    for (const u of this.units) { if (!u.alive || u === m || u.team === m.team) continue; const dx = u.pos.x - m.pos.x, dz = u.pos.z - m.pos.z, d = Math.hypot(dx, dz) - u.radius; if (d > reach || Math.abs(u.pos.y - m.pos.y) > 6 || (dx * sx + dz * sz) / (Math.hypot(dx, dz) || 1) < 0.45) continue; const at = new Vector3(u.pos.x - sx * u.radius, m.pos.y + Math.min(h, u.height * 0.7), u.pos.z - sz * u.radius); _a.set(m.pos.x, m.pos.y + h, m.pos.z); u.aimPoint(_b); _b.sub(_a).normalize(); const t = u.ray(_a, _b, 30, 0.6); u.damage(dmg * (u.isMech() ? 1 : 2.4), { part: t >= 0 ? u.hitPart : 1, dir: new Vector3(sx, 0, sz), point: at, from: m, kind: 'punch' }); if (u instanceof Mech) { const k = clamp(m.def.tons / u.def.tons, 0.2, 2) * 9; u.shove.x += sx * k; u.shove.z += sz * k; u.walker.rock(-1.2, srnd(0.6)); } this.fx.sparks(at, 16, UP, 0xffc060, 12); this.fx.explosion(at, 0.4, false); hit = true; }
    _a.set(m.pos.x, m.pos.y + h, m.pos.z); _b.set(sx, 0, sz); this.lastBreaker = m;
    for (const off of [0, -0.45, 0.45]) { _b.set(Math.sin(yaw + off), 0, Math.cos(yaw + off)); for (const hh of [h, h - 2.6]) { _a.y = m.pos.y + Math.max(1.4, hh); if (this.world.buildings.raycast(_a, _b, reach + 1)) { const q = this.world.buildings.hit, b = q.b, c = q.cell, at = _a.clone().addScaledVector(_b, q.t); this.world.buildings.damageCell(b, c, dmg * 3 + 20, _b.clone()); this.fx.dust(at, 5, 1.4, 0xd8ccba, 5); hit = true; } } }
    _c.set(m.pos.x + sx * (m.radius + 2.5), m.pos.y, m.pos.z + sz * (m.radius + 2.5)); this.world.props.trample(_c.x, _c.z, 2.2, sx, sz, false);
    if (hit) { this.sound.play('punch', _c.x, m.pos.y + h, _c.z, 1); if (m.isPlayer) this.shake(0.8); else this.shakeAt(_c, 0.5); }
  }
  slash(m: Mech, dmg: number) {
    const yaw = m.torsoYaw, sx = Math.sin(yaw), sz = Math.cos(yaw); this.sound.play('slash', m.pos.x, m.pos.y + 6, m.pos.z, 0.9, rnd(0.9, 1.1)); const c = new Vector3(m.pos.x + sx * 6, m.pos.y + 6, m.pos.z + sz * 6);
    for (let k = -1; k <= 1; k++) this.fx.part(P.Spark, c.x + sz * k * 1.6, c.y + k * 0.3, c.z - sx * k * 1.6, -sz * k * 24, 2, sx * k * 24, 0.22, 0.06, 0.2, 0xf4f0e4, { stretch: 7 });
    for (const u of this.units) { if (!u.alive || u.team === m.team) continue; const dx = u.pos.x - m.pos.x, dz = u.pos.z - m.pos.z, dl = Math.hypot(dx, dz) || 1; if (dl - u.radius > WEAPONS.blade.range || (dx * sx + dz * sz) / dl < 0.55 || Math.abs(u.pos.y - m.pos.y) > 6) continue; _a.set(m.pos.x, m.pos.y + 6, m.pos.z); u.aimPoint(_b); _b.y += srnd(1.6); _b.x += srnd(u.radius * 0.8); _b.z += srnd(u.radius * 0.8); _b.sub(_a).normalize(); const t = u.ray(_a, _b, 30, 0.8), at = new Vector3(u.pos.x - (dx / dl) * u.radius, m.pos.y + 5.5, u.pos.z - (dz / dl) * u.radius); const part = u.isMech() && !(u as Mech).def.boss && Math.random() < 0.72 ? [2, 3, 4, 5, 4, 5, 6, 7][Math.floor(Math.random() * 8)] : t >= 0 ? u.hitPart : 1; u.damage(dmg, { part, dir: new Vector3(dx / dl, 0, dz / dl), point: at, from: m, kind: 'blade' }); this.fx.sparks(at, 14, UP, 0xffd070, 13); this.sound.play('clang', at.x, at.y, at.z, 0.9, rnd(0.9, 1.2)); if (u === this.player) this.shake(0.6); }
    _a.set(m.pos.x, m.pos.y + 5, m.pos.z); _b.set(sx, 0, sz); if (this.world.buildings.raycast(_a, _b, 9)) { const h = this.world.buildings.hit; this.world.buildings.damageCell(h.b, h.cell, dmg * 1.2, _b); }
  }
  /** A foot comes down on something small. */
  crushUnits(m: Mech, p: Vector3, r: number, land: boolean) { for (const u of this.units) { if (!u.crushable || !u.alive || u.team === m.team || Math.abs(u.pos.y - p.y) > 3.2) continue; if (Math.hypot(u.pos.x - p.x, u.pos.z - p.z) < r + u.radius * 0.75 + (land ? 1.2 : 0)) { u.crushedBy(m); if (m.isPlayer) { this.stats.crushed++; this.shake(0.5); } } } }
  stomp(m: Mech, v: number) {
    for (const u of this.units) { if (!u.alive || u === m || u.team === m.team) continue; const d = Math.hypot(u.pos.x - m.pos.x, u.pos.z - m.pos.z); if (u.crushable && d < m.radius + u.radius + 1.5 && Math.abs(u.pos.y - m.pos.y) < 5) { u.crushedBy(m); if (m.isPlayer) this.stats.crushed++; } else if (u instanceof Mech && d < m.radius + u.radius + 0.5 && m.pos.y > u.pos.y - 1) { u.damage(v * m.def.tons * 0.035, { part: Math.random() < 0.4 ? 0 : 1, dir: new Vector3(0, -1, 0), point: u.cur.tp.clone(), from: m, kind: 'stomp' }); this.sound.play('punch', u.pos.x, u.pos.y + 6, u.pos.z, 1); } }
    this.shakeAt(m.pos, clamp(v * 0.04, 0.1, 0.9));
  }

  /* ---------------------------------------------------------------- crates and loose arms */
  crate(kind: Crate['kind'], x: number, z: number, drop = 0) {
    if (!crateGeo) { crateGeo = {}; for (const k of ['repair', 'ammo']) { const g = new GeoBuilder(), rep = k === 'repair'; g.color(rep ? 0xf6f1e6 : 0xf0c040).cbox(3, 2.4, 3, 0, 1.3, 0, 0.16).color(rep ? 0xc9c2b4 : 0xb98a28); for (const s of [-1, 1]) g.box(3.1, 0.22, 3.1, 0, 1.3 + s * 1.08, 0); for (const [x2, z2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.box(0.3, 2.5, 0.3, x2 * 1.42, 1.3, z2 * 1.42); const r = decal(rep ? 'cross' : 'ammo'); g.color(0xffffff); g.decal(r, 1.8, 1.8, 0, 1.3, 1.53).decal(r, 1.8, 1.8, 0, 1.3, -1.53, 0, Math.PI, 0).decal(r, 1.8, 1.8, 1.53, 1.3, 0, 0, Math.PI / 2, 0).decal(r, 1.8, 1.8, -1.53, 1.3, 0, 0, -Math.PI / 2, 0).decal(r, 2, 2, 0, 2.53, 0, -Math.PI / 2, 0, 0); crateGeo[k] = g.build(); } }
    const y = this.world.surface(x, z, 1e6); let mesh: Mesh | null = null; if (!this.headless) { mesh = castShadow(new Mesh(crateGeo[kind], stdMaterial()), stdDepth); this.root.add(mesh); mesh.rotation.y = hash2(x, z) * TAU; } const c: Crate = { p: new Vector3(x, y + drop, z), kind, mesh, vy: 0, age: 0, gone: false }; this.crates.push(c); return c;
  }
  private doCrates(dt: number) {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i]; c.age += dt; const g = this.world.surface(c.p.x, c.p.z, c.p.y + 1); if (c.p.y > g + 0.01) { c.vy = Math.min(16, c.vy + 12 * dt); c.p.y -= c.vy * dt; if (c.p.y <= g) { c.p.y = g; this.fx.dust(c.p, 8, 1.6, this.dustColor(c.p.x, c.p.z)); this.sound.play('crate', c.p.x, g, c.p.z, 0.8); c.vy = 0; } }
      const pl = this.player; if (pl && pl.alive && Math.hypot(pl.pos.x - c.p.x, pl.pos.z - c.p.z) < pl.radius + 3.2 && Math.abs(pl.pos.y - c.p.y) < 7) { c.gone = true; if (c.kind === 'repair') { pl.repair(); this.sound.play('repair', c.p.x, c.p.y, c.p.z, 1); } else { pl.rearm(); this.sound.play('reload', c.p.x, c.p.y, c.p.z, 1); } this.fx.burst(_a.set(c.p.x, c.p.y + 1, c.p.z), 9, 0.5, c.kind === 'repair' ? 0xf6f1e6 : 0xf0c040, 7, 1, false); if (c.mesh) this.root.remove(c.mesh); this.crates.splice(i, 1); this.onPick(c); }
    }
  }
  dropLoose(g: Group, p: Vector3, q: Quaternion, v: Vector3) { g.removeFromParent(); this.root.add(g); g.position.copy(p); g.quaternion.copy(q); this.loose.push({ g, p: p.clone(), q: q.clone(), v, ax: new Vector3(srnd(), srnd(0.3), srnd()).normalize(), w: rnd(2, 5), rest: false, smoke: 8 }); }
  takeLoose(g: Group) { this.loose = this.loose.filter((l) => l.g !== g); }
  private doLoose(dt: number) { for (const l of this.loose) { l.smoke -= dt; if (l.smoke > 0 && Math.random() < dt * 4) this.fx.smoke(l.p, 1, 0.7, 0x6d6870, 1.8); if (l.rest) continue; l.v.y -= 13 * dt; l.p.addScaledVector(l.v, dt); l.q.premultiply(_q.setFromAxisAngle(l.ax, l.w * dt)); const g = this.world.surface(l.p.x, l.p.z, l.p.y + 1) + 0.7; if (l.p.y < g) { l.p.y = g; if (Math.abs(l.v.y) > 3) { this.sound.play('clang', l.p.x, g, l.p.z, 0.7); this.fx.dust(l.p, 5, 1.4, this.dustColor(l.p.x, l.p.z)); } else l.rest = true; l.v.y = Math.abs(l.v.y) * 0.25; l.v.x *= 0.5; l.v.z *= 0.5; l.w *= 0.4; } l.g.position.copy(l.p); l.g.quaternion.copy(l.q); } }

  /* ---------------------------------------------------------------- step */
  private separate() {
    const M = this.mechs; for (let i = 0; i < M.length; i++) { const a = M[i]; if (!a.alive) continue; for (let j = i + 1; j < M.length; j++) { const b = M[j]; if (!b.alive || Math.abs(a.pos.y - b.pos.y) > 7) continue; let dx = b.walker.p.x - a.walker.p.x, dz = b.walker.p.z - a.walker.p.z; const r = a.radius + b.radius + 0.4, d = Math.hypot(dx, dz) || 0.01; if (d >= r) continue; dx /= d; dz /= d; const k = b.def.tons / (a.def.tons + b.def.tons), pen = r - d; a.walker.p.x -= dx * pen * k; a.walker.p.z -= dz * pen * k; b.walker.p.x += dx * pen * (1 - k); b.walker.p.z += dz * pen * (1 - k); }
      for (const u of this.units) if (u.solid > 0 && u.alive && u !== a && Math.abs(u.pos.y - a.pos.y) < 6) { const dx = a.walker.p.x - u.pos.x, dz = a.walker.p.z - u.pos.z, d = Math.hypot(dx, dz) || 0.01, r = a.radius + u.solid; if (d < r) { a.walker.p.x += (dx / d) * (r - d); a.walker.p.z += (dz / d) * (r - d); } } }
  }
  private look() {
    const pl = this.player; if (!pl || this.tick % 4) return; const n = this.units.length; if (!n) return; for (let k = 0; k < Math.max(1, Math.ceil(n / 5)); k++) { const u = this.units[(this.lookAt = (this.lookAt + 1) % n)]; if (!u.alive || u.team === 0) continue; pl.eye(_a); u.aimPoint(_b); const d = _a.distanceTo(_b), far = this.sight; u.spotted = d < far && this.world.los(_a, _b); if (u.spotted) u.lastSeen = this.time; }
  }
  private lookAt = 0; /** how far one can see in this weather */ sight = 900;
  update(dt: number) {
    this.time += dt; this.tick++; for (let i = 0; i < this.units.length; i++) this.units[i].update(dt); this.separate(); this.flyShots(dt); this.doCrates(dt); this.doLoose(dt); this.world.update(dt); this.look();
    for (let i = this.hurts.length - 1; i >= 0; i--) if ((this.hurts[i].t += dt) > 1.6) this.hurts.splice(i, 1); this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.1); this.shakeAmt = Math.max(0, this.shakeAmt - dt * (1.6 + this.shakeAmt * 1.6)); this.hitMark -= dt; this.killMark -= dt;
  }

  render(alpha: number, dt: number, lights: Light[]) {
    for (const u of this.units) u.render(alpha, dt); for (const c of this.crates) if (c.mesh) c.mesh.position.set(c.p.x, c.p.y, c.p.z);
    for (const s of this.shots) {
      if (s.dead) continue; const h = new Vector3().lerpVectors(s.prev, s.p, alpha);
      if (s.kind === 'bullet') this.fx.frameBeam(h.clone().addScaledVector(s.d, -Math.min(6, s.age * s.v)), h, 0.03, 0.075, s.from.team === 0 ? 0xf0902a : 0xd8482a, 1, s.seed);
      else if (s.kind === 'missile') { this.fx.frameBeam(h.clone().addScaledVector(s.d, -1.5), h, 0.2, 0.12, s.from.team === 0 ? 0x4a4d57 : 0xb83a2e, 2, s.seed); this.fx.frameBeam(h.clone().addScaledVector(s.d, -2.7), h.clone().addScaledVector(s.d, -1.5), 0.04, 0.24, 0xff9a20, 1, s.seed); }
      else if (s.kind === 'bolt') { lights.push({ pos: h, radius: 26, color: BLUE, power: 1.1 }); const e = new Vector3(srnd(1.2), srnd(1.2), srnd(1.2)); this.fx.frameBeam(h.clone().sub(e), h.clone().add(e), 0.5, 0.5, 0x5aa8f0, 1, Math.random()); }
      else { const k = s.kind === 'heavy' ? 1.35 : 1; this.fx.frameBeam(h.clone().addScaledVector(s.d, -Math.min(9, s.age * s.v)), h.clone().addScaledVector(s.d, -1.1), 0.02, 0.2 * k, 0xf2a03a, 1, s.seed); this.fx.frameBeam(h.clone().addScaledVector(s.d, -1.3 * k), h, 0.2 * k, 0.1 * k, 0x4a4440, 2, s.seed); }
    }
  }
  dispose() { for (const u of this.units) u.dispose(); this.units = []; }
}
const BLUE = new Vector3(0.45, 0.72, 1);
