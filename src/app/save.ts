import type { SavePort, SaveV1 } from '../contracts/save.ts';
import { mend, plausible } from '../gameplay/save.ts';

/**
 * Three entries of the storage:
 *   anam.save.v1           the last save
 *   anam.save.v1.bak       a good save from before, read when the last one is damaged: the one the session began with, then one every minute or so
 *   anam.save.v1.damaged   the last text that was in the way of a new save and could not be read, for whoever wants to look at it
 */
const KEY = 'anam.save.v1', BACKUP = KEY + '.bak', DAMAGED = KEY + '.damaged';
/** Every reward saves at once. The backup keeps this distance, so that a row of saves does not push the good one out, ms. */
export const BACKUP_EVERY_MS = 60_000;
/** Names in a file that reach into the prototype of an object as soon as somebody assigns by name. */
const REACHING: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** Told about everything that a save has lost or could not do. */
export type SaveReport = (message: string, cause?: unknown) => void;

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
const good = (v: unknown): v is SaveV1 => isSaveV1(v) && plausible(v);

function parse(text: string | null): unknown {
  if (text === null) return null;
  try { return JSON.parse(text, (k, v: unknown) => (REACHING.has(k) ? undefined : v)); } catch { return null; }
}
/**
 * Older versions wrote a number that is none as null, and JSON has no other source of null in these places. Such a counter is dropped, and such a
 * position becomes the origin, where the Game starts from the main gate. A section that is not there at all is empty. Anything else stays damaged.
 */
function older(v: unknown): SaveV1 | null {
  if (!obj(v) || !obj(v.player) || !obj(v.player.position)) return null;
  const { player } = v, at = v.player.position, zero = (n: unknown): unknown => n ?? 0, { progress = {}, missions = {}, collectibles = [], unlockedRespawns = [] } = v;
  const save = {
    ...v, missions, collectibles, unlockedRespawns, player: { ...player, yaw: zero(player.yaw), position: { x: zero(at.x), y: zero(at.y), z: zero(at.z) } },
    progress: obj(progress) ? Object.fromEntries(Object.entries(progress).filter(([, n]) => n !== null)) : progress,
  };
  return good(save) ? save : null;
}

/** localStorage, or a stand-in that keeps nothing: the page may be forbidden to look at it, and some browsers have none. */
export function browserStorage(): SaveStorage {
  try {
    const { localStorage } = globalThis as { localStorage?: Storage | null };
    if (localStorage) return localStorage;
  } catch { /* The first save says it. */ }
  return { getItem: () => null, setItem() { throw new Error('this page has no storage'); }, removeItem() {} };
}

export function createSave(storage: SaveStorage, report: SaveReport = (message, cause) => { console.warn(message, cause ?? ''); }, now: () => number = Date.now): SavePort {
  /** The newest save while the storage refuses it. The session goes on with it, and every further save tries again. */
  let unsaved: string | null = null;
  /** When the backup was made, or a new game had nothing to back up. */
  let backedUp = -Infinity;
  const told = new Set<string>();
  const tell: SaveReport = (message, cause) => { if (told.has(message)) return; told.add(message); report(message, cause); };
  const REFUSED = 'save: the storage refuses, progress lasts only until the page closes', UNREADABLE = 'save: the storage cannot be read';
  const get = (key: string): string | null => { try { return storage.getItem(key); } catch (e) { tell(UNREADABLE, e); return null; } };
  const remove = (key: string): void => { try { storage.removeItem(key); } catch (e) { tell('save: the storage cannot be cleared', e); } };
  /** null when it worked, else the reason. */
  const set = (key: string, text: string): { reason: unknown } | null => { try { storage.setItem(key, text); return null; } catch (reason) { return { reason }; } };
  const last = (): string | null => unsaved ?? get(KEY);

  function find(text: string | null): SaveV1 | null {
    const main = parse(text);
    if (good(main)) return main;
    const before = parse(get(BACKUP));
    if (good(before)) { tell('save: the last save is damaged, the backup is used'); return before; }
    return older(main) ?? older(before);
  }
  /** Puts what is about to be overwritten aside. */
  function keep(before: string | null, text: string): void {
    if (before === null) { remove(BACKUP); backedUp = now(); return; }
    if (before === text) return;
    const v = parse(before);
    if (!good(v) && !older(v)) { set(DAMAGED, before); return; }
    // The clock of the computer may be set back as well.
    if (Math.abs(now() - backedUp) >= BACKUP_EVERY_MS && !set(BACKUP, before)) backedUp = now();
  }
  return {
    read() {
      const text = last();
      if (text === null) return { status: 'empty' };
      const save = find(text);
      if (save) return { status: 'ok', save };
      const main = parse(text);
      // load() refuses numbers that no game can reach.
      return isSaveV1(main) ? { status: 'ok', save: main } : { status: 'corrupt' };
    },
    write(s) {
      const { save, mended } = mend(s, () => find(last()));
      if (mended.length > 0) tell('save: mended ' + mended.join(', '));
      if (!good(save)) { tell('save: refused, it is not a saved game', new Error('not a SaveV1')); return; }
      const text = JSON.stringify(save);
      // One entry changes at a time and the main one last, so at every moment there is a good save.
      keep(get(KEY), text);
      let failed = set(KEY, text);
      if (failed) {
        // The other two entries give way when there is room for one save only, and come back when that did not help.
        const kept = [BACKUP, DAMAGED].map((key) => [key, get(key)] as const);
        for (const [key] of kept) remove(key);
        failed = set(KEY, text);
        if (failed) for (const [key, old] of kept) if (old !== null) set(key, old);
      }
      unsaved = failed ? text : null;
      if (failed) tell(REFUSED, failed.reason); else told.delete(REFUSED);
    },
    clear() { unsaved = null; backedUp = -Infinity; for (const key of [KEY, BACKUP, DAMAGED]) remove(key); },
  };
}
