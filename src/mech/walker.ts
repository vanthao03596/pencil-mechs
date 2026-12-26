import { Quaternion, Vector3 } from 'three';
import { TAU, angleDiff, clamp, damp, lerp, lerpAngle, smoothstep } from '../core/math';
import type { World } from '../world/world';
import type { MechDef } from './defs';

export interface Foot {
  pos: Vector3; yaw: number; q: Quaternion; planted: boolean; t: number; from: Vector3; fromYaw: number; fromQ: Quaternion; to: Vector3; toYaw: number; toQ: Quaternion; lift: number; prevPos: Vector3; prevQ: Quaternion;
  /** distance walked while planted; must stay 0 */ slide: number; load: number;
}
export interface FootEvent { foot: number; strength: number; land: boolean; }

const UP = new Vector3(0, 1, 0), _v = new Vector3(), _n = new Vector3(), _q = new Quaternion(), _q3 = new Quaternion(), _lq = new Quaternion(), _f = new Vector3(), _pv = new Vector3();

/**
 * Procedural gait. The body glides; feet are planted on the ground in world space and never move
 * until it is their turn to step to where the body will be.
 */
export class Walker {
  /** Ground reference below the body. */
  p = new Vector3(); yaw = 0; speed = 0; yawRate = 0;
  vx = 0; vz = 0; vy = 0; air = false; airTime = 0;
  feet: Foot[] = [];
  /** pelvis offsets */ sway = 0; surge = 0; comp = 0; private compV = 0; roll = 0; private reach = 0; bob = 0;
  leanF = 0; private leanV = 0; leanS = 0; private leanSV = 0; private lastSpeed = 0; private acc = 0;
  private group: 0 | 1 = 0; private rest = 1; private swing = -1; private slack = 0;
  events: FootEvent[] = []; hipY: number;
  /** legs that no longer carry weight properly */ broken: boolean[] = []; down = false; downT = 0;
  maxStretch = 0;
  constructor(public d: MechDef, private world: World) { this.hipY = d.hipY; this.feet = d.legs.map(() => ({ pos: new Vector3(), yaw: 0, q: new Quaternion(), planted: true, t: 0, from: new Vector3(), fromYaw: 0, fromQ: new Quaternion(), to: new Vector3(), toYaw: 0, toQ: new Quaternion(), lift: 1, prevPos: new Vector3(), prevQ: new Quaternion(), slide: 0, load: 0 })); this.broken = d.legs.map(() => false); }

  place(x: number, z: number, yaw: number) {
    this.yaw = yaw; this.p.set(x, this.world.surface(x, z, 1e6), z); this.speed = 0; this.vx = this.vz = this.vy = 0; this.air = false;
    this.feet.forEach((f, i) => { this.neutral(i, x, z, yaw, f.pos); f.pos.y = this.world.surface(f.pos.x, f.pos.z, this.p.y + 2.5); f.yaw = yaw; this.footQ(f.pos.x, f.pos.z, yaw, f.pos.y, f.q); f.planted = true; f.prevPos.copy(f.pos); f.prevQ.copy(f.q); });
  }
  private neutral(i: number, x: number, z: number, yaw: number, out: Vector3) { const [rx, rz] = this.d.legs[i].rest, s = Math.sin(yaw), c = Math.cos(yaw); return out.set(x + rx * c + rz * s, 0, z - rx * s + rz * c); }
  private footQ(x: number, z: number, yaw: number, y: number, out: Quaternion) {
    const roof = this.world.onRoof(x, z, y); if (roof) _n.set(0, 1, 0); else { this.world.terrain.normal(x, z, _n); const r = this.world.buildings.rubbleAt(x, z); if (r > 0.05) { const e = 0.9, w = this.world.buildings; _n.x += (w.rubbleAt(x - e, z) - w.rubbleAt(x + e, z)) * 0.35; _n.z += (w.rubbleAt(x, z - e) - w.rubbleAt(x, z + e)) * 0.35; _n.normalize(); } }
    out.setFromUnitVectors(UP, _n); return out.multiply(_q.setFromAxisAngle(UP, yaw));
  }
  /** Surface height for a foot; avoids stepping over a roof edge. */
  private footGround(p: Vector3) {
    const ref = this.p.y + 2.6; let y = this.world.surface(p.x, p.z, ref);
    if (y < this.p.y - 3) { // nothing to stand on here: pull the foot back under the body
      for (let k = 0.8; k > 0.15; k -= 0.2) { const x = lerp(this.p.x, p.x, k), z = lerp(this.p.z, p.z, k), g = this.world.surface(x, z, ref); if (g >= this.p.y - 3) { p.x = x; p.z = z; y = g; break; } }
    }
    p.y = y;
  }

  /** Moves the gait forward. Speed, yaw and p.x/p.z have already been updated by the owner. */
  step(dt: number) {
    const d = this.d, n = this.feet.length, top = d.kmh / 3.6; this.events.length = 0;
    for (const f of this.feet) { f.prevPos.copy(f.pos); f.prevQ.copy(f.q); }
    const v = Math.hypot(this.vx, this.vz), k = clamp(v / top, 0, 1), biped = n === 2;
    const P = lerp(d.stepSlow, d.stepFast, Math.pow(k, 0.75)), T = P * lerp(0.74, 0.9, k);
    if (this.air) this.hang(dt); else {
      const limp = biped && (this.broken[0] || this.broken[1]);
      this.rest += dt;
      if (this.swing < 0) {
        const moving = v > 0.35 || Math.abs(this.yawRate) > 0.12; let need = -1;
        // which feet are far from where they should be?
        let worst = 0, wg: 0 | 1 = 0, og: 0 | 1 = 0, over = false, ol = 0;
        for (let i = 0; i < n; i++) {
          this.neutral(i, this.p.x, this.p.z, this.yaw, _v); const f = this.feet[i], e = Math.hypot(_v.x - f.pos.x, _v.z - f.pos.z) + Math.abs(angleDiff(f.yaw, this.yaw)) * 1.6; if (e > worst) { worst = e; wg = d.legs[i].group; }
          if (f.load + (v * dt * 1.6) / (d.legs[i].thigh + d.legs[i].shin) > 0.985 && e > 0.5 && f.load > ol) { over = true; ol = f.load; og = d.legs[i].group; }
        }
        if (this.down) need = -1;
        else if (over) need = og; else if (moving && this.rest >= P - T) need = 1 - this.group; else if (!moving && worst > 0.42 && this.rest > 0.16) need = wg;
        if (need >= 0) { this.group = need as 0 | 1; this.swing = need; this.feet.forEach((f, i) => { if (d.legs[i].group !== need) return; f.planted = false; f.t = 0; f.from.copy(f.pos); f.fromYaw = f.yaw; f.fromQ.copy(f.q); f.lift = d.lift * lerp(0.55, 1, k) * (this.broken[i] ? 0.35 : 1); }); }
      }
      if (this.swing >= 0) {
        const g = this.swing; let done = true, tight = 0; for (const f of this.feet) if (f.planted) tight = Math.max(tight, f.load); const hurry = 1 + clamp((tight - 0.85) / 0.05, 0, 3);
        this.feet.forEach((f, i) => {
          if (d.legs[i].group !== g || f.planted) return;
          const dur = Math.max(0.16, T) * (this.broken[i] ? 0.8 : 1), rem = (1 - f.t) * dur;
          if (f.t < 0.72) { // keep aiming at where the body will be
            const y2 = this.yaw + this.yawRate * rem * 0.9; this.neutral(i, this.p.x + this.vx * rem, this.p.z + this.vz * rem, y2, f.to); let lx = this.vx * (2 * P - T) * 0.5, lz = this.vz * (2 * P - T) * 0.5; const L = Math.hypot(lx, lz), M = this.maxLead(i) * 0.93; if (L > M) { lx *= M / L; lz *= M / L; } f.to.x += lx; f.to.z += lz; f.toYaw = y2; this.footGround(f.to); this.footQ(f.to.x, f.to.z, y2, f.to.y, f.toQ);
          }
          f.t = Math.min(1, f.t + (dt / dur) * hurry); const t = f.t, e = smoothstep(0, 1, t) * 0.75 + t * 0.25;
          f.pos.lerpVectors(f.from, f.to, e); f.yaw = lerpAngle(f.fromYaw, f.toYaw, e);
          // heavy foot: up quickly, hangs, then stomps down
          const up = t < 0.45 ? smoothstep(0, 0.45, t) : 1 - Math.pow((t - 0.45) / 0.55, 2.4); const hi = Math.max(f.from.y, f.to.y); f.pos.y = lerp(f.pos.y, Math.max(f.pos.y, hi), up) + up * f.lift; const gy = this.world.surface(f.pos.x, f.pos.z, this.p.y + 2.6); if (t < 0.97 && f.pos.y < gy + 0.12) f.pos.y = gy + 0.12;
          f.q.slerpQuaternions(f.fromQ, f.toQ, e); const pitch = (t < 0.35 ? smoothstep(0, 0.18, t) * (1 - smoothstep(0.18, 0.5, t)) * 0.55 : -smoothstep(0.45, 0.75, t) * (1 - smoothstep(0.85, 1, t)) * 0.22) * clamp(k * 1.6, 0.3, 1) * (this.speed < 0 ? -0.6 : 1); f.q.multiply(_q.setFromAxisAngle(_f.set(1, 0, 0), pitch));
          if (t >= 1) { f.pos.copy(f.to); f.q.copy(f.toQ); f.yaw = f.toYaw; f.planted = true; const s = lerp(0.65, 1, k); this.events.push({ foot: i, strength: s, land: false }); this.compV += (biped ? 1.5 : 0.7) * s * (this.broken[i] ? 2.3 : 1); this.leanV += 0.05 * s * Math.sign(this.speed || 1); }
          else done = false;
        });
        if (done) { this.swing = -1; this.rest = 0; }
      }
      // weight shift
      let ts = 0; if (biped && this.swing >= 0) { const f = this.feet[this.swing]; const w = Math.sin(clamp(f.t, 0, 1) * Math.PI); ts = (this.swing === 0 ? -1 : 1) * d.legs[0].hip[0] * 0.42 * w * lerp(1, 0.55, k); if (limp) ts += (this.broken[0] ? -1 : 1) * 0.35 * w; }
      this.sway = damp(this.sway, ts, 9, dt); this.roll = damp(this.roll, (ts / d.hipY) * 0.42 + (limp ? (this.broken[0] ? 0.09 : -0.09) : 0), 8, dt);
      const ph = this.swing >= 0 ? this.feet.find((f) => !f.planted)?.t ?? 1 : 1; this.surge = damp(this.surge, k * 0.22 * Math.cos(ph * TAU) * Math.sign(this.speed || 1), 8, dt); this.bob = damp(this.bob, biped ? Math.sin(ph * Math.PI) * 0.16 * (0.4 + k) : 0.1 * Math.sin(ph * Math.PI), 10, dt);
    }
    // vertical spring for impacts
    this.compV += (-this.comp * 78 - this.compV * 11) * dt; this.comp += this.compV * dt; this.comp = clamp(this.comp, -0.4, d.hipY * 0.46);
    // lean with acceleration, slightly under-damped so that the body rocks back
    const a = (this.speed - this.lastSpeed) / dt; this.lastSpeed = this.speed; this.acc = damp(this.acc, clamp(a, -14, 14), 7, dt);
    const tl = this.air ? 0.05 : clamp(this.acc * 0.017, -0.19, 0.17) + clamp(this.speed / top, -1, 1) * 0.055 + (this.down ? 0.16 : 0); this.leanV += ((tl - this.leanF) * 34 - this.leanV * 6.2) * dt; this.leanF += this.leanV * dt;
    const ts = clamp(-this.yawRate * k * 0.045, -0.1, 0.1) + (this.down ? 0.13 : 0); this.leanSV += ((ts - this.leanS) * 30 - this.leanSV * 6) * dt; this.leanS += this.leanSV * dt;
    // hips drop as far as needed so that both legs can reach the ground
    if (this.down) { this.downT += dt; }
    let need = 0; if (!this.air) {
      const yq = _q3.setFromAxisAngle(UP, this.yaw); this.lean(_lq).multiply(yq); const keep = this.reach; this.reach = 0; this.pelvis(_pv); this.reach = keep;
      const cap = d.hipY * 0.42; const over = (i: number) => { const f = this.feet[i], l = d.legs[i], m = l.thigh + l.shin - 0.03; _v.set(l.hip[0], l.hip[1], l.hip[2]).applyQuaternion(_lq).add(_pv); _f.set(0, l.ankle, 0).applyQuaternion(f.q).add(f.pos); const h = Math.hypot(_v.x - _f.x, _v.z - _f.z); f.load = h / m; if (f.planted) this.maxStretch = Math.max(this.maxStretch, f.load); return h < m ? _v.y - (_f.y + Math.sqrt(m * m - h * h)) : cap + 1; };
      for (let i = 0; i < n; i++) if (this.feet[i].planted) need = Math.max(need, Math.min(cap, over(i)));
      for (let i = 0; i < n; i++) if (!this.feet[i].planted) { const o = over(i); if (o > need + 0.3) { // a swinging foot trails a little instead of pulling the body down
        const f = this.feet[i], l = d.legs[i], m = l.thigh + l.shin - 0.04, dy = Math.min(m * 0.98, Math.max(0, _v.y - need - _f.y)), hm = Math.sqrt(m * m - dy * dy), h = Math.hypot(_v.x - _f.x, _v.z - _f.z); if (h > hm) { const k = 1 - hm / h; f.pos.x += (_v.x - _f.x) * k; f.pos.z += (_v.z - _f.z) * k; f.pos.y = Math.max(f.pos.y, this.world.surface(f.pos.x, f.pos.z, this.p.y + 2.6) + 0.08); } } else need = Math.max(need, o); }
    }
    this.reach = Math.max(need, damp(this.reach, need, 6, dt)); this.slack = need;
  }
  private maxLead(i: number) { const l = this.d.legs[i], m = l.thigh + l.shin, h = this.d.hipY - l.ankle; const off = Math.hypot(l.rest[0] - l.hip[0], l.rest[1] - l.hip[2]); return Math.max(1, Math.sqrt(Math.max(1, m * m - Math.pow(h * 0.84, 2))) - off * 0.6); }
  impulse(v: number) { this.compV += v; }
  rock(f: number, s: number) { this.leanV += f; this.leanSV += s; }

  private hang(dt: number) {
    const d = this.d; this.swing = -1; this.rest = 1; this.airTime += dt;
    this.feet.forEach((f, i) => { f.planted = false; this.neutral(i, this.p.x - this.vx * 0.05, this.p.z - this.vz * 0.05, this.yaw, _v); const y = this.p.y + (this.vy > 0 ? -0.1 : 0.35) + (i % 2 ? 0.25 : 0); const r = 1 - Math.exp(-9 * dt); f.pos.x = this.p.x + (f.pos.x - this.p.x) ; f.pos.x = lerp(f.pos.x + this.vx * dt, _v.x, r); f.pos.z = lerp(f.pos.z + this.vz * dt, _v.z, r); f.pos.y = lerp(f.pos.y + this.vy * dt, y, r); f.yaw = lerpAngle(f.yaw, this.yaw, r); f.q.slerp(_q.setFromAxisAngle(UP, f.yaw).multiply(new Quaternion().setFromAxisAngle(_f.set(1, 0, 0), 0.28)), r); }); void d;
    this.sway = damp(this.sway, 0, 6, dt); this.roll = damp(this.roll, 0, 6, dt); this.surge = damp(this.surge, 0, 6, dt); this.bob = damp(this.bob, 0, 6, dt);
  }
  takeOff(vy: number) { if (this.air) return; this.air = true; this.airTime = 0; this.vy = vy; this.swing = -1; }
  land(speed: number) {
    this.air = false; this.vy = 0; this.rest = 0; this.swing = -1;
    this.feet.forEach((f, i) => { f.to.set(f.pos.x, 0, f.pos.z); this.neutral(i, this.p.x, this.p.z, this.yaw, _v); if (Math.hypot(_v.x - f.to.x, _v.z - f.to.z) > 1.2) f.to.copy(_v); this.footGround(f.to); f.pos.copy(f.to); this.footQ(f.pos.x, f.pos.z, this.yaw, f.pos.y, f.q); f.yaw = this.yaw; f.planted = true; this.events.push({ foot: i, strength: clamp(0.8 + speed / 16, 0.8, 2.2), land: true }); });
    this.compV += clamp(speed * 0.75, 2, 13); this.leanV += 0.35;
  }

  /** Pelvis centre height above p.y. */
  get height() { return this.down ? lerp(this.d.hipY, this.d.hipY * 0.36, smoothstep(0, 0.9, this.downT)) - this.comp * 0.4 : this.d.hipY - this.comp + this.bob - this.reach; }
  pelvis(out: Vector3) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw), x = this.sway, z = this.surge; return out.set(this.p.x + x * c + z * s, this.p.y + this.height, this.p.z - x * s + z * c); }
  /** World lean of the body (without heading). */
  lean(out: Quaternion) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); out.setFromAxisAngle(_f.set(c, 0, -s), this.leanF); return out.multiply(_q.setFromAxisAngle(_f.set(s, 0, c), this.roll + this.leanS)); }
}

const _d = new Vector3(), _p = new Vector3();
/** Two-bone IK. Writes the knee position. */
export function solveKnee(hip: Vector3, ankle: Vector3, a: number, b: number, pole: Vector3, knee: Vector3) {
  _d.subVectors(ankle, hip); let l = _d.length(); if (l < 1e-4) l = 1e-4; _d.divideScalar(l); const L = clamp(l, Math.abs(a - b) + 0.02, a + b - 0.005), cs = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1);
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)); if (_p.lengthSq() < 1e-6) _p.set(0, 0, 1); _p.normalize(); return knee.copy(hip).addScaledVector(_d, a * cs).addScaledVector(_p, a * Math.sqrt(1 - cs * cs));
}
