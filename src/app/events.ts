import type { EventBus, GameEvents } from '../contracts/events.ts';

type Key = keyof GameEvents;
export interface FlushableBus extends EventBus { flush(): void; clear(): void }

export function createEventBus(onError: (where: string, e: unknown) => void): FlushableBus {
  const handlers = new Map<Key, Set<(e: never) => void>>();
  let queue: { k: Key; e: unknown }[] = [];
  return {
    emit(k, e) { queue.push({ k, e }); },
    on(k, f) {
      let set = handlers.get(k);
      if (!set) handlers.set(k, (set = new Set()));
      const h = f as (e: never) => void;
      set.add(h);
      return () => { set.delete(h); };
    },
    flush() {
      const batch = queue;
      queue = [];
      for (const { k, e } of batch) {
        for (const h of [...(handlers.get(k) ?? [])]) {
          try { h(e as never); } catch (err) { onError(`event ${k}`, err); }
        }
      }
    },
    clear() { queue = []; },
  };
}
