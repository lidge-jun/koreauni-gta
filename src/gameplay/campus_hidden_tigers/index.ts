/** 황금 호랑이 상 10종: places, rules, statues and sounds of the hidden tigers. */
export * from './catalog.ts';
export { TigerController } from './controller.ts';
export type { TigerFind } from './controller.ts';
export { tigerBlockOf } from './guards.ts';
export type { TigerBlock } from './guards.ts';
export { campusHiddenTigersOf, createCampusHiddenTigers, createModule } from './module.ts';
export type { CampusHiddenTigersAPI, HiddenTigersLive, HiddenTigerSnapshot } from './module.ts';
export { PEDESTAL_HEIGHT_M, pedestalGeometry, RING_RADIUS_M, SKIRT_M, STATUE_HEIGHT_M, tigerGeometry } from './sculpture.ts';
export { TigerSynth } from './synth.ts';
export type { TigerSynthOptions } from './synth.ts';
export { BOB_M, HOVER_M, MAX_DRAW_CALLS, SPIN_RAD_S, TigerVisuals } from './visuals.ts';
