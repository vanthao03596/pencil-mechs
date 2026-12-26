import { Group, Mesh } from 'three';
import { decal } from '../gfx/atlas';
import { GeoBuilder } from '../gfx/geo';
import { stdMaterial } from '../gfx/renderer';

const DY = -0.443, DZ = 1.137; // middle of the dial panel
const FRAME = 0x6c7078, DARK = 0x4a4850, WOOD = 0xc99a62, BRASS = 0xd9ab3c;
/** The pilot's desk: window frame, levers, dials and the cup of pencils. Eye at the origin, looking along +Z, left = +X. */
export class Cockpit {
  root = new Group(); private left: Mesh; private right: Mesh; private needleA: Mesh; private needleB: Mesh; private needleC: Mesh; private cup: Mesh; private wob = 0; private wv = 0;
  constructor(color: number) {
    const add = (g: GeoBuilder) => { const m = new Mesh(g.build(), stdMaterial()); m.frustumCulled = false; this.root.add(m); return m; };
    const f = new GeoBuilder(); f.color(color); // window frame
    for (const s of [-1, 1]) { f.cbox(0.13, 1.72, 0.16, s * 1.24, 0.12, 1.12, 0.025, 0, 0, s * -0.13).cbox(0.12, 0.12, 1.5, s * 1.3, 0.83, 0.5, 0.02).cbox(0.16, 0.8, 1.6, s * 1.42, -0.62, 0.4, 0.03).cbox(0.12, 1.5, 0.14, s * 1.42, 0.15, -0.3, 0.02).color(DARK); for (const y of [-0.42, 0.05, 0.5]) f.bolt(s * (1.24 - y * 0.13), y, 1.03, 0.022, -Math.PI / 2); f.color(color); }
    f.cbox(2.7, 0.15, 0.17, 0, 0.88, 1.08, 0.025).cbox(2.7, 0.08, 1.4, 0, 0.98, 0.4, 0.02).color(DARK).cbox(0.5, 0.09, 0.1, 0, 0.79, 1.04, 0.015).color(0xc9402f, 0.7).cylZ(0.016, 0.016, 0.02, 8, -0.16, 0.79, 0.98).color(0xe9b63f, 0.7).cylZ(0.016, 0.016, 0.02, 8, -0.08, 0.79, 0.98).color(0x6fc05a, 0.7).cylZ(0.016, 0.016, 0.02, 8, 0, 0.79, 0.98); add(f);
    const d = new GeoBuilder(); d.color(WOOD).cbox(2.75, 0.07, 0.62, 0, -0.6, 1.16, 0.02).color(0xb58550).cbox(2.75, 0.42, 0.06, 0, -0.8, 0.86, 0.02); // desk
    const T = 0.73; d.color(FRAME).side([[1.42, -0.57], [1.42, -0.35], [1.27, -0.33], [1.0, -0.57]], 0.82, 0, 0, 0, 0.02); for (const x of [0.285, 0.1, -0.285]) d.color(BRASS).torus(0.08, 0.011, x, DY, DZ, Math.PI / 2 - T, 0, 0, 24, 6).color(0xf6eddb).cyl(0.08, 0.08, 0.012, 22, x, DY, DZ, -T).color(DARK).cyl(0.012, 0.012, 0.02, 8, x, DY + 0.004, DZ - 0.004, -T); for (const x of [0.285, 0.1, -0.285]) for (let i = 0; i < 9; i++) { const a = -2.1 + (4.2 * i) / 8, r = 0.064; d.color(i > 6 ? 0xc9402f : DARK).box(0.008, 0.008, 0.016, x - Math.sin(a) * r, DY + 0.006 + Math.cos(a) * r * Math.sin(T), DZ - 0.005 + Math.cos(a) * r * Math.cos(T), -T); }
    d.color(0xf6eddb).box(0.15, 0.008, 0.15, -0.095, DY + 0.004, DZ, -T).color(DARK); for (let i = 0; i < 5; i++) d.box(0.12 - (i % 3) * 0.025, 0.006, 0.008, -0.095, DY + 0.045 - i * 0.019, DZ + 0.044 - i * 0.022, -T);
    d.color(0xf6eddb).box(0.24, 0.006, 0.3, -0.56, -0.562, 1.2, 0, 0.3).box(0.22, 0.006, 0.28, -0.6, -0.556, 1.22, 0, 0.12).color(0x2f6fb5).cyl(0.011, 0.011, 0.24, 6, -0.57, -0.545, 1.18, Math.PI / 2, 0.9, 0); add(d);
    const c = new GeoBuilder(); c.color(0xc9402f).lathe([[0, 0], [0.085, 0], [0.1, 0.02], [0.105, 0.21], [0.095, 0.21], [0.09, 0.05], [0, 0.05]], 18).color(0xf6eddb).lathe([[0.1035, 0.07], [0.1062, 0.07], [0.1072, 0.14], [0.104, 0.14]], 18); // cup of pencils
    const pens: [number, number, number, number, number][] = [[0.04, 0.02, 0.16, -0.1, 0xf2c230], [-0.045, 0.01, -0.2, 0.05, 0x2f6fb5], [0.0, -0.045, 0.03, 0.2, 0x4f9a4a], [0.02, 0.05, -0.08, -0.2, 0xe58a2c], [-0.02, -0.01, 0.24, 0.12, 0xc9402f], [0.05, -0.03, 0.1, 0.16, 0x7b57a8]];
    for (const [x, z, rz, rx, col] of pens) { const L = 0.33 + ((Math.abs(x) * 1000) % 30) * 0.0022; c.push(x, 0.01, z, rx, 0, rz).color(col).cyl(0.0145, 0.0145, L, 6, 0, L / 2 + 0.04, 0).color(0xf1d9b0).cyl(0.0145, 0.005, 0.04, 6, 0, L + 0.06, 0).color(col).cyl(0.0052, 0.0006, 0.016, 6, 0, L + 0.086, 0); c.pop(); }
    this.cup = add(c); this.cup.position.set(0.5, -0.565, 1.17);
    const lever = (col: number) => { const g = new GeoBuilder(); g.color(DARK).cbox(0.16, 0.05, 0.22, 0, -0.02, 0, 0.012).color(0x9a9ea6).cyl(0.016, 0.014, 0.26, 9, 0, 0.13, 0).color(DARK); for (let i = 0; i < 4; i++) g.torus(0.03 - i * 0.002, 0.009, 0, 0.015 + i * 0.016, 0, Math.PI / 2, 0, 0, 12, 5); g.color(col).sphere(0.043, 0, 0.29, 0, 14, 10); const m = add(g); return m; };
    this.left = lever(0xc9402f); this.left.position.set(0.53, -0.56, 0.9); this.right = lever(0x2f6fb5); this.right.position.set(-0.53, -0.56, 0.9);
    const needle = () => { const g = new GeoBuilder(); g.color(0xc9402f).box(0.007, 0.062, 0.006, 0, 0.026, 0); const m = add(g); m.rotation.order = 'XZY'; return m; }; this.needleA = needle(); this.needleA.position.set(0.285, DY + 0.01, DZ - 0.009); this.needleC = needle(); this.needleC.position.set(-0.285, DY + 0.01, DZ - 0.009); this.needleB = needle(); this.needleB.position.set(0.1, DY + 0.01, DZ - 0.009);
    const pic = new GeoBuilder(); pic.color(0xf6eddb).box(0.17, 0.2, 0.008, 1.03, 0.62, 1.05, -0.1, 0, 0.1).color(0xffffff).decal(decal('pencil'), 0.13, 0.13, 1.03, 0.62, 1.044, 0.1, Math.PI, 0.1); add(pic);
  }
  update(dt: number, walk: number, turn: number, heat: number, speed: number, fuel: number, shake: number) { this.left.rotation.x = 0.42 * walk; this.right.rotation.x = 0.1 + 0.2 * Math.abs(turn); this.right.rotation.z = -0.35 * turn; this.needleA.rotation.set(0.84, 0, -2.1 + 4.2 * heat); this.needleB.rotation.set(0.84, 0, -2.1 + 4.2 * speed); this.needleC.rotation.set(0.84, 0, -2.1 + 4.2 * fuel); this.wv += (-this.wob * 160 - this.wv * 9) * dt + shake * (Math.random() - 0.5) * 3; this.wob += this.wv * dt; this.cup.rotation.z = this.wob * 0.5; }
}
