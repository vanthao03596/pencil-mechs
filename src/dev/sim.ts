import { Battle } from '../game/battle';
import { MISSIONS } from '../game/missions';
import { Run } from '../game/run';
import { Mech } from '../mech/mech';
import { createWorld } from '../world/maps';
import { Bot } from './bot';

/** Plays a whole mission without a picture as fast as possible. */
export function simulate(n: number, mech = 'stapler', difficulty = 1, maxMin = 14, trace = false, probe?: (B: Battle, run: Run, i: number) => void) {
  const d = MISSIONS[n - 1], sounds = new Set<string>(), t0 = performance.now(); const W = createWorld(d.map, d.weather, { play: (k) => { sounds.add(k); } }); W.fx.enabled = false; const B = new Battle(W, difficulty); B.headless = true; B.sight = d.sight; B.peaceful = !!d.peaceful; const [x, z, yaw] = d.start, o = W.nav.nearest(x, z, 2)!; const m = B.add(new Mech(B, mech, o[0], o[1], yaw, 0)); B.setPlayer(m); const run = new Run(B, d, m); m.ai = new Bot(m, run); const t1 = performance.now();
  const log: string[] = []; let slide = 0, over = 0, nan = 0; const last = m.walker.feet.map((f) => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, p: f.planted })); let maxT = 0, lastSay = ''; const N = maxMin * 3600; let i = 0;
  for (; i < N && !run.outcome; i++) { const a = performance.now(); B.update(1 / 60); run.update(1 / 60); probe?.(B, run, i); maxT = Math.max(maxT, performance.now() - a); m.walker.feet.forEach((f, j) => { const l = last[j]; if (f.planted && l.p && !m.walker.air) slide = Math.max(slide, Math.hypot(f.pos.x - l.x, f.pos.y - l.y, f.pos.z - l.z)); l.x = f.pos.x; l.y = f.pos.y; l.z = f.pos.z; l.p = f.planted; }); if (!Number.isFinite(m.pos.x + m.pos.y + m.pos.z)) nan++; if (trace) { const s = run.notes[run.notes.length - 1]; if (s && s.text !== lastSay) { lastSay = s.text; log.push(`${(i / 60).toFixed(0)}s ${s.text} [hp ${(m.armorLeft * 100).toFixed(0)} pos ${m.pos.x | 0},${m.pos.z | 0}]`); } } }
  const t2 = performance.now(), r = run.outcome ?? run.result(true); return { n, mech, difficulty, done: r.done, why: r.reason, stars: r.stars, score: r.score, time: Math.round(r.time), kills: r.kills, armor: +r.armor.toFixed(2), wave: r.wave, taken: Math.round(B.stats.taken), dealt: r.dealt, crushed: r.crushed, shutdowns: m.shutdowns, slide, over, nan, goals: run.goals.map((g) => `${g.id}:${g.state}${g.of ? g.n + '/' + g.of : ''}`).join(' '), alive: B.units.filter((u) => u.alive && u.team === 1).map((u) => u.kind + (u.isMech() ? ':' + u.name : '') + '@' + (u.pos.x | 0) + ',' + (u.pos.z | 0)).slice(0, 8), at: [m.pos.x | 0, m.pos.y | 0, m.pos.z | 0], load: Math.round(t1 - t0), ms: Math.round(t2 - t1), perTick: +((t2 - t1) / i).toFixed(3), worst: Math.round(maxT), sounds: [...sounds].join(','), log };
}
