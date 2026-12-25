import type { GameError } from '../contracts/test.ts';

export function createErrorLog(tick: () => number) {
  const list: GameError[] = [], seen = new Map<string, number>();
  const text = (e: unknown): string => (e instanceof Error ? `${e.message}${e.cause ? ` <- ${text(e.cause)}` : ''}\n${(e.stack ?? '').split('\n').slice(1, 4).join('\n')}` : String(e));
  const original = console.error.bind(console);
  const add = (source: GameError['source'], e: unknown, where = ''): void => {
    const message = where ? `${where}: ${text(e)}` : text(e), n = (seen.get(message) ?? 0) + 1;
    seen.set(message, n);
    if (n === 1) { list.push({ tick: tick(), source, message }); original(`[${source}]`, message); }
  };
  return {
    list, add,
    attach(): void {
      addEventListener('error', (e) => { add('window', e.error ?? e.message); });
      addEventListener('unhandledrejection', (e) => { add('promise', e.reason); });
      console.error = (...a: unknown[]) => { add('console', a.map((x) => (x instanceof Error ? text(x) : String(x))).join(' ')); };
    },
  };
}
export type ErrorLog = ReturnType<typeof createErrorLog>;
