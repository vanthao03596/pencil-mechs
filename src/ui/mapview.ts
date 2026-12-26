import { clamp, noise2 } from '../core/math';
import type { Building } from '../world/buildings';
import type { World } from '../world/world';
import { C, INK, Sketch, makeCanvas, type Ctx } from './sketch';

const PX = 700, M = 1500 / PX;
const css = (h: number, k = 1) => `rgb(${clamp(((h >> 16) & 255) * k, 0, 255) | 0},${clamp(((h >> 8) & 255) * k, 0, 255) | 0},${clamp((h & 255) * k, 0, 255) | 0})`;

/** The whole battlefield drawn once from above; both maps use it. */
export class MapView {
  canvas: HTMLCanvasElement; private g: Ctx; private sk: Sketch; readonly scale = 1 / M;
  constructor(public world: World) { [this.canvas, this.g] = makeCanvas(PX, PX); this.sk = new Sketch(this.g, 11); this.ground(); this.things(); }
  px(x: number) { return (x + 750) / M; }
  private ground() {
    const d = this.g.createImageData(PX, PX), D = d.data, T = this.world.terrain, c = [0, 0, 0], night = this.world.env.night > 0.6; const road = T.style.road;
    for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
      const x = (i + 0.5) * M - 750, z = (j + 0.5) * M - 750, k = (j * PX + i) * 4; T.colorAt(x, z, c); const rd = T.roadDist(x, z), h = T.height(x, z), sl = (T.height(x + 4, z + 4) - h) * 0.05; let r = c[0], g = c[1], b = c[2]; if (rd < 0) { r = road[0]; g = road[1]; b = road[2]; }
      const wet = T.waterLevel - h; if (wet > 0) { r = 0.52; g = 0.71; b = 0.85; } let l = 0.5 + 0.06 * Math.sin((i + j) * 0.9 + noise2(i * 0.05, j * 0.05) * 7) + noise2(i * 0.6, j * 0.6, 2) * 0.12; r += (0.965 - r) * l * 0.62; g += (0.93 - g) * l * 0.62; b += (0.86 - b) * l * 0.62; let s = clamp(1 + sl * 2.2, 0.72, 1.12);
      if (Math.abs(rd) < 0.9) s *= 0.72; if (Math.abs(wet) < 0.25 && T.waterLevel > -100) s *= 0.7; const line = Math.abs(((h + 1000) % 9) - 4.5) < 0.22 && Math.abs(sl) > 0.02 ? 0.9 : 1; D[k] = clamp(r * s * line * 255, 0, 255); D[k + 1] = clamp(g * s * line * 255, 0, 255); D[k + 2] = clamp(b * s * line * 255, 0, 255); D[k + 3] = 255;
    }
    this.g.putImageData(d, 0, 0); void night;
  }
  private things() {
    const g = this.g; for (const [kind, set] of this.world.props.sets) { const tree = /oak|poplar|fir|cactus/.test(kind); if (!tree) continue; g.fillStyle = this.world.env.snow ? 'rgba(70,105,92,0.72)' : 'rgba(72,122,62,0.72)'; g.beginPath(); set.forEach((it) => { const x = this.px(it.x), y = this.px(it.z); g.moveTo(x + 1.5, y); g.arc(x, y, 1.5, 0, 7); }); g.fill(); }
    for (const b of this.world.buildings.list) this.house(b);
  }
  private corners(b: Building) { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => { const lx = a * b.hx, lz = e * b.hz; return [this.px(b.x + lx * b.c + lz * b.s), this.px(b.z - lx * b.s + lz * b.c)]; }); }
  private house(b: Building) { const p = this.corners(b), g = this.g; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = css(b.gable ? b.spec.trim : b.spec.wall, 0.92); g.fill(); g.strokeStyle = INK; g.lineWidth = 1.1; g.globalAlpha = 0.8; g.stroke(); g.globalAlpha = 1; }
  /** A collapsed house is scribbled over. */
  fallen(b: Building) { const p = this.corners(b), g = this.g; g.save(); g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = '#cfc4b4'; g.fill(); g.clip(); const x = this.px(b.x), y = this.px(b.z), r = b.radius / M; this.sk.hatch(this.sk.polyPath(p), [x - r, y - r, r * 2, r * 2], INK, 3, 0.7, 1, 0.7); this.sk.hatch(this.sk.polyPath(p), [x - r, y - r, r * 2, r * 2], INK, 3, -0.7, 1, 0.5); g.restore(); void C; }
}
