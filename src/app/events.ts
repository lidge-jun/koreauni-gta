import type { EventBus, GameEvents } from '../contracts/events.ts';

type Key = keyof GameEvents;
export interface FlushableBus extends EventBus { flush(): void; clear(): void }

export function createEventBus(onError: (where: string, e: unknown) => void): FlushableBus {
  /** Each handler with the number of its subscriptions. However many there are, it hears an event once. */
  const handlers = new Map<Key, Map<(e: never) => void, number>>();
  let queue: { k: Key; e: unknown }[] = [];
  /** The events that are being delivered now. */
  let batch: { k: Key; e: unknown }[] | null = null;
  return {
    emit(k, e) { queue.push({ k, e }); },
    on(k, f) {
      let list = handlers.get(k);
      if (!list) handlers.set(k, (list = new Map()));
      const h = f as (e: never) => void;
      list.set(h, (list.get(h) ?? 0) + 1);
      let on = true;
      return () => {
        if (!on) return;
        on = false;
        const left = list.get(h)! - 1;
        if (left > 0) list.set(h, left); else list.delete(h);
      };
    },
    flush() {
      if (batch) return;
      batch = queue;
      queue = [];
      try {
        for (const { k, e } of batch) {
          const list = handlers.get(k);
          if (!list) continue;
          for (const h of [...list.keys()]) {
            // Taken off by a handler before it: what it belongs to may be gone.
            if (!list.has(h)) continue;
            try { h(e as never); } catch (err) { onError(`event ${k}`, err); }
          }
        }
      } finally { batch = null; }
    },
    clear() { queue = []; if (batch) batch.length = 0; },
  };
}
