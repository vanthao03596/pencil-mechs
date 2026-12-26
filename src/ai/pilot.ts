import { Vector3 } from 'three';
import { angleDiff, clamp, rnd, srnd, yawOf } from '../core/math';
import { WEAPONS } from '../mech/defs';
import type { Mech } from '../mech/mech';
import type { Unit } from '../game/unit';
import { Senses, Wobble, lead } from '../units/vehicles';

interface Habit { near: number; far: number; /** keeps circling instead of standing */ restless: number; rush?: boolean; heat: number; aim: number; walk: number; }
const HABITS: Record<string, Habit> = {
  pushpin: { near: 45, far: 95, restless: 1, heat: 80, aim: 1.15, walk: 1 },
  scissors: { near: 0, far: 6, restless: 0, rush: true, heat: 82, aim: 1.1, walk: 1 },
  binder: { near: 150, far: 250, restless: 0.35, heat: 78, aim: 1, walk: 1 },
  eraser: { near: 55, far: 130, restless: 0.4, heat: 74, aim: 0.95, walk: 0.95 },
  shredder: { near: 40, far: 200, restless: 0, heat: 92, aim: 1.7, walk: 1 },
  sharpener: { near: 50, far: 110, restless: 0.8, heat: 76, aim: 0.9, walk: 1 },
  stapler: { near: 60, far: 140, restless: 0.6, heat: 76, aim: 0.85, walk: 1 },
  typewriter: { near: 60, far: 150, restless: 0.4, heat: 72, aim: 0.85, walk: 1 },
};
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3();

/** Drives a mech through the same controls the player has. */
export class Pilot {
  senses: Senses; h: Habit; path: [number, number][] | null = null; dest: [number, number] | null = null; protected think = rnd(0.2, 1); private bad = new Vector3(); private stuckT = 0; private dodge = 0; private dodgeDir = 0; private wob = new Wobble(); private wait: number[]; private clinch = 0; private clinchMax = 3; private breakT = 0; private breakDir = 0; private burst = 0; private rest = rnd(0.5, 1.5); private cooling = false; private leap = 0; private leapCd = rnd(3, 6); private gossip = 0;
  /** Stay near this spot unless the enemy shows up. */ home: { x: number; z: number; r: number } | null = null;
  /** Fixed route (boss). */ route: [number, number][] | null = null;
  /** Follow this friend when there is nothing to shoot. */ buddy: Mech | null = null;
  /** Enemies know roughly where the player is. */ alerted = true; asleep = false; skill = 1; onRouteEnd: (() => void) | null = null; holdFire = false;
  constructor(public m: Mech) { this.h = HABITS[m.def.id] ?? HABITS.stapler; this.senses = new Senses(m, (o) => m.eye(o)); this.senses.range = m.def.id === 'binder' ? 480 : 380; this.wait = m.weapons.map(() => rnd(1)); }

  update(dt: number) {
    const m = this.m, c = m.ctl, bt = m.battle, s = this.senses; c.jump = false; c.punch = false; c.missiles = false; c.reverse = false; c.fire.fill(false); this.wob.step(dt); if (this.asleep) { c.mag = 0; c.aimYaw = m.yaw + Math.sin(bt.time * 0.4 + m.id) * 0.4; c.aimPitch = 0; if (m.lastHitT > 0 && bt.time - m.lastHitT < 0.2) this.wake(); s.update(dt); if (s.visible && s.target && m.pos.distanceTo(s.target.pos) < 170) this.wake(); return; }
    s.update(dt); const t = s.target; if (m.hitBy && bt.time - m.lastHitT < 0.1 && !s.known) { s.last.copy(m.hitBy.pos); s.lostT = Math.min(s.lostT, 3); }
    if (this.alerted && t && !s.visible && (this.gossip -= dt) <= 0) { this.gossip = rnd(6, 9); if (s.lostT > 5) { s.last.set(t.pos.x + srnd(45), t.pos.y, t.pos.z + srnd(45)); } }
    this.aimAt(dt, t); this.steer(dt, t); if (t) this.trigger(dt, t);
  }
  wake() { if (!this.asleep) return; this.asleep = false; this.m.battle.event('wake', this.m); for (const o of this.m.battle.mechs) { const p = o.ai; if (p instanceof Pilot && p.asleep && o.team === this.m.team && o.pos.distanceTo(this.m.pos) < 140) p.asleep = false; } }

  /* ---------------------------------------------------------------- aiming */
  protected aimAt(dt: number, t: Unit | null) {
    const m = this.m, c = m.ctl, s = this.senses; c.lock = t && s.known ? t : null;
    if (t && s.known) {
      m.eye(_a); if (s.visible) { const sp = this.mainSpeed(); lead(_a, t, sp, _b); } else { _b.copy(s.last); _b.y += 5; }
      const dist = _a.distanceTo(_b), diff = m.team === 1 ? m.battle.diff.aim : 0.8, lat = Math.min(1, t.vel.length() / 22), e = 0.02 * this.h.aim * this.skill * diff * (0.7 + 0.9 * lat) * (1 + 1.6 / (1 + s.seenT * 1.2)); _b.x += this.wob.a * e * dist * 0.8; _b.z += this.wob.a * e * dist * 0.8 * (this.m.id & 1 ? 1 : -1); _b.y += this.wob.b * e * dist * 0.55; c.aim.copy(_b); _c.subVectors(_b, _a); c.aimYaw = yawOf(_c.x, _c.z); c.aimPitch = Math.atan2(_c.y, Math.hypot(_c.x, _c.z));
    } else { const p = this.path; c.aimYaw = p && p.length ? yawOf(p[0][0] - m.pos.x, p[0][1] - m.pos.z) : m.yaw + Math.sin(m.battle.time * 0.5 + m.id) * 0.7; c.aimPitch = 0; m.torsoDir(_c); c.aim.copy(m.pos).addScaledVector(_c, 200); void dt; }
  }
  private mainSpeed() { let v = Infinity; for (const w of this.m.weapons) if (!w.dead && w.m.kind !== 'laser' && w.m.kind !== 'blade' && w.m.kind !== 'missiles') v = Math.min(v, Math.max(200, WEAPONS[w.m.kind].speed)); return v; }

  /* ---------------------------------------------------------------- walking */
  protected choose(t: Unit | null) {
    const m = this.m, bt = m.battle, nav = bt.world.nav, s = this.senses, h = this.h; if (!t || (!s.known && s.lostT > 7 && !this.alerted)) { this.dest = this.idle(); return; }
    const tx = s.last.x || t.pos.x, tz = s.last.z || t.pos.z, bear = yawOf(m.pos.x - tx, m.pos.z - tz), hot = m.heat > 62 || m.shutdown > 0, weak = m.health < 0.4; let best = -1e9, bp: [number, number] | null = null; const d0 = Math.hypot(m.pos.x - tx, m.pos.z - tz);
    if (h.rush) { const n = nav.nearest(tx, tz, 1, 8); this.dest = n; return; }
    const near = h.near * (weak ? 1.25 : 1), far = h.far * (weak ? 1.2 : 1);
    for (let i = 0; i < 15; i++) {
      let x: number, z: number; if (i < 5) { const a = rnd(6.28), r = rnd(12, 50); x = m.pos.x + Math.sin(a) * r; z = m.pos.z + Math.cos(a) * r; } else { const a = bear + srnd(i < 10 ? 0.7 : 1.9), r = rnd(near, far); x = tx + Math.sin(a) * r; z = tz + Math.cos(a) * r; }
      if (!nav.open(x, z, 2) || !bt.world.inside(x, z, 20)) continue; if (this.home && Math.hypot(x - this.home.x, z - this.home.z) > this.home.r) continue; const d = Math.hypot(x - tx, z - tz), go = Math.hypot(x - m.pos.x, z - m.pos.z); let v = rnd(16) - go * (d0 > far * 1.5 ? 0.08 : 0.3) - Math.max(0, near - d) * 1.2 - Math.max(0, d - far) * 0.5;
      if (go < 14) v -= 14 * h.restless; _a.set(x, bt.world.terrain.height(x, z) + m.def.hipY + 3, z); _b.set(tx, t.pos.y + t.height * 0.6, tz); const see = bt.world.los(_a, _b); v += see ? (hot ? -25 : 55) : hot ? 20 : 0; for (const o of bt.mechs) if (o !== m && o.alive && o.team === m.team && Math.hypot(o.pos.x - x, o.pos.z - z) < 24) v -= 34; if (v > best) { best = v; bp = [x, z]; }
    }
    this.dest = bp ?? nav.nearest(tx, tz, 2, 30);
  }
  /** Where to go when nothing is going on. */
  protected idle(): [number, number] | null { const m = this.m, nav = m.battle.world.nav; if (this.buddy && this.buddy.alive) { const b = this.buddy, a = b.yaw + 2.4; return Math.hypot(b.pos.x - m.pos.x, b.pos.z - m.pos.z) > 32 ? nav.nearest(b.pos.x + Math.sin(a) * 20, b.pos.z + Math.cos(a) * 20, 2, 12) : null; } if (this.home) return Math.hypot(this.home.x - m.pos.x, this.home.z - m.pos.z) > 18 ? [this.home.x, this.home.z] : null; return null; }

  protected steer(dt: number, t: Unit | null) {
    const m = this.m, c = m.ctl, bt = m.battle, nav = bt.world.nav, s = this.senses; c.mag = 0; if (m.shutdown > 0 || m.walker.down) return; this.think -= dt; this.leapCd -= dt;
    if (this.route) { const r = this.route; while (r.length && Math.hypot(r[0][0] - m.pos.x, r[0][1] - m.pos.z) < 9) { r.shift(); if (!r.length) { this.onRouteEnd?.(); } } if (r.length) { const dx = r[0][0] - m.pos.x, dz = r[0][1] - m.pos.z, l = Math.hypot(dx, dz); c.dx = dx / l; c.dz = dz / l; c.mag = 1; } return; }
    const d = t ? Math.hypot(t.pos.x - m.pos.x, t.pos.z - m.pos.z) : 1e9; if (this.home && t && s.known && d > this.home.r * 2.2 && !s.visible) { /* do not leave the post */ }
    if (this.think <= 0) { this.choose(t); this.think = this.h.rush ? rnd(0.5, 0.9) : rnd(2.4, 4.4); this.path = this.dest ? nav.path(m.pos.x, m.pos.z, this.dest[0], this.dest[1]) : null; }
    else if (!s.visible && s.known && s.lostT > 1.1 && s.lostT < 1.1 + dt * 2) this.think = Math.min(this.think, 0.1);
    let dx = 0, dz = 0, mag = 0; const p = this.path; if (p && p.length) { while (p.length > 1 && Math.hypot(p[0][0] - m.pos.x, p[0][1] - m.pos.z) < 6 + Math.abs(m.speed) * 0.25) p.shift(); dx = p[0][0] - m.pos.x; dz = p[0][1] - m.pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const stop = this.h.rush ? 2 : 5; if (p.length > 1 || l > stop) mag = p.length === 1 ? clamp(l / 14, 0.35, 1) : 1; else this.path = null; }
    // Scissors rush in, cut a few times and dart away before they come again.
    if (this.h.rush && t && !this.m.def.boss) { if (this.breakT > 0) this.breakT -= dt; else if (d < m.radius + t.radius + 6) { this.clinch += dt; if (this.clinch > this.clinchMax) { this.clinch = 0; this.clinchMax = rnd(2.4, 4.2); this.breakT = rnd(2.6, 4); const a0 = yawOf(m.pos.x - t.pos.x, m.pos.z - t.pos.z), side = Math.random() < 0.5 ? -1 : 1; this.breakDir = a0; for (const k of [0.5, -0.5, 1.1, -1.1, 0, 1.7, -1.7]) { const a1 = a0 + k * side; if (nav.clear(m.pos.x, m.pos.z, m.pos.x + Math.sin(a1) * 42, m.pos.z + Math.cos(a1) * 42)) { this.breakDir = a1; break; } } } } else this.clinch = Math.max(0, this.clinch - dt); }
    if (this.breakT > 0) { dx = Math.sin(this.breakDir); dz = Math.cos(this.breakDir); mag = 1; } else if (this.h.rush && t && s.visible && d < 60) { dx = (t.pos.x - m.pos.x) / d; dz = (t.pos.z - m.pos.z) / d; mag = d < m.radius + t.radius + 3.5 ? 0 : 1; }
    if (mag) for (const o of bt.mechs) if (o !== m && o.alive) { const ox = m.pos.x - o.pos.x, oz = m.pos.z - o.pos.z, l = Math.hypot(ox, oz), r = m.radius + o.radius + 7; if (l < r && !(this.h.rush && o === t)) { const k = ((r - l) / r) * 1.4; dx += (ox / l) * k; dz += (oz / l) * k; } }
    // walk backwards when the enemy is too close
    if (t && s.visible && !this.h.rush && d < this.h.near * 0.75 && this.h.near > 30) { const ax = (m.pos.x - t.pos.x) / d, az = (m.pos.z - t.pos.z) / d; if (nav.clear(m.pos.x, m.pos.z, m.pos.x + ax * 14, m.pos.z + az * 14)) { dx = ax; dz = az; mag = 1; const back = Math.abs(angleDiff(m.yaw, yawOf(dx, dz))) > 1.9; c.reverse = back; } }
    if (this.dodge > 0) { this.dodge -= dt; dx = Math.sin(this.dodgeDir); dz = Math.cos(this.dodgeDir); mag = 1; }
    const l = Math.hypot(dx, dz) || 1; c.dx = dx / l; c.dz = dz / l; c.mag = mag * this.h.walk * (this.cooling && !this.h.rush ? 0.8 : 1);
    // getting nowhere?
    if (mag > 0.3) { this.stuckT += dt; if (this.stuckT > 1.8) { if (Math.hypot(m.pos.x - this.bad.x, m.pos.z - this.bad.z) < 2.2) { this.dodge = rnd(0.9, 1.7); this.dodgeDir = m.yaw + Math.PI + srnd(1.2); this.think = 0; if (Math.random() < 0.6) c.punch = true; if (m.def.jump && Math.random() < 0.6) this.leap = 1.3; } this.stuckT = 0; this.bad.copy(m.pos); } } else { this.stuckT = 0; this.bad.copy(m.pos); }
    // leaping over houses and at the enemy
    if (m.def.jump && t && this.leapCd <= 0 && this.breakT <= 0 && m.fuel > 0.8 && m.grounded && this.h.rush && s.known) { const blocked = !nav.clear(m.pos.x, m.pos.z, t.pos.x, t.pos.z); if ((blocked && d < 130 && d > 25) || (!blocked && d > 24 && d < 58)) { this.leap = blocked ? 1.9 : 0.9; this.leapCd = rnd(5, 8); } }
    if (this.leap > 0) { this.leap -= dt; c.jump = true; if (t && this.h.rush && this.breakT <= 0) { c.dx = (t.pos.x - m.pos.x) / d; c.dz = (t.pos.z - m.pos.z) / d; c.mag = 1; } }
  }

  /* ---------------------------------------------------------------- shooting */
  protected trigger(dt: number, t: Unit) {
    const m = this.m, c = m.ctl, s = this.senses, bt = m.battle; if (this.holdFire || (bt.peaceful && m.team === 1) || !s.visible || s.seenT < 0.55 * bt.diff.react || !m.onTarget) { this.wait = this.wait.map((w) => Math.max(w, 0.12)); return; }
    const d = m.pos.distanceTo(t.pos), gap = d - m.radius - t.radius; if (m.heat > this.h.heat) this.cooling = true; else if (m.heat < this.h.heat * 0.5) this.cooling = false; this.rest -= dt; if (this.rest <= 0) { if (this.burst > 0) { this.burst = 0; this.rest = rnd(0.7, 1.5) * bt.diff.react; } else { this.burst = 1; this.rest = rnd(1.2, 2.4); } }
    m.weapons.forEach((w, i) => { this.wait[i] -= dt; if (w.dead || w.ammo <= 0) return; const k = w.m.kind, st = WEAPONS[k]; if (k === 'blade') { if (gap < 7) c.fire[i] = true; return; } if (d > st.range * 0.92 || this.cooling) return; if (k === 'gatling') { if (this.burst && d < 330) c.fire[i] = true; return; } if (w.cd > 0) { this.wait[i] = rnd(0.05, 0.7) * bt.diff.react; return; } if (this.wait[i] > 0) return; if (m.heat + st.heat > 94) return; if (k === 'missiles') { if (m.locked) { c.missiles = true; } else if (m.lockT <= 0 && d < 60) c.missiles = true; return; } c.fire[i] = true; });
    if (gap < 4.6 && !this.h.rush && Math.random() < dt * 2.2) c.punch = true; if (this.h.rush && gap < 5 && m.weapons.every((w) => w.m.kind !== 'blade' || w.dead)) c.punch = true; void _d;
  }
}
