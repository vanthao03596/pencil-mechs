import { audio } from './audio/audio';
import { clamp, damp } from './core/math';
import { Input } from './core/input';
import { save, type Difficulty } from './core/save';
import { MenuScene } from './game/menuscene';
import { MISSIONS } from './game/missions';
import { Session } from './game/session';
import { buildAtlas } from './gfx/atlas';
import { PencilRenderer } from './gfx/renderer';
import { PLAYER_MECHS } from './mech/defs';
import { Hud } from './ui/hud';
import { Screens, type Screen } from './ui/screens';

/** Ties the screens, the battle and the sound together. */
export class App {
  R: PencilRenderer; input: Input; hud: Hud; ui: Screens; session: Session | null = null; menu: MenuScene | null = null; screen: Screen = 'load'; private stage: HTMLElement; private canvas: HTMLCanvasElement; dpr = 1; private last = 0; private jobs: (() => boolean | void)[] = []; private jobN = 1; private after: () => void = () => {}; private pausedAt = 0; private drag: string | null = null; onSession: ((s: Session) => void) | null = null; frames = 0; manual = false;
  constructor() {
    this.stage = document.getElementById('stage')!; this.canvas = document.getElementById('ui') as HTMLCanvasElement; save.load(); const d = save.data; this.R = new PencilRenderer(document.getElementById('gl') as HTMLCanvasElement); this.R.quality = d.settings.quality; const g = this.canvas.getContext('2d')!; this.hud = new Hud(g); this.ui = new Screens(g); this.ui.mission = clamp(d.lastMission, 0, MISSIONS.length - 1); this.ui.mech = clamp(d.lastMech, 0, 2); audio.volume = d.settings.volume; audio.muted = d.muted;
    this.input = new Input(this.canvas); const I = this.input; I.onGesture = () => audio.unlock(); I.onKey = (c, e) => this.key(c, e); I.onPointer = (t, x, y, b) => this.pointer(t, x, y, b); I.onLockLost = () => this.pause(); window.addEventListener('resize', () => this.resize()); window.addEventListener('blur', () => { if (!this.manual) this.pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); }); this.resize();
    this.load([() => buildAtlas(), () => audio.prepare(24) >= 1, () => { this.menu = new MenuScene(this.R); this.menu.set(this.ui.mech); }, () => { this.menu!.enter(); this.menu!.frame(0.016, 0, 0, 16, 9, 0); this.menu!.leave(); }, () => { const s = this.screen; this.ui.draw('menu', this.dpr); this.screen = s; }], () => this.toMenu());
  }
  start() { const tick = (t: number) => { requestAnimationFrame(tick); if (!this.manual) this.frame(t); }; requestAnimationFrame(tick); }
  resize() { const w = window.innerWidth || 1280, h = window.innerHeight || 720; this.dpr = Math.min(2, window.devicePixelRatio || 1); this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr); this.R.resize(w, h, this.dpr); this.hud.resize(w, h, this.dpr); this.ui.resize(w, h, this.dpr); }
  private go(s: Screen) { this.screen = s; this.ui.hover = ''; this.ui.dirty = true; this.stage.classList.toggle('play', s === 'play'); this.canvas.style.cursor = 'default'; }
  /** Runs jobs one after another with a progress line; a job may ask to be called again by returning false. */
  private load(jobs: (() => boolean | void)[], after: () => void) { this.jobs = jobs; this.jobN = jobs.length; this.after = after; this.ui.progress = 0; this.go('load'); }

  toMenu() { if (this.session) { this.session.dispose(); this.session = null; } this.input.release(); this.input.reset(); audio.hush = 1; this.R.dim = 0; if (!this.menu) { this.menu = new MenuScene(this.R); this.menu.set(this.ui.mech); } this.menu.enter(); this.ui.result = null; this.ui.back = 'menu'; this.go('menu'); }
  play(capture = true) {
    const d = save.data; d.lastMission = this.ui.mission; d.lastMech = this.ui.mech; save.store(); audio.ui('walkout'); audio.stopLoops(); this.menu?.leave(); this.session?.dispose(); this.session = null; if (capture) this.input.capture(); this.ui.back = 'play'; this.hud.reset(); let s: Session | null = null; const def = MISSIONS[this.ui.mission];
    this.load([() => {}, () => { s = new Session(this.R, this.input, def, PLAYER_MECHS[this.ui.mech], d.difficulty); }, () => { s!.frame(0.001, true); }, () => { this.hud.draw(s!, this.dpr, 0); }], () => { this.session = s; this.R.dim = 1; audio.hush = 1; this.input.reset(); this.go('play'); this.onSession?.(s!); });
  }
  pause() { if (this.screen !== 'play' || this.manual) return; this.pausedAt = performance.now(); this.input.release(); this.input.reset(); audio.hush = 0; audio.stopLoops(); this.ui.back = 'pause'; this.go('pause'); audio.ui('page'); }
  resume() { if (this.screen !== 'pause') return; audio.hush = 1; this.input.reset(); this.input.capture(); this.go('play'); }
  private finish() { const s = this.session!, o = s.run.outcome!, n = s.def.n, isBest = save.submit(n, { stars: o.stars, score: o.score, time: Math.round(o.time) }) && o.score > 0; this.ui.result = { o, isBest, best: save.record(n)!.score, n, mech: s.player.def.id, diff: s.battle.difficulty }; this.ui.stampT = -0.7; this.input.release(); this.input.reset(); audio.stopLoops(); audio.ui('page'); this.go('results'); this.stamped = false; }
  private stamped = false;

  /* ---------------------------------------------------------------- input */
  private key(c: string, e: KeyboardEvent) {
    if (c === 'KeyM') { audio.muted = save.data.muted = !save.data.muted; audio.apply(); save.store(); this.session?.say(audio.muted ? 'SOUND OFF' : 'SOUND ON'); this.ui.dirty = true; return; } const s = this.screen;
    if (s === 'play') { if (c === 'Escape' || c === 'KeyP') this.pause(); else this.session!.key(c); return; }
    if (s === 'menu') { const u = this.ui, m = u.mission; if (c === 'Enter' || c === 'NumpadEnter') this.act('go'); else if (c === 'ArrowRight') this.act('m' + ((m + 1) % 9)); else if (c === 'ArrowLeft') this.act('m' + ((m + 8) % 9)); else if (c === 'ArrowDown') this.act('m' + ((m + 3) % 9)); else if (c === 'ArrowUp') this.act('m' + ((m + 6) % 9)); else if (c === 'KeyA') this.act('prev'); else if (c === 'KeyD') this.act('next'); return; }
    if (s === 'pause') { if ((c === 'Escape' && performance.now() - this.pausedAt > 350) || c === 'KeyP' || c === 'Enter') this.act('resume'); return; } if ((s === 'controls' || s === 'settings') && (c === 'Escape' || c === 'Enter')) this.act('back'); else if (s === 'results') { if (c === 'Escape') this.act('menu'); if (c === 'Enter') this.act(this.ui.result?.o.done && this.ui.result.n < 9 ? 'nextm' : 'again'); } void e;
  }
  private pointer(t: 'move' | 'down' | 'up', x: number, y: number, b: number) {
    if (this.screen === 'play' || this.screen === 'load') return; const h = this.ui.hit(x, y); if (t === 'up') { if (this.drag) { this.drag = null; save.store(); audio.ui('click'); } return; } if (this.drag) { this.slide(this.drag, x); return; } const id = h?.id ?? ''; if (id !== this.ui.hover) { this.ui.hover = id; this.ui.dirty = true; this.canvas.style.cursor = id ? 'pointer' : 'default'; if (id) audio.ui('hover'); } if (t === 'down' && b === 0 && h) { if (h.drag) { this.drag = h.id; this.slide(h.id, x); } else this.act(h.id); }
  }
  private slide(id: string, px: number) { const b = this.ui.btns.find((q) => q.id === id); if (!b) return; const v = clamp((px / this.ui.k - b.x - 12) / (b.w - 24), 0, 1), s = save.data.settings; if (id === 'vol') { s.volume = Math.round(v * 20) / 20; save.data.muted = audio.muted = false; audio.volume = s.volume; audio.apply(); } else s.sensitivity = Math.round((0.2 + v * 2.8) * 10) / 10; this.ui.dirty = true; }
  /** Every button of the game. */
  act(id: string) {
    const u = this.ui, d = save.data, s = d.settings; u.dirty = true; if (id === 'go') { this.play(); return; } audio.ui(id === 'resume' || id === 'back' ? 'page' : 'click');
    if (/^m\d$/.test(id)) { u.mission = +id[1]; d.lastMission = u.mission; } else if (id === 'prev' || id === 'next') { u.mech = (u.mech + (id === 'next' ? 1 : 2)) % 3; d.lastMech = u.mech; this.menu?.set(u.mech); } else if (/^d\d$/.test(id)) d.difficulty = +id[1] as Difficulty; else if (id === 'controls' || id === 'settings') { this.go(id); return; } else if (id === 'back') { this.go(u.back === 'pause' ? 'pause' : 'menu'); }
    else if (id.startsWith('inv')) s.invertY = id[3] === '1'; else if (id.startsWith('lead')) s.leadMarker = id[4] === '1'; else if (id.startsWith('walk')) s.walkMode = +id[4] as 0 | 1; else if (id.startsWith('qual')) { s.quality = +id[4] as 0 | 1 | 2; this.R.quality = s.quality; this.R.scale = 1; this.resize(); }
    else if (id === 'resume') this.resume(); else if (id === 'restart' || id === 'again') { u.result = null; this.play(); } else if (id === 'nextm') { u.mission = Math.min(8, u.mission + 1); u.result = null; this.play(); } else if (id === 'quit' || id === 'menu') this.toMenu(); save.store();
  }

  /* ---------------------------------------------------------------- picture */
  frame(t: number) {
    const ms = clamp(t - this.last, 0, 400); this.last = t; this.step(Math.min(0.1, ms / 1000)); if (this.screen === 'play' || this.screen === 'menu') this.R.adapt(ms);
  }
  step(dt: number) {
    this.frames++; const u = this.ui; switch (this.screen) {
      case 'load': { if (!this.jobs.length) { const f = this.after; f(); return; } u.draw('load', this.dpr); if (this.frames % 2 === 0) { const j = this.jobs[0]; if (j() !== false) this.jobs.shift(); u.progress = Math.max(u.progress, 1 - (this.jobs.length - (this.jobs.length ? 0.4 : 0)) / this.jobN); } return; }
      case 'play': { const s = this.session!; this.R.dim = damp(this.R.dim, 0, 3.2, dt); s.frame(dt); this.hud.draw(s, this.dpr, dt); this.input.endFrame(); if (s.run.outcome) this.finish(); return; }
      case 'menu': case 'controls': case 'settings': case 'pause': case 'results': {
        if (this.session) { this.R.dim = damp(this.R.dim, this.screen === 'results' ? 0.62 : 0.45, 6, dt); this.session.frame(dt, true); } else if (this.menu) { this.R.dim = damp(this.R.dim, this.screen === 'menu' ? 0 : 0.5, 6, dt); const I = this.input, W = window.innerWidth, H = window.innerHeight; this.menu.frame(dt, (I.mx / W) * 2 - 1, (I.my / H) * 2 - 1, W, H, ((560 + (u.w - 400)) / 2 - u.w / 2) * u.k); }
        if (this.screen === 'results' && u.stampT < 1) { u.stampT += dt; u.dirty = true; if (!this.stamped && u.stampT > 0.05) { this.stamped = true; audio.ui('stamp'); } } if (u.dirty) u.draw(this.screen, this.dpr); this.input.endFrame(); return;
      }
    }
  }
}
