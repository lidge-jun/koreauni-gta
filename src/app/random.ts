/** Independent deterministic streams: the same seed and name always give the same sequence. */
export function createRandom(seed: number) {
  const streams = new Map<string, { s: number }>();
  let current = seed >>> 0;
  const start = (name: string): number => {
    let h = 2166136261 ^ current;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  return {
    stream(name: string): () => number {
      let state = streams.get(name);
      if (!state) streams.set(name, (state = { s: start(name) }));
      const st = state;
      return () => {
        st.s = (st.s + 0x6d2b79f5) >>> 0;
        let t = st.s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    reset(next: number): void {
      current = next >>> 0;
      for (const [name, state] of streams) state.s = start(name);
    },
    /** Order-independent digest of every stream, for the determinism check. */
    digest(): number {
      let h = 0;
      for (const [name, state] of streams) h = (h + Math.imul(start(name) ^ state.s, 0x9e3779b1)) >>> 0;
      return h;
    },
  };
}
