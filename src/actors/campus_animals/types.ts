import type { Vec3 } from '../../contracts/math.ts';

/** 3D GLB automatic upgrade slot asset IDs checked via s.assets.has(...). */
export const CREATURE_ASSET_KEYS = {
  squirrel: 'creatures.live_squirrel',
  dog: 'creatures.alley_dog',
  pigeon: 'creatures.campus_pigeon',
} as const;

export type AnimalSpecies = keyof typeof CREATURE_ASSET_KEYS;
export type CreatureAssetKey = (typeof CREATURE_ASSET_KEYS)[AnimalSpecies];

/** Hard performance & spatial budgets for campus_animals. */
export const CULL_DISTANCE_M = 60;
export const MAX_FALLBACK_DRAW_CALLS = 8;
export const SQUIRREL_REACT_RADIUS_M = 5.0;
export const SQUIRREL_RUN_SPEED_MPS = 2.8;
export const DOG_INTERACT_RADIUS_M = 2.3;
export const DOG_GREET_RADIUS_M = 3.8;
export const PIGEON_SPOOK_RADIUS_M = 4.5;
export const PIGEON_MIN_CRUISE_ALT_M = 6.0;
export const PIGEON_MAX_CRUISE_ALT_M = 10.0;

export type Spot = readonly [x: number, z: number];

export type SquirrelState = 'hop' | 'pause' | 'stare' | 'flee';
export type DogState = 'walk' | 'idle' | 'greet' | 'petted';
export type PigeonState = 'peck' | 'walk' | 'takeoff' | 'circle' | 'land';

export type CreatureAnimClip = 'Idle' | 'Walk' | 'Run';

export interface SquirrelSpec {
  readonly id: string;
  readonly name: string;
  readonly zone: 'daramji' | 'aegineung';
  readonly home: Spot;
  readonly patrol: readonly Spot[];
  /** Tree/bush refuge point the squirrel flees toward when startled. */
  readonly shelter: Spot;
  readonly tintHex: number;
}

export interface DogSpec {
  readonly id: string;
  readonly name: string;
  readonly district: 'beophu' | 'chamsari_outer' | 'jegi_pyeongsang';
  readonly home: Spot;
  readonly patrol: readonly Spot[];
  readonly interactRadius: number;
  readonly coatHex: number;
  readonly earHex: number;
  readonly barkPitch: number;
  readonly petLines: readonly string[];
  readonly greetLines: readonly string[];
}

export interface PigeonSpec {
  readonly id: string;
  readonly flock: 'central_plaza' | 'clocktower' | 'mainhall_lawn';
  readonly home: Spot;
  readonly tintHex: number;
  readonly scale: number;
}

export interface AnimalPoseState {
  readonly id: string;
  readonly species: AnimalSpecies;
  readonly position: Vec3;
  readonly groundY: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly speed: number;
  readonly animClip: CreatureAnimClip;
  readonly phase: number;
  readonly visible: boolean;
  readonly tintHex: number;
  readonly scale: number;
}

export interface SquirrelRuntime extends AnimalPoseState {
  readonly species: 'squirrel';
  readonly spec: SquirrelSpec;
  readonly state: SquirrelState;
  readonly hopHeight: number;
  readonly alertness: number;
}

export interface DogRuntime extends AnimalPoseState {
  readonly species: 'dog';
  readonly spec: DogSpec;
  readonly state: DogState;
  readonly wagPhase: number;
  readonly wagRate: number;
  readonly pettedS: number;
  readonly petCount: number;
  readonly interactCooldownS: number;
}

export interface PigeonRuntime extends AnimalPoseState {
  readonly species: 'pigeon';
  readonly spec: PigeonSpec;
  readonly state: PigeonState;
  readonly altitude: number;
  readonly targetAltitude: number;
  readonly flapPhase: number;
  readonly peckPhase: number;
  readonly landedAt: Spot;
}

export interface DogSpeechBubble {
  readonly key: string;
  readonly dogId: string;
  readonly speaker: string;
  readonly text: string;
  readonly position: Vec3;
  readonly yOffset: number;
  remainingS: number;
}

export interface BarkAudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime?(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
}

export interface BarkAudioNodeLike {
  connect(dest: unknown): unknown;
  disconnect?(): void;
}

export interface BarkOscillatorLike extends BarkAudioNodeLike {
  type: OscillatorType;
  readonly frequency: BarkAudioParamLike;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BarkGainLike extends BarkAudioNodeLike {
  readonly gain: BarkAudioParamLike;
}

export interface BarkFilterLike extends BarkAudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: BarkAudioParamLike;
  readonly Q: BarkAudioParamLike;
}

export interface BarkBufferLike {
  readonly sampleRate?: number;
  getChannelData(channel: number): Float32Array;
}

export interface BarkBufferSourceLike extends BarkAudioNodeLike {
  buffer: BarkBufferLike | null;
  onended: (() => void) | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface BarkAudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state?: AudioContextState;
  readonly destination: BarkAudioNodeLike;
  createOscillator(): BarkOscillatorLike;
  createGain(): BarkGainLike;
  createBiquadFilter(): BarkFilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): BarkBufferLike;
  createBufferSource(): BarkBufferSourceLike;
  resume?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

export interface CampusAnimalsOptions {
  /** Skip 3D scene/DOM/audio creation when running pure simulation tests. */
  readonly headless?: boolean;
  /** Optional injectable Web Audio context for deterministic bark audio tests. */
  readonly audioContext?: BarkAudioContextLike | null;
  /** Override dog E-interaction cooldown in seconds (default 1.2s). */
  readonly dogCooldownS?: number;
  /** Override culling distance in metres (default 60m). */
  readonly cullDistanceM?: number;
}

export interface CampusAnimalsViewStats {
  readonly drawCalls: number;
  readonly pointLights: number;
  readonly culledCount: number;
  readonly visibleCount: number;
  readonly glbActive: Readonly<Record<AnimalSpecies, boolean>>;
  readonly glbMixerCount: number;
  readonly disposed: boolean;
}

export interface CampusAnimalsStats {
  readonly squirrelCount: number;
  readonly dogCount: number;
  readonly pigeonCount: number;
  readonly totalAnimals: number;
  readonly activeBubbles: number;
  readonly barkCount: number;
  readonly lastTickMs: number;
  readonly lastFrameMs: number;
  readonly view: CampusAnimalsViewStats;
}

const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function wrapAngle(a: number): number {
  const d = a % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;
}
