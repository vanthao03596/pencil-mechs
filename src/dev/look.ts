import { Vector3 } from 'three';
import { buildAtlas } from '../gfx/atlas';
import { PencilRenderer } from '../gfx/renderer';
import { createWorld, type MapName } from '../world/maps';
import type { World } from '../world/world';
import { Battle } from '../game/battle';
import { Mech } from '../mech/mech';
import { simulate } from './sim';

/** Test bench: shows any map and any machine. */
export function look() {
  const canvas = document.getElementById('gl') as HTMLCanvasElement, R = new PencilRenderer(canvas); buildAtlas(); R.quality = 2;
  const w = window as unknown as Record<string, unknown>; let W: World, B: Battle; const mechs: Mech[] = [];
  R.resize(innerWidth, innerHeight, 1);
  const cam = (p: number[], t: number[], fov = 60) => { R.camera.fov = fov; const g = W.terrain.height(p[0], p[2]), h = W.terrain.height(t[0], t[2]); R.camera.position.set(p[0], p[1] + g, p[2]); R.camera.lookAt(new Vector3(t[0], t[1] + h, t[2])); R.camera.updateProjectionMatrix(); R.camera.updateMatrixWorld(); R.shadowCenter.set(t[0], t[1], t[2]); };
  const draw = (alpha = 1, dt = 1 / 60) => { R.lights.length = 0; W.buildings.sync(); B.render(alpha, dt, R.lights); W.fx.draw(R.lights); W.props.cull(R.camera.position.x, R.camera.position.z, 1); R.render(dt); };
  const show = (map: MapName, weather: string, p: number[], t: number[], fov = 60) => { if (W) R.scene.remove(W.group, B.root); mechs.length = 0; W = createWorld(map, weather as never, { play() {} }); B = new Battle(W); w.W = W; w.B = B; w.mechs = mechs; R.scene.add(W.group, B.root); R.setEnv(W.env); cam(p, t, fov); draw(); };
  const spawn = (id: string, x: number, z: number, yaw: number, team = 1, lookAs = id) => { const m = B.add(new Mech(B, id, x, z, yaw, team as 0 | 1, lookAs)); mechs.push(m); m.ctl.aimYaw = yaw; return mechs.length - 1; };
  const step = (n: number) => { for (let i = 0; i < n; i++) B.update(1 / 60); };
  Object.assign(w, { show, cam, draw, spawn, step, R, V3: Vector3, simulate });
}
