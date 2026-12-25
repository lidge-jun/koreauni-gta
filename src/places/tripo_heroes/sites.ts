import type { Surface } from '../../contracts/world.ts';

/** Models that stand in rooms of biz_inchon and hana_sci, in place of shapes that their builds leave out. The id of the stand names its light in generated/light.ts. */
export type RoomModel = 'inchon_statue' | 'kubs_elephant' | 'grand_piano';
/** A solid box in the frame of a stand: middle and half size, metres. */
export interface Block { at: readonly [x: number, y: number, z: number]; half: readonly [x: number, y: number, z: number] }
/**
 * One model on the map. Models stand with their middle on the origin, feet at y = 0 and their front towards +Z.
 * turn is the rotation about y in radians: the front then looks towards (sin turn, cos turn).
 */
export interface Stand {
  id: string; /** asset ids are tripo_heroes.<model>.lod0, .lod1 and .collision */ model: 'ku_tiger_statue' | 'ku_squirrel_statue' | 'korean_pojangmacha' | RoomModel;
  /** what the map calls the place; stands without a name are street furniture */ label: string | null;
  x: number; z: number; turn: number; /** metres above the ground in the middle */ lift: number;
  /** height of the feet in a room, metres on the map; null stands on the ground outside. In a room the building's own file stops people, and its lamps give the light. */ fixedY: number | null;
  /** boxes, or null for the collision mesh of the model */ solids: readonly Block[] | null; surface: Surface;
  /** metres from the camera */ near: number; gone: number;
  base: 'plinth' | 'bench' | null; /** sells after dark under its own light */ lit: boolean;
}

/** The squirrel statue is part of missions and of the snack ritual in public/content/map.json, all at this point. */
export const SQUIRREL = { x: -216, z: -124 } as const;
/** Towards the middle of 다람쥐길, which passes a metre north-east of the statue. */
const TO_PATH = 0.857;
/** Half length, half depth and height of the seat the squirrel sits on. */
export const BENCH = { half: 0.85, deep: 0.21, tall: 0.45, /** the statue sits near the left end */ off: 0.42 } as const;
/** Granite below the tiger, down into the slope, with one more step all around: the lawn falls away in front. */
export const PLINTH = { deep: 1.1, tread: 0.34, /** top of that step below the feet of the model */ drop: 0.005, /** The carved steps are 8 cm deep, too narrow for feet: people walk on one step of this height, set back by this much. */ step: 0.33, back: 0.11 } as const;

const cart = (id: string, x: number, z: number, turn: number): Stand => ({
  id, model: 'korean_pojangmacha', label: null, x, z, turn, lift: 0.02, fixedY: null, solids: [{ at: [0, 0.52, 0], half: [0.95, 0.52, 0.52] }], surface: 'stone', near: 32, gone: 170, base: null, lit: true,
});
const inRoom = (model: RoomModel, x: number, y: number, z: number, turn: number, near: number, gone: number, id: string = model): Stand => ({ id, model, label: null, x, z, turn, lift: 0, fixedY: y, solids: [], surface: 'stone', near, gone, base: null, lit: false });
/** Half a metre behind the keyboard of the old shape, whose bench stood nearer. */
const HANA_PIANO = ((): { x: number; z: number; turn: number } => { const yaw = 0.541059, own = Math.PI / 2 + 0.25, x = -48.4 - 0.5 * Math.sin(own), z = -29.9 - 0.5 * Math.cos(own); return { x: -673 + x * Math.cos(yaw) + z * Math.sin(yaw), z: 386.835 - x * Math.sin(yaw) + z * Math.cos(yaw), turn: own + yaw }; })();
export const STANDS: readonly Stand[] = [
  // 호상 stands on the way from 서관 to 대강당 and looks at the campus road.
  { id: 'ku_tiger_statue', model: 'ku_tiger_statue', label: '호상', x: -216, z: 22.5, turn: 0.79, lift: 0.02, fixedY: null, solids: null, surface: 'stone', near: 48, gone: 480, base: 'plinth', lit: false },
  // The bench keeps clear of the path, so it stands 0.3 m behind the point of the missions.
  { id: 'ku_squirrel_statue', model: 'ku_squirrel_statue', label: '다람쥐 동상', x: SQUIRREL.x - 0.3 * Math.sin(TO_PATH), z: SQUIRREL.z - 0.3 * Math.cos(TO_PATH), turn: TO_PATH, lift: 0.04, fixedY: null, solids: [{ at: [BENCH.off, BENCH.tall / 2, 0], half: [BENCH.half, BENCH.tall / 2, BENCH.deep] }, { at: [0, BENCH.tall + 0.24, 0], half: [0.28, 0.24, 0.13] }], surface: 'stone', near: 22, gone: 150, base: 'bench', lit: false },
  cart('pojangmacha_chamsari', -407, 404, -Math.PI / 2),
  cart('pojangmacha_ogeori', -457.5, 516, 2.62),
  // Behind the edge of the paving, which is higher than the asphalt and would swallow the front wheels.
  cart('pojangmacha_jeonghu', -331, 196.05, 0),
  // 인촌 김성수 in the lobby of 인촌기념관, seen through its doors as well. The elephant and the piano of the KUBS Trading Zone are in the basement.
  inRoom('inchon_statue', -294.737, 24, -164.294, 0.8337, 24, 110),
  inRoom('kubs_elephant', 104.217, 10.23, -278.585, 2.5313, 24, 60),
  inRoom('grand_piano', 97.572, 10.2, -287.354, -1.2303, 20, 60),
  // The stage of the lounge on the lower floor of 하나스퀘어, open towards the hall.
  inRoom('grand_piano', HANA_PIANO.x, 2.36, HANA_PIANO.z, HANA_PIANO.turn, 20, 60, 'grand_piano_hana'),
];
/** A point of a stand's frame on the map. */
export const toGame = (q: Pick<Stand, 'x' | 'z' | 'turn'>, x: number, z: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn); return [q.x + x * c + z * s, q.z - x * s + z * c]; };
