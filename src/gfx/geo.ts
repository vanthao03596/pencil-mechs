import { BufferAttribute, BufferGeometry, Euler, Matrix3, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';
import { TAU } from '../core/math';

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();
const _n = new Matrix3(), _v = new Vector3(), _w = new Vector3();

export type P2 = [number, number];
let idCounter = 7;
/** Every primitive gets its own id so that the outline pass draws a pencil line around it. */
export const nextId = () => { idCounter = (idCounter + 73) % 239; return idCounter + 8; };

/**
 * Collects primitives into one buffer geometry.
 * Attributes: position, normal, color (rgb + glow), info (outline id, line weight), uv (decal atlas, -1 = none).
 */
export class GeoBuilder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; info: number[] = []; uv: number[] = [];
  private stack: Matrix4[] = [new Matrix4()];
  private r = 1; private g = 1; private b = 1; private glow = 0;
  private id = 0; private fixedId = -1; private line = 1;

  color(hex: number, glow = 0) { this.r = ((hex >> 16) & 255) / 255; this.g = ((hex >> 8) & 255) / 255; this.b = (hex & 255) / 255; this.glow = glow; return this; }
  /** Line weight 0 (no outline) .. 1 (full). */
  weight(w: number) { this.line = w; return this; }
  /** Keep one id for several primitives (no lines between them). Pass -1 to go back to automatic ids. */
  group(id = nextId()) { this.fixedId = id; return this; }
  ungroup() { this.fixedId = -1; return this; }
  push(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sy = s, sz = s) {
    const m = new Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(s, sy, sz));
    this.stack.push(new Matrix4().multiplyMatrices(this.stack[this.stack.length - 1], m));
    return this;
  }
  pop() { this.stack.pop(); return this; }
  private begin(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(1, 1, 1));
    _m.premultiply(this.stack[this.stack.length - 1]);
    _n.getNormalMatrix(_m);
    this.id = this.fixedId >= 0 ? this.fixedId : nextId();
  }
  private flip = false;
  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = -1, v = -1) {
    _v.set(x, y, z).applyMatrix4(_m); _w.set(nx, ny, nz).applyMatrix3(_n).normalize();
    this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_w.x, _w.y, _w.z);
    this.col.push(this.r, this.g, this.b, this.glow);
    this.info.push(this.id, this.line); this.uv.push(u, v);
  }
  private tri(a: Vector3, b: Vector3, c: Vector3) {
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
    this.vert(a.x, a.y, a.z, n.x, n.y, n.z); this.vert(b.x, b.y, b.z, n.x, n.y, n.z); this.vert(c.x, c.y, c.z, n.x, n.y, n.z);
  }
  private quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3) { this.tri(a, b, c); this.tri(a, c, d); }

  /** Box, optionally chamfered by c. Centered on (x,y,z). */
  box(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, c = 0) {
    this.begin(x, y, z, rx, ry, rz);
    const X = w / 2, Y = h / 2, Z = d / 2;
    c = Math.min(c, X * 0.9, Y * 0.9, Z * 0.9);
    const P = (a: number, b: number, e: number) => new Vector3(a, b, e);
    const x1 = X - c, y1 = Y - c, z1 = Z - c;
    this.quad(P(x1, y1, Z), P(-x1, y1, Z), P(-x1, -y1, Z), P(x1, -y1, Z));
    this.quad(P(-x1, y1, -Z), P(x1, y1, -Z), P(x1, -y1, -Z), P(-x1, -y1, -Z));
    this.quad(P(X, y1, -z1), P(X, y1, z1), P(X, -y1, z1), P(X, -y1, -z1));
    this.quad(P(-X, y1, z1), P(-X, y1, -z1), P(-X, -y1, -z1), P(-X, -y1, z1));
    this.quad(P(-x1, Y, z1), P(x1, Y, z1), P(x1, Y, -z1), P(-x1, Y, -z1));
    this.quad(P(-x1, -Y, -z1), P(x1, -Y, -z1), P(x1, -Y, z1), P(-x1, -Y, z1));
    if (c > 0) {
      for (const sx of [1, -1]) for (const sy of [1, -1]) {
        const q = [P(sx * X, sy * y1, z1), P(sx * X, sy * y1, -z1), P(sx * x1, sy * Y, -z1), P(sx * x1, sy * Y, z1)];
        if (sx * sy > 0) this.quad(q[0], q[1], q[2], q[3]); else this.quad(q[3], q[2], q[1], q[0]);
      }
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const q = [P(sx * X, y1, sz * z1), P(sx * x1, y1, sz * Z), P(sx * x1, -y1, sz * Z), P(sx * X, -y1, sz * z1)];
        if (sx * sz > 0) this.quad(q[0], q[1], q[2], q[3]); else this.quad(q[3], q[2], q[1], q[0]);
      }
      for (const sy of [1, -1]) for (const sz of [1, -1]) {
        const q = [P(x1, sy * y1, sz * Z), P(x1, sy * Y, sz * z1), P(-x1, sy * Y, sz * z1), P(-x1, sy * y1, sz * Z)];
        if (sy * sz > 0) this.quad(q[0], q[1], q[2], q[3]); else this.quad(q[3], q[2], q[1], q[0]);
      }
      for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
        const a = P(sx * X, sy * y1, sz * z1), b = P(sx * x1, sy * Y, sz * z1), e = P(sx * x1, sy * y1, sz * Z);
        if (sx * sy * sz > 0) this.tri(a, b, e); else this.tri(a, e, b);
      }
    }
    return this;
  }
  /** Chamfered box shorthand. */
  cbox(w: number, h: number, d: number, x = 0, y = 0, z = 0, c = 0.08, rx = 0, ry = 0, rz = 0) { return this.box(w, h, d, x, y, z, rx, ry, rz, c); }

  /** Tapered box: bottom w0 x d0, top w1 x d1 shifted by (ox, oz). Centered vertically. */
  frustum(w0: number, d0: number, w1: number, d1: number, h: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, ox = 0, oz = 0) {
    this.begin(x, y, z, rx, ry, rz);
    const H = h / 2;
    const b = [new Vector3(w0 / 2, -H, d0 / 2), new Vector3(-w0 / 2, -H, d0 / 2), new Vector3(-w0 / 2, -H, -d0 / 2), new Vector3(w0 / 2, -H, -d0 / 2)];
    const t = [new Vector3(w1 / 2 + ox, H, d1 / 2 + oz), new Vector3(-w1 / 2 + ox, H, d1 / 2 + oz), new Vector3(-w1 / 2 + ox, H, -d1 / 2 + oz), new Vector3(w1 / 2 + ox, H, -d1 / 2 + oz)];
    this.quad(t[0], t[1], b[1], b[0]); this.quad(t[1], t[2], b[2], b[1]);
    this.quad(t[2], t[3], b[3], b[2]); this.quad(t[3], t[0], b[0], b[3]);
    this.quad(t[1], t[0], t[3], t[2]); this.quad(b[0], b[1], b[2], b[3]);
    return this;
  }

  /** Cylinder / cone along local Y (rotate to taste). r0 bottom, r1 top. */
  cyl(r0: number, r1: number, h: number, seg = 14, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, capB = true, capT = true) {
    this.begin(x, y, z, rx, ry, rz);
    const H = h / 2, sl = (r0 - r1) / h, inv = 1 / Math.hypot(1, sl);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU;
      const ca = Math.sin(a), sa = Math.cos(a), cb = Math.sin(b), sb = Math.cos(b);
      const N = (c: number, s: number) => [c * inv, sl * inv, s * inv] as const;
      const na = N(ca, sa), nb = N(cb, sb);
      if (r1 > 1e-4) {
        this.vert(ca * r0, -H, sa * r0, ...na); this.vert(cb * r1, H, sb * r1, ...nb); this.vert(ca * r1, H, sa * r1, ...na);
      }
      if (r0 > 1e-4) {
        this.vert(ca * r0, -H, sa * r0, ...na); this.vert(cb * r0, -H, sb * r0, ...nb); this.vert(cb * r1, H, sb * r1, ...nb);
      }
      if (capT && r1 > 1e-4) { this.vert(0, H, 0, 0, 1, 0); this.vert(ca * r1, H, sa * r1, 0, 1, 0); this.vert(cb * r1, H, sb * r1, 0, 1, 0); }
      if (capB && r0 > 1e-4) { this.vert(0, -H, 0, 0, -1, 0); this.vert(cb * r0, -H, sb * r0, 0, -1, 0); this.vert(ca * r0, -H, sa * r0, 0, -1, 0); }
    }
    return this;
  }
  /** Cylinder along X. */
  cylX(r0: number, r1: number, h: number, seg = 14, x = 0, y = 0, z = 0) { return this.cyl(r0, r1, h, seg, x, y, z, 0, 0, -Math.PI / 2); }
  /** Cylinder along Z (r0 at the back, r1 at the front). */
  cylZ(r0: number, r1: number, h: number, seg = 14, x = 0, y = 0, z = 0) { return this.cyl(r0, r1, h, seg, x, y, z, Math.PI / 2, 0, 0); }

  /** Open tube with thickness, along Z, for gun barrels. */
  pipeZ(rOut: number, rIn: number, h: number, seg = 14, x = 0, y = 0, z = 0) {
    this.begin(x, y, z, Math.PI / 2, 0, 0);
    const H = h / 2;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU;
      const ca = Math.sin(a), sa = Math.cos(a), cb = Math.sin(b), sb = Math.cos(b);
      const ro = rOut, ri = rIn;
      this.vert(ca * ro, -H, sa * ro, ca, 0, sa); this.vert(cb * ro, H, sb * ro, cb, 0, sb); this.vert(ca * ro, H, sa * ro, ca, 0, sa);
      this.vert(ca * ro, -H, sa * ro, ca, 0, sa); this.vert(cb * ro, -H, sb * ro, cb, 0, sb); this.vert(cb * ro, H, sb * ro, cb, 0, sb);
      this.vert(ca * ri, H, sa * ri, 0, 1, 0); this.vert(ca * ro, H, sa * ro, 0, 1, 0); this.vert(cb * ro, H, sb * ro, 0, 1, 0);
      this.vert(ca * ri, H, sa * ri, 0, 1, 0); this.vert(cb * ro, H, sb * ro, 0, 1, 0); this.vert(cb * ri, H, sb * ri, 0, 1, 0);
      this.vert(ca * ri, H - h * 0.4, sa * ri, -ca, 0, -sa); this.vert(ca * ri, H, sa * ri, -ca, 0, -sa); this.vert(cb * ri, H, sb * ri, -cb, 0, -sb);
      this.vert(ca * ri, H - h * 0.4, sa * ri, -ca, 0, -sa); this.vert(cb * ri, H, sb * ri, -cb, 0, -sb); this.vert(cb * ri, H - h * 0.4, sb * ri, -cb, 0, -sb);
    }
    const [r, g, bl] = [this.r, this.g, this.b];
    this.r = 0.08; this.g = 0.08; this.b = 0.1;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU, y = H - h * 0.38;
      this.vert(0, y, 0, 0, 1, 0); this.vert(Math.sin(a) * rIn, y, Math.cos(a) * rIn, 0, 1, 0); this.vert(Math.sin(b) * rIn, y, Math.cos(b) * rIn, 0, 1, 0);
    }
    this.r = r; this.g = g; this.b = bl;
    return this;
  }

  /** Surface of revolution around local Y. Profile points are [radius, y], bottom to top. */
  lathe(profile: P2[], seg = 20, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.begin(x, y, z, rx, ry, rz);
    for (let j = 0; j < profile.length - 1; j++) {
      const [r0, y0] = profile[j], [r1, y1] = profile[j + 1];
      if (Math.abs(r0 - r1) < 1e-6 && Math.abs(y0 - y1) < 1e-6) continue;
      const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy);
      const nr = dy / l, ny = -dr / l;
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU;
        const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
        if (r1 > 1e-5) {
          this.vert(sa * r0, y0, ca * r0, sa * nr, ny, ca * nr); this.vert(sb * r1, y1, cb * r1, sb * nr, ny, cb * nr); this.vert(sa * r1, y1, ca * r1, sa * nr, ny, ca * nr);
        }
        if (r0 > 1e-5) {
          this.vert(sa * r0, y0, ca * r0, sa * nr, ny, ca * nr); this.vert(sb * r0, y0, cb * r0, sb * nr, ny, cb * nr); this.vert(sb * r1, y1, cb * r1, sb * nr, ny, cb * nr);
        }
      }
    }
    return this;
  }

  /** Polygon (counter-clockwise, XY plane) extruded along Z, centered, with chamfer. */
  prism(poly: P2[], depth: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, bevel = 0) {
    this.begin(x, y, z, rx, ry, rz);
    const pts = poly.map((p) => new Vector2(p[0], p[1]));
    if (ShapeUtils.area(pts) < 0) pts.reverse();
    const n = pts.length, D = depth / 2;
    const inset = pts.map((p, i) => {
      if (!bevel) return p.clone();
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      const e1 = new Vector2().subVectors(p, a).normalize(), e2 = new Vector2().subVectors(b, p).normalize();
      const n1 = new Vector2(-e1.y, e1.x), n2 = new Vector2(-e2.y, e2.x);
      const m = n1.clone().add(n2); const k = 1 + n1.dot(n2);
      m.multiplyScalar(bevel / Math.max(0.35, k));
      return p.clone().add(m);
    });
    const faces = ShapeUtils.triangulateShape(inset, []);
    for (const f of faces) {
      const [a, b, c] = f.map((i) => inset[i]);
      const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
      const T = ccw ? [a, b, c] : [a, c, b];
      for (const p of T) this.vert(p.x, p.y, D, 0, 0, 1);
      for (const p of [T[0], T[2], T[1]]) this.vert(p.x, p.y, -D, 0, 0, -1);
    }
    const Z = D - bevel;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = pts[i], b = pts[j], c = inset[i], d = inset[j];
      this.quad(new Vector3(a.x, a.y, Z), new Vector3(a.x, a.y, -Z), new Vector3(b.x, b.y, -Z), new Vector3(b.x, b.y, Z));
      if (bevel) {
        this.quad(new Vector3(c.x, c.y, D), new Vector3(a.x, a.y, Z), new Vector3(b.x, b.y, Z), new Vector3(d.x, d.y, D));
        this.quad(new Vector3(a.x, a.y, -Z), new Vector3(c.x, c.y, -D), new Vector3(d.x, d.y, -D), new Vector3(b.x, b.y, -Z));
      }
    }
    return this;
  }
  /** Same as prism, but the polygon is given as [z, y] and extruded along X (side silhouette). */
  side(poly: P2[], width: number, x = 0, y = 0, z = 0, bevel = 0, rx = 0, rz = 0) {
    // Rotating by -90 degrees about Y maps local +X to +Z.
    return this.push(x, y, z, rx, -Math.PI / 2, rz).prism(poly, width, 0, 0, 0, 0, 0, 0, bevel).pop();
  }

  sphere(r: number, x = 0, y = 0, z = 0, seg = 12, rings = 8, sy = 1, sz = 1) {
    this.begin(x, y, z, 0, 0, 0);
    const P = (i: number, j: number) => {
      const a = (i / seg) * TAU, b = (j / rings) * Math.PI;
      return [Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a)] as const;
    };
    const put = (p: readonly [number, number, number]) => this.vert(p[0] * r, p[1] * r * sy, p[2] * r * sz, p[0], p[1] / sy, p[2] / sz);
    for (let i = 0; i < seg; i++) for (let j = 0; j < rings; j++) {
      const a = P(i, j), b = P(i, j + 1), c = P(i + 1, j + 1), d = P(i + 1, j);
      if (j > 0) { put(a); put(c); put(d); }
      if (j < rings - 1) { put(a); put(b); put(c); }
    }
    return this;
  }

  /** Torus in the XY plane (axis along Z). */
  torus(R: number, r: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 24, tube = 8, arc = TAU, sy = 1) {
    this.begin(x, y, z, rx, ry, rz);
    const P = (i: number, j: number) => {
      const a = (i / seg) * arc, b = (j / tube) * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      return [(R + r * Math.cos(b)) * c, (R + r * Math.cos(b)) * s * sy, r * Math.sin(b), Math.cos(b) * c, Math.cos(b) * s, Math.sin(b)] as const;
    };
    const put = (p: ReturnType<typeof P>) => this.vert(...p);
    for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      put(a); put(b); put(c); put(a); put(c); put(d);
    }
    return this;
  }

  /** Round bar through points. */
  tube(points: [number, number, number][], r: number, seg = 7) {
    const id = this.fixedId; if (id < 0) this.group();
    for (let i = 0; i < points.length - 1; i++) {
      const a = new Vector3(...points[i]), b = new Vector3(...points[i + 1]);
      const d = new Vector3().subVectors(b, a), l = d.length();
      if (l < 1e-5) continue;
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
      const e = new Euler().setFromQuaternion(q), m = a.add(b).multiplyScalar(0.5);
      this.cyl(r, r, l * 1.04, seg, m.x, m.y, m.z, e.x, e.y, e.z);
    }
    if (id < 0) this.ungroup();
    return this;
  }

  /** Flat picture from the decal atlas, facing +Z. */
  decal(rect: readonly [number, number, number, number], w: number, h: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.begin(x, y, z, rx, ry, rz);
    const [u0, v0, u1, v1] = rect, X = w / 2, Y = h / 2;
    const q: [number, number, number, number][] = [[-X, -Y, u0, v0], [X, -Y, u1, v0], [X, Y, u1, v1], [-X, Y, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) this.vert(q[i][0], q[i][1], 0, 0, 0, 1, q[i][2], q[i][3]);
    return this;
  }

  /** Bolt head. */
  bolt(x: number, y: number, z: number, r = 0.06, rx = 0, ry = 0, rz = 0) { return this.cyl(r, r, r * 0.8, 6, x, y, z, rx, ry, rz); }

  /** Appends another builder's content. */
  append(o: GeoBuilder, m?: Matrix4) {
    const nm = m ? new Matrix3().getNormalMatrix(m) : null;
    for (let i = 0; i < o.pos.length; i += 3) {
      _v.set(o.pos[i], o.pos[i + 1], o.pos[i + 2]); _w.set(o.nor[i], o.nor[i + 1], o.nor[i + 2]);
      if (m && nm) { _v.applyMatrix4(m); _w.applyMatrix3(nm).normalize(); }
      this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_w.x, _w.y, _w.z);
    }
    for (const v of o.col) this.col.push(v); for (const v of o.info) this.info.push(v); for (const v of o.uv) this.uv.push(v);
    return this;
  }

  get empty() { return this.pos.length === 0; }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    const c = new Uint8Array(this.col.length);
    for (let i = 0; i < c.length; i++) c[i] = Math.round(Math.max(0, Math.min(1, this.col[i])) * 255);
    g.setAttribute('color', new BufferAttribute(c, 4, true));
    g.setAttribute('info', new BufferAttribute(new Float32Array(this.info), 2));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
