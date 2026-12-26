import { Rng, clamp, fbm2, noise2, smoothstep, lerp, hash2, TAU } from '../core/math';
import { SIGNS } from '../gfx/atlas';
import { STYLE, type Building, type BuildingSpec } from './buildings';
import { ENVS, type Weather } from './env';
import { HALF, Terrain, type Surface, type TerrainStyle } from './terrain';
import { World, type SoundSink } from './world';

export type MapName = 'city' | 'summer' | 'winter' | 'desert';

const mix3 = (a: number[], b: number[], t: number, o: number[]) => { for (let i = 0; i < 3; i++) o[i] = lerp(a[i], b[i], t); };
const hex = (h: number) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const rgb = (h: number) => hex(h) as [number, number, number];

/** Distance to a polyline. */
function polyDist(p: number[][], x: number, z: number) {
  let d = 1e9; for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return d;
}

/* ================================================================== helpers for houses */
function parapet(w: World, b: Building, color: number, h = 0.7) {
  const s = w.props.set('slab'), top = b.H, j = b.ny - 1;
  for (let k = 0; k < b.nz; k++) for (let i = 0; i < b.nx; i++) {
    const c = b.idx(i, j, k), x = (i + 0.5) * b.cw - b.hx, z = (k + 0.5) * b.cd - b.hz;
    if (i === 0) w.buildings.attach(b, s, [c], -b.hx + 0.1, top, z, 0, 0.35, h, b.cd, color);
    if (i === b.nx - 1) w.buildings.attach(b, s, [c], b.hx - 0.1, top, z, 0, 0.35, h, b.cd, color);
    if (k === 0) w.buildings.attach(b, s, [c], x, top, -b.hz + 0.1, 0, b.cw, h, 0.35, color);
    if (k === b.nz - 1) w.buildings.attach(b, s, [c], x, top, b.hz - 0.1, 0, b.cw, h, 0.35, color);
  }
}
function gableRoof(w: World, b: Building, color: number) {
  const s = w.props.set('gable'), e = w.props.set('gableEnd'), j = b.ny - 1, W = b.hx * 2;
  for (let k = 0; k < b.nz; k++) {
    const cells: number[] = []; for (let i = 0; i < b.nx; i++) cells.push(b.idx(i, j, k)); const z = (k + 0.5) * b.cd - b.hz, end = k === 0 ? -1 : k === b.nz - 1 ? 1 : 0;
    w.buildings.attach(b, s, cells, 0, b.H, z + end * 0.3, 0, W, b.gable, b.cd + (end ? 0.6 : 0), color);
    if (k === 0) w.buildings.attach(b, e, cells, 0, b.H, -b.hz + 0.05, 0, W * 0.96, b.gable * 0.98, 1.4, b.spec.wall);
    if (k === b.nz - 1) w.buildings.attach(b, e, cells, 0, b.H, b.hz - 0.05, 0, W * 0.96, b.gable * 0.98, 1.4, b.spec.wall);
  }
}
/** Footing that hides the gap on sloping ground. */
function footing(w: World, b: Building, color = 0x9c948a) { w.props.set('slab').add(b.x, b.y - 2.2, b.z, b.yaw, b.hx * 2 + 0.3, 2.35, b.hz * 2 + 0.3, color); }

interface HouseOpt { wood?: boolean; big?: boolean; snow?: boolean; }
function house(w: World, r: Rng, x: number, z: number, yaw: number, o: HouseOpt = {}) {
  const walls = o.wood ? [0xb98352, 0xa8703f, 0xc49a68, 0x9c6b45, 0xb5523f, 0x6f8f9c] : [0xf2e4c4, 0xf0d2a6, 0xe7ddcb, 0xf3e9d6, 0xd9e0cf, 0xeec9b3], roofs = o.snow ? [0xf1f4f7, 0xe9eef3] : [0xc65338, 0xb8452f, 0xd4683f, 0xa84636];
  const trims = o.wood ? [0xf3ead6, 0x5b7d6a, 0x7a3f33] : [0x5d8a57, 0x3f73a0, 0x9a5b3a, 0xb8452f];
  const nz = o.big ? 3 : r.int(2, 3), ny = r.chance(0.45) || o.big ? 2 : 1, b = w.buildings.add({ x, z, yaw, nx: 2, ny, nz, cw: 4.4, cd: 4.4, ch: 3.2, style: o.wood ? STYLE.wood : STYLE.village, wall: r.pick(walls), trim: r.pick(trims), gable: r.range(3, 3.9), hp: o.wood ? 24 : 32, lit: 0.6 });
  footing(w, b); gableRoof(w, b, r.pick(roofs));
  w.buildings.attach(b, w.props.set('chimney'), [b.idx(r.int(0, 1), ny - 1, 0)], r.sign() * 1.9, b.H + 0.6, r.range(-2, 2), 0, 1, 1.15, 1, 0xb9604a); return b;
}

/* ================================================================== CITY */
const ST = 100, SQ = 90;
function cityRoad(x: number, z: number) {
  const inSq = Math.abs(x) < SQ && Math.abs(z) < SQ; if (inSq) return Math.min(SQ - Math.abs(x), SQ - Math.abs(z)) + 0.01;
  const f = (v: number, o: number) => { const k = Math.round(v / ST); if (Math.abs(k) > 7) return Math.abs(Math.abs(v) - 700) - 10; const hw = k === 0 ? 15 : 10; void o; return Math.abs(v - k * ST) - hw; };
  let d = Math.min(f(x, z), f(z, x)); if (Math.max(Math.abs(x), Math.abs(z)) > 700) d = Math.max(d, Math.max(Math.abs(x), Math.abs(z)) - 712); return d;
}
function city(snd: SoundSink, weather: Weather): World {
  const w = new World(snd), r = new Rng(42); w.map = 'city';
  const st: TerrainStyle = { base: 'asphalt', layer: 2, solid: 0.78, road: rgb(0xaaa6a6), rock: rgb(0xb0a89c), rockAt: 0.5, strata: 0.2, dash: 0.5 };
  const grass = hex(0xb0c587), pave = hex(0xd9cfbd), pave2 = hex(0xcabfae);
  w.terrain = new Terrain(st, (x, z) => { const e = Math.max(Math.abs(x), Math.abs(z)); return e < 712 ? 0 : smoothstep(712, 790, e) * 6 * (0.5 + noise2(x / 60, z / 60, 3)); },
    (x, z, h, s, o) => { if (Math.abs(x) < SQ && Math.abs(z) < SQ) { const c = (Math.floor(x / 6) + Math.floor(z / 6)) & 1; mix3(pave, pave2, c * 0.8, o); } else mix3(grass, pave, cityRoad(x, z) < 4 ? 1 : 0, o); }, cityRoad);
  w.surfaceAt = (x, z) => (cityRoad(x, z) < 4 || (Math.abs(x) < SQ && Math.abs(z) < SQ) ? 'asphalt' : 'grass'); w.initBuildings(); w.env = ENVS[weather];
  const P = w.props;

  // Town hall on the north side of the square
  const hall = w.buildings.add({ x: 0, z: -56, nx: 8, ny: 3, nz: 3, cw: 6, cd: 6, ch: 5.2, style: STYLE.hall, wall: 0xf0e2c2, trim: 0xd9b98a, hp: 95, lit: 0.8, tag: 'townhall', name: 'Town Hall' });
  parapet(w, hall, 0xd9b98a, 1.1);
  for (let i = 0; i < 6; i++) { const x = -15 + i * 6; w.buildings.attach(hall, P.set('column'), [hall.idx(clamp(Math.round((x + 21) / 6), 0, 7), 1, 2)], x, 1, hall.hz + 3.2, 0, 1.9, 10, 1.9, 0xfaf0da); }
  w.buildings.attach(hall, P.set('slab'), [hall.idx(3, 2, 2), hall.idx(4, 2, 2)], 0, 11, hall.hz + 2.2, 0, 34, 1.4, 5, 0xe8d5ab); w.buildings.attach(hall, P.set('gableEnd'), [hall.idx(3, 2, 2), hall.idx(4, 2, 2)], 0, 12.4, hall.hz + 2.2, 0, 34, 5, 4.6, 0xf0e2c2);
  w.buildings.attach(hall, P.set('signTOWN'), [hall.idx(3, 2, 2)], 0, 11.75, hall.hz + 4.95, 0, 0.72, 0.72, 0.72, 0xffffff); P.set('steps').add(0, 0, -56 + hall.hz, 0, 38, 1, 2.4, 0xffffff);
  const tw = w.buildings.add({ x: 0, z: -72, nx: 2, ny: 6, nz: 2, cw: 5, cd: 5, ch: 5.2, style: STYLE.hall, wall: 0xead7b0, trim: 0xd9b98a, hp: 95, lit: 0.8, tag: 'townhall', name: 'Town Hall' });
  parapet(w, tw, 0xd9b98a, 1); w.buildings.attach(tw, P.set('dome'), [tw.idx(0, 5, 0), tw.idx(1, 5, 1)], 0, tw.H, 0, 0, 9.6, 11, 9.6, 0x6fa08c);
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; w.buildings.attach(tw, P.set('clock'), [tw.idx(k > 1 ? 0 : 1, 5, k % 3 ? 0 : 1)], Math.sin(a) * 5.15, tw.H - 2.6, Math.cos(a) * 5.15, a, 4, 4, 4, 0xffffff); }
  for (const s of [-1, 1]) w.buildings.attach(hall, P.set('flag'), [hall.idx(s < 0 ? 0 : 7, 2, 2)], s * 21, hall.H, hall.hz - 2, 0, 1.3, 1.3, 1.3, s < 0 ? 0xf2c230 : 0x3f78b0);
  P.add('fountain', 0, 0, 34, 0, 1.1);
  for (const [x, z] of [[-55, 55], [55, 55], [-55, 5], [55, 5]]) { P.add('lawn', x, 0, z, 0, 26, 0xa9c183, 1, 26); for (let i = 0; i < 4; i++) P.add('oak', x + (i % 2 ? 7 : -7), 0.3, z + (i > 1 ? 7 : -7), r.range(0, 6), r.range(0.85, 1.05), r.pick([0x86ac55, 0x9bb85f, 0xc7a348])); P.add('bench', x + 15, 0, z, Math.PI / 2); P.add('bench', x - 15, 0, z, -Math.PI / 2); }

  const wallsA = [0xe8c39a, 0xd98f6b, 0xe6d3a8, 0xc9d3c0, 0xb9c8d8, 0xe3b5a4, 0xd8c7e0, 0xf0dcae, 0xc77f62, 0xa9c0b0], trimsA = [0xf4ead6, 0x8a5a48, 0x4f6e8c, 0xb0563c, 0x5a7d64, 0xf0d49a];
  const block = (cx: number, cz: number) => {
    const far = Math.max(Math.abs(cx), Math.abs(cz)), kind = r.next();
    P.add('walk', cx, 0, cz, 0, cx === 50 || cx === -50 ? 78 : 80, 0xd6cfc4, 1, cz === 50 || cz === -50 ? 78 : 80);
    const lawn = (sz: number, c = 0xb0c48c) => P.add('lawn', cx, 0.02, cz, 0, sz, c, 1, sz);
    if (kind < (far > 480 ? 0.2 : 0.09)) { // park
      lawn(70, 0xa9c183); for (let i = 0; i < 26; i++) { const x = cx + r.range(-32, 32), z = cz + r.range(-32, 32); if (Math.hypot(x - cx, z - cz) > 9) P.add(r.chance(0.7) ? 'oak' : 'poplar', x, 0.3, z, r.range(0, 6), r.range(0.8, 1.25), r.pick([0x86ac55, 0x9bb85f, 0x74a05a, 0xc7a348])); }
      if (r.chance(0.5)) P.add('fountain', cx, 0.3, cz); for (let i = 0; i < 6; i++) P.add('bench', cx + Math.cos(i) * 9, 0.3, cz + Math.sin(i) * 9, -i + Math.PI / 2); for (let i = 0; i < 10; i++) P.add('bush', cx + r.range(-34, 34), 0.3, cz + r.range(-34, 34), 0, r.range(0.8, 1.4), 0x7fa658); return;
    }
    if (kind < (far > 480 ? 0.27 : 0.14)) { // car park
      for (let a = -3; a <= 3; a++) for (const row of [-22, -6, 6, 22]) { P.add('mark', cx + a * 9 - 2.2, 0.25, cz + row, 0, 0.18, 0xf4eedd, 1, 5.2); if (r.chance(0.72)) P.add(r.chance(0.85) ? 'car' : 'van', cx + a * 9 + 2, 0.24, cz + row, r.chance(0.5) ? 0 : Math.PI, 1, r.pick(CARS)); } return;
    }
    if (far > 560 || (far > 420 && kind < 0.55)) { // suburb
      lawn(74); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) { if (r.chance(0.12)) continue; const hx = cx + sx * 25 + r.range(-2, 2), hz = cz + sz * 23 + r.range(-2, 2); house(w, r, hx, hz, r.chance(0.5) ? 0 : Math.PI / 2, { big: r.chance(0.3) }); P.add('oak', hx + r.range(8, 11) * r.sign(), 0.3, hz + r.range(6, 10) * r.sign(), 0, r.range(0.6, 0.9), r.pick([0x86ac55, 0x9bb85f])); }
      for (let i = -11; i <= 11; i++) { if (Math.abs(i) < 1) continue; P.add('fence', cx + i * 3.15, 0.25, cz - 37, 0, 1, 0xf4ecda); P.add('fence', cx + i * 3.15, 0.25, cz + 37, 0, 1, 0xf4ecda); } return;
    }
    lawn(50, r.chance(0.6) ? 0xb0c48c : 0xcfc6b8);
    const tall = far < 170 ? 1 : far < 320 ? 0.6 : 0.25;
    const tower = kind > 0.9 && far < 380;
    if (tower) {
      const c = r.pick([0xb9c8d8, 0xc9d3c0, 0xd6cfe0]), b = w.buildings.add({ x: cx + r.range(-6, 6), z: cz + r.range(-6, 6), nx: 4, ny: r.int(8, 10), nz: 4, cw: 6, cd: 6, ch: 3.5, style: STYLE.office, ground: STYLE.shop, wall: c, trim: 0xf4ead6, hp: 60, lit: 0.5 });
      parapet(w, b, 0xf4ead6, 0.9); w.buildings.attach(b, P.set('antenna'), [b.idx(1, b.ny - 1, 1)], -3, b.H, -3, 0, 2, 2.4, 2, 0xffffff); w.buildings.attach(b, P.set('ac'), [b.idx(2, b.ny - 1, 2)], 3, b.H, 3, 0.2, 1.6, 1.4, 1.6, 0xffffff);
      for (let i = 0; i < 8; i++) P.add('oak', cx + r.sign() * r.range(20, 30), 0.3, cz + r.range(-28, 28), 0, r.range(0.7, 1), r.pick([0x86ac55, 0x9bb85f, 0xc7a348])); return;
    }
    const row = (along: 'x' | 'z', side: number, len: number) => {
      let p = -len / 2; while (p < len / 2 - 11) {
        let n = r.int(2, 4); while (n * 6 > len / 2 - p) n--; if (n < 2) break; const L = n * 6;
        if (r.chance(0.13)) { p += 14; continue; } // an open lot
        const floors = clamp(Math.round(r.range(2, 4) + tall * r.range(0.5, 4)), 2, 8), off = side * (36 - 6), x = along === 'x' ? cx + p + L / 2 : cx + off, z = along === 'x' ? cz + off : cz + p + L / 2;
        const office = r.chance(0.16 * tall + 0.05), shop = r.chance(0.62), wall = r.pick(wallsA), trim = r.pick(trimsA);
        const spec: BuildingSpec = { x, z, nx: along === 'x' ? n : 2, nz: along === 'x' ? 2 : n, ny: floors, cw: 6, cd: 6, ch: 3.5, style: office ? STYLE.office : STYLE.flats, ground: shop ? STYLE.shop : undefined, wall, trim, hp: 44, lit: r.range(0.3, 0.6) }, b = w.buildings.add(spec);
        if (!office && floors <= 4 && along === 'z' && r.chance(0.4)) { b.gable = 3.4; gableRoof(w, b, r.pick([0xb8523a, 0x8c5a48, 0x6f7f95, 0xc46b45])); }
        else { parapet(w, b, trim); const top = b.ny - 1; for (let i = 0; i < 2; i++) { const a = r.int(0, b.nx - 1), k = r.int(0, b.nz - 1); w.buildings.attach(b, P.set(r.pick(['ac', 'chimney', 'antenna', 'chimney', 'tank'])), [b.idx(a, top, k)], (a + 0.5) * 6 - b.hx + r.range(-1, 1), b.H, (k + 0.5) * 6 - b.hz + r.range(-1, 1), 0, 1, 1, 1, 0xb9705a); } }
        const face = side < 0 ? Math.PI : 0, fy = along === 'x' ? face : side < 0 ? -Math.PI / 2 : Math.PI / 2;
        for (let i = 0; i < n; i++) { // street side decoration
          const u = (i + 0.5) * 6 - L / 2, lx = along === 'x' ? u : side * b.hx, lz = along === 'x' ? side * b.hz : u, ci = (j: number) => along === 'x' ? b.idx(i, j, side < 0 ? 0 : 1) : b.idx(side < 0 ? 0 : 1, j, i), nx = along === 'x' ? 0 : side, nz = along === 'x' ? side : 0;
          if (shop) { if (r.chance(0.6)) w.buildings.attach(b, P.set('awning'), [ci(0)], lx, 3.1, lz, fy, 5.2, 1, 1, r.pick([0xc9543c, 0x3f78b0, 0x58905a, 0xe0a83a])); else if (r.chance(0.8)) w.buildings.attach(b, P.set('sign' + r.pick(SIGNS)), [ci(0)], lx + nx * 0.2, 3.02, lz + nz * 0.2, fy, 1.35, 0.8, 1, 0xffffff); }
          if (!office) for (let j = 1; j < floors; j++) if (hash2(b.id * 5 + i, j, 9) < 0.22) w.buildings.attach(b, P.set('balcony'), [ci(j)], lx, j * 3.5 + 0.75, lz, fy, 1, 1, 1, r.pick([trim, 0x5d6068]));
        }
        p += L + (r.chance(0.4) ? r.range(5, 11) : 0.12);
      }
    };
    row('x', -1, 72); row('x', 1, 72); row('z', -1, 44); row('z', 1, 44);
    for (let i = 0; i < 4; i++) P.add('oak', cx + r.range(-15, 15), 0.3, cz + r.range(-15, 15), 0, r.range(0.7, 1), r.pick([0x86ac55, 0x9bb85f, 0xc7a348]));
  };
  for (let j = -7; j < 7; j++) for (let i = -7; i < 7; i++) { if (i >= -1 && i <= 0 && j >= -1 && j <= 0) continue; block(i * ST + 50, j * ST + 50); }

  // streets: markings, lamps, parked cars, signals
  for (let k = -7; k <= 7; k++) {
    const c = k * ST, hw = k === 0 ? 15 : 10;
    for (let t = -700; t < 700; t += 9) { const m = ((t % ST) + ST) % ST; if (m < 17 || m > 83) continue; for (const ax of [0, 1]) { const x = ax ? t : c, z = ax ? c : t; if (Math.abs(x) < 100 && Math.abs(z) < 100 && k === 0) continue; if (k === 0) { P.add('mark', ax ? x : x - 0.4, 0.02, ax ? z - 0.4 : z, 0, ax ? 9 : 0.2, 0xf2d27a, 1, ax ? 0.2 : 9); P.add('mark', ax ? x : x + 0.4, 0.02, ax ? z + 0.4 : z, 0, ax ? 9 : 0.2, 0xf2d27a, 1, ax ? 0.2 : 9); } else P.add('mark', x, 0.02, z, 0, ax ? 3.6 : 0.24, 0xf4eedd, 1, ax ? 0.24 : 3.6); } }
    for (let t = -680; t < 690; t += 25) { const m = ((t % ST) + ST) % ST; if (m < 14 || m > 86) continue; for (const ax of [0, 1]) for (const s of [-1, 1]) {
      if (((t / 25) & 1) === (s > 0 ? 1 : 0)) { const x = ax ? t : c + s * (hw + 1.2), z = ax ? c + s * (hw + 1.2) : t; if (Math.abs(x) < SQ - 1 && Math.abs(z) < SQ - 1) continue; P.add('lamp', x, 0.2, z, ax ? (s > 0 ? Math.PI : 0) : s > 0 ? -Math.PI / 2 : Math.PI / 2); } } }
    for (let t = -690; t < 690; t += 6.4) { const m = ((t % ST) + ST) % ST; if (m < 19 || m > 81) continue; for (const ax of [0, 1]) for (const s of [-1, 1]) { const x = ax ? t : c + s * (hw - 1.5), z = ax ? c + s * (hw - 1.5) : t, f = Math.max(Math.abs(x), Math.abs(z)); if (Math.abs(x) < 100 && Math.abs(z) < 100) continue; if (r.chance(f < 350 ? 0.2 : 0.11)) P.add(r.chance(0.86) ? 'car' : 'van', x, 0, z, (ax ? Math.PI / 2 : 0) + (s > 0 ? Math.PI : 0) + r.range(-0.04, 0.04), 1, r.pick(CARS)); } }
  }
  for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { if (i === 0 && j === 0) continue; const x = i * ST, z = j * ST, hx = i === 0 ? 15 : 10, hz = j === 0 ? 15 : 10; if (Math.abs(x) + Math.abs(z) < 700) { P.add('signal', x + hx + 0.8, 0.2, z + hz + 0.8, 0); P.add('signal', x - hx - 0.8, 0.2, z - hz - 0.8, Math.PI); }
    for (const s of [-1, 1]) { for (let q = -hx + 1.5; q < hx; q += 2) P.add('mark', x + q, 0.02, z + s * (hz + 3), 0, 1, 0xf4eedd, 1, 3.2); for (let q = -hz + 1.5; q < hz; q += 2) P.add('mark', x + s * (hx + 3), 0.02, z + q, 0, 3.2, 0xf4eedd, 1, 1); } }
  w.spots = { square: [0, 40], south: [0, 640], north: [0, -640], hall: [0, -20], mast1: [-350, 230], mast2: [320, 60], mast3: [-250, -330], exit: [0, 660], start: [0, 560] }; w.finish(); return w;
}
const CARS = [0xc9543c, 0x3f78b0, 0xf2c230, 0x5a9a63, 0xe9e2d2, 0x7d8894, 0xd98a3c, 0x8a63a8, 0x4e5a68, 0xe3b5a4];

/* ================================================================== open country helpers */
interface Land { h: (x: number, z: number) => number; keep: (x: number, z: number) => boolean; }
function scatter(w: World, r: Rng, step: number, test: (x: number, z: number) => boolean, put: (x: number, y: number, z: number) => void) {
  for (let z = -HALF + 16; z < HALF - 16; z += step) for (let x = -HALF + 16; x < HALF - 16; x += step) { const px = x + r.range(-0.45, 0.45) * step, pz = z + r.range(-0.45, 0.45) * step; if (test(px, pz)) put(px, w.terrain.height(px, pz), pz); }
}
const flat = (h: number, x: number, z: number, cx: number, cz: number, r0: number, r1: number, y: number) => lerp(y, h, smoothstep(r0, r1, Math.hypot(x - cx, z - cz)));

/* ================================================================== SUMMER */
function summer(snd: SoundSink, weather: Weather): World {
  const w = new World(snd), r = new Rng(7); w.map = 'summer';
  const roads: number[][][] = [[[-750, 160], [-420, 120], [-160, 40], [0, 0], [170, -40], [420, 40], [750, 20]], [[0, 0], [30, 140], [-20, 330], [60, 540], [40, 750]], [[0, 0], [-30, -150], [60, -330], [20, -560], [60, -750]], [[-90, 78], [110, 92]], [[-110, -72], [100, -92]], [[-90, 78], [-110, -72]], [[110, 92], [100, -92]]];
  const rd = (x: number, z: number) => { let d = 1e9; roads.forEach((p, i) => (d = Math.min(d, polyDist(p, x, z) - (i < 3 ? 4.6 : 3.4)))); return d; };
  const lake = [-390, -270], LV = 0;
  const H = (x: number, z: number) => {
    let h = (fbm2(x / 250 + 4, z / 250 + 9, 3, 2) - 0.34) * 72 + (fbm2(x / 70, z / 70, 2, 5) - 0.5) * 7; h = Math.max(h, 2.5 + h * 0.12);
    h = flat(h, x, z, 0, 0, 150, 300, 8); h = flat(h, x, z, 330, 440, 90, 190, 14); const ld = Math.hypot((x - lake[0]) / 1.25, z - lake[1]) + (noise2(x / 40, z / 40, 8) - 0.5) * 34; h = lerp(-4.2, h, smoothstep(105, 200, ld)); 
    const k = smoothstep(26, 5, rd(x, z)); if (k > 0) { const s = (fbm2(x / 250 + 4, z / 250 + 9, 1, 2) - 0.34) * 50; h = lerp(h, flat(Math.max(s, 3), x, z, 0, 0, 150, 300, 8), k * 0.0); } return h;
  };
  const g1 = hex(0x9cc065), g2 = hex(0xb9cf77), g3 = hex(0x86ad58), wheat = hex(0xe9c766), plough = hex(0xb98d62), clover = hex(0x8fb85e), sand = hex(0xe6d5a3), dirt = hex(0xc9ab7c);
  const field = (x: number, z: number) => { const a = 0.35, u = (x * Math.cos(a) - z * Math.sin(a)) / 105, v = (x * Math.sin(a) + z * Math.cos(a)) / 78, i = Math.floor(u), j = Math.floor(v), e = Math.min(u - i, 1 - u + i, (v - j) * 0.8, (1 - v + j) * 0.8), k = hash2(i, j, 4), c = Math.hypot(x, z); return c > 165 && c < 560 && k < 0.42 && e > 0.03 && Math.hypot(x - lake[0], z - lake[1]) > 260 && !(Math.hypot(x - 330, z - 440) < 190) ? 1 + Math.floor(k * 9.4) : 0; };
  const st: TerrainStyle = { base: 'grass', layer: 2, solid: 0.74, road: rgb(0xdcc498), rock: rgb(0xb5a78c), rockAt: 0.66, strata: 0.3, dash: 0, water: { level: LV, color: rgb(0x7fb4d6) } };
  w.terrain = new Terrain(st, H, (x, z, h, s, o) => {
    const n = fbm2(x / 80, z / 80, 3, 12); mix3(g1, n > 0.5 ? g2 : g3, clamp(Math.abs(n - 0.5) * 4, 0, 1), o); const f = field(x, z);
    if (f) { const c = f === 1 ? wheat : f === 2 ? plough : f === 3 ? wheat : clover, a = 0.35, row = Math.sin((x * Math.cos(a) - z * Math.sin(a)) * 1.3); mix3(o, c, 0.82 + row * 0.16, o); } if (h < LV + 1.4) mix3(o, sand, smoothstep(LV + 1.6, LV + 0.6, h), o); if (Math.hypot(x, z) < 120) mix3(o, dirt, 0.12, o);
  }, rd);
  w.surfaceAt = (x, z) => (w.terrain.waterDepth(x, z) > 0.3 ? 'water' : 'grass'); w.initBuildings(); w.env = ENVS[weather]; const P = w.props;
  // village
  const spots: [number, number, number][] = [];
  const along = (p: number[][], off: number, step: number) => { for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L; for (let t = step * 0.6; t < L - step * 0.3; t += step) for (const s of [-1, 1]) { const x = ax + ux * t - uz * off * s, z = az + uz * t + ux * off * s; if (Math.hypot(x, z) < 172) spots.push([x, z, Math.atan2(ux, uz)]); } } };
  for (const p of roads) along(p, 13.5, 19);
  const placed: [number, number][] = [[34, 30]]; const church = [34, 30];
  for (const [x, z, a] of spots) { if (placed.some(([u, v], i) => Math.hypot(u - x, v - z) < (i ? 15.5 : 27)) || rd(x, z) < 6.4) continue; placed.push([x, z]); const b = house(w, r, x, z, a + (r.chance(0.35) ? Math.PI / 2 : 0)); for (let i = -2; i <= 2; i++) if (r.chance(0.75)) { const fx = x + Math.cos(a) * 0 + Math.sin(a) * i * 3.1 + Math.cos(a) * 8.4 * r.sign(), fz = z + Math.cos(a) * i * 3.1 - Math.sin(a) * 8.4; if (rd(fx, fz) > 1) P.add('fence', fx, w.terrain.height(fx, fz), fz, a + Math.PI / 2, 1, 0xf4ecda); } if (r.chance(0.6)) { const tx = x + r.range(8, 12) * r.sign(), tz = z + r.range(8, 12) * r.sign(); if (rd(tx, tz) > 3) P.add('oak', tx, w.terrain.height(tx, tz), tz, 0, r.range(0.7, 1), 0x8cb257); } void b; }
  const nave = w.buildings.add({ x: church[0], z: church[1], yaw: 0.2, nx: 2, ny: 2, nz: 4, cw: 5.4, cd: 5.4, ch: 4.4, style: STYLE.church, wall: 0xf8efdb, trim: 0xd9b98a, gable: 6, hp: 80, tag: 'church', name: 'Church', lit: 0.8 }); footing(w, nave); gableRoof(w, nave, 0xb8452f);
  const tx = nave.wx(0, -nave.hz - 3.3), tz = nave.wz(0, -nave.hz - 3.3), twr = w.buildings.add({ x: tx, z: tz, yaw: 0.2, nx: 1, ny: 4, nz: 1, cw: 6.6, cd: 6.6, ch: 4.8, style: STYLE.church, wall: 0xf8efdb, trim: 0xd9b98a, hp: 110, tag: 'church', name: 'Church', lit: 0.8 }); footing(w, twr);
  w.buildings.attach(twr, P.set('spire'), [twr.idx(0, 3, 0)], 0, twr.H, 0, 0, 6.6, 12, 6.6, 0xb8452f); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; w.buildings.attach(twr, P.set('clock'), [twr.idx(0, 3, 0)], Math.sin(a) * 3.42, twr.H - 1.6, Math.cos(a) * 3.42, a, 2.2, 2.2, 2.2, 0xffffff); }
  // training ground in the south east
  const yard = [330, 440]; const bar = w.buildings.add({ x: yard[0] + 48, z: yard[1] - 30, nx: 4, ny: 2, nz: 3, cw: 6, cd: 6, ch: 4, style: STYLE.factory, wall: 0xc9d3c0, trim: 0x4f6e8c, hp: 300, tag: 'practice', name: 'Practice roof' }); footing(w, bar); parapet(w, bar, 0x4f6e8c, 0.5);
  for (let i = 0; i < 14; i++) { const x = yard[0] - 60 + r.range(-10, 10), z = yard[1] + 40 + i * 2.2; P.add(r.chance(0.5) ? 'crate' : 'barrel', x, w.terrain.height(x, z), z, r.range(0, 3), 1, 0xc9543c); }
  // farms
  for (const [x, z] of [[-250, 330], [260, -260], [470, 170], [-480, 60], [210, 250], [-150, -420]]) { if (rd(x, z) < 14) continue; const b = w.buildings.add({ x, z, yaw: r.range(0, 3), nx: 2, ny: 2, nz: 4, cw: 5, cd: 5, ch: 3.4, style: STYLE.wood, wall: 0xb5523f, trim: 0xf3ead6, gable: 4.4, hp: 30 }); footing(w, b); gableRoof(w, b, 0x8c5a48); house(w, r, x + 24, z + 8, r.range(0, 3)); for (let i = 0; i < 8; i++) { const a = x + r.range(-34, 34), c = z + r.range(-34, 34); if (Math.hypot(a - x, c - z) > 15) P.add('hay', a, w.terrain.height(a, c), c, r.range(0, 3)); } }
  const treeOk = (x: number, z: number) => rd(x, z) > 7 && w.terrain.height(x, z) > LV + 1.6 && Math.hypot(x, z) > 185 && Math.hypot(x - yard[0], z - yard[1]) > 120 && !field(x, z) && w.buildings.surface(x, z, 1e9) < -1e8 && w.buildings.near(x, z, 9).length === 0;
  const G = [0x86ac55, 0x78a150, 0x9bb85f, 0x6f9a52, 0xb3bd5c];
  scatter(w, r, 10.5, (x, z) => { const n = fbm2(x / 130 + 20, z / 130 + 3, 3, 21); return treeOk(x, z) && (n > 0.56 || r.chance(0.022)); }, (x, y, z) => { P.add(r.chance(0.2) ? 'poplar' : r.chance(0.2) ? 'fir' : 'oak', x, y - 0.15, z, r.range(0, 6), r.range(0.85, 1.5), r.pick(G)); });
  scatter(w, r, 36, (x, z) => treeOk(x, z) && r.chance(0.5), (x, y, z) => P.add('bush', x, y, z, 0, r.range(0.8, 1.8), r.pick(G)));
  scatter(w, r, 9, (x, z) => rd(x, z) > 1 && w.terrain.height(x, z) > LV + 1.2 && w.buildings.surface(x, z, 1e9) < -1e8 && r.chance(0.7), (x, y, z) => P.add('tuft', x, y, z, r.range(0, 6), r.range(0.8, 1.5), r.pick([0x7d9f4b, 0x6b8f45, 0x94ad55])));
  for (const p of [roads[0]]) for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1], L = Math.hypot(bx - ax, bz - az); for (let t = 20; t < L; t += 38) { const x = ax + ((bx - ax) * t) / L, z = az + ((bz - az) * t) / L + 9; if (Math.hypot(x, z) > 170) P.add('pole', x, w.terrain.height(x, z), z, Math.atan2(bx - ax, bz - az)); } }
  for (const [x, z, a] of [[24, -28, 0.2], [-40, 12, 1.8], [72, -14, 1.7], [-14, 60, 0.1], [12, 104, 0.2]] as const) P.add(r.chance(0.7) ? 'car' : 'van', x, w.terrain.height(x, z), z, a, 1, r.pick(CARS));
  w.spots = { village: [0, 0], church: [34, 30], yard: yard as [number, number], practice: [bar.x, bar.z], south: [20, 330], east: [560, 60], west: [-540, 150], north: [40, -560], lake: lake as [number, number] }; w.finish(); return w;
}

/* ================================================================== WINTER */
function winter(snd: SoundSink, weather: Weather): World {
  const w = new World(snd), r = new Rng(19); w.map = 'winter';
  const roads: number[][][] = [[[-750, -40], [-430, -80], [-200, -20], [0, 0], [240, 30], [480, -30], [750, 10]], [[0, 0], [20, 200], [-40, 420], [0, 750]], [[0, 0], [10, -220], [70, -470], [30, -750]]];
  const rd = (x: number, z: number) => { let d = 1e9; for (const p of roads) d = Math.min(d, polyDist(p, x, z) - 4.4); if (Math.abs(x) < 82 && Math.abs(z) < 66) d = Math.min(d, Math.max(Math.abs(x) - 82, Math.abs(z) - 66)); return d; };
  const pond = [350, 330];
  const H = (x: number, z: number) => { let h = (fbm2(x / 230 + 14, z / 230 + 2, 3, 6) - 0.33) * 78 + (fbm2(x / 60, z / 60, 2, 5) - 0.5) * 6; h = Math.max(h, 2.5 + h * 0.1); h = flat(h, x, z, 0, 0, 125, 270, 7); h = flat(h, x, z, -330, 260, 90, 190, 11); const d = Math.hypot(x - pond[0], z - pond[1]) + (noise2(x / 40, z / 40, 8) - 0.5) * 30; return lerp(-1.6, h, smoothstep(85, 165, d)); };
  const s1 = hex(0xf4f4f0), s2 = hex(0xe1e9f1), s3 = hex(0xd5e0ec), dirt = hex(0xd9cdb9);
  const st: TerrainStyle = { base: 'snow', layer: 3, solid: 0.6, road: rgb(0xcbc3b8), rock: rgb(0xa9a7ad), rockAt: 0.62, strata: 0.3, dash: 0, water: { level: 0, color: rgb(0xbcd6e6), ice: true } };
  w.terrain = new Terrain(st, H, (x, z, h, s, o) => { const n = fbm2(x / 70, z / 70, 3, 12); mix3(s1, n > 0.5 ? s2 : s3, clamp(Math.abs(n - 0.5) * 3, 0, 1), o); const d = rd(x, z); if (d < 5) mix3(o, dirt, smoothstep(5, 0, d) * 0.4, o); }, rd);
  w.surfaceAt = (x, z) => (w.terrain.waterDepth(x, z) > 0.3 ? 'water' : 'snow'); w.initBuildings(); w.env = ENVS[weather]; const P = w.props;
  // depot: sheds around a yard
  for (const [x, z, yaw, nx, nz] of [[-62, -44, 0, 4, 3], [62, -44, 0, 4, 3], [-66, 46, 0, 3, 3], [66, 46, 0, 3, 3], [0, -58, 0, 5, 2]] as const) { const b = w.buildings.add({ x, z, yaw, nx, ny: 2, nz, cw: 6, cd: 6, ch: 4, style: STYLE.factory, wall: r.pick([0x9fb4bd, 0xc9a37a, 0xa9b89f]), trim: 0xf3ead6, hp: 55, name: 'Depot shed' }); footing(w, b); parapet(w, b, 0xf1f4f7, 0.6); }
  for (let i = -26; i <= 26; i++) { if (Math.abs(i) < 5) continue; const x = i * 3.25; for (const s of [-1, 1]) { const z = s * 72, y = w.terrain.height(x, z); P.add('wall', x, y, z, 0, 1, 0xb9b1a6); } } for (let i = -21; i <= 21; i++) { if (Math.abs(i) < 5) continue; for (const s of [-1, 1]) { const x = s * 88, z = i * 3.25; P.add('wall', x, w.terrain.height(x, z), z, Math.PI / 2, 1, 0xb9b1a6); } }
  for (let i = 0; i < 40; i++) { const x = r.range(-76, 76), z = r.range(-60, 60); if (Math.abs(x) < 20 || w.buildings.near(x, z, 3).length || Math.hypot(Math.abs(x) - 34, z) < 16) continue; P.add(r.chance(0.6) ? 'crate' : 'barrel', x, w.terrain.height(x, z), z, r.range(0, 3), 1, r.pick([0xc9543c, 0x3f78b0, 0x5a9a63])); }
  // hamlets
  const hamlet = (cx: number, cz: number, n: number, R: number) => { const p: [number, number][] = []; for (let t = 0; t < 400 && p.length < n; t++) { const a = r.range(0, TAU), d = R * Math.sqrt(r.next()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (rd(x, z) < 11 || p.some(([u, v]) => Math.hypot(u - x, v - z) < 21) || Math.max(Math.abs(x) - 82, Math.abs(z) - 66) < 26) continue; p.push([x, z]); house(w, r, x, z, r.range(0, 3), { wood: true, snow: true }); for (let i = -1; i <= 1; i++) P.add('fence', x + i * 3.1, w.terrain.height(x + i * 3.1, z + 9.5), z + 9.5, 0, 1, 0xb98352); } };
  hamlet(-330, 260, 13, 105); hamlet(40, 400, 9, 90); hamlet(-440, -90, 8, 80); hamlet(420, 0, 9, 90); hamlet(60, -400, 9, 95); hamlet(-200, -300, 5, 70);
  const treeOk = (x: number, z: number) => rd(x, z) > 8 && w.terrain.height(x, z) > 1.4 && Math.max(Math.abs(x) - 82, Math.abs(z) - 66) > 34 && w.buildings.near(x, z, 8).length === 0;
  scatter(w, r, 10, (x, z) => { const n = fbm2(x / 120 + 40, z / 120 + 8, 3, 31); return treeOk(x, z) && (n > 0.545 || r.chance(0.03)); }, (x, y, z) => P.add('firSnow', x, y - 0.1, z, r.range(0, 6), r.range(0.85, 1.6), r.pick([0x4f7d63, 0x5a8a6a, 0x456f5c, 0x688f6e])));
  scatter(w, r, 44, (x, z) => treeOk(x, z) && r.chance(0.35), (x, y, z) => P.add('rock', x, y, z, r.range(0, 6), r.range(0.7, 2), 0xb4b6be));
  scatter(w, r, 13, (x, z) => rd(x, z) > 1 && r.chance(0.35) && w.terrain.height(x, z) > 0.4, (x, y, z) => P.add('tuft', x, y - 0.1, z, r.range(0, 6), r.range(0.5, 1), r.pick([0xb7a578, 0xa3946e])));
  for (const p of roads) for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1], L = Math.hypot(bx - ax, bz - az); for (let t = 20; t < L; t += 40) { const x = ax + ((bx - ax) * t) / L + 7, z = az + ((bz - az) * t) / L + 7; if (Math.max(Math.abs(x) - 82, Math.abs(z) - 66) > 10) P.add('pole', x, w.terrain.height(x, z), z, Math.atan2(bx - ax, bz - az)); } }
  w.spots = { depot: [0, 0], gen1: [-34, 0], gen2: [34, 0], gen3: [0, 34], west: [-560, -60], east: [580, 0], north: [50, -580], south: [-20, 580], pond: pond as [number, number] }; w.finish(); return w;
}

/* ================================================================== DESERT */
function desert(snd: SoundSink, weather: Weather): World {
  const w = new World(snd), r = new Rng(31); w.map = 'desert';
  const roads: number[][][] = [[[40, 750], [20, 480], [-60, 280], [-10, 60], [0, -80]], [[0, -80], [-180, -160], [-420, -120], [-750, -160]], [[0, -80], [210, -190], [450, -160], [750, -220]]];
  const rd = (x: number, z: number) => { let d = 1e9; for (const p of roads) d = Math.min(d, polyDist(p, x, z) - 5); const m = Math.max(Math.abs(x) - 150, Math.abs(z + 170) - 78); return Math.min(d, m); };
  const H = (x: number, z: number) => {
    const dune = fbm2(x / 90, z / 90, 3, 3) * 9 + noise2(x / 26 + z / 60, z / 70, 4) * 1.6; const e = Math.max(Math.abs(x), Math.abs(z)); let m = fbm2(x / 190 + 7, z / 190 + 1, 3, 13) + smoothstep(560, 750, e) * 0.22;
    const open = Math.min(smoothstep(15, 70, rd(x, z)), smoothstep(170, 270, Math.hypot(x, (z + 170) * 1.3))); m -= (1 - open) * 0.6; const t = (a: number, hh: number) => smoothstep(a, a + 0.022, m) * hh;
    const mesa = t(0.575, 17) + t(0.63, 19) + t(0.69, 24); let h = dune + mesa + (mesa > 1 ? noise2(x / 18, z / 18, 5) * 2 : 0); h = lerp(4, h, clamp(open + 0.12, 0, 1)); return Math.hypot(x, z + 170) < 140 ? lerp(4, h, smoothstep(60, 140, Math.hypot(x, z + 170))) : h;
  };
  const s1 = hex(0xf0d199), s2 = hex(0xe8bd7c), s3 = hex(0xf6e0b4);
  const st: TerrainStyle = { base: 'sand', layer: 3, solid: 0.76, road: rgb(0xd9b88a), rock: rgb(0xdd8850), rockAt: 0.76, strata: 0.42, dash: 0.4 };
  w.terrain = new Terrain(st, H, (x, z, h, s, o) => { const n = fbm2(x / 70, z / 50, 3, 12); mix3(s1, n > 0.5 ? s2 : s3, clamp(Math.abs(n - 0.5) * 4, 0, 1), o); if (h > 17) mix3(o, hex(0xe39a5c), 0.4, o); }, rd);
  w.surfaceAt = () => 'sand'; w.initBuildings(); w.env = ENVS[weather]; const P = w.props;
  // paper mill: three halls
  const halls: [number, number, number, number, number][] = [[-88, -196, 6, 4, 3], [0, -214, 7, 4, 3], [90, -192, 6, 4, 3]], cols = [0xd9b98a, 0xc9d3c0, 0xc58a6a];
  halls.forEach(([x, z, nx, nz, ny], i) => {
    const b = w.buildings.add({ x, z, nx, ny, nz, cw: 6.5, cd: 7, ch: 5, style: STYLE.factory, wall: cols[i], trim: 0x8c4a3a, hp: 70, tag: 'hall' + (i + 1), name: 'Factory hall ' + (i + 1), lit: 0.7 }); footing(w, b); parapet(w, b, 0x8c4a3a, 0.8);
    for (let k = 0; k < nx; k++) for (let j = 0; j < nz; j += 2) w.buildings.attach(b, P.set('gable'), [b.idx(k, ny - 1, j)], (k + 0.5) * 6.5 - b.hx, b.H, (j + 1) * 7 - b.hz, 0, 6.2, 2.4, 13.6, j % 4 ? 0x9a5a48 : 0xa9624e);
    w.buildings.attach(b, P.set('stack'), [b.idx(1, ny - 1, 0), b.idx(1, 0, 0)], -b.hx + 9, b.H - 0.5, -b.hz + 4, 0, 1, i === 1 ? 1.15 : 0.9, 1, 0xffffff); if (i !== 1) w.buildings.attach(b, P.set('stack'), [b.idx(nx - 2, ny - 1, 0), b.idx(nx - 2, 0, 0)], b.hx - 9, b.H - 0.5, -b.hz + 4, 0, 0.85, 0.75, 0.85, 0xffffff);
    if (i === 1) w.buildings.attach(b, P.set('signMILL'), [b.idx(3, 1, 3)], 0, 11, b.hz + 0.25, 0, 1.4, 1.4, 1, 0xffffff);
  });
  for (let i = 0; i < 34; i++) { const x = r.range(-135, 135), z = r.range(-162, -108); if (Math.abs(x) < 16 || w.buildings.near(x, z, 4).length) continue; const y = w.terrain.height(x, z), a = r.range(0, 3); P.add('roll', x, y, z, a); if (r.chance(0.3)) P.add('roll', x, y + 2.5, z, a); }
  for (let i = 0; i < 26; i++) { const x = r.range(-140, 140), z = r.range(-160, -100); if (w.buildings.near(x, z, 4).length) continue; P.add(r.chance(0.6) ? 'crate' : 'barrel', x, w.terrain.height(x, z), z, r.range(0, 3), 1, r.pick([0xc9543c, 0x3f78b0, 0x5a9a63])); }
  for (const [x, z] of [[-130, -120], [128, -118], [-60, 230], [60, 380], [-300, -110], [330, -140], [-20, 120]]) { const h = w.buildings.add({ x, z: z as number, yaw: r.pick([0, Math.PI / 2]), nx: 2, ny: 1, nz: 3, cw: 4.6, cd: 4.6, ch: 3.4, style: STYLE.village, wall: r.pick([0xf0d2a6, 0xe8c39a, 0xf3e4c8]), trim: 0x3f73a0, hp: 26 }); footing(w, h, 0xc9a97a); parapet(w, h, 0xd9b98a, 0.6); }
  scatter(w, r, 21, (x, z) => rd(x, z) > 6 && w.terrain.normal(x, z).y > 0.9 && r.chance(0.35), (x, y, z) => { const k = r.next(); if (k < 0.42) P.add('cactus', x, y - 0.1, z, r.range(0, 6), r.range(0.7, 1.4), r.pick([0x7fa06a, 0x8dab70, 0x6f9468])); else if (k < 0.75) P.add('rock', x, y, z, r.range(0, 6), r.range(0.6, 2.6), r.pick([0xd58d5a, 0xe0a06a, 0xc47c4c])); else P.add('bush', x, y, z, 0, r.range(0.5, 1), 0xb3b070); });
  scatter(w, r, 12, (x, z) => rd(x, z) > 1 && r.chance(0.3) && w.terrain.normal(x, z).y > 0.85, (x, y, z) => P.add('tuft', x, y, z, r.range(0, 6), r.range(0.5, 1), r.pick([0xc0a860, 0xb09a58])));
  for (let i = 0; i < roads[0].length - 1; i++) { const [ax, az] = roads[0][i], [bx, bz] = roads[0][i + 1], L = Math.hypot(bx - ax, bz - az); for (let t = 20; t < L; t += 40) { const x = ax + ((bx - ax) * t) / L + 8, z = az + ((bz - az) * t) / L; if (z > -70) P.add('pole', x, w.terrain.height(x, z), z, Math.atan2(bx - ax, bz - az)); } }
  w.spots = { mill: [0, -170], south: [30, 600], hall1: [-88, -196], hall2: [0, -214], hall3: [90, -192], west: [-480, -130], east: [500, -165], gate: [-10, 40] }; w.finish(); return w;
}

export function createWorld(map: MapName, weather: Weather, sound: SoundSink): World { return { city, summer, winter, desert }[map](sound, weather); }
