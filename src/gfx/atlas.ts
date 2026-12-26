import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { C, INK, Sketch, makeCanvas, type Ctx } from '../ui/sketch';
import { text, textWidth } from '../ui/font';
import { U } from './renderer';

export type Rect = readonly [number, number, number, number];
const S = 1024;
const rects = new Map<string, Rect>();
/** UV rectangle of a decal by name. */
export const decal = (name: string): Rect => { const r = rects.get(name); if (!r) throw new Error('no decal ' + name); return r; };

export const SIGNS = ['BAKERY', 'BOOKS', 'TOYS', 'CAFE', 'HATS', 'PAPER', 'FLOWERS', 'CINEMA', 'SHOES', 'TEA', 'RADIO', 'INK'];

export function buildAtlas() {
  const [cv, g] = makeCanvas(S, S);
  let sx = 2, sy = 2, sh = 0;
  const put = (name: string, w: number, h: number, draw: (s: Sketch, g: Ctx, w: number, h: number) => void) => {
    if (sx + w + 2 > S) { sx = 2; sy += sh + 4; sh = 0; }
    g.save(); g.beginPath(); g.rect(sx, sy, w, h); g.clip(); g.translate(sx, sy); draw(new Sketch(g, sx * 7 + sy + 3), g, w, h); g.restore();
    const e = 0.75; rects.set(name, [(sx + e) / S, 1 - (sy + h - e) / S, (sx + w - e) / S, 1 - (sy + e) / S]);
    sx += w + 4; sh = Math.max(sh, h);
  };
  for (const ch of 'QWERTYUIOPASDFGHJKLZXCVBNM') put('key' + ch, 60, 60, (s, c) => { text(c, ch, 30, 45, 42, { align: 'center', weight: 1.7, color: '#2b2730' }); });
  for (let i = 0; i < 10; i++) put('num' + i, 60, 60, (s, c) => text(c, String(i), 30, 48, 50, { align: 'center', weight: 2, color: '#fbf4e4' }));
  put('pencil', 124, 124, (s, c) => { s.circle(62, 62, 56, '#fbf3df', { w: 5, gap: 9, dark: 0.05 }); s.pencil(64, 62, 78); });
  put('blot', 124, 124, (s) => { s.circle(62, 62, 56, '#f3e7d3', { w: 5, gap: 9, dark: 0.05 }); s.blot(62, 62, 40); });
  put('blotRaw', 124, 124, (s) => { s.blot(62, 62, 46); });
  put('cross', 124, 124, (s) => { s.rect(48, 16, 28, 92, C.red, { w: 4 }); s.rect(16, 48, 92, 28, C.red, { w: 4 }); s.rect(50, 46, 24, 32, C.red, { line: null }); });
  put('ammo', 124, 124, (s) => { for (let i = 0; i < 3; i++) { const x = 20 + i * 32; s.rect(x, 48, 22, 58, '#c98f35', { w: 4 }); s.shape([[x, 48], [x + 3, 28], [x + 11, 16], [x + 19, 28], [x + 22, 48]], '#8c4a2c', { w: 4 }); } });
  put('target', 124, 124, (s) => { s.circle(62, 62, 58, '#fbf3df', { w: 4, gap: 8 }); s.circle(62, 62, 42, C.red, { w: 3, gap: 7 }); s.circle(62, 62, 26, '#fbf3df', { w: 3, gap: 7 }); s.circle(62, 62, 11, C.red, { w: 3 }); });
  put('page', 188, 236, (s, c, w, h) => {
    c.fillStyle = '#fbf6ea'; c.fillRect(0, 0, w, h); c.strokeStyle = C.grid; c.lineWidth = 1.4; c.beginPath(); for (let i = 12; i < w; i += 18) { c.moveTo(i, 0); c.lineTo(i, h); } for (let i = 12; i < h; i += 18) { c.moveTo(0, i); c.lineTo(w, i); } c.stroke();
    const words = ['ORDERS', 'WALK OUT', 'MIND THE', 'HOUSES', 'AIM TRUE', 'KEEP COOL', 'STAY', 'SHARP']; words.forEach((t, i) => text(c, t, 20, 40 + i * 25, 22, { weight: 1.4 }));
  });
  put('clock', 124, 124, (s) => { s.circle(62, 62, 57, '#fbf3df', { w: 6, gap: 9, dark: 0.04 }); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; s.line(62 + Math.cos(a) * 44, 62 + Math.sin(a) * 44, 62 + Math.cos(a) * 51, 62 + Math.sin(a) * 51, INK, 4, 0.3); } s.line(62, 62, 62, 26, INK, 6); s.line(62, 62, 86, 76, INK, 6); });
  put('hazard', 124, 60, (s, c, w, h) => { c.fillStyle = '#f2c230'; c.fillRect(0, 0, w, h); c.fillStyle = '#2b2730'; for (let i = -2; i < 8; i++) { c.beginPath(); c.moveTo(i * 31, h); c.lineTo(i * 31 + 16, h); c.lineTo(i * 31 + 46, 0); c.lineTo(i * 31 + 30, 0); c.fill(); } });
  put('face', 124, 60, (s, c) => { s.line(18, 14, 44, 26, INK, 6); s.line(106, 14, 80, 26, INK, 6); s.circle(34, 38, 9, INK); s.circle(90, 38, 9, INK); });
  put('scar', 124, 60, (s) => { s.line(10, 34, 114, 26, '#5b2a30', 5, 3); for (let i = 0; i < 6; i++) s.line(22 + i * 16, 18, 26 + i * 16, 44, '#5b2a30', 4, 2); });
  put('ruler', 252, 40, (s, c, w, h) => { c.fillStyle = '#f0d28a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 25; i++) s.line(6 + i * 10, 0, 6 + i * 10, i % 5 ? 12 : 22, INK, 2, 0.2); });
  const sign = (name: string, bg: string, fg: string, w = 252) => put('sign' + name, w, 60, (s, c, ww, h) => { s.rect(2, 2, ww - 4, h - 4, bg, { w: 4, gap: 6 }); let sz = 46; while (textWidth(name, sz) > ww - 26) sz -= 2; text(c, name, ww / 2, 30 + sz * 0.36, sz, { align: 'center', weight: 1.8, color: fg }); });
  const pal = [['#c9543c', '#fdf3dc'], ['#3f78b0', '#fdf3dc'], ['#f0c64a', '#3a2f38'], ['#58905a', '#fdf3dc'], ['#8a63a8', '#fdf3dc'], ['#e9dfca', '#b0392c'], ['#dd8794', '#3a2f38'], ['#2e3a63', '#f6d568'], ['#b98a56', '#fdf3dc'], ['#7fb5a8', '#2b2730'], ['#d9713b', '#fdf3dc'], ['#2b2730', '#f6eddb']];
  SIGNS.forEach((n, i) => sign(n, pal[i][0], pal[i][1], 188));
  sign('TOWN HALL', '#e9dfca', '#2b2730', 316); sign('PAPER MILL', '#e9dfca', '#b0392c', 316); sign('SHREDDER 9000', '#d8d5cf', '#2b2730', 316); sign('TINY CO', '#dfe6d3', '#2b2730', 188);
  sign('HB No.2', '#f2c230', '#2b2730', 188); sign('NOTES', '#fbf6ea', '#2b2730', 188); sign('OLD ERASER', '#fbf6ea', '#b0392c', 252);
  const t = new CanvasTexture(cv); t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.premultiplyAlpha = false; t.needsUpdate = true;
  U.uAtlas.value = t;
}
