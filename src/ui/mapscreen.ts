import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { MAX_STARS } from '../gameplay/anam_speed_traps/catalog.ts';
import { arrow, doorSeal, drawRoute, MAP, pin, seal, type Carto } from './carto.ts';
import { h, icon } from './dom.ts';
import { distance, HALL_KIND, MARKER_KINDS, streetName } from './format.ts';
import { buildingName, hallOfBuilding, layOut, nearestDoor, overlaps, type Box, type HallMark, type Laid } from './halls.ts';
import { mapPois, plain, POI_GROUPS, search, statesIn, type MapPoi, type PoiGroup, type PoiKind, type PoiState } from './map_pois.ts';
import { doorstep } from './portal.ts';
import type { Guide } from './waypoint.ts';

type Kind = HudState['markers'][number]['kind'];
const KINDS = Object.keys(MARKER_KINDS) as Kind[];
/** Ticks of the markers in pairs, the long names on the left. */
const TICKS: readonly Kind[] = [...new Set<Kind>(['objective', 'activity', 'tiger', 'shop', 'kiosk', 'hospital', ...KINDS])];
const MAX = 5;
/** Size of a mark and height of a name on the sheet, pixels. */
const SEAL = 22, LINE = 18;
/** Pixels per metre from which places carry their names. */
const NAMED: Readonly<Record<PoiKind, number>> = { photo: 1.1, stop: 1.9, exit: 1.9, stall: 1.1, speed: 1.1, board: 1.5, cafe: 1.5, study: 1.5, press: 1.9, sport: 1.1, shuttle: 1.5, view: 1.1, quiz: 1.5, club: 1.1, bike: 1.5, patio: 1.9, runclub: 1.1, truck: 1.1, history: 1.5, busking: 1.1, cat: 1.5, delivery: 1.1, drift: 1.1, arena: 1.1, coffee: 1.5, payphone: 1.9, taxi: 1.1, photo_frame: 1.1, mural: 1.5 };
/** Kinds that look for room on the sheet after all others, so that no seal or name from before gives way to one of them. */
const LAST: ReadonlySet<PoiKind> = new Set(['history', 'busking', 'cat', 'delivery']);
/** Kinds that came to the map later still. They are painted with the rest and take only the room that every other seal and name of their layer has left. */
const NEWEST: ReadonlySet<PoiKind> = new Set(['drift', 'arena', 'coffee', 'payphone', 'taxi', 'photo_frame', 'mural']);
/** Pixels per metre from which a seal with no room beside its place may move aside by two widths. Further out that would be too many metres. */
const ROOMY = 1.1, ASIDE = [[0, 0], [0, -1], [1, 0], [-1, 0], [0, 1]] as const;
/** Milliseconds between two looks at the progress in the saved game, and most results of a search. */
const STAMPS_MS = 1000, RESULTS = 40;
/** Pixels of one step of a wheel that counts in lines. */
const WHEEL_LINE = 33;
const CREAM = '#f6f1e7', INK = '#1a1715', CRIMSON = '#8b0029', GOLD = '#b98a2b';
/** Drawings on a square of 24, for the seals on the sheet and the glyphs beside it. Holes follow the even-odd rule. */
const CAMERA = 'M4 7h3.4l1.5-2.4h6.2L16.6 7H20a1.6 1.6 0 0 1 1.6 1.6v9A1.6 1.6 0 0 1 20 19.2H4a1.6 1.6 0 0 1-1.6-1.6v-9A1.6 1.6 0 0 1 4 7Zm8 1.7a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8Zm0 2.1a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z';
const BUS = 'M6.6 3.6h10.8a2.4 2.4 0 0 1 2.4 2.4v11.4h-1.6v1.4a1.4 1.4 0 0 1-2.8 0v-1.4H8.6v1.4a1.4 1.4 0 0 1-2.8 0v-1.4H4.2V6a2.4 2.4 0 0 1 2.4-2.4Zm-.3 3v5h11.4v-5ZM7.5 13.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm9 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z';
const STALL = 'M4.4 3.8h15.2l2 5.4a2.7 2.7 0 0 1-1.8 2.6v8.4h-2.2v-2.4H6.4v2.4H4.2v-8.4a2.7 2.7 0 0 1-1.8-2.6Zm2 8.2v3.6h11.2V12a3 3 0 0 1-2.8-1 3.4 3.4 0 0 1-5.6 0 3 3 0 0 1-2.8 1Z';
const GAUGE = 'M12 4.2A9.8 9.8 0 0 0 2.2 14c0 1.9.5 3.6 1.4 5.2h16.8a9.8 9.8 0 0 0 1.4-5.2A9.8 9.8 0 0 0 12 4.2Zm5.4 4.6-3.2 6.4a2.5 2.5 0 1 1-1.8-1.4Z';
const NOTICES = 'M2.8 4h18.4v12.4h-2.6v4h-2.2v-4H7.6v4H5.4v-4H2.8ZM5 6.2v8h5.6v-8Zm7.6 0v2.2H19V6.2Zm0 4v4H19v-4Z';
const CUP = 'M4 8.4h13v1.4h1.4a3.4 3.4 0 0 1 0 6.8h-2A5.4 5.4 0 0 1 12 20H9a5 5 0 0 1-5-5Zm13 3.4v2.8h1.4a1.4 1.4 0 0 0 0-2.8ZM7 3.4h1.9v3.4H7Zm5 0h1.9v3.4H12Z';
const BOOK = 'M2.6 5.4c3.4-1 6.4-.7 8.5.9v13.2c-2.2-1.5-5.2-1.8-8.5-.9ZM21.4 5.4c-3.4-1-6.4-.7-8.5.9v13.2c2.2-1.5 5.2-1.8 8.5-.9Z';
const PAPER = 'M3 4.4h18v15.2H3Zm2.4 2.4v3h13.2v-3Zm0 5.2v5.2h5.6V12Zm7.6 0v1.8h5.6V12Zm0 3.4v1.8h5.6v-1.8Z';
const BALL = 'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4ZM11.2 4.9v6.3H4.9a7.2 7.2 0 0 1 6.3-6.3Zm1.6 0a7.2 7.2 0 0 1 6.3 6.3h-6.3ZM4.9 12.8h6.3v6.3a7.2 7.2 0 0 1-6.3-6.3Zm7.9 0h6.3a7.2 7.2 0 0 1-6.3 6.3Z';
const BINOCULARS = 'M6 4h3.8v2.6h4.4V4H18l3.4 10.2a4.7 4.7 0 1 1-8.2 3.4h-2.4a4.7 4.7 0 1 1-8.2-3.4ZM6.4 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Zm11.2 0a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Z';
const QUESTION = 'M12 2.6a5.9 5.9 0 0 0-6 5.8h3.2a2.8 2.8 0 1 1 4.3 2.4c-2 1.3-3.1 2.5-3.1 4.8h3.2c0-1.2.6-1.8 2-2.7A5.8 5.8 0 0 0 12 2.6Zm-1.7 15.2h3.4v3.4h-3.4Z';
const TENT = 'M12 2.6 22 8.4v2.4a2.5 2 0 0 1-5 0 2.5 2 0 0 1-5 0 2.5 2 0 0 1-5 0 2.5 2 0 0 1-5 0V8.4ZM3.2 14.2h2.2v6.6H3.2Zm15.4 0h2.2v6.6h-2.2ZM7.2 15.4h9.6v5.4H7.2Z';
const BIKE = 'M1,15.6c0,-2.5 2,-4.5 4.5,-4.5c0.6,0 1.1,0.1 1.6,0.3l1.4,-2.2l-0.6,-1.9h-1.7v-1.7h4.6v1.7l-1.2,0l0.4,1.4l5.3,0l-0.9,-2.5l0,0h-0.1v-1.7h3.8v1.7l-2.1,0l1.7,5.1c0.2,0 0.4,0 0.7,0c2.5,0 4.5,2 4.5,4.5c0,2.5 -2,4.5 -4.5,4.5c-2.5,0 -4.5,-2 -4.5,-4.5c0,-1.7 0.9,-3.2 2.3,-3.9l-0.3,-1l-3.7,5.4l-0.2,-0.1l-1.3,0.4l-1.7,-5.2l-0.7,1.1c0.9,0.8 1.5,2 1.5,3.4c0,2.5 -2,4.5 -4.5,4.5c-2.5,0 -4.5,-2 -4.5,-4.5zM14.4,10.2l-3.9,0l1.2,3.8zM5.5,12.9c-1.5,0 -2.7,1.2 -2.7,2.7c0,1.5 1.2,2.7 2.7,2.7c1.5,0 2.7,-1.2 2.7,-2.7c0,-0.7 -0.3,-1.3 -0.7,-1.8l-1.3,2.2l-1.4,-0.8l1.3,-2.2c-0.2,-0.1 -0.4,-0.1 -0.7,-0.1zM18.5,12.9c0,0 0,0 -0.1,0l0.8,2.4l-1.5,0.5l-0.8,-2.4c-0.7,0.5 -1.1,1.3 -1.1,2.2c0,1.5 1.2,2.7 2.7,2.7c1.5,0 2.7,-1.2 2.7,-2.7c0,-1.5 -1.2,-2.7 -2.7,-2.7z';
const PAPER_CUP = 'M7.6 2.8h8.8l.8 2.4h1.6v2.6H5.2V5.2h1.6ZM6 9.2h12l-1.2 12H7.2Zm2.3 3.2.4 4.6h6.6l.4-4.6Z';
const STOPWATCH = 'M9.4 1.6h5.2v2.2h-1.5v1.7a8.2 8.2 0 1 1-2.2 0V3.8H9.4ZM12 7.8a5.8 5.8 0 1 0 0 11.6 5.8 5.8 0 0 0 0-11.6ZM11 9.2h2v3.7l2.7 2-1.2 1.6L11 13.9ZM19.1 4.9l2 2-1.6 1.6-2-2Z';
const TRUCK = 'M2.8 2.6h10.8l1.6 4a1.75 1.75 0 0 1-3.5 0 1.75 1.75 0 0 1-3.5 0 1.75 1.75 0 0 1-3.5 0 1.75 1.75 0 0 1-3.5 0ZM1.8 9.6h1.8v3.6h9.2V9.6h2.4V8.2h3.2l4.2 5v5.4h-1.8a2.6 2.6 0 0 1-5.2 0H9.4a2.6 2.6 0 0 1-5.2 0H1.8ZM16.8 9.9v3.3h3.6l-2.6-3.3Z';
const PLAQUE = 'M2 3.4h20v17.2H2Zm1.9 1.9v13.4h16.2V5.3ZM5.8 8.2c2.1-.6 4-.4 5.4.5v7.8c-1.4-.9-3.3-1.1-5.4-.5ZM18.2 8.2c-2.1-.6-4-.4-5.4.5v7.8c1.4-.9 3.3-1.1 5.4-.5Z';
const GUITAR = 'M10 1.8h4v3.4h-.9v4.2c2.2.1 3.7 1.5 3.7 3.2 0 1-.5 1.5-.5 2.1 0 .8 1.5 1.5 1.5 3.6 0 2.6-2.6 4.1-5.8 4.1s-5.8-1.5-5.8-4.1c0-2.1 1.5-2.8 1.5-3.6 0-.6-.5-1.1-.5-2.1 0-1.7 1.5-3.1 3.7-3.2V5.2H10ZM12 12.2a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8ZM9.6 18.2h4.8v1.4H9.6ZM18.3 2.2l3.7 1v2.2l-2.3-.6v4.4a1.9 1.6 0 1 1-1.4-1.5Z';
const CAT = 'M3.8 2.8 8.7 6.3a10.4 10.4 0 0 1 6.6 0L20.2 2.8v9.7c0 4.9-3.6 8.5-8.2 8.5s-8.2-3.6-8.2-8.5ZM8.7 10.2a1.5 2 0 1 0 0 4 1.5 2 0 0 0 0-4Zm6.6 0a1.5 2 0 1 0 0 4 1.5 2 0 0 0 0-4ZM10.5 15.6h3L12 17.5Z';
const SCOOTER = 'M2.4 2.8h8.4v7.4H2.4Zm2.2 2v1.4h4V4.8ZM2.4 11.6h9.4v2.9h2.7l1.9-4.9-.9-3.2h-2V4.4h3.6l3 9.6a4.5 4.5 0 0 0-4.9 3.6H10.6a4.5 4.5 0 0 0-8.2-2.4ZM6.2 15.2a2.9 2.9 0 1 0 0 5.8 2.9 2.9 0 0 0 0-5.8Zm0 1.8a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2ZM19.4 15.2a2.9 2.9 0 1 0 0 5.8 2.9 2.9 0 0 0 0-5.8Zm0 1.8a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Z';
const FLAG = 'M2.6 1.8h2.2v20.4H2.6ZM6 3h5.2v4H6ZM16.4 3h5.2v4h-5.2ZM11.2 7h5.2v4h-5.2ZM6 11h5.2v4H6ZM16.4 11h5.2v4h-5.2Z';
const STADIUM = 'M4.4 1.4 9 3.1 6 4.7V8H4.4ZM15.8 1.4l4.6 1.7-3 1.6V8h-1.6ZM12 6.6c5.8 0 10.4 2 10.4 4.6S17.8 15.8 12 15.8 1.6 13.8 1.6 11.2 6.2 6.6 12 6.6Zm0 2.2c-4 0-7 1.1-7 2.4s3 2.4 7 2.4 7-1.1 7-2.4-3-2.4-7-2.4ZM1.8 14.6c1.2 1.2 3 2 5.2 2.5v4.3c-2.5-.5-4.4-1.4-5.2-2.6ZM9 17.5c2 .2 4 .2 6 0v4.3c-2 .2-4 .2-6 0ZM22.2 14.6c-1.2 1.2-3 2-5.2 2.5v4.3c2.5-.5 4.4-1.4 5.2-2.6Z';
const KIOSK = 'M3.4 2.4h17.2l1.8 5.4H1.6ZM3 9.2h2v9.4h14V9.2h2v12.4H3ZM8 10h7.2v1.2h.8a2.1 2.1 0 0 1 0 4.2h-1a3 3 0 0 1-2.4 1.6h-2A2.8 2.8 0 0 1 8 14.2ZM15.2 12.4v1.8h.7a.9.9 0 0 0 0-1.8Z';
const PAYPHONE = 'M2.8 1.2h18.4v3.6H2.8ZM4.2 6.2h15.6v16.6H4.2ZM7.2 8.6c-.4 6.6 3.2 11.4 9.6 11.6v-3.8l-3.2-1-1.2 1.2a7.6 7.6 0 0 1-2.2-3.4l1.4-1-.6-3.6Z';
const LENS = 'M10.5 3.5a7 7 0 1 0 4.2 12.6l4.6 4.6 1.8-1.8-4.6-4.6A7 7 0 0 0 10.5 3.5Zm0 2.4a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2Z';
const TAXI = 'M9.4 2.4h5v2.4h-5ZM7.4 5.8h8.4l3.2 4.6 3.4 1v6h-1.9a2.7 2.7 0 0 1-5.4 0H8.9a2.7 2.7 0 0 1-5.4 0H1.6v-5.8l2.8-1.2ZM8.4 7.6 6.6 10.6h4.2V7.6ZM12.6 7.6v3h4.2l-2-3Z';
const ARCH = 'M2.2 21.4V10.8a9.8 9 0 0 1 19.6 0v10.6h-3.6V11a6.2 5.8 0 0 0-12.4 0v10.4ZM12 9.4a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6ZM8 21.4v-2.6a4 3.6 0 0 1 8 0v2.6Z';
const ROLLER = 'M2.4 2.8h15v5.8h-15ZM18.6 4.4h3v7.4h-8v2h1.4v7.8h-4.2v-7.8h.8V9.8h8V6.4h-1Z';
/** Drawing of each kind, null for an exit, which shows its number. Landmarks and what belongs to the campus have square seals, the rest round ones. What is still to do at night is crimson like a landmark. */
const DRAWN: Readonly<Record<PoiKind, string | null>> = { photo: CAMERA, exit: null, stop: BUS, stall: STALL, speed: GAUGE, board: NOTICES, cafe: CUP, study: BOOK, press: PAPER, sport: BALL, shuttle: BUS, view: BINOCULARS, quiz: QUESTION, club: TENT, bike: BIKE, patio: PAPER_CUP, runclub: STOPWATCH, truck: TRUCK, history: PLAQUE, busking: GUITAR, cat: CAT, delivery: SCOOTER, drift: FLAG, arena: STADIUM, coffee: KIOSK, payphone: PAYPHONE, taxi: TAXI, photo_frame: ARCH, mural: ROLLER };
const ROUND: ReadonlySet<PoiKind> = new Set(['exit', 'stop', 'stall', 'speed']), RED: ReadonlySet<PoiKind> = new Set(['photo', 'stall', 'speed']);

const STYLE_ID = 'ku-map-explorer';
const CSS = `
:where(.mapscreen) .mx-find{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:.6em;min-height:2.5em;padding:0 .75em;background:var(--card,#f6f1e7);border:1px solid #1a1715;border-bottom:.18em solid #8b0029;color:#1a1715;cursor:text}
:where(.mapscreen) .mx-find:focus-within{outline:.16em solid #8b0029;outline-offset:.1em}
:where(.mapscreen) .mx-find input{appearance:none;width:100%;min-width:0;height:2.3em;padding:0;border:0;border-radius:0;background:none}
:where(.mapscreen) .mx-find input.mx-text{outline:none}
:where(.mapscreen) .mx-find input::placeholder{color:#1a1715;opacity:.66}
:where(.mapscreen) .mx-find input::-webkit-search-cancel-button{appearance:none;width:.85em;height:.85em;background:#1a1715;clip-path:polygon(14% 0,50% 36%,86% 0,100% 14%,64% 50%,100% 86%,86% 100%,50% 64%,14% 100%,0 86%,36% 50%,0 14%);cursor:pointer}
:where(.mapscreen) .mx-find svg{width:1.15em;height:1.15em}
:where(.mapscreen) .mx svg path,:where(.mapscreen) .mx-find svg path{fill:currentColor;fill-rule:evenodd}
:where(.mapscreen) .mx.glyph svg{width:1.3em;height:1.3em}
:where(.mapscreen) .mx.glyph[data-kind=photo]{background:#8b0029;color:#f6f1e7}
:where(.mapscreen) .mx.glyph[data-kind=photo][data-done]{background:#f6f1e7;color:#8b0029;box-shadow:inset 0 0 0 .15em #b98a2b}
:where(.mapscreen) .mx.glyph[data-kind=exit],:where(.mapscreen) .mx.glyph[data-kind=stop]{background:#1a1715;color:#f6f1e7;border-radius:50%}
:where(.mapscreen) .mx.glyph[data-tone=night]{background:#8b0029;color:#f6f1e7;border-radius:50%}
:where(.mapscreen) .mx.glyph[data-tone=campus]{background:#1a1715;color:#f6f1e7}
:where(.mapscreen) .mx.glyph[data-tone][data-done]{background:#f6f1e7;color:#8b0029;box-shadow:inset 0 0 0 .15em #b98a2b}
:where(.mapscreen) .mx.glyph[data-tone=campus][data-done]{color:#1a1715}
:where(.mapscreen) fieldset.mx-show{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:.7em;padding-inline:.6em}
:where(.mapscreen) .mx-show .tick.tick{gap:.42em}
:where(.mapscreen) .mx-show .mx-wide{grid-column:1/-1}
:where(.mapscreen) .mx-show .tick>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:where(.mapscreen) .mx-show .tick>small{white-space:nowrap}
:where(.mapscreen) .mx-show .tick.mx-wide[data-group=campus]{display:flex;flex-wrap:wrap;gap:0 .42em}
:where(.mapscreen) .mx-show .tick[data-group=campus]>i{flex:none}
:where(.mapscreen) .mx-show .tick[data-group=campus]>small{margin-left:auto}
:where(.mapscreen) .mx-tip{position:absolute;left:0;top:0;z-index:1;display:grid;gap:.1em;width:max-content;max-width:min(19em,calc(100% - 1em));padding:.5em .75em .55em;background:var(--card,#f6f1e7);border:1px solid #1a1715;border-bottom:.18em solid #8b0029;color:#1a1715;pointer-events:none}
:where(.mapscreen) .mx-tip[hidden]{display:none}
:where(.mapscreen) .mx-tip b[data-done]{color:#8b0029}
:where(.mapscreen) .mx-label small{display:block;line-height:1.3}
:where(.mapscreen) .mx-label i{font-style:normal;font-weight:600;color:#8b0029}
@media (max-height:900px){:where(.mapscreen) .mx-show .tick.tick{min-height:1.72em}}
@media (max-height:760px){:where(.mapscreen) .mx-show .tick.tick{min-height:1.5em}}
@media (max-width:640px){
:where(.mapscreen) aside.mx-side{grid-column:1/-1;height:58vh;height:58dvh;overflow-y:auto;gap:.5em;padding:.7em 1em;border-right:0;border-bottom:1px solid #1a1715}
:where(.mapscreen) div.mx-sheet{grid-column:1/-1;height:42vh;height:42dvh}
:where(.mapscreen) .mx-side header{display:flex;align-items:baseline;justify-content:space-between;gap:.8em}
:where(.mapscreen) .mx-side header h2{font-size:1.35em;white-space:nowrap}
:where(.mapscreen) .mx-side header .target{gap:.5em;margin:0;min-width:0}
:where(.mapscreen) fieldset.mx-show{column-gap:.6em;padding-inline:.5em}
:where(.mapscreen) .mx-show .tick.tick{min-height:1.6em;gap:.32em}
:where(.mapscreen) .mx-side ul.places{flex:1 0 5.6em}
:where(.mapscreen) .mx-show .mx-hall,:where(.mapscreen) .mx-show [data-group=photo12]{grid-column:auto;order:-1}
:where(.mapscreen) div.mx-sheet .zooms{right:.7em;top:.7em}
:where(.mapscreen) div.mx-sheet .titleblock{right:.7em;bottom:3.6em;max-width:calc(100% - 1.4em);font-size:.75em}
}
`;
/** The rules of this screen, once per page however often it is made. */
function dress(): void { if (document.getElementById(STYLE_ID)) return; const s = h('style', { id: STYLE_ID }); s.textContent = CSS; document.head.append(s); }

const seals = new Map<string, HTMLCanvasElement>();
/** Seal of a place. One that is done has a golden edge. Under the drawing of a speed camera stand its three stars, those already earned in gold. */
function poiSeal(p: MapPoi, state: PoiState | undefined, px: number): HTMLCanvasElement {
  const done = state?.done ?? false, stars = p.kind === 'speed' ? state?.stars ?? 0 : null, key = `${p.kind}:${p.number}:${done}:${stars}:${px}`; let c = seals.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d')!, e = px * 0.06, round = ROUND.has(p.kind), main = RED.has(p.kind) ? CRIMSON : INK, drawn = DRAWN[p.kind];
  const shape = (inset: number, colour: string): void => { g.fillStyle = colour; g.beginPath(); if (round) g.arc(px / 2, px / 2, px / 2 - inset, 0, Math.PI * 2); else g.roundRect(inset, inset, px - 2 * inset, px - 2 * inset, Math.max(0, px * 0.2 - inset)); g.fill(); };
  shape(0, CREAM); if (done) { shape(e * 0.5, GOLD); shape(e * 2.6, CREAM); } else shape(e, main);
  if (stars !== null) for (let i = 0; i < MAX_STARS; i++) { g.fillStyle = i < stars ? GOLD : done ? main : CREAM; g.globalAlpha = i < stars ? 1 : 0.45; g.beginPath(); g.arc(px * (0.5 + (i - 1) * 0.19), px * 0.79, px * 0.075, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1;
  g.fillStyle = done ? main : CREAM;
  if (drawn === null) { g.font = `600 ${Math.round(px * 0.62)}px "Plex KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.number ?? '', px / 2, px * 0.54); }
  else { const k = (px * (stars !== null ? 0.52 : done ? 0.6 : 0.68)) / 24; g.translate(px / 2 - 12 * k, px * (stars !== null ? 0.42 : 0.5) - 12 * k); g.scale(k, k); g.fill(new Path2D(drawn), 'evenodd'); }
  seals.set(key, c); return c;
}
const poiGlyph = (p: Pick<MapPoi, 'kind' | 'group' | 'number'>, done: boolean): HTMLElement => h('b.glyph.mx', { 'data-kind': p.kind, 'data-tone': p.group === 'night' || p.group === 'campus' ? p.group : null, 'data-done': done }, p.number ?? icon(DRAWN[p.kind] ?? BUS));

/** The same list with the kinds that came last at its end. */
const newestLast = <T>(list: readonly T[], of: (v: T) => object): T[] => { const newest = (v: T): boolean => { const o = of(v) as Partial<MapPoi>; return o.kind !== undefined && NEWEST.has(o.kind); }; return [...list.filter((v) => !newest(v)), ...list.filter(newest)]; };

/** One line of the list beside the sheet. */
interface Row { label: string; note?: string; mark?: string; /** further words the search finds it by */ words?: readonly string[]; /** metres from the player */ d: number; /** something to do at a place, listed after the places it ties with */ late?: boolean; glyph: () => HTMLElement; go: () => void }

/** The printed campus map: drag, zoom, tick what to show, and mark one destination. */
export class MapScreen {
  readonly root: HTMLElement; readonly #canvas = h<HTMLCanvasElement>('canvas', { tabindex: '0', role: 'application', 'aria-label': '캠퍼스 지도. 방향키로 움직이고 엔터로 목적지를 찍습니다.' });
  readonly #s: Services; readonly #carto: Carto; readonly #guide: Guide; readonly #shown = new Set<Kind>(KINDS); readonly #list = h('ul.places', null); readonly #target = h('p.target', null); readonly #scaleText = h('span', null); readonly #counts = new Map<Kind, HTMLElement>(); readonly #clear: HTMLButtonElement;
  #x = 0; #z = 0; #k = 1.1; #w = 0; #h = 0; #ratio = 1; #dirty = true; #cross = false; /** pointers that are down on the sheet, by their id: one drags, two pinch */ readonly #down = new Map<number, { x: number; y: number }>(); /** pixels since the first of them went down */ #moved = 0; #seen = ''; /** version of the guide and route of the game that the sheet shows */ #heard = -1; #led: HudState['route'] = null; readonly #halls: readonly HallMark[]; #open = true; /** Marks of the buildings as they were painted last, for the pointer. */ #laid: { m: HallMark; at: Laid['seal'] }[] = [];
  readonly #pois: readonly MapPoi[]; /** What there is to do on the campus starts unticked, so that the sheet opens as calm as before. */ readonly #groups = new Set<PoiGroup>(['photo12', 'transit']); #states: ReadonlyMap<string, PoiState> = new Map(); #looked = 0; #poiLaid: { p: MapPoi; at: Laid['seal'] }[] = [];
  readonly #poiCounts: Readonly<Record<PoiGroup, HTMLElement>> = { photo12: h('small', null), transit: h('small', null), night: h('small', null), campus: h('small', null) };
  readonly #tip = h('div.mx-tip', { 'aria-hidden': 'true' }); /** where the pointer is over the sheet */ #pointer: { x: number; y: number } | null = null; #told = '';
  /** What lies over the corners of the sheet. */ readonly #over: readonly HTMLElement[];
  readonly #find: HTMLInputElement; readonly #listName = h('h3', { 'aria-live': 'polite' }, '가까운 곳'); #first: Row | null = null;

  constructor(s: Services, carto: Carto, guide: Guide, halls: readonly HallMark[], close: () => void) {
    this.#halls = halls; this.#s = s; this.#carto = carto; this.#guide = guide; const places = mapPois(s.world); this.#pois = [...places.filter((p) => !LAST.has(p.kind)), ...places.filter((p) => LAST.has(p.kind))]; dress();
    const group = (k: PoiGroup, kind: PoiKind): HTMLElement => { const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: this.#groups.has(k), onchange: () => { if (input.checked) this.#groups.add(k); else this.#groups.delete(k); cue('toggle'); this.#dirty = true; this.#places(true); } }); return h('label.tick.mx-wide', { 'data-group': k }, input, h('i', null), poiGlyph({ kind, group: k, number: null }, false), h('span', null, POI_GROUPS[k]), this.#poiCounts[k]); };
    this.#find = h<HTMLInputElement>('input.mx-text', { type: 'search', placeholder: '장소·건물·명소 검색...', 'aria-label': '장소, 건물, 명소 검색', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', maxlength: 40, oninput: () => { this.#places(true); this.#list.scrollTop = 0; } });
    const box = (k: Kind): HTMLElement => { const n = h('small', null, '0'); this.#counts.set(k, n); const input = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { if (input.checked) this.#shown.add(k); else this.#shown.delete(k); cue('toggle'); this.#dirty = true; this.#places(true); } }); return h('label.tick', null, input, h('i', null), h('b.glyph', { 'data-kind': k }, MARKER_KINDS[k].glyph), h('span', null, MARKER_KINDS[k].label), n); };
    const doors = h<HTMLInputElement>('input', { type: 'checkbox', checked: true, onchange: () => { this.#open = doors.checked; cue('toggle'); this.#dirty = true; this.#places(true); } }), buildings = h('label.tick.mx-wide.mx-hall', null, doors, h('i', null), h('b.glyph', { 'data-kind': 'hall' }, HALL_KIND.glyph), h('span', null, HALL_KIND.label), h('small', null, String(halls.filter((q) => q.hall.rooms).length)));
    this.#clear = h<HTMLButtonElement>('button.plain', { type: 'button', onclick: () => { this.#mark(null); } }, '목적지 지우기');
    const zoom = (f: number, name: string, sign: string): HTMLElement => h('button.zoom', { type: 'button', 'aria-label': name, onclick: () => { this.zoom(f); } }, sign);
    const zooms = h('div.zooms', null, zoom(1.35, '확대', '+'), zoom(1 / 1.35, '축소', '-'), h('button.zoom.here', { type: 'button', onclick: () => { this.#home(); this.#hold(); } }, '내 위치')), titles = h('div.titleblock', null, h('div', null, h('span', null, '축척'), this.#scaleText), h('div', null, h('span', null, '출처'), h('span', null, '© OpenStreetMap contributors, Overture Maps'))); this.#over = [zooms, titles];
    this.root = h('div.screen.mapscreen', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '지도' },
      h('aside.mx-side', null, h('header', null, h('h2', null, '캠퍼스 안내도'), this.#target), h('fieldset.mx-show', null, h('legend', null, '표시'), buildings, ...TICKS.map(box), group('photo12', 'photo'), group('transit', 'stop'), group('night', 'stall'), group('campus', 'board')), h('label.mx-find', null, icon(LENS), this.#find), this.#listName, this.#list, h('div.row', null, this.#clear, h('button.main', { type: 'button', onclick: close }, '지도 접기'))),
      h('div.sheet.mx-sheet', null, this.#canvas, this.#tip, zooms, titles));
    const c = this.#canvas; this.#tip.hidden = true;
    // The other buttons of a mouse neither drag nor mark.
    c.addEventListener('pointerdown', (e) => { if (e.button) return; if (!this.#down.size) this.#moved = 0; this.#down.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (this.#down.size > 1) this.#moved = Infinity; c.setPointerCapture(e.pointerId); this.#cross = false; });
    c.addEventListener('pointermove', (e) => { const r = c.getBoundingClientRect(), d = this.#down.get(e.pointerId); this.#pointer = { x: e.clientX - r.x, y: e.clientY - r.y }; if (!d) { if (!this.#down.size) this.#tell(); return; } this.#slide(d, e.clientX, e.clientY, r); });
    c.addEventListener('pointerup', (e) => { if (!this.#down.delete(e.pointerId) || this.#down.size || this.#moved > 4) return; const r = c.getBoundingClientRect(); this.#pointer = { x: e.clientX - r.x, y: e.clientY - r.y }; this.#pick(e.clientX - r.x, e.clientY - r.y); });
    // A pointer can also go without being released: the browser takes a touch over, or another window comes to the front.
    for (const k of ['pointercancel', 'lostpointercapture'] as const) c.addEventListener(k, (e) => { this.#down.delete(e.pointerId); });
    c.addEventListener('contextrestored', () => { this.#dirty = true; });
    // A finger that lifts leaves as well. What it touched stays explained until the next touch.
    c.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') { this.#pointer = null; this.#tell(); } });
    c.addEventListener('wheel', (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); this.zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? WHEEL_LINE : e.deltaMode === 2 ? this.#h : 1) * 0.0014), e.clientX - r.x, e.clientY - r.y); }, { passive: false });
    c.addEventListener('focus', () => { this.#cross = c.matches(':focus-visible'); this.#dirty = true; }); c.addEventListener('blur', () => { this.#cross = false; this.#dirty = true; });
    // Made before src/ui/module.ts listens, so that it hears a key first: there M closes the map, and on a Korean keyboard M is ㅡ.
    addEventListener('keydown', this.#typing, true);
  }
  /** Keeps what is typed into the search away from the shortcuts of the game. Tab, up and down still move between the fields. */
  readonly #typing = (e: KeyboardEvent): void => {
    // The screen is put on the page in the moment it is made, so one that is not there has been taken away.
    if (!this.root.isConnected) { removeEventListener('keydown', this.#typing, true); return; }
    // Enter held down would mark and clear the same place many times a second.
    if (e.target === this.#canvas && e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.target !== this.#find) return; const composing = e.isComposing || e.keyCode === 229;
    if (!composing && (e.code === 'Tab' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || (e.code === 'Escape' && !this.#find.value))) return;
    e.stopImmediatePropagation(); if (composing) return;
    if (e.code === 'Escape') { e.preventDefault(); this.#find.value = ''; this.#places(true); cue('back'); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); if (!e.repeat) { if (this.#first) this.#first.go(); else if (this.#find.value) cue('error'); } }
  };
  /** Moves a pointer that is down. One takes the sheet along, two also scale it, so that what lies under the fingers stays there. */
  #slide(d: { x: number; y: number }, x: number, y: number, sheet: { x: number; y: number }): void {
    const other = [...this.#down.values()].find((q) => q !== d), dx = x - d.x, dy = y - d.y;
    if (other) {
      const before = Math.hypot(d.x - other.x, d.y - other.y), after = Math.hypot(x - other.x, y - other.y); d.x = x; d.y = y;
      this.#x -= dx / 2 / this.#k; this.#z -= dy / 2 / this.#k; if (before > 1 && after > 1) this.zoom(after / before, (x + other.x) / 2 - sheet.x, (y + other.y) / 2 - sheet.y); else this.#hold(); return;
    }
    this.#moved += Math.abs(dx) + Math.abs(dy); d.x = x; d.y = y; if (this.#moved > 4) { this.#x -= dx / this.#k; this.#z -= dy / this.#k; this.#hold(); }
  }
  /** Markers of the game that have a place. */
  #markers(): HudState['markers'] { return this.#s.hud.markers.filter((m) => Number.isFinite(m.position.x) && Number.isFinite(m.position.z)); }
  #home(): void { const p = this.#s.entities.get(this.#s.entities.playerId); if (p && Number.isFinite(p.position.x) && Number.isFinite(p.position.z)) { this.#x = p.position.x; this.#z = p.position.z; } }
  open(): void { this.#home(); this.#k = 1.25; this.#w = 0; this.#seen = ''; this.#dirty = true; this.#find.value = ''; this.#pointer = null; this.#down.clear(); this.#progress(); this.#places(true); this.#retarget(); }
  /** Reads what is done from the saved game. Returns whether it changed. */
  #progress(): boolean {
    this.#looked = performance.now(); const now = statesIn(this.#s.save), before = this.#states, same = [...now].every(([id, v]) => { const old = before.get(id); return old !== undefined && old.done === v.done && old.text === v.text; }); if (same) return false;
    this.#states = now; this.#dirty = true; const of = (group: PoiGroup, kind?: PoiKind): MapPoi[] => this.#pois.filter((p) => p.group === group && (!kind || p.kind === kind)), done = (list: readonly MapPoi[]): string => `${list.filter((p) => now.get(p.id)?.done).length}/${list.length}`;
    const cameras = of('night', 'speed'), stars = cameras.reduce((sum, p) => sum + (now.get(p.id)?.stars ?? 0), 0), put = (k: PoiGroup, text: string): void => { this.#poiCounts[k].textContent = text; };
    put('photo12', done(of('photo12'))); put('transit', String(of('transit').length)); put('night', `시식 ${done(of('night', 'stall'))} · ★${stars}/${cameras.length * MAX_STARS}`); put('campus', `부스 ${done(of('campus', 'club'))} · 전망 ${done(of('campus', 'view'))} · 열람 ${done(of('campus', 'board'))}`); return true;
  }
  get focused(): boolean { return document.activeElement === this.#canvas; }
  /** Moves the sheet by a share of its size. */
  pan(dx: number, dy: number): void { if (!Number.isFinite(dx) || !Number.isFinite(dy)) return; this.#cross = true; this.#x += dx * 70 / this.#k; this.#z += dy * 70 / this.#k; this.#hold(); }
  zoom(f: number, px = this.#w / 2, py = this.#h / 2): void { if (!(f >= 0) || !Number.isFinite(px) || !Number.isFinite(py)) return; const wx = this.#x + (px - this.#w / 2) / this.#k, wz = this.#z + (py - this.#h / 2) / this.#k; this.#k = Math.min(MAX, Math.max(this.#least(), this.#k * f)); this.#x = wx - (px - this.#w / 2) / this.#k; this.#z = wz - (py - this.#h / 2) / this.#k; this.#hold(); }
  confirm(): void { this.#pick(this.#w / 2, this.#h / 2); }
  /** Smallest scale at which the map still covers the whole sheet. */
  #least(): number { const b = this.#s.world.bounds; return Math.max(this.#w / (b.maxX - b.minX), this.#h / (b.maxZ - b.minZ)); }
  #hold(): void { this.#k = Math.max(this.#k, this.#least()); const b = this.#s.world.bounds, fit = (v: number, a: number, c: number, view: number): number => (c - a <= view ? (a + c) / 2 : Math.min(c - view / 2, Math.max(a + view / 2, v))); this.#x = fit(this.#x, b.minX, b.maxX, this.#w / this.#k); this.#z = fit(this.#z, b.minZ, b.maxZ, this.#h / this.#k); this.#dirty = true; }
  /** The place whose seal a click here means. Of two seals side by side the one closer to the pointer counts, whether of a place, a marker or a door. */
  #sealAt(px: number, py: number): { p: MapPoi; at: Laid['seal'] } | null {
    const off = (at: Laid['seal']): number => Math.max(Math.abs(at[0] - px), Math.abs(at[1] - py)), least = (d: number[]): number => Math.min(Infinity, ...d.filter((v) => v <= SEAL / 2 + 4)), x = this.#x + (px - this.#w / 2) / this.#k, z = this.#z + (py - this.#h / 2) / this.#k;
    const poi = this.#poiLaid.map((q) => ({ q, d: off(q.at) })).filter((v) => v.d <= SEAL / 2 + 4).sort((a, b) => a.d - b.d)[0]; if (!poi) return null;
    const markers = this.#markers().filter((m) => this.#shown.has(m.kind)).map((m) => Math.hypot(m.position.x - x, m.position.z - z) * this.#k);
    return poi.d <= least([...markers, ...(this.#open ? this.#laid.map((v) => off(v.at)) : [])]) ? poi.q : null;
  }
  /** Says beside the pointer what the seal under it is: its name, what it offers and what the saved game knows about it. */
  #tell(): void {
    const at = this.#pointer, hit = at && this.#sealAt(at.x, at.y), tip = this.#tip; tip.hidden = !hit; if (!hit) return; const { p } = hit, state = this.#states.get(p.id), key = `${p.id}:${state?.text ?? ''}`;
    if (key !== this.#told) { this.#told = key; tip.replaceChildren(h('strong', null, p.name), h('small', null, p.note), ...(state ? [h('b', { 'data-done': state.done }, `${state.text}${state.done ? ' ✓' : ''}`)] : [])); }
    const w = tip.offsetWidth, height = tip.offsetHeight, x = Math.max(8, Math.min(this.#w - w - 8, hit.at[0] - w / 2)), above = hit.at[1] - SEAL / 2 - 8 - height; tip.style.transform = `translate(${Math.round(x)}px,${Math.round(above >= 8 ? above : hit.at[1] + SEAL / 2 + 8)}px)`;
  }
  #pick(px: number, py: number): void {
    const x = this.#x + (px - this.#w / 2) / this.#k, z = this.#z + (py - this.#h / 2) / this.#k, reach = 20 / this.#k;
    const m = this.#markers().filter((q) => this.#shown.has(q.kind)).map((q) => ({ q, d: Math.hypot(q.position.x - x, q.position.z - z) })).filter((v) => v.d < reach).sort((a, b) => a.d - b.d)[0]?.q;
    const poi = this.#sealAt(px, py)?.p; if (poi) { this.#head(poi.name, poi); return; }
    if (m) { this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); return; }
    const t = this.#guide.target; if (t && Math.hypot(t.x - x, t.z - z) < reach) { this.#mark(null); return; }
    const seen = this.#open ? this.#laid.find((q) => Math.max(Math.abs(q.at[0] - px), Math.abs(q.at[1] - py)) <= SEAL / 2 + 4)?.m : undefined; if (seen) { this.#lead(seen); return; }
    // A click anywhere on such a building means its door.
    const b = this.#s.world.buildingAt(x, z), into = b && hallOfBuilding(b.id), door = into && this.#halls.find((q) => q.hall === into); if (door) { this.#lead(door); return; } const road = this.#s.world.nearestRoad(x, z, { maxDistance: 25 });
    this.#mark({ x, z, label: (b && buildingName(b)) ?? (road?.name ? streetName(road.name) : '찍은 곳') });
  }
  /** Marks the door of a building that is closest to the player. */
  #lead(m: HallMark): void { const p = this.#s.entities.get(this.#s.entities.playerId)?.position ?? m; this.#mark({ ...nearestDoor(m, p.x, p.z), label: m.hall.name }); }
  /** Marks a place. No way leads into a closed building, so what lies inside the outline of one is marked at the street beside it, where its portal would stand. */
  #head(label: string, at: { x: number; z: number }): void { this.#mark({ ...doorstep(this.#s.world, { x: at.x, z: at.z, label }, null), label }); }
  /** A destination lies on the map, or no way could lead there. */
  #mark(w: { x: number; z: number; label: string } | null): void {
    if (w && !(Number.isFinite(w.x) && Number.isFinite(w.z))) { cue('error'); return; }
    const b = this.#s.world.bounds; cue(w ? 'select' : 'back'); this.#guide.set(w && { ...w, x: Math.min(b.maxX, Math.max(b.minX, w.x)), z: Math.min(b.maxZ, Math.max(b.minZ, w.z)) }); this.#retarget(); this.#dirty = true;
  }
  #retarget(): void {
    const t = this.#guide.target, r = this.#guide.route; this.#heard = this.#guide.version;
    // A button that is switched off lets go of the focus, and the keyboard would have to start over.
    if (!t && document.activeElement === this.#clear) this.#canvas.focus({ preventScroll: true });
    this.#clear.disabled = t === null; let m = 0; if (r) for (let i = 1; i < r.length; i++) m += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    this.#target.replaceChildren(t ? `목적지 ${t.label}` : '지도를 눌러 목적지 표시', h('b', null, t ? (r ? distance(m) : '이어지는 길 없음') : ''));
  }
  #places(force = false): void {
    const p = this.#s.entities.get(this.#s.entities.playerId), all = this.#markers(), key = all.map((m) => [m.id, m.kind, m.label, Math.round(m.position.x), Math.round(m.position.z)].join()).join(';'); if (!force && key === this.#seen) return; if (key !== this.#seen) this.#dirty = true; this.#seen = key;
    for (const k of KINDS) this.#counts.get(k)!.textContent = String(all.filter((m) => m.kind === k).length);
    const away = (x: number, z: number): number => (p ? Math.hypot(x - p.position.x, z - p.position.z) : 0), show = (x: number, z: number): void => { this.#x = x; this.#z = z; this.#hold(); };
    const markers = all.map((m) => ({ kind: m.kind, row: { label: m.label, words: [MARKER_KINDS[m.kind].label], d: away(m.position.x, m.position.z), glyph: () => h('b.glyph', { 'data-kind': m.kind }, MARKER_KINDS[m.kind].glyph), go: () => { show(m.position.x, m.position.z); this.#mark({ x: m.position.x, z: m.position.z, label: m.label }); } } as Row })).sort((a, b) => a.row.d - b.row.d);
    const halls = (): Row[] => this.#halls.map((m) => ({ label: m.hall.name, words: [HALL_KIND.label], d: Math.min(...m.doors.map((q) => away(q.x, q.z))), glyph: () => h('b.glyph', { 'data-kind': m.hall.rooms ? 'hall' : 'gate' }, HALL_KIND.glyph), go: () => { show(m.x, m.z); this.#lead(m); } }));
    const pois = (group?: ReadonlySet<PoiGroup>): Row[] => this.#pois.filter((p) => !group || group.has(p.group)).map((p) => { const state = this.#states.get(p.id), done = state?.done ?? false; return { label: p.name, note: state ? `${p.note} · ${state.text}` : p.note, mark: done ? '✓' : undefined, words: p.words, late: p.group === 'night' || p.group === 'campus', d: away(p.x, p.z), glyph: () => poiGlyph(p, done), go: () => { show(p.x, p.z); this.#head(p.name, p); } }; });
    const query = this.#find.value, asked = plain(query) !== '';
    // A search looks everywhere, also at what is not ticked.
    const rows = asked ? search([...markers.map((m) => m.row), ...halls(), ...pois(), ...this.#named(away, show)], query).slice(0, RESULTS)
      : [...markers.filter((m) => this.#shown.has(m.kind)).slice(0, 30).map((m) => m.row), ...(this.#open ? halls() : []), ...pois(this.#groups)].sort((a, b) => a.d - b.d);
    this.#first = asked ? rows[0] ?? null : null; this.#listName.textContent = asked ? `검색 결과 ${rows.length}곳` : '가까운 곳';
    const at = this.#list.matches(':focus-within') ? [...this.#list.children].findIndex((e) => e.contains(document.activeElement)) : -1, was = at < 0 ? '' : this.#list.children[at]!.textContent, top = this.#list.scrollTop;
    this.#list.replaceChildren(...(rows.length ? rows.map((q) => h('li', null, h('button.place', { type: 'button', onclick: q.go }, q.glyph(), h('span.mx-label', null, q.label, q.mark ? h('i', { 'aria-hidden': 'true' }, ` ${q.mark}`) : null, q.note ? h('small', null, q.note) : null), h('small', null, distance(q.d))))) : [h('li.empty', null, asked ? `'${query.trim()}'에 맞는 곳이 없습니다. 건물, 역, 셔틀, 전망대, 동아리, 러닝 크루, 푸드트럭, 따릉이, 역사 산책, 버스킹, 고양이, 배달, 드리프트, 체육시설, 커피 키오스크, 공중전화, 콜택시, 포토 아치, 벽화나 카페 이름으로 찾아 보세요.` : '표시할 곳이 없습니다. 위에서 종류를 켜거나 지도를 직접 눌러 주세요.')]));
    // The list was rebuilt under the focus: back to the same place, or to the line that took its seat.
    if (at >= 0) { const lines = [...this.#list.children]; (lines.find((e) => e.textContent === was) ?? lines[Math.min(at, lines.length - 1)])?.querySelector('button')?.focus({ preventScroll: true }); this.#list.scrollTop = top; }
  }
  /** Buildings, streets and parks that have a name on the sheet and no mark of their own. */
  #named(away: (x: number, z: number) => number, show: (x: number, z: number) => void): Row[] {
    const kept: Carto['labels'] = [];
    for (const l of this.#carto.labels) if (!l.hall && !kept.some((q) => q.text === l.text && Math.hypot(q.x - l.x, q.z - l.z) < 80)) kept.push(l);
    return kept.map((l) => ({ label: l.text, note: l.kind === 'building' ? '건물' : l.kind === 'road' ? '거리' : '녹지·시설', d: away(l.x, l.z), glyph: () => h('b.glyph', { 'data-kind': 'gate' }, l.kind === 'building' ? '건' : l.kind === 'road' ? '길' : '곳'), go: () => { show(l.x, l.z); this.#head(l.text, l); } }));
  }
  frame(): void {
    const c = this.#canvas, ratio = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, height = c.clientHeight; if (w <= 0 || height <= 0) return;
    if (w !== this.#w || height !== this.#h || ratio !== this.#ratio) { this.#w = w; this.#h = height; this.#ratio = ratio; c.width = Math.round(w * ratio); c.height = Math.round(height * ratio); this.#hold(); }
    this.#places(performance.now() - this.#looked > STAMPS_MS && this.#progress());
    // The guide lets go of a destination that was reached, and it finds new ways, also while the map is open.
    if (this.#heard !== this.#guide.version) { this.#retarget(); this.#dirty = true; } if (this.#led !== this.#s.hud.route) { this.#led = this.#s.hud.route; this.#dirty = true; }
    if (this.#dirty) { this.#dirty = false; this.#paint(); }
  }
  #paint(): void {
    const g = this.#canvas.getContext('2d'); if (!g) return; const q = this.#ratio, k = this.#k, W = this.#w, H = this.#h, sx = (x: number): number => (x - this.#x) * k + W / 2, sz = (z: number): number => (z - this.#z) * k + H / 2;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#dde1df'; g.fillRect(0, 0, W * q, H * q);
    const b = this.#s.world.bounds; g.setTransform(q, 0, 0, q, 0, 0); g.fillStyle = MAP.paper; g.fillRect(sx(b.minX), sz(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    g.save(); g.beginPath(); g.rect(sx(b.minX), sz(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k); g.clip();
    g.setTransform(q * k, 0, 0, q * k, q * (W / 2 - this.#x * k), q * (H / 2 - this.#z * k)); this.#carto.draw(g, k);
    const route = this.#s.hud.route ?? this.#guide.route; if (route) drawRoute(g, route, 0, 4.5 / k); g.restore();
    g.setTransform(q, 0, 0, q, 0, 0); g.strokeStyle = '#6a7276'; g.lineWidth = 1; g.strokeRect(sx(b.minX) + 0.5, sz(b.minZ) + 0.5, (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    // Names: large things first, never one over another.
    const used: Box[] = [], marks = this.#markers().filter((m) => this.#shown.has(m.kind)), size = SEAL;
    for (const m of marks) { const x = sx(m.position.x), y = sz(m.position.z); used.push([x - size / 2, y - size / 2, x + size / 2, y + size / 2]); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const seen = (p: { x: number; z: number }): boolean => { const x = sx(p.x), y = sz(p.z); return x > 0 && y > 0 && x < W && y < H; }, poiLaid: { p: MapPoi; at: Laid['seal'] }[] = [];
    const name = (text: string, at: readonly [number, number]): void => { g.lineWidth = 4; g.strokeStyle = '#f7f8f6'; g.strokeText(text, at[0], at[1]); g.fillStyle = MAP.ink; g.fillText(text, at[0], at[1]); };
    const inGroup = (group: PoiGroup): MapPoi[] => (this.#groups.has(group) ? this.#pois.filter((p) => p.group === group && seen(p)) : []);
    // With the campus layers ticked there are so many names that they would crowd out seals. Then every seal gets its place first, and the names take what is left.
    const kept = new Map<object, { at: Laid['seal']; box: Box }>(), crowded = this.#groups.has('night') || this.#groups.has('campus');
    // With the campus activities ticked a name that would run over the edge of the sheet, or under the arrow of the player, looks for another place or stays away. A seal, which is higher than a name, may stand there.
    const whole = this.#groups.has('campus'), metres = [20, 50, 100, 200, 500].find((m) => m * k > 70) ?? 500, bar = metres * k, p = this.#s.entities.get(this.#s.entities.playerId);
    // Nor does any other name go under the buttons and the scale, where nobody can read it.
    const over: Box[] = [...this.#over.map((e): Box => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight]), [18, H - 40, 30 + bar, H - 20], ...(whole && p ? [[sx(p.position.x) - 11, sz(p.position.z) - 11, sx(p.position.x) + 11, sz(p.position.z) + 11] as const] : [])];
    const within = (b: Box): boolean => (!whole || (b[0] >= 0 && b[1] >= 0 && b[2] <= W && b[3] <= H)) && !over.some((o) => overlaps(o, b)), rules = { size, line: LINE, fits: (b: Box) => b[2] > b[0] && (b[3] - b[1] > (size + LINE) / 2 || within(b)) };
    const keep = (o: { x: number; z: number }): void => { for (const [dx, dy] of k >= ROOMY ? ASIDE : ASIDE.slice(0, 1)) { const n = used.length, v = layOut([{ x: sx(o.x) + dx * (size + 2), y: sz(o.z) + dy * (size + 2), w: 0 }], rules, used)[0]; if (v) { kept.set(o, { at: v.seal, box: used[n] }); return; } } };
    if (crowded) for (const o of [...inGroup('photo12'), ...(this.#open ? this.#halls.filter(seen) : []), ...inGroup('transit'), ...inGroup('night'), ...newestLast(inGroup('campus'), (p) => p)]) keep(o);
    const lay = (items: readonly { o: object; x: number; y: number; w: number }[]): (Laid | null)[] => { if (!crowded) return layOut(items, rules, used); const out = new Map<object, Laid | null>(); for (const q of newestLast(items, (v) => v.o)) { const v = kept.get(q.o); if (!v) continue; used.splice(used.indexOf(v.box), 1); out.set(q.o, layOut([{ x: v.at[0], y: v.at[1], w: q.w }], rules, used)[0]); } return items.map((q) => out.get(q.o) ?? null); };
    const pois = (group: PoiGroup): void => {
      const list = inGroup(group); g.font = '600 13px "Plex KR", sans-serif';
      // A building that already carries the same name is not labelled twice.
      const named = list.map((p) => k >= NAMED[p.kind] && !(this.#open && this.#halls.some((m) => m.hall.name === p.name)));
      lay(list.map((p, i) => ({ o: p, x: sx(p.x), y: sz(p.z), w: named[i] ? g.measureText(p.name).width + 8 : 0 }))).forEach((v, i) => {
        if (!v) return; const p = list[i]; poiLaid.push({ p, at: v.seal }); g.drawImage(poiSeal(p, this.#states.get(p.id), size * 2), v.seal[0] - size / 2, v.seal[1] - size / 2, size, size); if (v.tag && named[i]) name(p.name, v.tag);
      });
    };
    pois('photo12');
    // Buildings to walk into come before all other names and are named at every scale.
    const HALL_FONT = '600 14px "Plex KR", sans-serif'; g.font = HALL_FONT; const inView = this.#open ? this.#halls.map((m) => ({ m, x: sx(m.x), y: sz(m.z), w: g.measureText(m.hall.name).width + 8 })).filter((v) => v.x > 0 && v.y > 0 && v.x < W && v.y < H) : [];
    const laid = lay(inView.map((v) => ({ o: v.m, ...v }))); this.#laid = laid.flatMap((v, i) => (v ? [{ m: inView[i].m, at: v.seal }] : []));
    laid.forEach((v, i) => { if (!v) return; const { m } = inView[i]; g.drawImage(doorSeal(size * 2, m.hall.rooms), v.seal[0] - size / 2, v.seal[1] - size / 2, size, size); if (v.tag) name(m.hall.name, v.tag); });
    pois('transit'); pois('night'); pois('campus'); this.#poiLaid = poiLaid; this.#tell();
    for (const l of this.#carto.labels) {
      if (l.hall && this.#open) continue; const x = sx(l.x), y = sz(l.z); if (x < 0 || y < 0 || x > W || y > H || l.weight * k * k < (l.kind === 'building' ? 900 : 420)) continue;
      g.font = l.kind === 'building' ? '600 13px "Plex KR", sans-serif' : '400 12.5px "Plex KR", sans-serif'; const w = g.measureText(l.text).width / 2 + 4, r: Box = [x - w, y - 9, x + w, y + 9];
      if (!within(r) || used.some((u) => overlaps(u, r))) continue; used.push(r);
      g.lineWidth = 3.5; g.strokeStyle = l.kind === 'building' ? '#f7f8f6' : MAP.paper; g.strokeText(l.text, x, y); g.fillStyle = l.kind === 'building' ? MAP.ink : l.kind === 'area' ? '#33513a' : '#3f474b'; g.fillText(l.text, x, y);
    }
    for (const m of marks) g.drawImage(seal(m.kind, size * 2), sx(m.position.x) - size / 2, sz(m.position.z) - size / 2, size, size);
    const t = this.#guide.target; if (t) pin(g, sx(t.x), sz(t.z), 22);
    if (p) arrow(g, sx(p.position.x), sz(p.position.z), 11, -p.yaw);
    if (this.#cross) { g.strokeStyle = MAP.crimson; g.lineWidth = 2; g.beginPath(); for (const [ax, ay, bx, by] of [[-16, 0, -5, 0], [5, 0, 16, 0], [0, -16, 0, -5], [0, 5, 0, 16]]) { g.moveTo(W / 2 + ax, H / 2 + ay); g.lineTo(W / 2 + bx, H / 2 + by); } g.stroke(); }
    g.fillStyle = 'rgba(233,236,234,.86)'; g.fillRect(18, H - 40, bar + 12, 20); g.strokeStyle = MAP.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(24, H - 34); g.lineTo(24, H - 26); g.lineTo(24 + bar, H - 26); g.lineTo(24 + bar, H - 34); g.stroke(); this.#scaleText.textContent = `막대 ${metres}m`;
  }
}
