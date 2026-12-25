import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';

/** Additions to src/contracts/sim.ts that only the bridge and Rust share. Keep in step with crates/sim/src/abi.rs. */
export const PrivateCommand = { View: 16, Rain: 17, Down: 18, Abandon: 19 } as const;
export const PrivateEvent = { Downed: 16, BossHit: 17, AbiFault: 18 } as const;
export const AgentExtraFlag = { Umbrella: 256, Phone: 512, Grouped: 1024, Returning: 2048 } as const;
/** Low 8 bits of the state word. The renderer picks animations and lights from it. */
export const Behaviour = {
  None: 0, Cruise: 1, Yield: 2, Signal: 3, Blocked: 4, Swerve: 5, Manoeuvre: 6, Parked: 7,
  Walk: 16, WaitCross: 17, Cross: 18, Idle: 19, Dodge: 20, Flee: 21, Cower: 22, Down: 23,
  Patrol: 32, Suspicious: 33, Chase: 34, Intercept: 35, Search: 36, Return: 37, Roadblock: 38,
  /** The vehicle stands and its crew is on foot: draw the seats empty. */ CrewOut: 39,
  Circle: 40, DiveWarning: 41, Dive: 42, Stunned: 43,
} as const;

/** Archetypes that Rust creates, in the order of its table. */
const SIM_ARCHETYPES: readonly ArchetypeKey[] = [
  'studentA', 'studentB', 'studentC', 'studentD', 'shopkeeper', 'resident', 'assistant', 'drone',
  'sedan', 'hatchback', 'taxi', 'suv', 'van', 'bus', 'shuttle', 'patrolCart', 'scooter', 'kickboard', 'eagle',
];

/** FNV-1a over index, kind and the sizes and speed in hundredths, as in crates/sim/src/archetype.rs. */
export function archetypeHash(): number {
  let h = 0x811c9dc5;
  const c = (v: number): number => Math.trunc(Math.fround(Math.fround(Math.fround(v) * 100) + 0.5));
  for (const key of SIM_ARCHETYPES) {
    const a = ARCHETYPES[key];
    for (const w of [a.index, a.kind, c(a.size[0]), c(a.size[1]), c(a.size[2]), c(a.maxSpeed)]) h = Math.imul(h ^ w, 0x01000193);
  }
  return h >>> 0;
}
export const ARCHETYPE_KEYS: ReadonlyMap<number, ArchetypeKey> = new Map(
  (Object.keys(ARCHETYPES) as ArchetypeKey[]).map((k) => [ARCHETYPES[k].index, k]),
);
