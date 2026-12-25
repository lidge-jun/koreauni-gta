import { site as anamWall } from './generated/anam_wall.ts';
import { site as beophu } from './generated/beophu.ts';
import { site as bugaksanGate } from './generated/bugaksan_gate.ts';
import { site as haesong } from './generated/haesong.ts';
import { site as jeonghu } from './generated/jeonghu.ts';
import { site as scienceNorth } from './generated/science_north.ts';
import { site as scienceSouth } from './generated/science_south.ts';
import type { GateSite } from './site.ts';

export const SITES: readonly GateSite[] = [jeonghu, beophu, haesong, anamWall, bugaksanGate, scienceSouth, scienceNorth];
