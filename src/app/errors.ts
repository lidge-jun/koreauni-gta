import type { GameError } from '../contracts/test.ts';

/** Different messages that are kept. A message with another number in every tick would fill the memory in an evening. */
const MOST = 500;
/** Causes that are followed. An error can be its own cause. */
const DEEP = 5;
const plain = (e: unknown): string => { try { return String(e); } catch { return Object.prototype.toString.call(e); } };

export function createErrorLog(tick: () => number) {
  const list: GameError[] = [], seen = new Map<string, number>();
  const text = (e: unknown, depth = 0): string => (e instanceof Error ? `${e.message}${e.cause && depth < DEEP ? ` <- ${text(e.cause, depth + 1)}` : ''}\n${(e.stack ?? '').split('\n').slice(1, 4).join('\n')}` : plain(e));
  let full = false;
  const original = console.error.bind(console);
  const add = (source: GameError['source'], e: unknown, where = ''): void => {
    const message = where ? `${where}: ${text(e)}` : text(e), n = (seen.get(message) ?? 0) + 1;
    if (n === 1 && seen.size >= MOST) { if (!full) { full = true; original(`[${source}] more than ${MOST} different errors, the rest is left out`); } return; }
    seen.set(message, n);
    if (n === 1) { list.push({ tick: tick(), source, message }); original(`[${source}]`, message); }
  };
  return {
    list, add,
    attach(): void {
      addEventListener('error', (e) => { add('window', e.error ?? e.message); });
      addEventListener('unhandledrejection', (e) => { add('promise', e.reason); });
      console.error = (...a: unknown[]) => { add('console', a.map((x) => text(x)).join(' ')); };
    },
  };
}
export type ErrorLog = ReturnType<typeof createErrorLog>;
