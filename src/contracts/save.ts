import type { Vec3 } from './math.ts';

export interface SaveV1 {
  version: 1; seed: number; /** ISO 8601 */ savedAt: string; clockMinutes: number;
  player: { position: Vec3; yaw: number; health: number; money: number; credits: number; warningPoints: number };
  missions: Record<string, { state: 'locked' | 'open' | 'active' | 'done'; step: number; best: number | null }>;
  collectibles: string[]; unlockedRespawns: string[];
  /** Counters such as shops, tuning and free treatments. Keys are listed in src/gameplay/save.ts. */
  progress: Record<string, number>;
}
export interface SavePort {
  /** 'corrupt' means stored data existed but could not be used. */
  read(): { status: 'ok'; save: SaveV1 } | { status: 'empty' } | { status: 'corrupt' };
  write(s: SaveV1): void;
  clear(): void;
}
