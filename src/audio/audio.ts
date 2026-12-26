import { Rng, angleDiff, clamp, clamp01 } from '../core/math';
import { LOOPS, RECIPES, SR } from './synth';

/** Loudness and how far a sound carries. */
const MIX: Record<string, [vol: number, reach: number, gapMs?: number]> = {
  step: [0.95, 34], land: [1, 60], motor: [0.26, 16, 60], spin: [0.3, 24], gatling: [0.42, 60, 28], cannon: [0.85, 95], heavy: [1, 120], laser: [0.5, 60, 40], missile: [0.42, 60, 45], explosion: [1, 150, 50], blast: [0.72, 90, 40], brick: [0.6, 55, 45], chip: [0.3, 30, 50], glass: [0.42, 45, 90], wood: [0.5, 40, 70], tree: [0.5, 45, 90], crush: [0.8, 45, 60], clang: [0.62, 50, 80], ping: [0.3, 30, 45], ricochet: [0.25, 40, 70], whiz: [0.5, 30, 60], sizzle: [0.36, 30, 60], zap: [0.7, 80], zaphit: [0.9, 90], swing: [0.45, 24], punch: [1, 50], slash: [0.7, 40, 80], collapse: [1, 160, 300], creak: [0.5, 70, 300], die: [0.9, 120], fall: [1, 90], splash: [0.55, 50, 80], pop: [0.6, 50], balloon: [0.8, 200], crate: [0.6, 50], rotor: [0.42, 80, 40], siren: [0.5, 400], restart: [0.7, 40], shutdown: [0.85, 40], heatwarn: [0.4, 30], jetstart: [0.55, 45],
};
const FLAT = new Set(['note', 'alert', 'check', 'cross', 'win', 'lose', 'lock', 'locked', 'warn', 'empty', 'hover', 'click', 'page', 'stamp', 'walkout', 'heatwarn', 'repair', 'reload']);

export class AudioEngine {
  private ctx: AudioContext | null = null; private out!: GainNode; private bank = new Map<string, AudioBuffer[]>(); private last = new Map<string, number>(); private voices = 0; private loops = new Map<string, { g: GainNode; s: AudioBufferSourceNode }>();
  volume = 0.7; muted = false; /** pause menu, loading */ hush = 1; ear = { x: 0, y: 0, z: 0, yaw: 0 }; played = new Map<string, number>(); private jobs = [...Object.keys(RECIPES), ...Object.keys(LOOPS).map((k) => '@' + k)]; private total = this.jobs.length;

  /** Computes a few more sounds; returns the finished share. */
  prepare(budgetMs = 12): number {
    const t0 = performance.now(); while (this.jobs.length && performance.now() - t0 < budgetMs) { const k = this.jobs.shift()!, l = k[0] === '@', name = l ? k.slice(1) : k, r = new Rng(name.length * 977 + name.charCodeAt(0) * 31 + 7), list: AudioBuffer[] = []; for (let i = 0; i < (l ? 1 : RECIPES[name].n ?? 1); i++) { const d = l ? LOOPS[name](r) : RECIPES[name].f(r), b = new AudioBuffer({ length: d.length, sampleRate: SR, numberOfChannels: 1 }); b.copyToChannel(d as Float32Array<ArrayBuffer>, 0); list.push(b); } this.bank.set(k, list); }
    return 1 - this.jobs.length / this.total;
  }
  /** Browsers only start sound after a key press or click. */
  unlock() {
    if (!this.ctx) { try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; } const c = this.ctx.createDynamicsCompressor(); c.threshold.value = -16; c.knee.value = 14; c.ratio.value = 5; c.attack.value = 0.003; c.release.value = 0.2; this.out = this.ctx.createGain(); this.out.gain.value = 0; c.connect(this.out); this.out.connect(this.ctx.destination); this.bus = c; this.apply(); }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }
  private bus!: AudioNode;
  apply() { if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume * this.volume * 1.5, this.ctx.currentTime, 0.03); }
  get running() { return this.ctx?.state === 'running'; }

  play(name: string, x = 0, y = 0, z = 0, vol = 1, rate = 1) {
    this.played.set(name, (this.played.get(name) ?? 0) + 1); const c = this.ctx, list = this.bank.get(name); if (!c || !list || c.state !== 'running' || this.muted) return; const now = c.currentTime, mix = MIX[name] ?? [0.8, 50], gap = (mix[2] ?? 0) / 1000; if (now - (this.last.get(name) ?? -9) < gap) return;
    let g = vol * mix[0], pan = 0, cut = 20000, wait = 0; if (!FLAT.has(name)) { const dx = x - this.ear.x, dy = y - this.ear.y, dz = z - this.ear.z, d = Math.hypot(dx, dy, dz); g /= 1 + Math.pow(d / mix[1], 1.7); if (d > 1) pan = clamp(-Math.sin(angleDiff(this.ear.yaw, Math.atan2(dx, dz))), -1, 1) * clamp01(d / 26) * 0.8; cut = 500 + 17000 * Math.exp(-d / 150); if (d > 70) wait = Math.min(0.7, d / 420); } g *= this.hush; if (g < 0.012 || (this.voices > 34 && g < 0.25) || this.voices > 48) return; this.last.set(name, now);
    const s = c.createBufferSource(); s.buffer = list[(Math.random() * list.length) | 0]; s.playbackRate.value = clamp(rate * (FLAT.has(name) ? 1 : 0.95 + Math.random() * 0.1), 0.3, 3); const gn = c.createGain(); gn.gain.value = Math.min(1.3, g); let n: AudioNode = s; if (cut < 9000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; n.connect(f); n = f; } n.connect(gn); if (Math.abs(pan) > 0.03) { const p = c.createStereoPanner(); p.pan.value = pan; gn.connect(p); p.connect(this.bus); } else gn.connect(this.bus); this.voices++; s.onended = () => { this.voices--; gn.disconnect(); }; s.start(now + wait);
  }
  ui(name: string, vol = 1) { this.play(name, 0, 0, 0, vol); }
  /** Sets the loudness of an endless sound; it starts and stops by itself. */
  loop(name: string, vol: number, rate = 1) {
    const c = this.ctx; if (!c || c.state !== 'running') return; let l = this.loops.get(name); const b = this.bank.get('@' + name)?.[0]; if (!l) { if (vol < 0.01 || !b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(this.bus); s.start(); l = { s, g }; this.loops.set(name, l); }
    l.g.gain.setTargetAtTime(vol * this.hush, c.currentTime, 0.08); l.s.playbackRate.setTargetAtTime(rate, c.currentTime, 0.1);
  }
  stopLoops() { for (const k of this.loops.keys()) this.loop(k, 0); }
}
export const audio = new AudioEngine();
