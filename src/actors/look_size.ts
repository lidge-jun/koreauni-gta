import { DYES, DYES_AT } from './person_model.ts';

/** uint values per person: two words of part bits, the second colour with the face in its top byte, then one packed colour per dye. */
export const LOOK = DYES_AT + DYES;
