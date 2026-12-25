import { EntityKind } from './entity.ts';

export interface Archetype {
  /** Stable number used in the simulation buffer. Never reuse or renumber. */ index: number;
  kind: EntityKind;
  /** metres: length (forward), width, height */ size: readonly [number, number, number];
  massKg: number;
  /** m/s */ maxSpeed: number;
  label: string;
}
const a = (index: number, kind: EntityKind, l: number, w: number, h: number, massKg: number, maxSpeed: number, label: string): Archetype =>
  ({ index, kind, size: [l, w, h], massKg, maxSpeed, label });

export const ARCHETYPES = {
  player: a(1, EntityKind.Player, 0.4, 0.5, 1.74, 70, 7.2, '주인공'),
  studentA: a(10, EntityKind.Ped, 0.4, 0.5, 1.74, 70, 5, '학생'),
  studentB: a(11, EntityKind.Ped, 0.4, 0.5, 1.62, 58, 5, '학생'),
  studentC: a(12, EntityKind.Ped, 0.4, 0.5, 1.78, 74, 5, '학생'),
  studentD: a(13, EntityKind.Ped, 0.4, 0.5, 1.6, 55, 5, '학생'),
  shopkeeper: a(14, EntityKind.Ped, 0.4, 0.5, 1.68, 68, 4, '상인'),
  resident: a(15, EntityKind.Ped, 0.4, 0.5, 1.65, 64, 3, '주민'),
  assistant: a(20, EntityKind.Pursuer, 0.4, 0.5, 1.75, 72, 5.4, '조교'),
  drone: a(21, EntityKind.Pursuer, 0.8, 0.8, 0.3, 6, 14, '순찰 드론'),
  sedan: a(30, EntityKind.Vehicle, 4.9, 1.86, 1.47, 1500, 28, '세단'),
  hatchback: a(31, EntityKind.Vehicle, 4.1, 1.76, 1.49, 1200, 26, '해치백'),
  taxi: a(32, EntityKind.Vehicle, 4.9, 1.86, 1.62, 1550, 28, '택시'),
  suv: a(33, EntityKind.Vehicle, 4.8, 1.92, 1.72, 1900, 27, 'SUV'),
  van: a(34, EntityKind.Vehicle, 5.2, 2.0, 2.0, 2200, 26, '승합차'),
  bus: a(35, EntityKind.Vehicle, 11, 2.5, 3.3, 11000, 18, '버스'),
  shuttle: a(36, EntityKind.Vehicle, 8, 2.3, 2.9, 7000, 19, '셔틀버스'),
  ambulance: a(37, EntityKind.Vehicle, 5.6, 2.0, 2.7, 3000, 27, '훈련용 구급차'),
  patrolCart: a(38, EntityKind.Vehicle, 2.6, 1.3, 1.9, 550, 14, '순찰 카트'),
  scooter: a(40, EntityKind.Vehicle, 1.95, 0.75, 1.1, 120, 17, '배달 스쿠터'),
  kickboard: a(41, EntityKind.Vehicle, 1.2, 0.5, 1.2, 20, 8.5, '킥보드'),
  resurfacer: a(42, EntityKind.Vehicle, 4.0, 2.1, 2.2, 3500, 5, '정빙기'),
  tiger: a(50, EntityKind.Animal, 2.6, 0.75, 1.25, 260, 19, '호랑이'),
  eagle: a(60, EntityKind.Boss, 7, 14, 4, 2500, 24, '수리-9'),
  officeChair: a(70, EntityKind.Prop, 0.65, 0.65, 1.1, 15, 16, '사무용 의자'),
} as const satisfies Record<string, Archetype>;
export type ArchetypeKey = keyof typeof ARCHETYPES;
