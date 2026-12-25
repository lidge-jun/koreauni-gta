import type { ActivityKind } from '../kit.ts';
import { clock, library, pool, quietErrand } from './campus.ts';
import { chase } from './chase.ts';
import { delivery } from './delivery.ts';
import { ambulance, shuttle, team } from './drive.ts';
import { hockey } from './hockey.ts';
import { resurfacer } from './ice.ts';
import { race } from './race.ts';
import { chair, cheer, eagle, graduation } from './show.ts';
import { kettle, shop, train } from './street.ts';
import { tiger } from './tiger.ts';
import { script } from '../script/run.ts';

/** Rules by name. public/content/activities.json chooses one of these and fills in places, times and lines. */
export const KINDS: Readonly<Record<string, ActivityKind>> = { race, delivery, chase, tiger, ambulance, resurfacer, pool, library, shuttle, shop, chair, clock, eagle, train, kettle, cheer, team, quiet: quietErrand, hockey, graduation, script };
