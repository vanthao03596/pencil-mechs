import { Group, Vector3 } from 'three';
import type { Battle } from './battle';

export interface HitInfo { part: number; dir: Vector3; point: Vector3; from: Unit | null; kind: string; }

/** Anything that can be shot at. */
export abstract class Unit {
  static nextId = 1;
  id = Unit.nextId++;
  kind = 'unit'; name = ''; team: 0 | 1 = 1;
  pos = new Vector3(); prev = new Vector3(); vel = new Vector3();
  height = 2; radius = 2; alive = true; gone = false; value = 50;
  /** Shown on the map and lockable. */ targetable = true;
  /** Static structures do not count as moving threats. */ fixed = false;
  /** Mechs bump into it. */ solid = 0;
  /** Goes flat under a foot. */ crushable = false; air = false;
  tag = ''; spotted = false; lastSeen = -99;
  root = new Group();
  constructor(public battle: Battle) {}
  abstract update(dt: number): void;
  abstract render(alpha: number, dt: number): void;
  /** Ray test; returns distance or -1 and stores the part in hitPart. */
  hitPart = 0;
  abstract ray(o: Vector3, d: Vector3, maxT: number, fat: number): number;
  abstract damage(amount: number, hit: HitInfo): void;
  aimPoint(out: Vector3) { return out.set(this.pos.x, this.pos.y + this.height * 0.55, this.pos.z); }
  /** Part closest to an explosion. */
  nearestPart(_p: Vector3) { return 0; }
  isMech() { return false; }
  get health() { return 1; }
  /** Stepped on by a mech. */
  crushedBy(_m: Unit) {}
  dispose() {}
}
