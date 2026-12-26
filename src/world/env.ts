import { Vector3 } from 'three';
import type { Env } from '../gfx/renderer';

const v = (h: number) => new Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
const sun = (az: number, el: number) => { const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)); };

export type Weather = 'day' | 'dawn' | 'evening' | 'sunset' | 'night' | 'frost' | 'blizzard' | 'cityday';

const base: Env = {
  sunDir: sun(52, 44), sun: 0.68, amb: 0.33, ambSky: 0.16, tint: v(0xffffff), shade: v(0x4b4a78), fogCol: v(0xe3e6e4), fog: 620, fogMax: 0.9,
  skyTop: v(0x6fa8dc), skyLow: v(0xcfe2ec), cloud: v(0xfdf9ef), cloudAmt: 0.42, night: 0, snowfall: 0, sunDisc: 1, snow: 0,
};
export const ENVS: Record<Weather, Env> = {
  day: base,
  cityday: { ...base, sunDir: sun(48, 40), skyTop: v(0x79aede), skyLow: v(0xdbe6e6), fogCol: v(0xe4e4de), fog: 560, cloudAmt: 0.46 },
  dawn: { ...base, sunDir: sun(80, 21), sun: 0.68, amb: 0.32, ambSky: 0.14, tint: v(0xffeedd), shade: v(0x53508a), fogCol: v(0xf3d9c4), fog: 480, fogMax: 0.92, skyTop: v(0x8fb2d8), skyLow: v(0xf8c9a0), cloud: v(0xffe9d6), cloudAmt: 0.5 },
  evening: { ...base, sunDir: sun(298, 25), sun: 0.72, amb: 0.30, ambSky: 0.13, tint: v(0xffe9c6), shade: v(0x5b4576), fogCol: v(0xf4d3a4), fog: 640, skyTop: v(0x7ea3c9), skyLow: v(0xf7c883), cloud: v(0xffeccc), cloudAmt: 0.36 },
  sunset: { ...base, sunDir: sun(300, 17), sun: 0.75, amb: 0.30, ambSky: 0.12, tint: v(0xffdcb8), shade: v(0x553a6c), fogCol: v(0xf0a878), fog: 520, skyTop: v(0x7f7fb8), skyLow: v(0xf59355), cloud: v(0xfbc9a0), cloudAmt: 0.52, night: 0.25 },
  night: { ...base, sunDir: sun(24, 40), sun: 0.27, amb: 0.17, ambSky: 0.09, tint: v(0x9fb0e6), shade: v(0x2c3160), fogCol: v(0x39426f), fog: 430, fogMax: 0.93, skyTop: v(0x2a3468), skyLow: v(0x4d5a92), cloud: v(0x66719f), cloudAmt: 0.4, night: 1 },
  frost: { ...base, sunDir: sun(58, 28), sun: 0.66, amb: 0.33, ambSky: 0.16, tint: v(0xf7fbff), shade: v(0x5a6b9e), fogCol: v(0xe6eef4), fog: 560, skyTop: v(0x8ab6de), skyLow: v(0xe6eef2), cloudAmt: 0.4, snowfall: 0.10, snow: 1 },
  blizzard: { ...base, sunDir: sun(170, 40), sun: 0.2, amb: 0.52, ambSky: 0.14, tint: v(0xe8edf4), shade: v(0x606c92), fogCol: v(0xdfe5ea), fog: 78, fogMax: 1, skyTop: v(0xc4cdd6), skyLow: v(0xdde3e8), cloud: v(0xe6eaee), cloudAmt: 0.6, snowfall: 0.95, sunDisc: 0, snow: 1 },
};
