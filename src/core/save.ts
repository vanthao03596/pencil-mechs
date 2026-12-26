export type Difficulty = 0 | 1 | 2;
export const DIFFICULTY_NAMES = ['EASY', 'NORMAL', 'HARD'] as const;

export interface Settings {
  volume: number;        // 0..1
  sensitivity: number;   // 0.2..3
  invertY: boolean;
  leadMarker: boolean;
  /** 0 = walk where you look, 1 = A and D turn the legs */
  walkMode: 0 | 1;
  quality: 0 | 1 | 2;    // low, auto, high
}
export interface MissionRecord { stars: number; score: number; time: number; }
export interface SaveData {
  version: 1;
  settings: Settings;
  records: Record<string, MissionRecord>;
  lastMech: number;
  lastMission: number;
  difficulty: Difficulty;
  muted: boolean;
}
const KEY = 'pencil-mechs.v1';

const defaults = (): SaveData => ({
  version: 1,
  settings: { volume: 0.7, sensitivity: 1, invertY: false, leadMarker: true, walkMode: 0, quality: 1 },
  records: {}, lastMech: 1, lastMission: 0, difficulty: 1, muted: false,
});

class Save {
  data: SaveData = defaults();
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<SaveData>;
        const d = defaults();
        this.data = { ...d, ...p, settings: { ...d.settings, ...(p.settings ?? {}) }, records: p.records ?? {} };
      }
    } catch { this.data = defaults(); }
  }
  store() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage may be blocked */ }
  }
  record(mission: number): MissionRecord | undefined { return this.data.records[mission]; }
  /** Saves the result if it beats the earlier one. Returns true for a new best score. */
  submit(mission: number, r: MissionRecord): boolean {
    const old = this.data.records[mission];
    const best = !old || r.score > old.score;
    this.data.records[mission] = {
      stars: Math.max(r.stars, old?.stars ?? 0),
      score: Math.max(r.score, old?.score ?? 0),
      time: old && !best ? old.time : r.time,
    };
    this.store();
    return best;
  }
}
export const save = new Save();
