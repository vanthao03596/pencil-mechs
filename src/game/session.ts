import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { audio } from '../audio/audio';
import { TAU, angleDiff, clamp, clamp01, damp, lerp, lerpAngle, noise2, wrapAngle, yawOf } from '../core/math';
import type { Input } from '../core/input';
import { save } from '../core/save';
import { U, type Light, type PencilRenderer } from '../gfx/renderer';
import { WEAPONS } from '../mech/defs';
import { Mech } from '../mech/mech';
import { lead } from '../units/vehicles';
import { MapView } from '../ui/mapview';
import { createWorld } from '../world/maps';
import type { World } from '../world/world';
import { Battle } from './battle';
import { Cockpit } from './cockpit';
import type { MissionDef } from './missions';
import { Run } from './run';
import type { Unit } from './unit';

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _p = new Vector3(), _q = new Quaternion(), _e = new Quaternion(), YA = new Vector3(0, 1, 0), XA = new Vector3(1, 0, 0), ZA = new Vector3(0, 0, 1);
const STEP = 1 / 60;
const LAMP = new Vector3(1, 0.82, 0.5), HEAD = new Vector3(1, 0.93, 0.75);
export const dirOf = (yaw: number, pitch: number, out: Vector3) => { const c = Math.cos(pitch); return out.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c); };

/** One battle with a player in it: controls, camera, sound and picture. */
export class Session {
  world: World; battle: Battle; run: Run; player: Mech; map: MapView; cockpit: Cockpit; cam: PerspectiveCamera;
  look = { yaw: 0, pitch: -0.03 }; free = { yaw: 0, pitch: 0, on: false }; inside = false; zoom = 0; zoomed = false; sel = 0; groups: { name: string; idx: number[] }[]; target: Unit | null = null; private manual = -9; private lostT = 0;
  aim = new Vector3(); aimDist = 500; gun = new Vector3(); leadAt: Vector3 | null = null; toast = { text: '', t: 9 }; showMap = false; hud = true; private acc = 0; alpha = 1; time = 0; private shakeT = 0; private pivotY = 0; private camD = 20; private lockT = 0; private wasLocked = false; private warnT = 0; slow = 1; private slowT = 0; private orbit = 0; private ended = 0; kick = 0; private punchReq = false; private misReq = false; steps = 0; autopilot = false;
  constructor(public R: PencilRenderer, public input: Input, public def: MissionDef, mechId: string, difficulty: number) {
    this.world = createWorld(def.map, def.weather, audio); this.battle = new Battle(this.world, difficulty); this.battle.sight = def.sight; this.battle.peaceful = !!def.peaceful; const [x, z, yaw] = def.start, o = this.world.nav.nearest(x, z, 2) ?? [x, z];
    this.player = this.battle.add(new Mech(this.battle, mechId, o[0], o[1], yaw, 0)); this.battle.setPlayer(this.player); this.run = new Run(this.battle, def, this.player); this.groups = this.player.groups(); this.look.yaw = yaw; this.cam = R.camera; this.map = new MapView(this.world); const fallen = this.world.onFallen; this.world.onFallen = (b) => { fallen(b); this.map.fallen(b); };
    this.cockpit = new Cockpit(this.player.def.color); this.cockpit.root.visible = false; R.scene.add(this.world.group, this.battle.root, this.cockpit.root); R.setEnv(this.world.env); this.pivotY = this.player.pos.y; this.camD = this.dist(); const pick = this.battle.onPick; this.battle.onPick = (c) => pick(c); this.placeAim(); this.camera(0.016);
  }
  dispose() { U.uPeekR.value = 0; this.R.scene.remove(this.world.group, this.battle.root, this.cockpit.root); this.battle.dispose(); this.world.dispose(); audio.stopLoops(); }
  private dist() { return this.player.def.height * 1.55 + 6.5; }
  say(t: string) { if (this.toast.text === t && this.toast.t < 0.5) return; this.toast = { text: t, t: 0 }; }
  get allGuns() { return this.sel === this.groups.length; }
  select(i: number) { const n = this.groups.length + 1; i = ((i % n) + n) % n; if (i !== this.sel) { this.sel = i; audio.ui('hover', 1.6); } }
  weaponsOf(sel = this.sel) { return sel >= this.groups.length ? this.groups.flatMap((g) => g.idx) : this.groups[sel].idx; }

  /** Player keys that act once. */
  key(code: string) {
    if (code.startsWith('Digit') || code.startsWith('Numpad')) { const n = +code.slice(-1); if (n >= 1 && n <= this.groups.length + 1) this.select(n - 1); return; }
    if (code === 'KeyV') { this.inside = !this.inside; audio.ui('page', 0.7); } if (code === 'KeyH') this.hud = !this.hud; if (code === 'KeyX') this.nextTarget(); if (code === 'KeyE') this.punch();
  }
  punch() { const m = this.player; if (!m.alive || this.run.ended) return; if (m.dead[4] && m.dead[5]) { this.say('NO ARM LEFT TO PUNCH WITH'); return; } if (m.shutdown > 0) { this.say('REACTOR IS DOWN'); return; } this.punchReq = true; }
  /** Right mouse button. Fires in any case it can and says why when it cannot. */
  missiles(fresh: boolean) {
    const m = this.player; if (!m.alive || this.autopilot) return; const l = m.weapons.filter((w) => w.m.kind === 'missiles'); if (!l.length) { if (fresh) this.say('NO MISSILES ON THIS MECH'); return; } const live = l.filter((w) => !w.dead), full = live.filter((w) => w.ammo > 0), ready = full.filter((w) => w.cd <= 0 && w.salvo <= 0);
    if (m.shutdown > 0) { if (fresh) { this.say('REACTOR IS DOWN'); audio.ui('empty'); } return; } if (ready.length) { this.misReq = true; return; } if (!fresh) return; audio.ui('empty'); if (!live.length) this.say('MISSILE RACK DESTROYED'); else if (!full.length) this.say('NO MISSILES LEFT'); else if (full.some((w) => w.salvo > 0)) this.say('SALVO ON ITS WAY'); else this.say(`MISSILES RELOADING - ${Math.max(0.1, Math.min(...full.map((w) => w.cd))).toFixed(1)} s`);
  }
  private canSee(u: Unit) { return u.alive && u.team === 1 && u.targetable && this.battle.time - u.lastSeen < 1.2; }
  nextTarget() {
    const l = this.battle.units.filter((u) => this.canSee(u)); if (!l.length) { this.say('NO TARGET IN SIGHT'); audio.ui('empty', 0.6); return; } const p = this.player.pos; const off = (u: Unit) => Math.abs(angleDiff(this.look.yaw, yawOf(u.pos.x - p.x, u.pos.z - p.z))); l.sort((a, b) => off(a) - off(b)); if (!this.target || !l.includes(this.target)) this.target = l[0]; else { const s = l.slice().sort((a, b) => a.id - b.id); this.target = s[(s.indexOf(this.target) + 1) % s.length]; } this.manual = this.time; audio.ui('click', 0.8);
  }
  private chooseTarget(dt: number) {
    const m = this.player; if (this.target && (!this.target.alive || this.target.gone)) { this.target = null; } if (this.target && this.battle.time - this.target.lastSeen > 0.6) { this.lostT += dt; if (this.lostT > 5) this.target = null; } else this.lostT = 0; dirOf(this.look.yaw, this.look.pitch, _c); m.eye(_a); let best = 1e9, r: Unit | null = null;
    for (const u of this.battle.units) { if (!this.canSee(u)) continue; u.aimPoint(_b).sub(_a); const d = _b.length(); _b.divideScalar(d); const ang = Math.acos(clamp(_b.dot(_c), -1, 1)), lim = Math.max(0.05, (u.radius + 1.5) / d); if (ang > lim) continue; const k = ang / lim + d * 0.0005; if (k < best) { best = k; r = u; } } if (r && r !== this.target && this.time - this.manual > 1.4) this.target = r;
  }

  private controls(dt: number) {
    const I = this.input, m = this.player, c = m.ctl, s = save.data.settings; const sens = 0.0021 * s.sensitivity * lerp(1, 0.3, this.zoom); let dx = I.dx * sens, dy = I.dy * sens * (s.invertY ? -1 : 1); if (I.lockFailed && !I.locked) { dx += I.edgeX * dt * 1.9; dy += I.edgeY * dt * 0.9 * (s.invertY ? -1 : 1); }
    this.free.on = I.held('KeyC'); if (this.free.on) { this.free.yaw = clamp(this.free.yaw - dx, -Math.PI, Math.PI); this.free.pitch = clamp(this.free.pitch - dy, -0.8, 0.8); } else { this.free.yaw = damp(this.free.yaw, 0, 9, dt); this.free.pitch = damp(this.free.pitch, 0, 9, dt); this.look.yaw = wrapAngle(this.look.yaw - dx); this.look.pitch = clamp(this.look.pitch - dy, -0.72, 0.85); }
    if (I.wheel) this.select(this.sel + Math.sign(I.wheel)); this.zoomed = (I.held('ShiftLeft') || I.held('ShiftRight')) && m.alive; this.showMap = I.held('Tab'); const f = (I.held('KeyW') || I.held('ArrowUp') ? 1 : 0) - (I.held('KeyS') || I.held('ArrowDown') ? 1 : 0), r = (I.held('KeyD') || I.held('ArrowRight') ? 1 : 0) - (I.held('KeyA') || I.held('ArrowLeft') ? 1 : 0); this.chooseTarget(dt); this.placeAim(); if (this.autopilot) return;
    if (s.walkMode === 1) { c.tank = true; c.throttle = f; c.turn = r; c.mag = 0; } else { c.tank = false; const y = this.look.yaw, x = Math.sin(y) * f - Math.cos(y) * r, z = Math.cos(y) * f + Math.sin(y) * r, l = Math.hypot(x, z); c.mag = l > 0 ? 1 : 0; if (l) { c.dx = x / l; c.dz = z / l; } c.reverse = f < 0; }
    c.jump = I.held('Space'); if (I.hit('Space')) { if (m.shutdown > 0) this.say('REACTOR IS DOWN'); else if (m.fuel < 0.18 && m.grounded) this.say('JUMP FUEL IS LOW'); } const fire = I.button(0) && !this.showMap, set = this.weaponsOf(); m.weapons.forEach((_, i) => (c.fire[i] = fire && set.includes(i)));
    if (I.buttonHit(0) && !this.showMap && m.alive) { const l = set.map((i) => m.weapons[i]); if (m.shutdown > 0) { this.say('REACTOR IS DOWN'); audio.ui('empty', 0.7); } else if (l.every((w) => w.dead)) { this.say('WEAPON DESTROYED'); audio.ui('empty', 0.7); } else if (l.every((w) => w.dead || w.ammo <= 0)) { this.say('OUT OF AMMO'); audio.ui('empty', 0.7); } } if (I.buttonHit(2)) this.missiles(true); else if (I.button(2)) this.missiles(false);
    c.lock = this.target && this.battle.time - this.target.lastSeen < 1.5 ? this.target : null;
  }
  /** Finds the point in the world under the crosshair. */
  private placeAim() {
    const m = this.player; dirOf(this.look.yaw, this.look.pitch, _c); if (this.inside || this.zoom > 0.6) m.eye(_a); else this.pivot(_a, 1); const h = this.world.raycast(_a, _c, 900).t, u = this.battle.rayUnits(_a, _c, h, m, 0.25); let t = u ? u.t : h; if (t < 11) t = 11; this.aimDist = t; this.aim.copy(_a).addScaledVector(_c, t); if (this.autopilot) return; const c = m.ctl; c.aim.copy(this.aim); _b.subVectors(this.aim, m.cur.tp); _b.y -= m.def.eye[1] * 0.7; c.aimYaw = yawOf(_b.x, _b.z); c.aimPitch = Math.atan2(_b.y, Math.hypot(_b.x, _b.z));
  }
  private pivot(out: Vector3, alpha: number) { const m = this.player; m.view(alpha, _p, _q); const px = lerp(m.prev.x, m.pos.x, alpha), pz = lerp(m.prev.z, m.pos.z, alpha); return out.set(lerp(px, _p.x, 0.3), this.pivotY + m.def.height * (m.def.id === 'typewriter' ? 1.36 : 1.16) + (_p.y - lerp(m.prev.y, m.pos.y, alpha) - m.def.hipY) * 0.35, lerp(pz, _p.z, 0.3)); }

  private camera(dt: number) {
    const m = this.player, cam = this.cam, b = this.battle; m.view(this.alpha, _p, _q); const gy = lerp(m.prev.y, m.pos.y, this.alpha); this.pivotY = m.grounded ? damp(this.pivotY, gy, 14, dt) : gy; this.zoom = damp(this.zoom, this.zoomed ? 1 : 0, 13, dt); if (this.zoom < 0.002) this.zoom = 0;
    if (this.autopilot && m.alive) { this.look.yaw = lerpAngle(this.look.yaw, m.torsoYaw, clamp01(dt * 5)); this.look.pitch = damp(this.look.pitch, m.pitch, 4, dt); }
    let yaw = this.look.yaw + this.free.yaw, pitch = clamp(this.look.pitch + this.free.pitch, -1.1, 1.1); const eye = m.alive && (this.inside || this.zoom > 0.6), dead = !m.alive; if (dead) { this.orbit += dt * 0.22; yaw += this.orbit; pitch = damp(pitch, -0.28, 3, 0.4); }
    if (eye) { _a.set(...m.def.eye).applyQuaternion(_q).add(_p); cam.position.copy(_a); if (this.zoom > 0.6 && !this.inside) cam.position.addScaledVector(YA, 0.4); } else {
      this.pivot(_a, this.alpha); if (dead) _a.y -= m.def.height * 0.55 * clamp01(m.deathT / 2); let D = this.dist() * (dead ? 1.25 : 1); dirOf(yaw, pitch, _c).negate(); const t = this.world.raycast(_a, _c, D + 1).t; const want = Math.max(2.5, Math.min(D, t - 1)); this.camD = want < this.camD ? damp(this.camD, want, 22, dt) : damp(this.camD, want, 4, dt); if (this.camD > t - 0.4) this.camD = Math.max(1.5, t - 0.4); cam.position.copy(_a).addScaledVector(_c, this.camD); const g = this.world.surface(cam.position.x, cam.position.z, cam.position.y + 1) + 0.9; if (cam.position.y < g) cam.position.y = g;
    }
    // every step and hit shakes the hand that draws the picture
    this.shakeT += dt; const k = b.shakeAmt * (eye ? 0.55 : 1), n = (s: number) => noise2(this.shakeT * 17, s * 13.7, 4) * 2 - 1, zk = 1 - this.zoom * 0.7; cam.position.x += n(1) * k * 0.3 * zk; cam.position.y += n(2) * k * 0.42 * zk; cam.position.z += n(3) * k * 0.3 * zk; this.kick = damp(this.kick, 0, 9, dt); const roll = n(4) * k * 0.012 * zk + (eye ? this.lean() * 0.5 : 0);
    _q.setFromAxisAngle(YA, yaw + Math.PI + n(5) * k * 0.008 * zk).multiply(_e.setFromAxisAngle(XA, pitch + n(6) * k * 0.01 * zk + this.kick * 0.01)).multiply(_e.setFromAxisAngle(ZA, roll)); cam.quaternion.copy(_q); const base = this.inside ? 64 : 60; cam.fov = lerp(base, 15, this.zoom); cam.near = 0.4; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.R.shadowCenter.copy(m.pos);
    U.uPeekR.value = eye ? 0 : 5; U.uPeek.value.set(cam.position.x, cam.position.z, lerp(cam.position.x, m.pos.x, 0.86), lerp(cam.position.z, m.pos.z, 0.86)); const show = !(eye && m.alive); m.setVisible(show); const ck = this.cockpit; ck.root.visible = this.inside && m.alive && this.zoom < 0.55; if (ck.root.visible) { const off = clamp(angleDiff(this.look.yaw, m.torsoYaw) * 0.6, -0.3, 0.3), po = clamp((m.pitch - this.look.pitch) * 0.5, -0.12, 0.12); ck.root.position.copy(cam.position); ck.root.quaternion.setFromAxisAngle(YA, this.look.yaw + off).multiply(_e.setFromAxisAngle(XA, -(this.look.pitch * 0.9 + po))).multiply(_e.setFromAxisAngle(ZA, this.lean() * 0.4)); const S = this.input; ck.update(dt, m.ctl.mag ? (m.ctl.reverse ? -1 : 1) : 0, (S.held('KeyD') ? 1 : 0) - (S.held('KeyA') ? 1 : 0), clamp01(m.heat / 100), clamp01(Math.abs(m.speed) / (m.def.kmh / 3.6)), m.fuel, b.shakeAmt); }
    audio.ear = { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw };
  }
  private lean() { const m = this.player; _b.set(0, 1, 0).applyQuaternion(m.cur.pq); const y = this.look.yaw; return -(_b.x * Math.cos(y) - _b.z * Math.sin(y)); }

  frame(dt: number, paused = false) {
    this.time += dt; this.toast.t += dt; const b = this.battle, m = this.player; if (!paused) {
      this.controls(dt); if (this.run.ended && this.ended === 0) { this.ended = 1; this.slowT = 1.6; } this.slowT -= dt; this.slow = damp(this.slow, this.slowT > 0 ? 0.35 : 1, 8, dt); this.acc = Math.min(this.acc + dt * this.slow, 5 * STEP); const c = m.ctl;
      while (this.acc >= STEP) { if (!this.autopilot) { c.punch = this.punchReq; c.missiles = this.misReq; } b.update(STEP); this.run.update(STEP); this.acc -= STEP; this.steps++; this.punchReq = false; if (!this.autopilot) { if (m.weapons.some((w) => w.m.kind === 'missiles' && w.salvo > 0) || !this.misReq) this.misReq = false; c.missiles = false; c.punch = false; } this.misReq = false; } this.alpha = this.acc / STEP; this.tones(dt);
    }
    this.camera(paused ? 0 : dt); this.markers(); this.draw(paused ? 0 : dt);
  }
  private tones(dt: number) {
    const m = this.player, b = this.battle; if (m.lockT > 0 && m.lockT < 1) { if ((this.lockT -= dt) <= 0) { this.lockT = lerp(0.3, 0.09, m.lockT); audio.ui('lock', 0.8); } this.wasLocked = false; } else if (m.locked) { if (!this.wasLocked) { this.wasLocked = true; this.lockT = 0.7; audio.ui('locked'); } else if ((this.lockT -= dt) <= 0) { this.lockT = 0.7; audio.ui('locked', 0.35); } } else { this.wasLocked = false; this.lockT = 0; }
    if (b.incoming > 0 && m.alive) { if ((this.warnT -= dt) <= 0) { this.warnT = clamp(b.incomingDist / 400, 0.16, 0.6); audio.ui('warn', 0.9); } } else this.warnT = 0;
    const e = this.world.env, storm = e.snowfall > 0.5; audio.loop('jet', m.jetting ? 0.62 : 0, 1); audio.loop(storm ? 'storm' : 'wind', storm ? 0.55 : this.world.map === 'desert' ? 0.26 : 0.13); audio.loop('hum', this.inside && m.alive && m.shutdown <= 0 ? 0.12 : 0.045 * (m.shutdown > 0 || !m.alive ? 0 : 1), 0.9 + 0.25 * clamp01(Math.abs(m.speed) / 20)); if (this.world.map === 'summer') audio.loop('birds', 0.16);
  }
  private markers() {
    const m = this.player; m.eye(_a); m.torsoDir(_b); this.gun.copy(_a).addScaledVector(_b, clamp(this.aimDist, 30, 900)); this.leadAt = null; const t = this.target; if (!t || !save.data.settings.leadMarker || !m.alive || this.battle.time - t.lastSeen > 1) return; let v = 0; for (const i of this.weaponsOf()) { const w = m.weapons[i], s = WEAPONS[w.m.kind].speed; if (!w.dead && Number.isFinite(s) && (!v || s < v)) v = s; } if (!v || t.vel.length() < 0.8) return; this.leadAt = lead(_a, t, v, new Vector3()); if (!t.isMech()) this.leadAt.y = Math.max(this.leadAt.y, t.pos.y + 1);
  }
  private draw(dt: number) {
    const R = this.R, W = this.world, b = this.battle, L = R.lights, cp = this.cam.position, m = this.player; L.length = 0; W.buildings.sync(); for (const l of this.run.lights) if (!l.gone) l.beam(this.alpha, L); b.render(this.alpha, dt, L); W.fx.draw(L);
    if (W.env.night > 0.6) { if (m.alive && m.shutdown <= 0 && L.length < 13) { m.torsoDir(_b); _b.y -= 0.12; m.torsoPoint([0, m.def.eye[1], m.def.eye[2] + 1.6], _a); L.push({ pos: _a.clone(), radius: 95, color: HEAD, power: 0.62, dir: _b.clone().normalize(), cos: 0.9 }); } const near: { d: number; l: Light }[] = []; for (const p of W.props.lamps) { const d = (p.x - cp.x) ** 2 + (p.z - cp.z) ** 2; if (d > 25000) continue; const it = p.set.get(p.h); near.push({ d, l: { pos: new Vector3(it.x, it.y + 5.6, it.z), radius: 19, color: LAMP, power: 0.72 } }); } near.sort((a, c) => a.d - c.d); for (const n of near) { if (L.length >= 14) break; L.push(n.l); } }
    W.props.cull(cp.x, cp.z, 1 + this.zoom * 1.5); R.hurt = clamp01(b.hurtFlash) * 0.8 + (m.alive ? 0 : 0.25); R.edge = this.inside ? 0.7 : 1; R.render(dt);
  }
  /** Screen position in 0..1 (y down); z > 1 means behind the camera. */
  project(v: Vector3, out: Vector3) { out.copy(v).project(this.cam); _c.copy(v).applyMatrix4(this.cam.matrixWorldInverse); if (_c.z > -0.1) { out.x = -out.x; out.y = -out.y; out.z = 2; } else out.z = 0; out.x = out.x * 0.5 + 0.5; out.y = 0.5 - out.y * 0.5; return out; }
}
void TAU;
