import { Matrix4, Quaternion, Vector3 } from 'three';
import { DEG, angleDiff, approach, clamp, clamp01, damp, lerp, rayBox, rayCapsule, rnd, smoothstep, srnd, wrapAngle } from '../core/math';
import type { Battle } from '../game/battle';
import { Unit, type HitInfo } from '../game/unit';
import { MECHS, Part, WEAPONS, type MechDef, type Mount } from './defs';
import { buildMechModel, type MechModel } from './models';
import { Walker, solveKnee } from './walker';

export interface Control {
  /** wanted walking direction (world) and strength */ dx: number; dz: number; mag: number; reverse: boolean;
  /** tank steering instead of the above */ tank: boolean; throttle: number; turn: number;
  aimYaw: number; aimPitch: number; aim: Vector3; fire: boolean[]; missiles: boolean; jump: boolean; punch: boolean; lock: Unit | null;
}
export interface WeaponState { m: Mount; cd: number; ammo: number; spin: number; salvo: number; salvoT: number; target: Unit | null; point: Vector3; heatT: number; max: number; dead: boolean; blink: number; }
interface Pose { pp: Vector3; pq: Quaternion; tp: Vector3; tq: Quaternion; arm: [number, number]; rec: [number, number]; punch: number; yaw: number; }
const pose = (): Pose => ({ pp: new Vector3(), pq: new Quaternion(), tp: new Vector3(), tq: new Quaternion(), arm: [0, 0], rec: [0, 0], punch: 0, yaw: 0 });

const UP = new Vector3(0, 1, 0), XA = new Vector3(1, 0, 0);
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _k = new Vector3(), _o = new Vector3(), _dd = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _x = new Vector3(), _y = new Vector3(), _z = new Vector3();
const TWIST = 130 * DEG, M = new Matrix4();

export class Mech extends Unit {
  override kind = 'mech'; def: MechDef; walker: Walker; model: MechModel | null = null;
  ctl: Control = { dx: 0, dz: 0, mag: 0, reverse: false, tank: false, throttle: 0, turn: 0, aimYaw: 0, aimPitch: 0, aim: new Vector3(), fire: [], missiles: false, jump: false, punch: false, lock: null };
  armor: number[]; back: number[]; struct: number[]; dead: boolean[]; weapons: WeaponState[];
  heat = 0; shutdown = 0; fuel = 1; twist = 0; torsoYaw = 0; pitch = 0; jetting = false; private jetT = 0;
  lockT = 0; lockTarget: Unit | null = null; punchT = -1; private punchHit = false; punchCd = 0;
  cur = pose(); old = pose(); deathT = -1; private fallAx = new Vector3(1, 0, 0); private fallMax = 1.45; private boom = 0; causeOfDeath = '';
  isPlayer = false; flash = 0; hitBy: Unit | null = null; lastHitT = -99; ai: { update(dt: number): void } | null = null; look: string; dmgMul = 1; private burnT = 0; private motor = 0; private aimErr = 0; limping = false; lid = 0; stepNo = 0; envCool = 1; private teethA = 0; wet = 0;
  private knees: Vector3[]; private hips: Vector3[]; private ikTick = -1; critical = -1; shutdowns = 0; private lastWarn = 0; speedMul = 1;

  constructor(b: Battle, id: string, x: number, z: number, yaw: number, team: 0 | 1, look = id) {
    super(b); this.def = MECHS[id]; this.look = look; this.team = team; const d = this.def; this.name = d.name; this.height = d.height; this.radius = d.radius; this.value = d.value;
    this.armor = d.armor.slice(); this.back = d.back.slice(); this.struct = d.struct.slice(); this.dead = d.armor.map(() => false);
    this.weapons = d.weapons.map((m) => ({ m, cd: 0, ammo: m.ammo, max: m.ammo, spin: 0, salvo: 0, salvoT: 0, target: null, point: new Vector3(), heatT: 0, dead: false, blink: 0 })); this.ctl.fire = d.weapons.map(() => false);
    this.walker = new Walker(d, b.world); this.knees = d.legs.map(() => new Vector3()); this.hips = d.legs.map(() => new Vector3()); this.walker.place(x, z, yaw); this.torsoYaw = yaw; this.ctl.aimYaw = yaw; this.pos.copy(this.walker.p); this.prev.copy(this.pos); this.compute(this.cur); this.savePose();
    if (!b.headless) this.makeModel();
  }
  private makeModel() { this.model = buildMechModel(this.def, this.look); this.root.add(this.model.root); }
  get yaw() { return this.walker.yaw; } get grounded() { return !this.walker.air; } get speed() { return this.walker.speed; } get kmh() { return Math.abs(this.walker.speed) * 3.6; }
  override get health() { let a = 0, m = 0; this.def.armor.forEach((v, i) => { a += this.dead[i] ? 0 : this.armor[i] + this.struct[i]; m += v + this.def.struct[i]; }); return a / m; }
  get armorLeft() { let a = 0, m = 0; this.def.armor.forEach((v, i) => { a += this.dead[i] ? 0 : Math.max(0, this.armor[i]); m += v; }); return a / m; }
  /** 1 = like new, 0 = destroyed. */
  partHealth(i: number) { return this.dead[i] ? 0 : clamp01((this.armor[i] + this.struct[i]) / (this.def.armor[i] + this.def.struct[i])); }
  override isMech() { return true; }
  /** Part closest to an explosion. */
  override nearestPart(p: Vector3) { let b = 1, bd = 1e9; this.def.boxes.forEach((x, i) => { if (!x || this.dead[i]) return; this.torsoPoint(x, _c); const d = _c.distanceToSquared(p); if (d < bd) { bd = d; b = i; } }); this.ik(); this.def.legs.forEach((l, i) => { if (this.dead[l.part]) return; const d = this.knees[i].distanceToSquared(p); if (d < bd) { bd = d; b = l.part; } }); return b; }
  get topSpeed() { const d = this.def; let v = (d.kmh / 3.6) * this.speedMul; const bl = this.walker.broken.filter(Boolean).length; if (this.def.boss) v *= 1 - bl * 0.14; else if (bl) v *= 0.42; return v; }

  /* ------------------------------------------------------------ pose */
  private compute(p: Pose) {
    const w = this.walker; w.pelvis(p.pp); w.lean(_q); p.pq.copy(_q).multiply(_q2.setFromAxisAngle(UP, w.yaw)); p.tp.copy(_a.set(0, this.def.waist, 0).applyQuaternion(_q)).add(p.pp);
    p.tq.copy(_q).multiply(_q2.setFromAxisAngle(UP, this.torsoYaw)).multiply(_q2.setFromAxisAngle(XA, -this.pitch * (this.def.boss ? 0.05 : 0.28))); p.yaw = this.torsoYaw;
    for (let i = 0; i < 2; i++) p.arm[i] = lerp(this.pitch * 0.74, -0.45, this.shutdown > 0 || !this.alive ? 0.8 : 0); if (this.punchT >= 0) p.punch = this.punchT; else p.punch = 0;
  }
  private savePose() { const o = this.old, c = this.cur; o.pp.copy(c.pp); o.pq.copy(c.pq); o.tp.copy(c.tp); o.tq.copy(c.tq); o.arm = [...c.arm]; o.rec = [...c.rec]; o.punch = c.punch; o.yaw = c.yaw; }
  /** Point of the torso frame in the world. */
  torsoPoint(l: readonly number[], out: Vector3, arm = -1) {
    out.set(l[0], l[1], l[2]); if (arm >= 0) { const [px, py, pz] = this.def.armPivot; const a = -this.cur.arm[arm], c = Math.cos(a), s = Math.sin(a), y = out.y - py, z = out.z - pz; out.y = py + y * c - z * s; out.z = pz + y * s + z * c; void px; } return out.applyQuaternion(this.cur.tq).add(this.cur.tp);
  }
  torsoDir(out: Vector3) { const cp = Math.cos(this.pitch); return out.set(Math.sin(this.torsoYaw) * cp, Math.sin(this.pitch), Math.cos(this.torsoYaw) * cp); }
  eye(out: Vector3) { return this.torsoPoint(this.def.eye, out); }
  override aimPoint(out: Vector3) { const b = this.def.boxes[1]!; return out.copy(this.cur.tp).addScaledVector(UP, b[1] - b[4] * 0.27); }

  private ik() {
    if (this.ikTick === this.battle.tick) return; this.ikTick = this.battle.tick; const w = this.walker;
    this.def.legs.forEach((l, i) => { this.hips[i].set(...l.hip).applyQuaternion(this.cur.pq).add(this.cur.pp); const f = w.feet[i]; _a.set(0, l.ankle, 0).applyQuaternion(f.q).add(f.pos); this.pole(l.knee, l.hip, w.yaw, _b); solveKnee(this.hips[i], _a, l.thigh, l.shin, _b, this.knees[i]); });
  }
  private pole(k: string, hip: readonly number[], yaw: number, out: Vector3) { const s = Math.sin(yaw), c = Math.cos(yaw); if (k === 'out') { const l = Math.hypot(hip[0], hip[2]); const x = hip[0] / l, z = hip[2] / l * 0.6; return out.set(x * c + z * s, 1.5, -x * s + z * c).normalize(); } const m = k === 'fwd' ? 1 : -1, side = Math.sign(hip[0]) * 0.12; return out.set(s * m + side * c, 0.05, c * m - side * s).normalize(); }

  override ray(o: Vector3, d: Vector3, maxT: number, fat: number): number {
    _k.set(this.pos.x, this.pos.y + this.height * 0.5, this.pos.z).sub(o); const R = Math.max(this.height * 0.75, this.radius + 6), tca = _k.dot(d); if (_k.lengthSq() - tca * tca > R * R || tca < -R || tca - R > maxT) return -1;
    let best = maxT, part = -1; _q.copy(this.cur.tq).invert(); _o.copy(o).sub(this.cur.tp).applyQuaternion(_q); _dd.copy(d).applyQuaternion(_q);
    this.def.boxes.forEach((b, i) => { if (!b || (this.dead[i] && (i === Part.ArmL || i === Part.ArmR))) return; const t = rayBox(_o.x, _o.y, _o.z, _dd.x, _dd.y, _dd.z, b[0] - b[3] / 2 - fat, b[1] - b[4] / 2 - fat, b[2] - b[5] / 2 - fat, b[0] + b[3] / 2 + fat, b[1] + b[4] / 2 + fat, b[2] + b[5] / 2 + fat, best); if (t >= 0 && t < best) { best = t; part = i; } });
    this.ik(); this.def.legs.forEach((l, i) => { const r = this.def.legR * 1.15 + fat, f = this.walker.feet[i]; _c.set(0, l.ankle * 0.6, 0).add(f.pos); for (const [a, b] of [[this.hips[i], this.knees[i]], [this.knees[i], _c]]) { const t = rayCapsule(o, d, a, b, r, best); if (t >= 0 && t < best) { best = t; part = l.part; } } });
    if (part < 0) return -1; this.hitPart = part; return best;
  }

  /* ------------------------------------------------------------ damage */
  override damage(amount: number, hit: HitInfo) {
    if (!this.alive || amount <= 0) return; const bt = this.battle; amount *= this.dmgMul; let p = hit.part; if (p < 0) p = Part.Center; this.lastHitT = bt.time; if (hit.from) this.hitBy = hit.from; this.flash = Math.min(1, this.flash + amount * 0.02 + 0.08);
    for (let g = 0; g < 3 && this.dead[p]; g++) p = p === Part.ArmL ? Part.Left : p === Part.ArmR ? Part.Right : p >= Part.LegL ? (this.def.boss ? Part.Center : p === Part.LegL ? Part.Left : Part.Right) : Part.Center;
    if (this.isPlayer && p === Part.Head) { // the pilot is lucky, and missiles from above mostly glance off
      if (hit.kind === 'missile' && Math.random() < 0.88) { p = 1 + Math.floor(Math.random() * 5); if (this.dead[p]) p = Part.Center; } else if (Math.random() < 0.65) p = Part.Center; else amount *= 0.6;
    }
    if (hit.from && hit.from.team !== this.team) bt.countDamage(hit.from, this, amount);
    const behind = p >= 1 && p <= 3 && hit.dir.x * Math.sin(this.torsoYaw) + hit.dir.z * Math.cos(this.torsoYaw) > 0.3; const arr = behind ? this.back : this.armor; const a = Math.min(arr[p], amount); arr[p] -= a; amount -= a;
    if (amount > 0) { this.struct[p] -= amount; bt.fx.sparks(hit.point, 6, UP, 0xffc060, 9); if (Math.random() < 0.3) bt.fx.burst(hit.point, 1, 0.45, this.def.color, 6, 0.3, false); if (this.struct[p] <= 0) { this.struct[p] = 0; this.destroy(p, hit); } }
    if (this.isPlayer) bt.playerHit(hit.dir, p);
    if (!this.def.boss) this.walker.rock(clamp(-(hit.dir.x * Math.sin(this.yaw) + hit.dir.z * Math.cos(this.yaw)) * -a * 0.011, -0.7, 0.7), 0);
  }
  private destroy(p: number, hit: HitInfo) {
    if (this.dead[p]) return; this.dead[p] = true; this.armor[p] = 0; if (p < 4) this.back[p] = 0; const bt = this.battle, at = this.partPos(p, _a.clone()); bt.fx.explosion(at, this.def.boss ? 2.4 : 1.25); bt.fx.burst(at, 7, 0.7, this.def.color, 9, 0.8); bt.sound.play('blast', at.x, at.y, at.z, 0.9);
    const lose = () => this.weapons.forEach((w) => { if (this.dead[w.m.part]) { w.dead = true; w.salvo = 0; } });
    if (p === Part.Left || p === Part.Right) { const arm = p === Part.Left ? Part.ArmL : Part.ArmR; if (!this.dead[arm]) { this.dead[arm] = true; this.armor[arm] = this.struct[arm] = 0; this.dropArm(arm, hit.dir); } }
    if (p === Part.ArmL || p === Part.ArmR) this.dropArm(p, hit.dir);
    if (p >= Part.LegL) { this.def.legs.forEach((l, i) => { if (l.part === p) this.walker.broken[i] = true; }); const n = this.walker.broken.filter(Boolean).length; if (this.def.boss) { if (n >= 4) { lose(); this.die('legs'); return; } } else if (n === 2) { this.walker.down = true; this.walker.downT = 0; this.critical = this.isPlayer ? 26 : 9; bt.sound.play('fall', at.x, at.y, at.z, 1); bt.fx.dust(this.pos, 14, 3.4); } this.limping = n > 0; }
    lose(); bt.onPart(this, p); if (p === Part.Head || p === Part.Center) this.die(p === Part.Head ? 'head' : 'center');
  }
  private partPos(p: number, out: Vector3) { const b = this.def.boxes[p]; if (b) return this.torsoPoint(b, out); this.ik(); const i = this.def.legs.findIndex((l) => l.part === p); return out.copy(this.knees[i] ?? this.pos); }
  private dropArm(p: number, dir: Vector3) {
    const i = p === Part.ArmL ? 0 : 1, g = this.model?.arms[i]; const at = this.partPos(p, new Vector3()); this.battle.sound.play('clang', at.x, at.y, at.z, 1);
    if (g && g.parent) { const q = new Quaternion(), wp = new Vector3(); g.updateWorldMatrix(true, false); g.getWorldPosition(wp); g.getWorldQuaternion(q); this.battle.dropLoose(g, wp, q, new Vector3(dir.x * 3 + srnd(2), rnd(3, 6), dir.z * 3 + srnd(2))); }
  }
  die(cause: string) {
    if (!this.alive) return; this.alive = false; this.deathT = 0; this.causeOfDeath = cause; const w = this.walker, bt = this.battle; const h = this.hitBy ? Math.atan2(this.pos.x - this.hitBy.pos.x, this.pos.z - this.hitBy.pos.z) + srnd(0.5) : this.yaw + srnd(1); this.fallAx.set(Math.cos(h), 0, -Math.sin(h)); this.fallMax = this.def.boss ? 0.24 : w.down ? 0.5 : rnd(1.36, 1.5); this.shutdown = 0; this.jetting = false; w.vx = w.vz = 0; w.speed = 0; this.weapons.forEach((s) => (s.salvo = 0)); bt.sound.play('die', this.pos.x, this.pos.y + 4, this.pos.z, 1); bt.killed(this);
  }
  /** White box: armour patches, glue for lost arms and legs. */
  repair(k = 0.45) {
    const d = this.def; d.armor.forEach((m, i) => { if (this.dead[i]) { this.dead[i] = false; this.struct[i] = d.struct[i] * 0.6; this.armor[i] = m * 0.35; if (i < 4) this.back[i] = d.back[i] * 0.35; } else { this.armor[i] = Math.min(m, this.armor[i] + m * k); this.struct[i] = Math.min(d.struct[i], this.struct[i] + d.struct[i] * k); if (i < 4) this.back[i] = Math.min(d.back[i], this.back[i] + d.back[i] * k); } });
    this.weapons.forEach((w) => (w.dead = false)); this.walker.broken = this.walker.broken.map(() => false); this.walker.down = false; this.limping = false; this.critical = -1;
    if (this.model) this.model.arms.forEach((g, i) => { if (g && g.parent !== this.model!.torso) { this.battle.takeLoose(g); g.removeFromParent(); g.position.set(d.armPivot[0] * (i ? -1 : 1), d.armPivot[1], d.armPivot[2]); g.quaternion.identity(); this.model!.torso.add(g); } });
  }
  rearm(k = 0.5) { this.weapons.forEach((w) => { if (Number.isFinite(w.max)) w.ammo = Math.min(w.max, w.ammo + Math.ceil(w.max * k)); }); }

  /* ------------------------------------------------------------ simulation */
  update(dt: number) {
    this.savePose(); this.prev.copy(this.pos); this.flash = Math.max(0, this.flash - dt * 4);
    if (!this.alive) { this.dying(dt); this.walker.step(dt); this.compute(this.cur); return; }
    if (this.critical > 0 && (this.critical -= dt) <= 0) { this.die('reactor'); return; }
    this.ai?.update(dt); const c = this.ctl, bt = this.battle, w = this.walker;
    // reactor
    const wd = bt.world.terrain.waterDepth(this.pos.x, this.pos.z), sf = bt.world.surfaceAt(this.pos.x, this.pos.z); this.wet = w.air ? 0 : wd; this.envCool = this.wet > 0.4 ? 2.1 : sf === 'snow' ? 1.4 : sf === 'sand' ? 0.72 : 1;
    this.heat = Math.max(0, this.heat - this.def.cooling * this.envCool * dt * (this.shutdown > 0 ? 1.9 : 1) * (this.heat > 70 ? 1.1 : 1));
    if (this.shutdown > 0) { this.shutdown -= dt; if (Math.random() < dt * 9) bt.fx.steam(this.torsoPoint([srnd(1.4), 3, -1], _a), 1, 1.2); if (this.shutdown <= 0) { this.heat = Math.min(this.heat, 52); bt.sound.play('restart', this.pos.x, this.pos.y + 4, this.pos.z, 1); bt.event('restart', this); } }
    else if (this.heat >= 100) { this.heat = 100; this.shutdown = 4; this.shutdowns++; this.jetting = false; this.weapons.forEach((s) => { s.salvo = 0; s.spin = 0; }); bt.sound.play('shutdown', this.pos.x, this.pos.y + 4, this.pos.z, 1); bt.event('shutdown', this); }
    if (this.isPlayer && this.heat > 82 && this.shutdown <= 0 && bt.time - this.lastWarn > 0.55) { this.lastWarn = bt.time; bt.sound.play('heatwarn', this.pos.x, this.pos.y + 4, this.pos.z, 0.5); }
    const on = this.shutdown <= 0;
    this.move(dt, on); this.aim(dt, on); this.compute(this.cur); if (on) { this.locking(dt); this.shoot(dt); } this.punching(dt, on); this.burning(dt);
    this.pos.copy(w.p); this.vel.set(w.vx, w.vy, w.vz);
  }

  private move(dt: number, on: boolean) {
    const w = this.walker, c = this.ctl, bt = this.battle, d = this.def, W = bt.world, top = this.topSpeed; let want = 0, ty = w.yaw, mag = 0;
    if (on && !w.down) {
      if (c.tank) { want = c.throttle * top * (c.throttle < 0 ? 0.6 : 1); ty = w.yaw - c.turn * 1.2; mag = Math.abs(c.turn); if (Math.abs(c.turn) < 0.05) ty = w.yaw; }
      else if (c.mag > 0.05) { ty = Math.atan2(c.dx, c.dz) + (c.reverse ? Math.PI : 0); mag = 1; const off = Math.abs(angleDiff(w.yaw, ty)); want = top * c.mag * (c.reverse ? -0.6 : 1) * clamp01(1.25 - off / 1.5); }
    }
    const slow = 1 - 0.35 * clamp01(Math.abs(w.speed) / (d.kmh / 3.6)), rate = d.legTurn * slow * (this.limping ? 0.6 : 1) * (w.air ? 0.5 : 1), dy = angleDiff(w.yaw, ty), yr = mag > 0 ? clamp(dy * 5, -rate, rate) : 0;
    w.yawRate = damp(w.yawRate, yr, 7, dt); const turn = w.yawRate * dt; w.yaw = wrapAngle(w.yaw + turn); this.twist = clamp(this.twist - turn, -TWIST, TWIST);
    // terrain under way
    const sn = Math.sin(w.yaw), cs = Math.cos(w.yaw), sg = Math.sign(want || w.speed || 1); if (!w.air) { const g0 = W.terrain.height(w.p.x, w.p.z), g1 = W.terrain.height(w.p.x + sn * 3 * sg, w.p.z + cs * 3 * sg), sl = (g1 - g0) / 3; if (!W.onRoof(w.p.x, w.p.z, w.p.y)) want *= clamp(1 - Math.max(0, sl) * 0.85 + Math.max(0, -sl) * 0.05, sl > 1.15 ? 0 : 0.25, 1.05); if (this.wet > 0.6) want *= clamp(1 - this.wet * 0.12, 0.6, 1); }
    // jump jets
    const jets = on && c.jump && !!d.jump && this.fuel > 0.02 && !w.down && !this.dead[Part.Center] && (this.jetting || this.fuel > 0.18); this.jetting = jets;
    if (jets && d.jump) {
      const J = d.jump; this.fuel = Math.max(0, this.fuel - dt / (2.25 * J.fuel)); this.heat += 3.2 * dt; if (!w.air) { w.takeOff(3.4); bt.sound.play('jetstart', w.p.x, w.p.y, w.p.z, 1); bt.fx.dust(w.p, 10, 2.6, bt.dustColor(w.p.x, w.p.z), 7); }
      w.vy = Math.min(8 + 5.4 * J.power, w.vy + (12 + 12 * J.power) * dt); this.jetT -= dt; if (this.jetT <= 0) { this.jetT = 0.03; for (const s of [-1, 1]) bt.fx.jet(this.torsoPoint([s * 0.9, 0.2, -1.6], _a), d.tons > 60 ? 1.3 : 1); }
    } else if (!w.air) this.fuel = Math.min(1, this.fuel + dt * 0.2);
    if (w.air) {
      w.vy = Math.max(-30, w.vy - 13 * dt); const ac = jets ? 9 : 2.2; if (c.mag > 0.05 && !c.tank) { w.vx += c.dx * ac * dt; w.vz += c.dz * ac * dt; } else if (c.tank && c.throttle) { w.vx += sn * c.throttle * ac * dt; w.vz += cs * c.throttle * ac * dt; } const h = Math.hypot(w.vx, w.vz), m = Math.max(top, 12) * 1.12; if (h > m) { w.vx *= m / h; w.vz *= m / h; } w.speed = w.vx * sn + w.vz * cs;
    } else {
      const ac = d.accel * (want === 0 || Math.sign(want) !== Math.sign(w.speed) ? 1.35 : 1) * (w.down ? 3 : 1); w.speed = approach(w.speed, w.down ? 0 : want, ac * dt); const fr = Math.exp(-6 * dt), px = w.vx - sn * this.lastV, pz = w.vz - cs * this.lastV; w.vx = sn * w.speed + clamp(px, -6, 6) * fr * 0; w.vz = cs * w.speed + clamp(pz, -6, 6) * fr * 0; void px; void pz;
    }
    this.lastV = w.speed; w.p.x += w.vx * dt + this.shove.x * dt; w.p.z += w.vz * dt + this.shove.z * dt; this.shove.multiplyScalar(Math.exp(-5 * dt));
    // walls
    const step = w.air ? 0.4 : 2.5, bx = w.p.x, bz = w.p.z; const hitWall = W.buildings.push(w.p, d.radius, w.p.y + step, w.p.y + d.height * 0.93, (b, cell, nx, nz) => { const into = -(w.vx * nx + w.vz * nz); if (into > 5 && this.bump <= 0) { this.bump = 0.5; bt.world.buildings.damageCell(b, cell, into * d.tons * 0.045); bt.sound.play('brick', w.p.x, w.p.y + 3, w.p.z, 0.8); w.rock(0.5, 0); w.speed *= 0.45; if (this.isPlayer) bt.shake(0.5); } if (into > 0) { w.vx += nx * into; w.vz += nz * into; } });
    this.bump -= dt; if (hitWall && !w.air) { const mv = Math.hypot(w.p.x - bx, w.p.z - bz); if (mv > 0.01) w.speed *= 1 - clamp(mv * 1.2, 0, 0.2); }
    const lim = 735; if (Math.abs(w.p.x) > lim || Math.abs(w.p.z) > lim) { w.p.x = clamp(w.p.x, -lim, lim); w.p.z = clamp(w.p.z, -lim, lim); w.speed *= 0.9; if (this.isPlayer) bt.event('edge', this); }
    // up and down
    const g = W.surface(w.p.x, w.p.z, w.p.y + step);
    if (w.air) { const v0 = w.vy; w.p.y += w.vy * dt; if (w.vy <= 0 && w.p.y <= g) { w.p.y = g; this.landed(-v0); } }
    else if (g < w.p.y - 2.9) { w.takeOff(0); }
    else { let fy = 0; for (const f of w.feet) fy += f.planted ? f.pos.y : Math.min(f.from.y, f.to.y); fy /= w.feet.length; w.p.y = damp(w.p.y, clamp(lerp(fy, g, 0.45), g - 0.9, g + 1.2), 9, dt); }
    w.step(dt); const flying = w.air;
    if (!flying) bt.world.props.trample(w.p.x, w.p.z, d.radius * 0.8, w.vx * 0.2, w.vz * 0.2, false);
    for (const e of w.events) this.footfall(e.foot, e.strength, e.land);
    this.motor -= dt; const tv = Math.abs(this.twistV); if (tv > 0.35 && this.motor <= 0) { this.motor = 0.16; bt.sound.play('motor', w.p.x, w.p.y + 5, w.p.z, clamp(tv * 0.32, 0.1, 0.55) * (this.isPlayer ? 1 : 0.4), 0.8 + tv * 0.22); }
  }
  private lastV = 0; private bump = 0; shove = new Vector3(); private twistV = 0;

  private footfall(i: number, s: number, land: boolean) {
    const f = this.walker.feet[i], d = this.def, bt = this.battle, big = d.tons / 55; this.stepNo++; const roof = bt.world.onRoof(f.pos.x, f.pos.z, f.pos.y), wet = bt.world.terrain.waterDepth(f.pos.x, f.pos.z) > 0.3;
    if (wet) bt.fx.splash(_a.copy(f.pos).setY(bt.world.terrain.waterLevel), 0.8 + big * 0.4); else bt.fx.dust(f.pos, Math.round((3 + big * 3) * s), (1.0 + big * 0.55) * s, roof ? 0xc9c0b4 : bt.dustColor(f.pos.x, f.pos.z), 2.2 + s * 1.4);
    if (!roof && !wet) bt.fx.footprint(f.pos, f.q, d.footW * 1.12, d.footL * 1.1, bt.printColor(f.pos.x, f.pos.z)); bt.sound.play(land ? 'land' : 'step', f.pos.x, f.pos.y, f.pos.z, clamp(0.42 + big * 0.4, 0.3, 1) * s, clamp(1.28 - big * 0.24, 0.6, 1.35)); bt.stepShake(this, s * big);
    const cars = bt.world.props.trample(f.pos.x, f.pos.z, d.footW * 0.62 + 0.3, Math.sin(this.yaw), Math.cos(this.yaw), true); if (cars) { if (this.isPlayer) bt.stats.crushed += cars; bt.shakeAt(f.pos, 0.3); } bt.crushUnits(this, f.pos, d.footW * 0.7 + 0.5, land);
  }
  private landed(v: number) {
    const w = this.walker, bt = this.battle, d = this.def; w.land(v); bt.fx.ring(w.p, 5 + v * 0.35, bt.dustColor(w.p.x, w.p.z)); bt.fx.dust(w.p, 12, 2.4 + v * 0.07, bt.dustColor(w.p.x, w.p.z), 8); if (this.isPlayer) bt.shake(clamp(v * 0.06, 0.2, 1.3));
    if (bt.world.onRoof(w.p.x, w.p.z, w.p.y) && v > 9) bt.world.buildings.blast(_a.set(w.p.x, w.p.y - 1, w.p.z), 2.5, v * d.tons * 0.018); bt.stomp(this, v);
    if (v > 28) for (const p of [Part.LegL, Part.LegR]) this.damage((v - 28) * 2, { part: p, dir: UP, point: w.p.clone(), from: null, kind: 'fall' });
  }

  private aim(dt: number, on: boolean) {
    const c = this.ctl, d = this.def; if (!on) { this.pitch = damp(this.pitch, -0.12, 2, dt); this.twistV = 0; this.torsoYaw = wrapAngle(this.yaw + this.twist); return; }
    const goal = clamp(angleDiff(this.yaw, c.aimYaw), -TWIST, TWIST), diff = goal - this.twist, v = clamp(diff * 9, -d.torsoTurn, d.torsoTurn); this.twistV = v; this.twist += clamp(v * dt, -Math.abs(diff), Math.abs(diff)); this.torsoYaw = wrapAngle(this.yaw + this.twist); this.pitch = approach(this.pitch, clamp(c.aimPitch, -0.75, 0.95), d.torsoTurn * 0.9 * dt); this.aimErr = Math.abs(angleDiff(this.torsoYaw, c.aimYaw));
  }
  get onTarget() { return this.aimErr < 0.1; }

  /* ------------------------------------------------------------ weapons */
  private locking(dt: number) {
    const t = this.ctl.lock, mis = this.weapons.some((w) => w.m.kind === 'missiles' && !w.dead && w.ammo > 0); if (t !== this.lockTarget) { this.lockTarget = t; this.lockT = 0; }
    if (!t || !t.alive || !mis) { this.lockT = 0; return; } t.aimPoint(_b); this.eye(_a); const dist = _a.distanceTo(_b); _c.subVectors(_b, _a).normalize(); const ok = dist < WEAPONS.missiles.range && _c.dot(this.torsoDir(_x)) > 0.93 && (this.battle.tick % 6 !== this.id % 6 ? this.lockSee : (this.lockSee = this.battle.world.los(_a, _b)));
    this.lockT = ok ? Math.min(1, this.lockT + dt / (this.isPlayer ? 1.5 : 2.2)) : Math.max(0, this.lockT - dt * 0.9);
  }
  private lockSee = false;
  get locked() { return this.lockT >= 1; }
  /** Unit direction from a muzzle to the aim point, limited by where the torso faces. */
  private shotDir(from: Vector3, out: Vector3) { out.subVectors(this.ctl.aim, from); const l = out.length(); out.divideScalar(l || 1); this.torsoDir(_x); if (l < 3 || out.dot(_x) < 0.955) out.copy(_x); return out; }
  muzzle(w: WeaponState, k: number, out: Vector3) { return this.torsoPoint(w.m.at[k % w.m.at.length], out, w.m.part === Part.ArmL ? 0 : w.m.part === Part.ArmR ? 1 : -1); }
  canFire(w: WeaponState) { return !w.dead && w.cd <= 0 && w.ammo > 0; }

  private shoot(dt: number) {
    const bt = this.battle, c = this.ctl;
    this.weapons.forEach((w, i) => {
      const s = WEAPONS[w.m.kind], dmg = w.m.dmg ?? s.damage; w.cd = Math.max(0, w.cd - dt); w.blink = Math.max(0, w.blink - dt); if (w.dead) { w.spin = 0; return; } const trig = c.fire[i];
      switch (w.m.kind) {
        case 'gatling': { const go = trig && w.ammo > 0; w.spin = approach(w.spin, go ? 1 : 0, dt / (go ? s.spin! : 0.9)); if (go && this.spinSnd <= 0 && w.spin < 0.3) { this.spinSnd = 0.8; this.muzzle(w, 0, _a); bt.sound.play('spin', _a.x, _a.y, _a.z, 0.6); }
          if (go && w.spin >= 1 && w.cd <= 0) { w.cd += s.reload; w.ammo--; this.heat += s.heat; this.muzzle(w, 0, _a); this.shotDir(_a, _b); const sp = this.isPlayer ? 0.0045 : 0.011; _b.x += srnd(sp); _b.y += srnd(sp); _b.z += srnd(sp); _b.normalize(); bt.bullet(this, _a, _b, dmg, s.speed, s.range); w.blink = 0.05; if ((w.ammo & 1) === 0) bt.fx.muzzle(_a, _b, 0.42); if ((w.ammo & 3) === 0) bt.fx.chunk(this.torsoPoint([w.m.at[0][0], w.m.at[0][1], 0.6], _c), new Vector3(Math.cos(this.torsoYaw) * (w.m.part === Part.ArmR || w.m.part === Part.Right ? -3 : 3) + srnd(1), 2, -Math.sin(this.torsoYaw) * (w.m.part === Part.ArmR ? -3 : 3) + srnd(1)), 0.14, 0xdcae3c, false); bt.sound.play('gatling', _a.x, _a.y, _a.z, this.isPlayer ? 0.55 : 0.42, rnd(0.95, 1.05)); } break; }
        case 'cannon': case 'heavy': if (trig && w.cd <= 0 && w.ammo > 0) { w.cd = w.m.reload ?? s.reload; w.ammo--; this.heat += s.heat; this.muzzle(w, 0, _a); this.shotDir(_a, _b); if (!this.isPlayer) { _b.x += srnd(0.008); _b.y += srnd(0.006); _b.z += srnd(0.008); _b.normalize(); } bt.shell(this, _a, _b, dmg, s.speed, s.splash!, w.m.kind === 'heavy'); bt.fx.muzzle(_a, _b, w.m.kind === 'heavy' ? 1.9 : 1.4); bt.sound.play(w.m.kind === 'heavy' ? 'heavy' : 'cannon', _a.x, _a.y, _a.z, 1, rnd(0.94, 1.05)); const arm = w.m.part === Part.ArmL ? 0 : 1; this.cur.rec[arm] = 1; if (!this.def.boss) this.walker.rock(-0.75, arm ? 0.25 : -0.25); if (this.isPlayer) bt.shake(w.m.kind === 'heavy' ? 0.55 : 0.35); } break;
        case 'laser': if (trig && w.cd <= 0) { w.cd = w.m.reload ?? s.reload; this.heat += s.heat * (this.isPlayer ? 1 : 0.8); w.m.at.forEach((_, k) => { this.muzzle(w, k, _a); this.shotDir(_a, _b); if (!this.isPlayer) { _b.x += srnd(0.012); _b.y += srnd(0.008); _b.z += srnd(0.012); _b.normalize(); } bt.laser(this, _a, _b, dmg / w.m.at.length, s.range); }); w.blink = 0.3; bt.sound.play('laser', _a.x, _a.y, _a.z, 0.8, rnd(0.95, 1.06)); } break;
        case 'missiles': if ((trig || c.missiles) && w.cd <= 0 && w.ammo > 0 && w.salvo <= 0) { w.cd = w.m.reload ?? s.reload; w.salvo = Math.min(w.ammo, w.m.salvo ?? 6); w.salvoT = w.m.part === Part.Center && !this.def.boss ? 0.22 : 0; w.target = this.locked ? this.lockTarget : null; w.point.copy(c.aim); }
          if (w.salvo > 0 && (w.salvoT -= dt) <= 0) { w.salvoT = 0.065; w.salvo--; w.ammo--; this.heat += s.heat * (this.isPlayer ? 1 : 0.4); this.muzzle(w, w.salvo, _a); if (!w.target) w.point.copy(c.aim); const n = w.salvo; _b.set(((n * 7) % 5 - 2) * 0.32, ((n * 3) % 4 - 1.5) * 0.3, 0).applyQuaternion(this.cur.tq); _a.add(_b); this.torsoDir(_b); _b.y += w.target ? 0.42 : 0.1; _b.x += srnd(0.07); _b.z += srnd(0.07); _b.normalize(); bt.missile(this, _a, _b, dmg, s.speed, w.target, w.point); bt.fx.muzzle(_a, _b, 0.5); bt.sound.play('missile', _a.x, _a.y, _a.z, 0.6, rnd(0.9, 1.12)); } break;
        case 'bolt': if (trig && w.cd <= 0) { w.cd = w.m.reload ?? s.reload; this.muzzle(w, 0, _a); _b.subVectors(c.aim, _a).normalize(); bt.bolt(this, _a, _b, dmg, s.speed, this.lockTarget); bt.fx.zap(_a, 1.6, 6); bt.sound.play('zap', _a.x, _a.y, _a.z, 1); } break;
        case 'blade': if (trig && w.cd <= 0) { w.cd = s.reload; w.blink = 0.35; this.heat += s.heat; bt.slash(this, dmg); } break;
      }
    });
    this.spinSnd -= dt; const op = this.weapons.some((w) => w.m.kind === 'missiles' && (w.salvo > 0 || w.cd > (w.m.reload ?? 6) - 1)); this.lid = damp(this.lid, op ? 1 : 0, op ? 14 : 5, dt); this.cur.rec[0] = Math.max(0, this.cur.rec[0] - dt * 2.4); this.cur.rec[1] = Math.max(0, this.cur.rec[1] - dt * 2.4);
  }
  private spinSnd = 0;
  /** Trigger sort: which weapon indices belong to a named group. */
  groups(): { name: string; idx: number[] }[] { const g: { name: string; idx: number[] }[] = []; this.weapons.forEach((w, i) => { if (w.m.kind === 'missiles') return; const n = w.m.name ?? WEAPONS[w.m.kind].name, f = g.find((q) => q.name === n); if (f) f.idx.push(i); else g.push({ name: n, idx: [i] }); }); return g; }

  private punching(dt: number, on: boolean) {
    this.punchCd = Math.max(0, this.punchCd - dt); if (this.ctl.punch && on && this.punchT < 0 && this.punchCd <= 0 && (!this.dead[4] || !this.dead[5]) && !this.def.boss) { this.punchT = 0; this.punchHit = false; this.punchCd = 1.15; this.battle.sound.play('swing', this.pos.x, this.pos.y + 5, this.pos.z, 0.8); }
    if (this.punchT >= 0) { this.punchT += dt / 0.62; if (!this.punchHit && this.punchT > 0.42) { this.punchHit = true; this.battle.punch(this); } if (this.punchT >= 1) this.punchT = -1; }
  }
  get punchSide() { return this.dead[5] ? 0 : 1; }
  private burning(dt: number) {
    this.burnT -= dt; if (this.burnT > 0) return; this.burnT = 0.16; const bt = this.battle; for (let i = 0; i < this.dead.length; i++) { const h = this.struct[i] / this.def.struct[i]; if (!this.dead[i] && h > 0.55) continue; if (Math.random() < 0.4) { this.partPos(i, _a); _a.x += srnd(0.5); _a.z += srnd(0.5); if (this.dead[i] || h < 0.3) { bt.fx.smoke(_a, 1, 0.8, 0x55515a, 2.6, 0.4, 1.6); if (Math.random() < 0.4) bt.fx.fire(_a, 1, 0.8); } else bt.fx.smoke(_a, 1, 0.5, 0x8d888c, 2, 0.3, 1.1); } } if (this.heat > 72) bt.fx.steam(this.torsoPoint([srnd(1), 2.6, -1.4], _a), 1, 0.8);
  }
  fallAngle = 0; private fallV = 0; oldFall = 0;
  private dying(dt: number) {
    const bt = this.battle; this.deathT += dt; const t = this.deathT; this.oldFall = this.fallAngle; if (t > 0.35 && this.fallAngle < this.fallMax) { this.fallV += (0.35 + 2.7 * Math.sin(this.fallAngle + 0.1)) * dt; this.fallAngle = Math.min(this.fallMax, this.fallAngle + this.fallV * dt); if (this.fallAngle >= this.fallMax) { const h = this.def.height * 0.55, p = new Vector3(this.pos.x - this.fallAx.z * h, this.pos.y + 0.6, this.pos.z + this.fallAx.x * h); bt.sound.play('fall', p.x, p.y, p.z, 1); bt.fx.dust(p, 16, 3.6, bt.dustColor(p.x, p.z), 8); bt.shakeAt(p, 1); bt.world.buildings.blast(p, 4.5, 40); bt.world.props.trample(p.x, p.z, 4, -this.fallAx.z, this.fallAx.x, true); } }
    this.boom -= dt; const big = this.def.boss ? 2 : 1; if (t < 3.4 * big && this.boom <= 0) { this.boom = rnd(0.16, 0.42); this.corpsePoint(_a); bt.fx.explosion(_a, rnd(0.6, 1.3) * big); bt.sound.play('blast', _a.x, _a.y, _a.z, 0.6, rnd(0.8, 1.2)); if (t > 3 * big) { bt.fx.explosion(_a, 3 * big); bt.fx.burst(_a, 16, 1, this.def.color, 16, 2); bt.sound.play('explosion', _a.x, _a.y, _a.z, 1); bt.shakeAt(_a, 1.2); this.boom = 99; } } if (t < 55 && Math.random() < dt * (t < 20 ? 9 : 4)) { this.corpsePoint(_a); bt.fx.smoke(_a, 1, 1.5 * big, 0x4d4952, 3.2, 0.6, 3); if (t < 34) bt.fx.fire(_a, 1, 1.4 * big); }
  }
  private corpsePoint(out: Vector3) { out.set(srnd(this.radius * 0.7), rnd(this.def.hipY, this.height), srnd(this.radius * 0.7)); out.applyAxisAngle(this.fallAx, this.fallAngle).add(this.pos); out.y = Math.max(out.y, this.pos.y + 0.5); return out; }

  /* ------------------------------------------------------------ drawing */
  private vp = pose(); private fq = new Quaternion(); private wheel = 0;
  /** Interpolated torso transform for cameras. */
  view(alpha: number, p: Vector3, q: Quaternion) { p.lerpVectors(this.old.tp, this.cur.tp, alpha); q.slerpQuaternions(this.old.tq, this.cur.tq, alpha); }
  render(alpha: number, dt: number) {
    const m = this.model; if (!m) return; const o = this.old, c = this.cur, v = this.vp, w = this.walker; v.pp.lerpVectors(o.pp, c.pp, alpha); v.pq.slerpQuaternions(o.pq, c.pq, alpha); v.tp.lerpVectors(o.tp, c.tp, alpha); v.tq.slerpQuaternions(o.tq, c.tq, alpha);
    const fa = lerp(this.oldFall, this.fallAngle, alpha); if (fa > 0) { this.fq.setFromAxisAngle(this.fallAx, fa); m.root.quaternion.copy(this.fq); _a.copy(this.pos); m.root.position.copy(this.pos).sub(_a.applyQuaternion(this.fq)); m.root.position.y -= smoothstep(0, 1.4, fa) * 0.1; } else { m.root.quaternion.identity(); m.root.position.set(0, 0, 0); }
    m.pelvis.position.copy(v.pp); m.pelvis.quaternion.copy(v.pq); m.torso.position.copy(v.tp); m.torso.quaternion.copy(v.tq);
    // punch: swing one arm forward with the whole torso behind it
    const pt = lerp(o.punch, c.punch, alpha), ps = this.punchSide, k = pt > 0 ? (pt < 0.25 ? -smoothstep(0, 0.25, pt) * 0.5 : pt < 0.45 ? lerp(-0.5, 1, smoothstep(0.25, 0.45, pt)) : 1 - smoothstep(0.5, 1, pt)) : 0; if (k) m.torso.quaternion.multiply(_q.setFromAxisAngle(UP, k * 0.42 * (ps ? 1 : -1)));
    m.arms.forEach((g, i) => { if (!g || g.parent !== m.torso) return; const r = lerp(o.rec[i], c.rec[i], alpha), pk = i === ps ? k : 0; g.rotation.x = -lerp(o.arm[i], c.arm[i], alpha) - pk * 0.35; g.position.z = this.def.armPivot[2] - r * r * 0.9 + pk * 1.9; });
    // legs
    this.def.legs.forEach((l, i) => {
      const f = w.feet[i], L = m.legs[i]; L.foot.quaternion.slerpQuaternions(f.prevQ, f.q, alpha); L.foot.position.lerpVectors(f.prevPos, f.pos, alpha); _b.set(0, l.ankle, 0).applyQuaternion(L.foot.quaternion).add(L.foot.position); L.foot.position.copy(_b);
      _a.set(...l.hip).applyQuaternion(v.pq).add(v.pp); this.pole(l.knee, l.hip, w.yaw, _c); solveKnee(_a, _b, l.thigh, l.shin, _c, _k); L.thigh.position.copy(_a); this.bone(L.thigh.quaternion, _a, _k, v.pq); L.shin.position.copy(_k); this.bone(L.shin.quaternion, _k, _b, v.pq);
    });
    this.wheel += dt; m.spin.forEach((s, i) => { const ws = this.weapons.filter((q) => q.m.kind === 'gatling')[i] ?? this.weapons.find((q) => q.m.kind === 'gatling'); s.node.rotation.z += (ws?.spin ?? 0) * 26 * dt; });
    if (m.lid) { m.lid.rotation.x = -this.lid * 1.15; } if (m.extra.teeth1) { const sp = this.alive ? 1 : 0; this.teethA += dt * 3.2 * sp; m.extra.teeth1.rotation.x = this.teethA; m.extra.teeth2.rotation.x = -this.teethA; }
    if (m.extra.bladeL) { const bl = this.weapons[0], t = Math.max(bl.blink, this.weapons[1].blink) / 0.35, cut = Math.sin(t * Math.PI), idle = Math.sin(this.wheel * 2) * 0.05; m.extra.bladeL.rotation.set(-cut * 0.25, -0.12 + idle - 0.35 * (1 - cut) * (t > 0 ? 1.4 : 0.6) + cut * 0.35 + 0.3, 0); m.extra.bladeR.rotation.set(-cut * 0.25, -m.extra.bladeL.rotation.y, 0); }
    m.mats.forEach((mt, i) => { if (!mt) return; mt.uniforms.uDamage.value = this.dead[i] ? 1 : clamp01((1 - this.partHealth(i)) * 0.92); mt.uniforms.uFlash.value = this.flash * 0.45; });
    if (!this.alive) m.mats.forEach((mt) => { if (mt) mt.uniforms.uDamage.value = Math.max(mt.uniforms.uDamage.value as number, clamp01(this.deathT / 3) * 0.72); });
  }
  private bone(q: Quaternion, a: Vector3, b: Vector3, body: Quaternion) { _y.subVectors(a, b).normalize(); _x.set(1, 0, 0).applyQuaternion(body); _z.crossVectors(_x, _y).normalize(); _x.crossVectors(_y, _z); M.set(_x.x, _y.x, _z.x, 0, _x.y, _y.y, _z.y, 0, _x.z, _y.z, _z.z, 0, 0, 0, 0, 1); q.setFromRotationMatrix(M); }
  setVisible(v: boolean) { if (this.model) this.model.root.visible = v; }
}
