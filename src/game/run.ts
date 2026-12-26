import { Mesh, Vector3 } from 'three';
import { clamp01, rnd, yawOf } from '../core/math';
import { decal } from '../gfx/atlas';
import { castShadow, stdMaterial } from '../gfx/renderer';
import { Pilot } from '../ai/pilot';
import { Mech } from '../mech/mech';
import type { Building } from '../world/buildings';
import type { World } from '../world/world';
import { geoFor } from '../units/machine';
import { Balloon, Generator, GunTower, Helicopter, RadioMast, ScrapRobot, Searchlight, Tank, TargetBoard, Truck } from '../units/vehicles';
import type { Battle } from './battle';
import type { Unit } from './unit';
import type { MissionDef } from './missions';

export interface Goal { id: string; text: string; state: 'open' | 'done' | 'failed'; bonus: boolean; n: number; of: number; }
/** Where the player should go or what to deal with next. Drawn as a small marker. */
export interface Guide { mode: 'go' | 'kill' | 'jump' | 'punch' | 'collapse' | 'guard'; label: string; at: () => Vector3 | null; unit?: () => Unit | null; tag?: string; }
export type Step = number | (() => boolean);
export interface Note { text: string; t: number; life: number; kind: 'info' | 'warn' | 'good'; }
export interface Outcome { done: boolean; reason: string; stars: number; starText: { text: string; on: boolean }[]; score: number; time: number; kills: number; mechs: number; crushed: number; dealt: number; armor: number; wave: number; }

/** One mission in progress: objectives, scripted events, notes on the screen. */
export class Run {
  goals: Goal[] = []; notes: Note[] = []; time = 0; outcome: Outcome | null = null; ended = false; private endT = 0; private script: Generator2; private wait: Step = 0; private timers: { t: number; f: () => void }[] = []; guide: Guide | null = null; hint = ''; wave = 0; flags: { m: Mesh | null; p: Vector3 }[] = []; private win = false; private why = ''; alarm = false; bonus = true; showBoss: Mech | null = null; countdown: (() => string) | null = null; lights: Searchlight[] = [];
  world: World; player!: Mech;
  constructor(public battle: Battle, public def: MissionDef, player: Mech) {
    this.world = battle.world; this.player = player; battle.bus = (n, u) => this.onEvent(n, u); battle.onPick = (c) => this.say(c.kind === 'repair' ? 'ARMOR PATCHED, ARMS GLUED BACK ON' : 'AMMO REFILLED', 3, 'good'); this.world.onFallen = (b) => this.onFallen(b); this.script = def.script(this) as Generator2; this.next();
  }
  /* ------------------------------------------------------------ script helpers */
  goal(id: string, text: string, of = 0, bonus = false) { const g: Goal = { id, text, state: 'open', bonus, n: 0, of }; this.goals.push(g); return g; }
  get(id: string) { return this.goals.find((g) => g.id === id)!; }
  finish(id: string, ok = true) { const g = this.get(id); if (!g || g.state !== 'open') return; g.state = ok ? 'done' : 'failed'; if (ok && g.of) g.n = g.of; this.battle.sound.play(ok ? 'check' : 'cross', this.player.pos.x, this.player.pos.y + 5, this.player.pos.z, 1); }
  count(id: string, n: number) { const g = this.get(id); if (g) g.n = n; }
  say(text: string, secs = 5, kind: Note['kind'] = 'info') { if (this.notes.some((n) => n.text === text && n.t < 1.5)) return; this.notes.push({ text, t: 0, life: secs, kind }); if (this.notes.length > 3) this.notes.shift(); this.battle.sound.play(kind === 'warn' ? 'alert' : 'note', this.player.pos.x, this.player.pos.y + 5, this.player.pos.z, 0.7); }
  after(t: number, f: () => void) { this.timers.push({ t, f }); }
  spot(n: string): [number, number] { return this.world.spots[n]; }
  open(x: number, z: number, need = 2): [number, number] { return this.world.nav.nearest(x, z, need, 40) ?? [x, z]; }
  private face(x: number, z: number, yaw?: number) { return yaw ?? yawOf(this.player.pos.x - x, this.player.pos.z - z); }
  mech(id: string, x: number, z: number, o: { yaw?: number; team?: 0 | 1; asleep?: boolean; name?: string; look?: string; home?: number; focus?: (u: Unit) => number } = {}): Mech {
    const [a, b] = this.open(x, z), m = this.battle.add(new Mech(this.battle, id, a, b, this.face(a, b, o.yaw), o.team ?? 1, o.look ?? id)); const p = new Pilot(m); m.ai = p; if (o.asleep) p.asleep = true; if (o.name) m.name = o.name; if (o.home) p.home = { x: a, z: b, r: o.home }; if (o.focus) p.senses.focus = o.focus; if (m.team === 1) { const k = this.battle.diff.hp; m.dmgMul = 1 / k; } return m;
  }
  pilot(m: Mech) { return m.ai as Pilot; }
  tank(x: number, z: number, o: { yaw?: number; goal?: [number, number]; focus?: (u: Unit) => number; hold?: boolean } = {}) { const [a, b] = this.open(x, z, 1), t = this.battle.add(new Tank(this.battle, a, b, this.face(a, b, o.yaw))); if (o.goal) t.goal = o.goal; if (o.focus) t.senses.focus = o.focus; if (o.hold) t.hold = true; return t; }
  truck(x: number, z: number, goal?: [number, number], yaw?: number) { const [a, b] = this.open(x, z, 1), t = this.battle.add(new Truck(this.battle, a, b, this.face(a, b, yaw))); if (goal) t.goal = goal; return t; }
  heli(x: number, z: number) { return this.battle.add(new Helicopter(this.battle, x, z, this.face(x, z))); }
  tower(x: number, z: number, team: 0 | 1 = 1, hp?: number) { const [a, b] = this.open(x, z, 1); return this.battle.add(new GunTower(this.battle, a, b, this.face(a, b), team, hp)); }
  light(x: number, z: number, yaw: number) { const [a, b] = this.open(x, z, 1), l = this.battle.add(new Searchlight(this.battle, a, b, yaw)); this.lights.push(l); return l; }
  mast(x: number, z: number) { const [a, b] = this.open(x, z, 1); return this.battle.add(new RadioMast(this.battle, a, b)); }
  generator(x: number, z: number, hp?: number, name?: string) { return this.battle.add(new Generator(this.battle, x, z, 0, hp, name)); }
  balloon(x: number, z: number, h: number, col?: number) { return this.battle.add(new Balloon(this.battle, x, z, h, col)); }
  board(x: number, z: number) { return this.battle.add(new TargetBoard(this.battle, x, z, this.face(x, z))); }
  scrap(x: number, z: number) { const [a, b] = this.open(x, z, 3); return this.battle.add(new ScrapRobot(this.battle, a, b, this.face(a, b))); }
  crates(x: number, z: number, both = true) { const [a, b] = this.open(x, z), [c, d] = this.open(x + 10, z + 5); this.battle.crate('repair', a, b, 60); if (both) this.battle.crate('ammo', c, d, 70); }
  flag(x: number, z: number) { const p = new Vector3(x, this.world.surface(x, z, 1e6), z); let m: Mesh | null = null; if (!this.battle.headless) { m = castShadow(new Mesh(geoFor('flag', (g) => { g.color(0x8a8d92).cyl(0.16, 0.12, 11, 8, 0, 5.5, 0).color(0xf2c230).prism([[0, 0], [2.2, 0.25], [4.6, -0.1], [4.2, 1.4], [4.6, 2.9], [2.2, 3.2], [0, 3]], 0.08, 0.1, 7.7, 0).color(0xffffff).decal(decal('pencil'), 2.2, 2.2, 2.2, 9.25, 0.08).decal(decal('pencil'), 2.2, 2.2, 2.2, 9.25, -0.08, 0, Math.PI, 0).color(0xcfc8bb).cyl(0.8, 0.6, 0.5, 12, 0, 0.25, 0).group(8).color(0xf2c230).weight(0.33).torus(7, 0.14, 0, 0.15, 0, Math.PI / 2, 0, 0, 40, 4); }), stdMaterial())); m.position.copy(p); this.battle.root.add(m); } const f = { m, p }; this.flags.push(f); return f; }
  unflag(f: { m: Mesh | null; p: Vector3 }) { if (f.m) this.battle.root.remove(f.m); this.flags = this.flags.filter((x) => x !== f); }
  near(x: number, z: number, r: number) { return Math.hypot(this.player.pos.x - x, this.player.pos.z - z) < r; }
  dead(l: Unit[]) { let n = 0; for (const u of l) if (!u.alive) n++; return n; }
  /** Ends when at most `left` of them are standing. */
  beaten(l: Unit[], left = 0) { return () => l.length - this.dead(l) <= left; }
  nearest(l: Unit[]) { let r: Unit | null = null, bd = 1e9; for (const u of l) if (u.alive) { const d = u.pos.distanceTo(this.player.pos); if (d < bd) { bd = d; r = u; } } return r; }
  guideTo(x: number, z: number, label: string, mode: Guide['mode'] = 'go', y = 6) { const v = new Vector3(x, this.world.surface(x, z, 1e6) + y, z); this.guide = { mode, label, at: () => v }; }
  guideAt(l: Unit[], label: string, mode: Guide['mode'] = 'kill') { const o = new Vector3(); this.guide = { mode, label, at: () => { const u = this.nearest(l); return u ? u.aimPoint(o) : null; }, unit: () => this.nearest(l) }; }
  buildings(tag: string) { return this.world.buildings.list.filter((b) => b.tag === tag); }

  /* ------------------------------------------------------------ events */
  private onEvent(n: string, u: Unit | null) {
    const pl = this.player; if (u === pl) { if (n === 'shutdown') this.say('REACTOR SHUTDOWN - COOLING', 3.5, 'warn'); if (n === 'restart') this.say('REACTOR RESTARTED', 2, 'good'); if (n === 'edge') this.say('THE PAGE ENDS HERE', 2, 'warn'); if (n === 'part4') this.say('LEFT ARM LOST', 3, 'warn'); if (n === 'part5') this.say('RIGHT ARM LOST', 3, 'warn'); if (n === 'part6' || n === 'part7') this.say(pl.walker.down ? 'BOTH LEGS BROKEN' : 'LEG BROKEN - LIMPING', 4, 'warn'); }
    if (n === 'killed' && u) { if (u !== pl && u.team === 1 && (u.kind === 'mech' || u.kind === 'mast')) this.say(u.name + (u.kind === 'mast' ? ' DOWN' : ' DESTROYED'), 2.6, 'good'); if (u.team === 0 && u !== pl && u.kind !== 'generator') this.say('WE LOST ' + u.name, 3, 'warn'); } this.def.on?.(this, n, u);
  }
  private onFallen(b: Building) { this.def.fallen?.(this, b); }

  /* ------------------------------------------------------------ end */
  end(win: boolean, why = '') { if (this.ended) return; this.ended = true; this.win = win; this.why = why; this.endT = win ? 3.4 : 4.6; this.guide = null; this.hint = ''; this.say(win ? 'MISSION DONE' : 'MISSION FAILED', 5, win ? 'good' : 'warn'); if (win) for (const g of this.goals) if (g.state === 'open') this.finish(g.id); this.battle.sound.play(win ? 'win' : 'lose', this.player.pos.x, this.player.pos.y + 5, this.player.pos.z, 1); }
  private next() { const r = this.script.next(); this.wait = r.done ? () => false : r.value; }
  update(dt: number) {
    if (this.outcome) return; if (!this.ended) this.time += dt; for (let i = this.notes.length - 1; i >= 0; i--) if ((this.notes[i].t += dt) > this.notes[i].life) this.notes.splice(i, 1);
    for (let i = this.timers.length - 1; i >= 0; i--) if ((this.timers[i].t -= dt) <= 0) { const f = this.timers[i].f; this.timers.splice(i, 1); f(); }
    if (this.ended) { if ((this.endT -= dt) <= 0) this.outcome = this.result(); return; }
    if (!this.player.alive) { const c = this.player.causeOfDeath; this.end(false, c === 'reactor' ? 'Your reactor gave out.' : c === 'head' ? 'Your cockpit was destroyed.' : 'Your mech was destroyed.'); return; }
    this.def.tick?.(this, dt); if (typeof this.wait === 'number') { this.wait -= dt; if (this.wait <= 0) this.next(); } else if (this.wait()) this.next();
  }
  result(quit = false): Outcome {
    const s = this.battle.stats, armor = this.player.alive ? this.player.armorLeft : 0, d = this.def; const endless = !!d.endless; const done = endless ? this.wave > 3 : this.win && !quit; const st = d.stars.map((x, i) => ({ text: x.text, on: endless ? x.ok(this) : done && (i === 0 || x.ok(this)) })); const stars = st.filter((x) => x.on).length;
    const base = s.value * 4 + s.dealt * 2 + s.crushed * 15 + (done ? 1000 + armor * 1500 + Math.max(0, d.par - this.time) * 4 : 0) + (endless ? Math.max(0, this.wave - 1) * 600 : 0) + stars * 500; const score = Math.round((base * [0.8, 1, 1.3][this.battle.difficulty]) / 10) * 10;
    return { done, reason: done ? '' : quit ? 'You left the mission.' : this.why, stars, starText: st, score, time: this.time, kills: s.kills, mechs: s.mechs, crushed: s.crushed, dealt: Math.round(s.dealt), armor: clamp01(armor), wave: Math.max(0, this.wave - 1) };
  }
  around(x: number, z: number, r: number): [number, number] { const a = rnd(6.28); return [x + Math.sin(a) * r, z + Math.cos(a) * r]; }
}
type Generator2 = Iterator<Step, void, void>;
