import { cue, radioState, STATIONS, type Station, type StationId } from '../../audio/cues.ts';
import { settings } from '../settings.ts';

export const STATION_FREQUENCIES: Readonly<Record<StationId, string>> = {
  1: 'FM 91.9',
  2: 'FM 104.3',
  3: 'FM 88.7',
};

export interface RadioSnapshot {
  stationId: 0 | StationId;
  stationName: string;
  frequency: string;
  song: string;
  about: string;
  onPhone: boolean;
  volume: number;
  volumePct: number;
  toastVisible: boolean;
  stations: readonly (Station & { frequency: string })[];
}

const TOAST_DURATION_S = 3.8;

export class RadioWidget {
  #toastLeftS = 0;
  #lastKey = '';
  readonly #off: (() => void)[] = [];
  onChange: () => void = () => {};

  start(): void {
    if (this.#off.length > 0) return;
    this.#lastKey = this.#stateKey();

    this.#off.push(
      radioState.on(() => {
        const key = this.#stateKey();
        if (key !== this.#lastKey) {
          this.#lastKey = key;
          this.#toastLeftS = TOAST_DURATION_S;
        }
        this.onChange();
      }),
      settings.on((_s, changed) => {
        if (changed === 'music' || changed === 'master') {
          this.#toastLeftS = TOAST_DURATION_S;
          this.onChange();
        }
      }),
    );
  }

  #stateKey(): string {
    const now = radioState.now;
    return `${now.station}|${now.onPhone ? 1 : 0}|${now.song ?? ''}`;
  }

  tick(dt: number): void {
    if (this.#toastLeftS <= 0 || dt <= 0) return;
    this.#toastLeftS = Math.max(0, this.#toastLeftS - dt);
    if (this.#toastLeftS === 0) this.onChange();
  }

  /** Cycles stations when the player presses R on foot (listening via phone radio). */
  cycleOnFoot(): void {
    const open = radioState.open;
    const now = radioState.now;
    const ids: (0 | StationId)[] = [0, ...open.map((s) => s.id)];
    const current = now.onPhone ? now.station : 0;
    const next = ids[(ids.indexOf(current) + 1) % ids.length]!;
    cue('toggle');
    if (next === 0) {
      radioState.set({ station: 0, onPhone: false });
    } else {
      radioState.set({ station: next, onPhone: true });
    }
    this.#toastLeftS = TOAST_DURATION_S;
    this.onChange();
  }

  selectStation(id: 0 | StationId): void {
    cue('toggle');
    if (id === 0) {
      radioState.set({ station: 0, onPhone: false });
    } else {
      radioState.set({ station: id, onPhone: true });
    }
    this.#toastLeftS = TOAST_DURATION_S;
    this.onChange();
  }

  togglePhonePlayback(): void {
    const now = radioState.now;
    cue('toggle');
    if (now.onPhone) {
      radioState.set({ onPhone: false });
    } else {
      const station: StationId = now.station === 0 ? (radioState.open[0]?.id ?? 1) : now.station;
      radioState.set({ station, onPhone: true });
    }
    this.#toastLeftS = TOAST_DURATION_S;
    this.onChange();
  }

  setVolume(v: number): void {
    if (Number.isNaN(v)) return;
    const clamped = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
    settings.set('music', clamped);
    this.#toastLeftS = TOAST_DURATION_S;
    this.onChange();
  }

  stepVolume(delta: number): void {
    this.setVolume(settings.now.music + delta);
  }

  dismissToast(): void {
    if (this.#toastLeftS === 0) return;
    this.#toastLeftS = 0;
    this.onChange();
  }

  snapshot(): RadioSnapshot {
    const now = radioState.now;
    const station = now.station === 0 ? null : STATIONS.find((s) => s.id === now.station) ?? null;
    const volume = settings.now.music;
    return {
      stationId: now.station,
      stationName: station ? station.name : '라디오 꺼짐',
      frequency: station ? STATION_FREQUENCIES[station.id] : 'OFF',
      song: station ? (now.song ?? station.songs[0]?.title ?? station.about) : 'R 키로 채널 전환',
      about: station ? station.about : '안암 FM 대기 중',
      onPhone: now.onPhone,
      volume,
      volumePct: Math.round(volume * 100),
      toastVisible: this.#toastLeftS > 0,
      stations: radioState.open.map((s) => ({ ...s, frequency: STATION_FREQUENCIES[s.id] })),
    };
  }

  reset(): void {
    this.#toastLeftS = 0;
    this.onChange();
  }

  dispose(): void {
    for (const off of this.#off.splice(0)) off();
    this.#toastLeftS = 0;
  }
}
