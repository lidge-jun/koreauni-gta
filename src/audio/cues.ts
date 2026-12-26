/** Small signals from the interface to the sound module. Nothing here touches Web Audio, so the interface works without sound. */
export type Cue = 'move' | 'select' | 'back' | 'open' | 'toggle' | 'stamp' | 'receipt' | 'buzz' | 'error' | 'shutter' | 'tick' | 'money' | 'credit' | 'offer' | 'press' | 'miss' | 'punch' | 'alarm' | 'relief' | 'snap' | 'post' | 'pay' | 'cat' | 'coffee' | 'page' | 'piano';
const cues = new Set<(c: Cue, step: number) => void>();
/** step: 0 for the plain sound, more for a bigger one: length of a combo, level of a warning, size of a sum, number of a piano piece. */
export const cue = (c: Cue, step = 0): void => {
  // Cash has three sizes. Some rewards supply the amount in won instead of a size.
  const n = Number.isFinite(step) ? Math.max(0, Math.floor(step)) : 0;
  for (const f of cues) f(c, c === 'money' ? Math.min(2, n) : n);
};
export const onCue = (f: (c: Cue, step: number) => void): (() => void) => { cues.add(f); return () => { cues.delete(f); }; };

export type StationId = 1 | 2 | 3;
export interface Station { id: StationId; name: string; about: string; /** Reward that opens it, as src/gameplay keeps it in progress. */ needs?: string; songs: readonly { file: string; title: string }[] }
export const STATIONS: readonly Station[] = [
  { id: 1, name: '참살이 에프엠', about: '해 질 녘 골목 음악', songs: [{ file: 'radio_1a', title: '노을 진 골목' }, { file: 'radio_1b', title: '우산 하나' }] },
  { id: 2, name: '막차 라디오', about: '잠 깨는 새벽 음악', songs: [{ file: 'radio_2a', title: '막차는 떠나고' }, { file: 'radio_2b', title: '외상 장부' }] },
  { id: 3, name: '눈치 버스킹', about: '조교가 등 돌린 사이 생방송', needs: 'flag.cap-radio3', songs: [{ file: 'radio_3a', title: '틀린 코드 그대로' }, { file: 'radio_3b', title: '조교가 돌아보기 전에' }] },
];
/** Station 0 is off. The radio is heard in vehicles, or from the phone when the player asks for it. */
let radio: { station: 0 | StationId; onPhone: boolean; song: string | null } = { station: 1, onPhone: false, song: null };
const tuned = new Set<() => void>(), earned = new Set<StationId>();
export const radioState = {
  get now(): Readonly<typeof radio> { return radio; },
  set(next: Partial<typeof radio>): void { radio = { ...radio, ...next }; for (const f of tuned) f(); },
  /** Stations that can be heard now. */
  get open(): readonly Station[] { return STATIONS.filter((v) => !v.needs || earned.has(v.id)); },
  /** Compares the rewards of the player with what stations need. Returns stations that have just opened. */
  earn(progress: Readonly<Record<string, number>>): readonly Station[] {
    const fresh = STATIONS.filter((v) => v.needs && !earned.has(v.id) && (progress[v.needs] ?? 0) > 0); for (const v of STATIONS) if (v.needs && !((progress[v.needs] ?? 0) > 0)) earned.delete(v.id); for (const v of fresh) earned.add(v.id);
    if (radio.station !== 0 && !radioState.open.some((v) => v.id === radio.station)) radioState.set({ station: 1 }); return fresh;
  },
  next(): void { const ids = [0, ...radioState.open.map((v) => v.id)] as (0 | StationId)[]; radioState.set({ station: ids[(ids.indexOf(radio.station) + 1) % ids.length] }); },
  on(f: () => void): () => void { tuned.add(f); return () => { tuned.delete(f); }; },
};
