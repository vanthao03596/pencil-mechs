export type WeaponKind = 'cannon' | 'heavy' | 'gatling' | 'laser' | 'missiles' | 'blade' | 'bolt';

export interface WeaponStats {
  name: string; damage: number; heat: number; reload: number; range: number; speed: number;
  /** Sort order and grouping in the weapon list. */
  spin?: number; splash?: number;
}
export const WEAPONS: Record<WeaponKind, WeaponStats> = {
  cannon: { name: 'Cannon', damage: 27, heat: 9, reload: 1.9, range: 620, speed: 270, splash: 3 },
  heavy: { name: 'Heavy cannons', damage: 34, heat: 15, reload: 2.9, range: 640, speed: 250, splash: 4 },
  gatling: { name: 'Gatling gun', damage: 1.7, heat: 0.42, reload: 1 / 15, range: 420, speed: 420, spin: 0.55 },
  laser: { name: 'Laser', damage: 13, heat: 11, reload: 2.1, range: 480, speed: Infinity },
  missiles: { name: 'Missiles', damage: 6.2, heat: 2.1, reload: 6, range: 560, speed: 95, splash: 3 },
  blade: { name: 'Blades', damage: 17, heat: 3, reload: 1.5, range: 9, speed: 0 },
  bolt: { name: 'Bolt', damage: 16, heat: 4, reload: 2.4, range: 520, speed: 46, splash: 5 },
};

export interface Mount { kind: WeaponKind; part: number; /** muzzles in the torso frame */ at: [number, number, number][]; ammo: number; /** missiles per salvo */ salvo?: number; name?: string; dmg?: number; reload?: number; }

export const enum Part { Head = 0, Center = 1, Left = 2, Right = 3, ArmL = 4, ArmR = 5, LegL = 6, LegR = 7 }
export const PART_NAMES = ['Head', 'Center', 'Left side', 'Right side', 'Left arm', 'Right arm', 'Left leg', 'Right leg'];

/** Hit box in the torso frame: centre and full size. */
export type HitBox = [number, number, number, number, number, number];

export interface LegDef { hip: [number, number, number]; /** where the foot rests, relative to the body */ rest: [number, number]; thigh: number; shin: number; ankle: number; knee: 'fwd' | 'back' | 'out'; group: 0 | 1; part: number; }

export interface MechDef {
  id: string; name: string; tons: number; kmh: number; height: number; hipY: number; radius: number;
  accel: number; legTurn: number; torsoTurn: number; stepSlow: number; stepFast: number; footW: number; footL: number; lift: number;
  legs: LegDef[]; legR: number;
  /** pelvis centre to waist pivot */ waist: number;
  armor: number[]; back: number[]; struct: number[]; boxes: (HitBox | null)[]; armPivot: [number, number, number];
  weapons: Mount[]; cooling: number; heatCap: number; jump: { power: number; fuel: number } | null;
  eye: [number, number, number]; color: number; desc: string; bars?: { speed: number; armor: number; fire: number; jump: number };
  punch: number; boss?: boolean; value: number;
}

const two = (hipW: number, thigh: number, shin: number, ankle: number, knee: 'fwd' | 'back', stance = 1.12): LegDef[] => [
  { hip: [hipW, 0, 0], rest: [hipW * stance, 0], thigh, shin, ankle, knee, group: 0, part: Part.LegL },
  { hip: [-hipW, 0, 0], rest: [-hipW * stance, 0], thigh, shin, ankle, knee, group: 1, part: Part.LegR },
];

export const MECHS: Record<string, MechDef> = {
  sharpener: {
    id: 'sharpener', name: 'SHARPENER', tons: 35, kmh: 86, height: 8, hipY: 4.0, radius: 2.1, accel: 9.5, legTurn: 2.5, torsoTurn: 2.7, stepSlow: 0.72, stepFast: 0.36, footW: 1.15, footL: 1.9, lift: 1.25, legR: 0.45, waist: 0.45,
    legs: two(1.05, 2.5, 2.55, 0.5, 'back'),
    armor: [15, 38, 27, 27, 22, 22, 33, 33], back: [0, 16, 12, 12], struct: [12, 24, 18, 18, 14, 14, 22, 22],
    boxes: [[0, 1.35, 2.15, 1.5, 1.4, 0.9], [0, 1.4, 0, 1.7, 2.1, 3.9], [1.45, 1.6, -0.1, 1.2, 2.2, 3.0], [-1.45, 1.6, -0.1, 1.2, 2.2, 3.0], [2.55, 1.1, 0.7, 1.0, 1.2, 3.2], [-2.55, 1.1, 0.7, 1.0, 1.2, 3.2], null, null],
    armPivot: [2.35, 1.5, 0],
    weapons: [{ kind: 'gatling', part: Part.ArmR, at: [[-2.55, 1.05, 3.0]], ammo: 1100 }, { kind: 'laser', part: Part.ArmL, at: [[2.35, 1.0, 2.6], [2.8, 1.0, 2.6]], ammo: Infinity, name: 'Twin lasers' }, { kind: 'missiles', part: Part.Left, at: [[1.5, 3.1, 0.6]], ammo: 72, salvo: 6 }],
    cooling: 8.6, heatCap: 100, jump: { power: 1, fuel: 1 }, eye: [0, 1.75, 2.3], color: 0x3f74c4, desc: 'Quick scout with a steel blade and a brass screw on top. Thin armor, longest jump.', bars: { speed: 1, armor: 0.32, fire: 0.48, jump: 1 }, punch: 26, value: 350,
  },
  stapler: {
    id: 'stapler', name: 'STAPLER', tons: 55, kmh: 63, height: 9.4, hipY: 4.5, radius: 2.5, accel: 7, legTurn: 2.0, torsoTurn: 2.15, stepSlow: 0.84, stepFast: 0.44, footW: 1.45, footL: 2.3, lift: 1.3, legR: 0.6, waist: 0.5,
    legs: two(1.25, 2.55, 2.55, 0.6, 'fwd'),
    armor: [18, 56, 40, 40, 32, 32, 46, 46], back: [0, 22, 15, 15], struct: [14, 36, 26, 26, 20, 20, 32, 32],
    boxes: [[0, 1.75, 2.3, 1.7, 1.2, 1.4], [0, 1.9, -0.3, 1.9, 3.0, 4.6], [1.65, 1.9, -0.5, 1.4, 2.6, 2.8], [-1.65, 1.9, -0.5, 1.4, 2.6, 2.8], [3.05, 1.5, 0.8, 1.3, 1.5, 3.8], [-3.05, 1.5, 0.8, 1.3, 1.5, 3.8], null, null],
    armPivot: [2.75, 2.1, 0],
    weapons: [{ kind: 'cannon', part: Part.ArmR, at: [[-3.05, 1.35, 3.9]], ammo: 48 }, { kind: 'gatling', part: Part.ArmL, at: [[3.05, 1.35, 3.3]], ammo: 1300 }, { kind: 'laser', part: Part.Center, at: [[0, 0.75, 3.1]], ammo: Infinity }, { kind: 'missiles', part: Part.Right, at: [[-1.7, 3.7, 0.6]], ammo: 100, salvo: 10 }],
    cooling: 9.6, heatCap: 100, jump: { power: 0.84, fuel: 0.85 }, eye: [0, 2.1, 2.6], color: 0x3f9150, desc: 'Solid all-rounder. The pilot sits between the jaws. A weapon for every distance.', bars: { speed: 0.68, armor: 0.6, fire: 0.72, jump: 0.7 }, punch: 36, value: 500,
  },
  typewriter: {
    id: 'typewriter', name: 'TYPEWRITER', tons: 85, kmh: 45, height: 11.4, hipY: 4.9, radius: 3.2, accel: 4.8, legTurn: 1.45, torsoTurn: 1.55, stepSlow: 1.0, stepFast: 0.56, footW: 1.95, footL: 2.8, lift: 1.25, legR: 0.85, waist: 0.6,
    legs: two(1.65, 2.75, 2.75, 0.75, 'fwd'),
    armor: [26, 88, 66, 66, 52, 52, 72, 72], back: [0, 32, 24, 24], struct: [18, 54, 40, 40, 30, 30, 48, 48],
    boxes: [[0, 3.0, 1.5, 2.0, 1.0, 1.2], [0, 2.1, 0.3, 2.6, 3.6, 4.6], [2.1, 2.1, 0.1, 1.7, 3.6, 4.4], [-2.1, 2.1, 0.1, 1.7, 3.6, 4.4], [4.05, 1.9, 0.9, 1.7, 1.9, 4.6], [-4.05, 1.9, 0.9, 1.7, 1.9, 4.6], null, null],
    armPivot: [3.6, 2.6, 0],
    weapons: [{ kind: 'heavy', part: Part.ArmR, at: [[-4.05, 1.7, 4.7]], ammo: 30, name: 'Heavy cannons' }, { kind: 'heavy', part: Part.ArmL, at: [[4.05, 1.7, 4.7]], ammo: 30, name: 'Heavy cannons' }, { kind: 'laser', part: Part.Right, at: [[-2.2, 0.75, 2.7]], ammo: Infinity, name: 'Lasers' }, { kind: 'laser', part: Part.Left, at: [[2.2, 0.75, 2.7]], ammo: Infinity, name: 'Lasers' }, { kind: 'missiles', part: Part.Center, at: [[0, 2.2, 2.4]], ammo: 160, salvo: 20 }],
    cooling: 8.8, heatCap: 100, jump: { power: 0.66, fuel: 0.62 }, eye: [0, 3.1, 2.2], color: 0x2f8f8a, desc: 'Heavy machine with round keys and twenty missiles hidden under them. Thick armor, runs hot.', bars: { speed: 0.4, armor: 1, fire: 1, jump: 0.35 }, punch: 48, value: 700,
  },
  pushpin: {
    id: 'pushpin', name: 'PUSHPIN', tons: 22, kmh: 78, height: 7.2, hipY: 3.4, radius: 1.8, accel: 9, legTurn: 2.6, torsoTurn: 2.4, stepSlow: 0.66, stepFast: 0.34, footW: 0.95, footL: 1.6, lift: 1.0, legR: 0.34, waist: 0.35,
    legs: two(0.85, 2.15, 2.15, 0.42, 'back', 1.2),
    armor: [8, 20, 14, 14, 12, 12, 18, 18], back: [0, 9, 7, 7], struct: [8, 15, 11, 11, 9, 9, 14, 14],
    boxes: [[0, 1.8, 0.95, 1.1, 0.8, 0.7], [0, 1.8, -0.1, 1.5, 3.2, 1.9], [1.1, 1.7, 0, 0.9, 2.7, 1.8], [-1.1, 1.7, 0, 0.9, 2.7, 1.8], [1.95, 1.4, 0.5, 0.8, 0.9, 2.4], [-1.95, 1.4, 0.5, 0.8, 0.9, 2.4], null, null],
    armPivot: [1.7, 1.6, 0],
    weapons: [{ kind: 'gatling', part: Part.ArmR, at: [[-1.95, 1.35, 2.3]], ammo: 9999, dmg: 1.0 }, { kind: 'laser', part: Part.ArmL, at: [[1.95, 1.35, 1.9]], ammo: Infinity, dmg: 6, reload: 3 }],
    cooling: 7, heatCap: 100, jump: null, eye: [0, 1.8, 1.2], color: 0xe5736b, desc: 'Light scout.', punch: 12, value: 200,
  },
  scissors: {
    id: 'scissors', name: 'SCISSORS', tons: 45, kmh: 82, height: 9.2, hipY: 4.3, radius: 2.2, accel: 11, legTurn: 2.9, torsoTurn: 2.8, stepSlow: 0.7, stepFast: 0.38, footW: 1.1, footL: 2.0, lift: 1.4, legR: 0.44, waist: 0.4,
    legs: two(1.05, 2.7, 2.7, 0.5, 'back', 1.15),
    armor: [12, 38, 26, 26, 28, 28, 30, 30], back: [0, 14, 10, 10], struct: [10, 26, 18, 18, 18, 18, 22, 22],
    boxes: [[0, 2.35, 1.0, 1.2, 0.9, 0.9], [0, 1.7, 0, 1.6, 2.6, 2.0], [1.3, 2.3, 0, 1.4, 3.4, 1.4], [-1.3, 2.3, 0, 1.4, 3.4, 1.4], [2.1, 1.5, 2.3, 0.8, 1.2, 5.2], [-2.1, 1.5, 2.3, 0.8, 1.2, 5.2], null, null],
    armPivot: [1.75, 1.9, 0.2],
    weapons: [{ kind: 'blade', part: Part.ArmR, at: [[-1.6, 1.4, 5]], ammo: Infinity }, { kind: 'blade', part: Part.ArmL, at: [[1.6, 1.4, 5]], ammo: Infinity }, { kind: 'laser', part: Part.Center, at: [[0, 1.2, 1.3]], ammo: Infinity, dmg: 7, reload: 3.4 }],
    cooling: 8, heatCap: 100, jump: { power: 0.95, fuel: 0.8 }, eye: [0, 2.4, 1.4], color: 0xe98a2c, desc: 'Fast cutter.', punch: 24, value: 380,
  },
  binder: {
    id: 'binder', name: 'BINDER', tons: 60, kmh: 52, height: 10.4, hipY: 4.3, radius: 2.6, accel: 5.5, legTurn: 1.7, torsoTurn: 1.7, stepSlow: 0.9, stepFast: 0.5, footW: 1.5, footL: 2.3, lift: 1.15, legR: 0.6, waist: 0.5,
    legs: two(1.3, 2.45, 2.45, 0.6, 'fwd'),
    armor: [14, 46, 34, 34, 26, 26, 40, 40], back: [0, 18, 12, 12], struct: [12, 32, 24, 24, 18, 18, 28, 28],
    boxes: [[0, 4.2, 1.2, 1.5, 1.1, 0.8], [0, 2.6, 0, 2.0, 4.8, 2.4], [1.75, 2.6, 0, 1.6, 4.8, 2.6], [-1.75, 2.6, 0, 1.6, 4.8, 2.6], [3.1, 2.0, 0.5, 1.0, 1.2, 2.8], [-3.1, 2.0, 0.5, 1.0, 1.2, 2.8], null, null],
    armPivot: [2.8, 2.6, 0],
    weapons: [{ kind: 'missiles', part: Part.Left, at: [[1.75, 3.2, 1.6]], ammo: 640, salvo: 8, dmg: 4.2, reload: 8.5 }, { kind: 'missiles', part: Part.Right, at: [[-1.75, 3.2, 1.6]], ammo: 640, salvo: 8, dmg: 4.2, reload: 8.5 }, { kind: 'gatling', part: Part.ArmR, at: [[-3.1, 1.9, 2.3]], ammo: 9999, dmg: 0.8 }],
    cooling: 7.5, heatCap: 100, jump: null, eye: [0, 4.2, 1.6], color: 0x7b57a8, desc: 'Missile carrier.', punch: 22, value: 480,
  },
  eraser: {
    id: 'eraser', name: 'ERASER', tons: 90, kmh: 41, height: 11.2, hipY: 4.7, radius: 3.2, accel: 4.2, legTurn: 1.3, torsoTurn: 1.3, stepSlow: 1.05, stepFast: 0.6, footW: 2.0, footL: 2.8, lift: 1.15, legR: 0.85, waist: 0.6,
    legs: two(1.6, 2.65, 2.65, 0.75, 'fwd'),
    armor: [22, 78, 58, 58, 46, 46, 62, 62], back: [0, 28, 20, 20], struct: [16, 50, 36, 36, 28, 28, 42, 42],
    boxes: [[0, 3.5, 2.0, 2.0, 0.9, 0.7], [0, 2.8, 0, 2.4, 4.8, 3.8], [2.0, 2.8, 0, 1.6, 4.8, 3.8], [-2.0, 2.8, 0, 1.6, 4.8, 3.8], [3.85, 2.2, 0.8, 1.6, 1.8, 4.4], [-3.85, 2.2, 0.8, 1.6, 1.8, 4.4], null, null],
    armPivot: [3.4, 2.9, 0],
    weapons: [{ kind: 'heavy', part: Part.ArmR, at: [[-3.85, 2.0, 4.6]], ammo: 9999, dmg: 24, reload: 4 }, { kind: 'gatling', part: Part.ArmL, at: [[3.85, 2.0, 3.8]], ammo: 9999, dmg: 1.1 }, { kind: 'laser', part: Part.Left, at: [[1.9, 1.0, 2.2]], ammo: Infinity, dmg: 9, reload: 3.6 }, { kind: 'laser', part: Part.Right, at: [[-1.9, 1.0, 2.2]], ammo: Infinity, dmg: 9, reload: 3.6 }],
    cooling: 9, heatCap: 100, jump: null, eye: [0, 3.5, 2.6], color: 0xe58fa2, desc: 'Heavy brute.', punch: 44, value: 750,
  },
  shredder: {
    id: 'shredder', name: 'THE SHREDDER', tons: 420, kmh: 13, height: 17, hipY: 6.0, radius: 7, accel: 1.6, legTurn: 0.45, torsoTurn: 0.42, stepSlow: 1.7, stepFast: 1.35, footW: 2.7, footL: 3.0, lift: 2.0, legR: 1.0, waist: 0.6, boss: true,
    legs: [
      { hip: [4.0, 0, 5.0], rest: [9.4, 7.6], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 0, part: 6 }, { hip: [-4.0, 0, 5.0], rest: [-9.4, 7.6], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 1, part: 7 },
      { hip: [4.4, 0, 0], rest: [10.6, 0], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 1, part: 8 }, { hip: [-4.4, 0, 0], rest: [-10.6, 0], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 0, part: 9 },
      { hip: [4.0, 0, -5.0], rest: [9.4, -7.6], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 0, part: 10 }, { hip: [-4.0, 0, -5.0], rest: [-9.4, -7.6], thigh: 5.4, shin: 7.2, ankle: 0.9, knee: 'out', group: 1, part: 11 },
    ],
    armor: [160, 420, 180, 180, 90, 90, 105, 105, 105, 105, 105, 105], back: [0, 300, 140, 140], struct: [90, 240, 120, 120, 60, 60, 70, 70, 70, 70, 70, 70],
    boxes: [[0, 8.6, 4.6, 5.0, 1.8, 1.4], [0, 4.6, 0, 7.2, 8.4, 9.4], [4.8, 4.8, 0, 2.4, 6.4, 8.8], [-4.8, 4.8, 0, 2.4, 6.4, 8.8], [6.9, 6.6, 1.0, 2.0, 2.2, 5.6], [-6.9, 6.6, 1.0, 2.0, 2.2, 5.6], null, null, null, null, null, null],
    armPivot: [6.3, 6.8, 0],
    weapons: [
      { kind: 'heavy', part: Part.ArmR, at: [[-6.9, 6.5, 5.4]], ammo: 9999, dmg: 18, reload: 5.2 }, { kind: 'heavy', part: Part.ArmL, at: [[6.9, 6.5, 5.4]], ammo: 9999, dmg: 18, reload: 5.2 },
      { kind: 'gatling', part: Part.Left, at: [[4.8, 2.6, 5.4]], ammo: 9999, dmg: 0.8 }, { kind: 'gatling', part: Part.Right, at: [[-4.8, 2.6, 5.4]], ammo: 9999, dmg: 0.8 },
      { kind: 'missiles', part: Part.Center, at: [[2.2, 9.6, -2.6], [-2.2, 9.6, -2.6]], ammo: 9999, salvo: 12, dmg: 3.6, reload: 11 }, { kind: 'bolt', part: Part.Head, at: [[0, 11.8, 1]], ammo: 9999, dmg: 12, reload: 3.8 },
    ],
    cooling: 30, heatCap: 100, jump: null, eye: [0, 8.6, 6], color: 0xb9b9bd, desc: 'It eats paper.', punch: 0, value: 4000,
  },
};
export const PLAYER_MECHS = ['sharpener', 'stapler', 'typewriter'] as const;
