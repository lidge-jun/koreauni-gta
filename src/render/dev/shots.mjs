// Fixed review cameras on Chamsari-gil. y and ty are metres above the ground.
const street = { x: -416.5, y: 1.7, z: 360, tx: -414.2, ty: 2.6, tz: 432, fov: 66 }, close = { x: -412.6, y: 1.65, z: 368, tx: -408.6, ty: 1.7, tz: 366.6, fov: 60 }, road = { x: -415.4, y: 1.6, z: 372, tx: -415.1, ty: 0, tz: 375.2, fov: 60 }, north = { x: -413.9, y: 1.7, z: 432, tx: -417, ty: 2.8, tz: 360, fov: 66 };
const at = (clock, weather, v) => ({ ...v, clock, weather });
/** One place by day, at dusk and on a rainy night. */
const views = (name, v) => ({ ['day_' + name]: at(780, 'clear', v), ['dusk_' + name]: at(1035, 'clear', v), ['rain_' + name]: at(1215, 'rain', v) });
export const SHOTS = {
  day_top: at(780, 'clear', { x: -414, y: 45, z: 345, tx: -414, ty: 0, tz: 400, fov: 60 }),
  day_eye: at(780, 'clear', street), dusk_eye: at(1035, 'clear', street), night_eye: at(1215, 'clear', street), rain_eye: at(1215, 'rain', street),
  day_close: at(780, 'clear', close), dusk_close: at(1035, 'clear', close), night_close: at(1215, 'clear', close), rain_close: at(1215, 'rain', close),
  day_road: at(780, 'clear', road), rain_road: at(1215, 'rain', road), wetday_eye: at(780, 'rain', street), rain_north: at(1215, 'rain', north), dusk_north: at(1035, 'clear', north),
  rain_window: at(1215, 'rain', { x: -413.9, y: 1.7, z: 432, tx: -404, ty: 8, tz: 402, fov: 24 }), night_window: at(1215, 'clear', { x: -416.5, y: 1.7, z: 372, tx: -406, ty: 7.5, tz: 398, fov: 30 }),
  ...views('ogeori', { x: -411, y: 1.7, z: 572, tx: -409, ty: 3.2, tz: 500, fov: 66 }), ...views('ogeori_cross', { x: -392, y: 1.7, z: 640, tx: -425, ty: 4, tz: 596, fov: 70 }), ...views('godaeap', { x: 97, y: 1.7, z: -60, tx: 52, ty: 3, tz: -2, fov: 66 }),
  // Street lamps have just come on.
  evening_eye: at(1062, 'clear', street), evening_ogeori: at(1062, 'clear', { x: -411, y: 1.7, z: 572, tx: -409, ty: 3.2, tz: 500, fov: 66 }), evening_godaeap: at(1062, 'clear', { x: 97, y: 1.7, z: -60, tx: 52, ty: 3, tz: -2, fov: 66 }),
  // Close looks at what touches the ground, at clear glass seen along the wall, at brick and at the road surface.
  ...views('contact', { x: -413.6, y: 1.25, z: 367.4, tx: -411.2, ty: 0.3, tz: 370.6, fov: 50 }), ...views('glass', { x: -410.6, y: 1.6, z: 362, tx: -408.9, ty: 1.5, tz: 374, fov: 60 }), ...views('brick', { x: -404.6, y: 1.7, z: 560, tx: -401, ty: 3.6, tz: 555, fov: 55 }), ...views('grain', { x: -415.4, y: 1.1, z: 372, tx: -415.2, ty: 0, tz: 373.4, fov: 50 }),
  dusk_plaza: at(1035, 'clear', { x: 12, y: 1.7, z: 24, tx: -6, ty: 3, tz: -40, fov: 60 }), dusk_high: at(1020, 'clear', { x: -150, y: 90, z: 420, tx: -300, ty: 0, tz: 120, fov: 55 }), night_godaeap_alley: at(1215, 'clear', { x: 120, y: 1.7, z: 130, tx: 150, ty: 2.4, tz: 160, fov: 70 }),
};
