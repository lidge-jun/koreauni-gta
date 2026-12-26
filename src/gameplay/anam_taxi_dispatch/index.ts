/** 안암 콜택시: stops, passengers, rules, marks on the road, the card on the screen and the sounds. */
export * from './catalog.ts';
export { TaxiController } from './controller.ts';
export type { Block, CancelReason, TaxiReceipt, TaxiRun } from './controller.ts';
export { anamTaxiOf, createAnamTaxiDispatch, createModule } from './module.ts';
export type { AnamTaxiAPI, AnamTaxiLive, AnamTaxiOptions, TaxiRideSnapshot, TaxiSnapshot, TaxiStopSnapshot } from './module.ts';
export { TaxiSynth } from './synth.ts';
export type { SynthAudioContext, SynthOptions } from './synth.ts';
export { distanceText, NEIGHBOURS, receiptCard, runCard, TAXI_CSS, TaxiView } from './view.ts';
export type { Box, Card } from './view.ts';
export { buildRing, buildSign, CRIMSON, FOOT_DEPTH_M, GOLD, MAX_DRAW_CALLS, RING_HALF_LENGTH_M, RING_HALF_WIDTH_M, SIGN_HEIGHT_M, SIGN_REACH_M, TaxiMarks } from './visuals.ts';
