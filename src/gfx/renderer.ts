import {
  BufferAttribute, BufferGeometry, ColorManagement, DepthTexture, DoubleSide, FloatType, FrontSide, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix3, Matrix4,
  Mesh, NearestFilter, OrthographicCamera, PerspectiveCamera, RawShaderMaterial, GLSL3, RGBAFormat, Scene, Texture, UnsignedByteType, UnsignedIntType,
  Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer, Object3D, type Material,
} from 'three';
import * as S from './shaders';
import { makeHatchTexture, makePaperTexture } from './textures';
import { clamp } from '../core/math';

ColorManagement.enabled = false;

export interface Env {
  sunDir: Vector3; sun: number; amb: number; ambSky: number;
  tint: Vector3; shade: Vector3; fogCol: Vector3; fog: number; fogMax: number;
  skyTop: Vector3; skyLow: Vector3; cloud: Vector3; cloudAmt: number;
  night: number; snowfall: number; sunDisc: number; snow: number;
}

export interface Light { pos: Vector3; radius: number; color: Vector3; power: number; dir?: Vector3; cos?: number; }

const u = <T>(value: T) => ({ value });

/** Uniforms shared by every material. */
export const U = {
  uHatch: u<Texture | null>(null), uPaper: u<Texture | null>(null), uAtlas: u<Texture | null>(null),
  uPx: u(0.001), uTime: u(0), uSunDir: u(new Vector3(0.4, 0.7, 0.3).normalize()), uSun: u(0.7), uAmb: u(0.3), uAmbSky: u(0.15),
  uSh0: u<Texture | null>(null), uSh1: u<Texture | null>(null), uShM0: u(new Matrix4()), uShM1: u(new Matrix4()), uShTexel: u(new Vector2()), uShOn: u(1),
  uNight: u(0), uSnow: u(0), uPeek: u(new Vector4()), uPeekR: u(0),
};

interface StdOpts { inst?: boolean; sway?: boolean; layer?: number; solid?: number; line?: number; nightGlow?: boolean; bias?: boolean; front?: boolean; }

export function stdMaterial(o: StdOpts = {}): RawShaderMaterial {
  const defines: Record<string, number> = {};
  if (o.inst) defines.INST = 1;
  if (o.sway) defines.SWAY = 1;
  if (o.nightGlow) defines.NIGHTGLOW = 1;
  if (o.bias) defines.DECALBIAS = 1;
  return new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: S.stdVert, fragmentShader: S.stdFrag, defines, side: o.front ? FrontSide : DoubleSide,
    uniforms: { ...U, uDamage: u(0), uFlash: u(0), uSolid: u(o.solid ?? 1), uLayer: u(o.layer ?? 0), uLine: u(o.line ?? 1) },
  });
}
const depthMat = (defines: Record<string, number>, vert: string) =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vert, fragmentShader: S.depthFrag, defines, side: DoubleSide });
export const stdDepth = depthMat({}, S.stdDepthVert);
export const stdInstDepth = depthMat({ INST: 1 }, S.stdDepthVert);
export const cellDepth = depthMat({}, S.cellDepthVert);

export function rawMaterial(vert: string, frag: string, uniforms: Record<string, { value: unknown }> = {}, double = false) {
  return new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vert, fragmentShader: frag, side: double ? DoubleSide : FrontSide, uniforms: { ...U, ...uniforms } });
}

/** Marks a mesh as a shadow caster with the given depth material. */
export function castShadow<T extends Mesh>(m: T, depth: Material = stdDepth): T { m.userData.depth = depth; return m; }

const SH = 2048;

export class PencilRenderer {
  gl: WebGLRenderer;
  scene = new Scene();
  camera = new PerspectiveCamera(60, 1, 0.4, 2800);
  env!: Env;
  lights: Light[] = [];
  /** 0 = clear drawing, 1 = faded back to blank paper (menus, pause). */
  dim = 0; hurt = 0; edge = 1; grid = 1;
  /** Share of full resolution used for the scene; adapts to keep 60 fps. */
  scale = 1;
  aoOn = true; shadowsOn = true;
  time = 0; frame = 0;
  shadowCenter = new Vector3();
  width = 1; height = 1;
  private gb!: WebGLRenderTarget; private ao!: WebGLRenderTarget;
  private sh: WebGLRenderTarget[] = []; private shCam: OrthographicCamera[] = [];
  private fsScene = new Scene(); private fsCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1); private fsMesh: Mesh;
  private comp: RawShaderMaterial; private aoMat: RawShaderMaterial;
  private farDirty = 0;
  private avg = 16; private slowT = 0; private fastT = 0; private raiseWait = 2.5;
  quality: 0 | 1 | 2 = 1;

  constructor(public canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = LinearSRGBColorSpace;
    this.gl.autoClear = false;
    this.gl.info.autoReset = false;
    U.uHatch.value = makeHatchTexture(); U.uPaper.value = makePaperTexture();
    for (let i = 0; i < 2; i++) {
      const dt = new DepthTexture(SH, SH, UnsignedIntType);
      dt.minFilter = dt.magFilter = NearestFilter;
      this.sh.push(new WebGLRenderTarget(SH, SH, { depthTexture: dt, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false }));
      this.shCam.push(new OrthographicCamera(-1, 1, 1, -1, 1, 1600));
    }
    U.uSh0.value = this.sh[0].depthTexture; U.uSh1.value = this.sh[1].depthTexture;
    const lp: Vector4[] = [], lc: Vector4[] = [], ld: Vector4[] = [];
    for (let i = 0; i < S.MAX_LIGHTS; i++) { lp.push(new Vector4()); lc.push(new Vector4()); ld.push(new Vector4(0, 0, 0, -2)); }
    this.comp = new RawShaderMaterial({
      glslVersion: GLSL3, vertexShader: S.fsVert, fragmentShader: S.compositeFrag, depthTest: false, depthWrite: false,
      uniforms: {
        tC: u(null), tN: u(null), tH: u(null), tAO: u(null), uPaper: U.uPaper, uHatch: U.uHatch, uRes: u(new Vector2()), uS: u(new Vector2(1, 1)), uK: u(1), uTime: U.uTime,
        uBoil: u(0), uNight: U.uNight, uFog: u(500), uFogMax: u(0.9), uPx: U.uPx, uAO: u(1), uEdge: u(1), uWarm: u(0), uZoomed: u(0), uFogCol: u(new Vector3()), uShade: u(new Vector3()), uTint: u(new Vector3(1, 1, 1)),
        uSkyTop: u(new Vector3()), uSkyLow: u(new Vector3()), uCloud: u(new Vector3()), uCloudAmt: u(0.4), uSunDir: U.uSunDir, uSunDisc: u(1), uCamRot: u(new Matrix3()), uTanF: u(new Vector2()), uOff: u(new Vector2()), uCam: u(new Vector3()),
        uSnowfall: u(0), uDim: u(0), uHurt: u(0), uGrid: u(1), uLN: u(0), uLP: u(lp), uLC: u(lc), uLD: u(ld),
      },
    });
    this.aoMat = new RawShaderMaterial({
      glslVersion: GLSL3, vertexShader: S.fsVert, fragmentShader: S.aoFrag, depthTest: false, depthWrite: false,
      uniforms: { tN: u(null), uS: u(new Vector2(1, 1)), uTanF: u(new Vector2()), uOff: u(new Vector2()), uViewRot: u(new Matrix3()), uFrame: u(0) },
    });
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.fsMesh = new Mesh(g, this.comp); this.fsMesh.frustumCulled = false; this.fsScene.add(this.fsMesh);
  }

  setEnv(e: Env) {
    this.env = e; const c = this.comp.uniforms;
    U.uSunDir.value.copy(e.sunDir).normalize(); U.uSun.value = e.sun; U.uAmb.value = e.amb; U.uAmbSky.value = e.ambSky; U.uNight.value = e.night; U.uSnow.value = e.snow;
    c.uFog.value = e.fog; c.uFogMax.value = e.fogMax; c.uFogCol.value.copy(e.fogCol); c.uShade.value.copy(e.shade); c.uTint.value.copy(e.tint);
    c.uSkyTop.value.copy(e.skyTop); c.uSkyLow.value.copy(e.skyLow); c.uCloud.value.copy(e.cloud); c.uCloudAmt.value = e.cloudAmt; c.uSnowfall.value = e.snowfall; c.uSunDisc.value = e.sunDisc;
    this.farDirty = 0;
  }

  resize(w: number, h: number, dpr: number) {
    const cap = [1.35e6, 3.2e6, 5.2e6][this.quality];
    let r = Math.min(dpr, 2);
    r = Math.min(r, Math.sqrt(cap / (w * h)));
    const pw = Math.max(320, Math.round(w * r)), ph = Math.max(200, Math.round(h * r));
    this.gl.setPixelRatio(1); this.gl.setSize(pw, ph, false);
    this.canvas.style.width = '100%'; this.canvas.style.height = '100%';
    this.width = pw; this.height = ph;
    this.gb?.dispose(); this.ao?.dispose();
    this.gb = new WebGLRenderTarget(pw, ph, { count: 3, format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: true });
    this.gb.textures[1].type = HalfFloatType; this.gb.textures[1].minFilter = this.gb.textures[1].magFilter = NearestFilter;
    this.ao = new WebGLRenderTarget(Math.ceil(pw / 2), Math.ceil(ph / 2), { format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
    const c = this.comp.uniforms;
    c.tC.value = this.gb.textures[0]; c.tN.value = this.gb.textures[1]; c.tH.value = this.gb.textures[2]; c.tAO.value = this.ao.texture;
    c.uRes.value.set(pw, ph); c.uK.value = Math.max(0.72, ph / 1000);
    this.aoMat.uniforms.tN.value = this.gb.textures[1];
    this.camera.aspect = pw / ph;
  }

  /** Lowers or raises the scene resolution to hold the frame rate. */
  adapt(dtMs: number) {
    if (this.quality === 2) { this.scale = 1; return; }
    const max = this.quality === 0 ? 0.8 : 1;
    if (dtMs > 250) return;
    this.avg += (dtMs - this.avg) * 0.06;
    const dt = dtMs / 1000;
    if (this.avg > 18.6) { this.slowT += dt; this.fastT = 0; } else { this.slowT = Math.max(0, this.slowT - dt); this.fastT += dt; }
    if (this.slowT > 0.7 && this.scale > 0.5) {
      this.scale = Math.max(0.5, this.scale - (this.avg > 28 ? 0.14 : 0.07)); this.slowT = 0; this.avg = 16.7; this.raiseWait = Math.min(30, this.raiseWait * 1.7);
    } else if (this.fastT > this.raiseWait && this.scale < max) { this.scale = Math.min(max, this.scale + 0.05); this.fastT = 0; }
    this.scale = Math.min(this.scale, max);
  }

  private swap(depth: boolean) {
    this.scene.traverse((o: Object3D) => {
      const m = o as Mesh; if (!m.isMesh) return;
      if (depth) { m.userData.main = m.material; m.userData.vis = m.visible; if (m.userData.depth) m.material = m.userData.depth; else m.visible = false; }
      else { m.material = m.userData.main; m.visible = m.userData.vis; }
    });
  }

  private shadowPass(i: number, half: number, center: Vector3) {
    const cam = this.shCam[i], d = U.uSunDir.value, dist = 700;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half; cam.near = 1; cam.far = 1500; cam.updateProjectionMatrix();
    cam.up.set(0, 1, 0); if (Math.abs(d.y) > 0.98) cam.up.set(0, 0, 1);
    cam.position.copy(d).multiplyScalar(dist); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    // Snap to texels so that the shadow edge does not crawl.
    const inv = new Matrix4().copy(cam.matrixWorld).invert(), p = center.clone().applyMatrix4(inv), tx = (half * 2) / SH;
    p.x = Math.round(p.x / tx) * tx; p.y = Math.round(p.y / tx) * tx; p.z = 0; p.applyMatrix4(cam.matrixWorld);
    const c0 = new Vector3(0, 0, 0).applyMatrix4(inv); c0.z = 0; c0.applyMatrix4(cam.matrixWorld);
    cam.position.copy(d).multiplyScalar(dist).add(p.sub(c0)); 
    cam.position.addScaledVector(d, center.dot(d));
    cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.gl.setRenderTarget(this.sh[i]); this.gl.clear(true, true, false); this.gl.render(this.scene, cam);
    (i === 0 ? U.uShM0 : U.uShM1).value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (i === 0) U.uShTexel.value.x = 1.1 / SH; else U.uShTexel.value.y = 0.8 / SH;
  }

  render(dt: number) {
    this.time += dt; this.frame++;
    const cam = this.camera, gl = this.gl, c = this.comp.uniforms, e = this.env;
    gl.info.reset();
    U.uTime.value = this.time;
    const refH = this.height / c.uK.value;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    U.uPx.value = (2 * tan) / refH;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    const mwAuto = this.scene.matrixWorldAutoUpdate; this.scene.matrixWorldAutoUpdate = false;

    U.uShOn.value = this.shadowsOn && e.sun > 0.02 ? 1 : 0;
    if (U.uShOn.value) {
      this.swap(true);
      const f = new Vector3(); cam.getWorldDirection(f); f.y = 0; f.normalize();
      this.shadowPass(0, 85, new Vector3().copy(this.shadowCenter).addScaledVector(f, 48));
      if (this.farDirty-- <= 0) { this.shadowPass(1, 430, new Vector3().copy(this.shadowCenter).addScaledVector(f, 260)); this.farDirty = 5; }
      this.swap(false);
    }
    const s = clamp(this.scale, 0.35, 1), w = Math.floor(this.width * s), h = Math.floor(this.height * s);
    this.gb.viewport.set(0, 0, w, h); this.gb.scissor.set(0, 0, w, h); this.gb.scissorTest = true;
    gl.setRenderTarget(this.gb); gl.setClearColor(0x000000, 0); gl.clear(true, true, false);
    gl.render(this.scene, cam);
    this.scene.matrixWorldAutoUpdate = mwAuto;

    const pm = cam.projectionMatrix.elements;
    const tanX = 1 / pm[0], tanY = 1 / pm[5], ox = pm[8], oy = pm[9];
    if (this.aoOn) {
      const a = this.aoMat.uniforms; a.uS.value.set(w / this.width, h / this.height); a.uTanF.value.set(tanX, tanY); a.uOff.value.set(ox, oy); a.uViewRot.value.setFromMatrix4(cam.matrixWorldInverse);
      this.ao.viewport.set(0, 0, this.ao.width, this.ao.height);
      this.fsMesh.material = this.aoMat; gl.setRenderTarget(this.ao); gl.render(this.fsScene, this.fsCam);
    }
    c.uAO.value = this.aoOn ? 1 : 0; c.uS.value.set(w / this.width, h / this.height); c.uTanF.value.set(tanX, tanY); c.uOff.value.set(ox, oy); c.uCamRot.value.setFromMatrix4(cam.matrixWorld); c.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    c.uBoil.value = Math.floor(this.time * 5) % 7; c.uDim.value = this.dim; c.uHurt.value = this.hurt; c.uEdge.value = this.edge; c.uGrid.value = this.grid;
    const n = Math.min(this.lights.length, S.MAX_LIGHTS); c.uLN.value = n;
    for (let i = 0; i < n; i++) {
      const l = this.lights[i]; c.uLP.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.radius); c.uLC.value[i].set(l.color.x, l.color.y, l.color.z, l.power);
      if (l.dir) c.uLD.value[i].set(l.dir.x, l.dir.y, l.dir.z, l.cos ?? 0.95); else c.uLD.value[i].set(0, 0, 0, -2);
    }
    this.fsMesh.material = this.comp; gl.setRenderTarget(null); gl.setViewport(0, 0, this.width, this.height); gl.render(this.fsScene, this.fsCam);
  }
}
