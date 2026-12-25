import type { SavePort, SaveV1 } from '../contracts/save.ts';

const KEY = 'anam.save.v1';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export function isSaveV1(v: unknown): v is SaveV1 {
  if (!obj(v) || v.version !== 1 || !num(v.seed) || !num(v.clockMinutes) || typeof v.savedAt !== 'string' || !obj(v.player)) return false;
  const p = v.player, at = p.position;
  if (!obj(at) || ![at.x, at.y, at.z, p.yaw, p.health, p.money, p.credits, p.warningPoints].every(num)) return false;
  if (!obj(v.missions) || !obj(v.progress) || !Object.values(v.progress).every(num)) return false;
  if (!Object.values(v.missions).every((m) => obj(m) && ['locked', 'open', 'active', 'done'].includes(m.state as string) && num(m.step) && (m.best === null || num(m.best)))) return false;
  return [v.collectibles, v.unlockedRespawns].every((a) => Array.isArray(a) && a.every((s) => typeof s === 'string'));
}
export function createSave(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): SavePort {
  return {
    read() {
      const raw = storage.getItem(KEY);
      if (raw === null) return { status: 'empty' };
      try { const v: unknown = JSON.parse(raw); return isSaveV1(v) ? { status: 'ok', save: v } : { status: 'corrupt' }; } catch { return { status: 'corrupt' }; }
    },
    write(s) { storage.setItem(KEY, JSON.stringify(s)); },
    clear() { storage.removeItem(KEY); },
  };
}
