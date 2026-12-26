import { Vector3 } from 'three';
import { Pilot } from '../ai/pilot';
import { angleDiff, yawOf } from '../core/math';
import type { Run } from '../game/run';
import type { Mech } from '../mech/mech';
import type { Unit } from '../game/unit';

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3();
/** Plays the player's side for automatic mission tests. Uses only the normal controls. */
export class Bot extends Pilot {
  private jumpT = 0; private spot: [number, number] | null = null; private aimCell = new Vector3(); private seeCell = false; private cellT = 0; private back = 0;
  constructor(m: Mech, public run: Run) { super(m); this.skill = 0.5; this.senses.range = 420; this.senses.focus = (u) => (u.kind === 'scrap' || u.kind === 'balloon' || u.kind === 'target' ? 0.4 : u.kind === 'light' ? 0 : u.kind === 'mast' ? 0.8 : u.kind === 'tower' ? 0.9 : 1); }
  private crate() { const m = this.m, low = m.weapons.some((w) => Number.isFinite(w.max) && w.ammo < w.max * 0.35); let b: [number, number] | null = null, bd = 1e9; for (const c of this.run.battle.crates) { if (c.p.y > this.run.world.surface(c.p.x, c.p.z, 1e6) + 2) continue; if (c.kind === 'repair' ? m.armorLeft > 0.85 : !low) continue; const d = Math.hypot(c.p.x - m.pos.x, c.p.z - m.pos.z); if (d < bd) { bd = d; b = [c.p.x, c.p.z]; } } return b && bd < 300 ? b : null; }
  protected override choose(t: Unit | null) { const g = this.run.guide; const k = this.crate(); if (k) { this.dest = k; return; } if (g) { const p = g.at(); if (p) { if (g.mode === 'go' || g.mode === 'jump') { this.dest = [p.x, p.z]; return; } if (g.mode === 'collapse' && !(t && this.senses.visible && t.kind !== 'tower' && this.m.pos.distanceTo(t.pos) < 140)) { this.pickCell(p); return; } if ((g.mode === 'punch' || g.mode === 'kill') && !(t && this.senses.known)) { this.dest = [p.x, p.z]; return; } } } super.choose(t); }
  private pickCell(p: Vector3) { const r = this.run, bs = r.buildings(r.guide!.tag!).filter((b) => !b.collapsed); if (!bs.length) return; const b = bs[0], m = this.m; const nav = r.world.nav; let best = -1e9; for (let i = 0; i < 16; i++) { const a = yawOf(m.pos.x - p.x, m.pos.z - p.z) + (Math.random() - 0.5) * 2.4, R = 45 + Math.random() * 50, x = p.x + Math.sin(a) * R, z = p.z + Math.cos(a) * R; if (!nav.open(x, z, 2)) continue; const v = -Math.hypot(x - m.pos.x, z - m.pos.z) + Math.random() * 20; if (v > best) { best = v; this.dest = [x, z]; } } void b; }
  override update(dt: number) {
    const m = this.m, c = m.ctl, g = this.run.guide; super.update(dt); if (!g) return; const p = g.at(); if (!p) return; const d = Math.hypot(p.x - m.pos.x, p.z - m.pos.z), u = g.unit?.() ?? null;
    if (g.mode === 'jump') { c.reverse = false; const b = this.run.buildings('practice')[0], on = m.pos.y > b.y + b.H - 1.5 && m.grounded; this.route = null; if (on) { c.mag = 0; c.jump = false; return; } if (this.back > 0) { this.back -= dt; c.dx = (m.pos.x - p.x) / d; c.dz = (m.pos.z - p.z) / d; c.mag = 1; return; } c.dx = (p.x - m.pos.x) / d; c.dz = (p.z - m.pos.z) / d; if (d > 34) return; c.mag = m.pos.y < b.y + b.H && d < 19 ? 0 : d < 4 ? 0 : 0.8; if (m.fuel > 0.95 || this.jumpT > 0) { this.jumpT = this.jumpT > 0 ? this.jumpT - dt : 6; c.jump = m.pos.y < b.y + b.H + 5 && m.fuel > 0.02; if (m.pos.y > b.y + b.H + 1) c.mag = d < 4 ? 0 : 1; if (this.jumpT <= 0) this.back = 1.5; } return; }
    if (g.mode === 'punch' && u) { c.reverse = false; const l = d || 1; c.dx = (p.x - m.pos.x) / l; c.dz = (p.z - m.pos.z) / l; c.mag = d < m.radius + u.radius + 2.6 ? 0 : d < 30 ? 0.7 : c.mag; c.aimYaw = yawOf(c.dx, c.dz); c.fire.fill(false); if (d < m.radius + u.radius + 4 && Math.abs(angleDiff(m.torsoYaw, c.aimYaw)) < 0.3) c.punch = true; return; }
    if (u && u.kind === 'balloon') { u.aimPoint(_a); m.eye(_b); _c.subVectors(_a, _b); c.aim.copy(_a); c.aimYaw = yawOf(_c.x, _c.z); c.aimPitch = Math.atan2(_c.y, Math.hypot(_c.x, _c.z)); c.lock = u; c.fire.fill(false); c.missiles = m.locked; if (_c.length() < 90) c.mag = 0; return; }
    if (g.mode === 'collapse' && !(this.senses.visible && this.senses.target && this.senses.target.kind !== 'tower' && m.pos.distanceTo(this.senses.target.pos) < 140)) {
      if ((this.cellT -= dt) <= 0) { this.cellT = 0.5; const b = this.run.buildings(g.tag!).find((q) => !q.collapsed); this.seeCell = false; if (b) { m.eye(_b); let bd = 1e9; for (let i = 0; i < b.nx * b.nz; i++) if (b.state[i] === 1) { b.center(i, _a); const dd = _a.distanceTo(_b); if (dd > bd) continue; _c.subVectors(_a, _b).normalize(); const h = this.run.world.raycast(_b, _c, dd + 2); if (h.kind === 'building' && h.b === b) { bd = dd; this.aimCell.copy(_a); this.seeCell = true; } } } }
      if (this.seeCell) { m.eye(_b); _c.subVectors(this.aimCell, _b); c.aim.copy(this.aimCell); c.aimYaw = yawOf(_c.x, _c.z); c.aimPitch = Math.atan2(_c.y, Math.hypot(_c.x, _c.z)); if (_c.length() < 220 && m.onTarget && m.heat < 72) { c.fire.fill(true); c.missiles = true; c.lock = null; } }
    }
    void this.spot;
  }
}
