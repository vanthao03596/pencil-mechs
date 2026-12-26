import { Vector3 } from 'three';
import { audio } from '../audio/audio';
import { clamp, damp } from '../core/math';
import type { PencilRenderer } from '../gfx/renderer';
import { Mech } from '../mech/mech';
import { PLAYER_MECHS } from '../mech/defs';
import { createWorld } from '../world/maps';
import type { World } from '../world/world';
import { Battle } from './battle';

const AT: [number, number] = [0, 246], YAW = 0.42;
/** The chosen machine stands in a city street and looks around. */
export class MenuScene {
  world: World; battle: Battle; mech!: Mech; private acc = 0; private t = 0; private turn = 0; private look = { yaw: YAW, pitch: 0 }; private pop = 0; private fire = 0;
  constructor(public R: PencilRenderer) { this.world = createWorld('city', 'cityday', { play: (n, x, y, z, v, r) => { if (n === 'step' || n === 'motor' || n === 'land') audio.play(n, x, y, z, (v ?? 1) * 0.4, r); } }); this.battle = new Battle(this.world, 0); this.battle.peaceful = true; }
  enter() { this.R.scene.add(this.world.group, this.battle.root); this.R.setEnv(this.world.env); this.R.camera.near = 0.4; }
  leave() { this.R.scene.remove(this.world.group, this.battle.root); this.R.camera.clearViewOffset(); }
  dispose() { this.leave(); this.battle.dispose(); this.world.dispose(); }
  set(i: number) { if (this.mech) this.battle.remove(this.mech); this.mech = this.battle.add(new Mech(this.battle, PLAYER_MECHS[i], AT[0], AT[1], YAW, 0)); this.look = { yaw: YAW, pitch: 0 }; this.pop = 0.6; this.battle.fx.dust(new Vector3(AT[0], this.mech.pos.y, AT[1]), 12, 2.6); this.mech.walker.land(9); }
  /** mx,my: mouse position from -1 to 1. */
  frame(dt: number, mx: number, my: number, w: number, h: number, shift: number) {
    this.t += dt; this.pop = Math.max(0, this.pop - dt); const m = this.mech, c = m.ctl, idle = Math.sin(this.t * 0.37) * 0.5 + Math.sin(this.t * 0.83) * 0.18; this.look.yaw = damp(this.look.yaw, YAW + clamp(mx, -1, 1) * 0.75 + idle * 0.5, 1.6, dt); this.look.pitch = damp(this.look.pitch, -my * 0.22 + Math.sin(this.t * 0.6) * 0.06, 2, dt); c.aimYaw = this.look.yaw; c.aimPitch = this.look.pitch; c.aim.set(m.pos.x + Math.sin(this.look.yaw) * 100, 8, m.pos.z + Math.cos(this.look.yaw) * 100);
    const k = this.t % 11; this.turn = k > 6 && k < 7.4 ? 0.55 : k > 9 && k < 10.4 ? -0.55 : 0; c.tank = true; c.throttle = 0; c.turn = this.turn; this.fire = 0; void this.fire; this.acc = Math.min(this.acc + dt, 0.1); while (this.acc >= 1 / 60) { this.battle.update(1 / 60); this.acc -= 1 / 60; }
    const cam = this.R.camera, H = m.def.height, a = 0.16 + Math.sin(this.t * 0.16) * 0.14, D = H * 1.28 + 6.4, gy = this.world.terrain.height(AT[0], AT[1]); cam.position.set(AT[0] + Math.sin(a) * D, gy + H * 0.33, AT[1] + Math.cos(a) * D); cam.lookAt(AT[0], gy + H * 0.52, AT[1]); const s = this.battle.shakeAmt; cam.position.y += Math.sin(this.t * 50) * s * 0.02; cam.fov = 50; cam.setViewOffset(w, h, -shift, 0, w, h); cam.updateMatrixWorld(); this.R.shadowCenter.copy(m.pos); audio.ear = { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: a + Math.PI };
    const R = this.R; R.lights.length = 0; this.world.buildings.sync(); this.battle.render(this.acc * 60, dt, R.lights); this.world.fx.draw(R.lights); this.world.props.cull(cam.position.x, cam.position.z, 1); R.hurt = 0; R.edge = 1; R.render(dt); audio.loop('wind', 0.07); audio.loop('birds', 0.06); audio.loop('hum', 0); audio.loop('jet', 0); audio.loop('storm', 0);
  }
}
