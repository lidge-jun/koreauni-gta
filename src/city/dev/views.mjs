// Fixed cameras for review. y and ty are metres above the terrain unless abs is set.
const eye = (name, x, z, tx, tz, ty = 1.6, extra = {}) => ({ name, x, y: 1.7, z, tx, ty, tz, ...extra });
export const VIEWS = {
  /** Ordinary alleys, looking along the road. */ alleys: [
    eye('al_1', -370.0, 430.8, -393.1, 431.5, 2.8, { fov: 70 }),
    eye('al_2', -336.2, 544.0, -317.4, 557.7, 2.8, { fov: 70 }),
    eye('al_3', -492.6, 586.2, -474.8, 593.3, 2.8, { fov: 70 }),
    eye('al_4', 61.0, 88.3, 61.5, 108.4, 2.8, { fov: 70 }),
    eye('al_5', 124.3, 44.8, 128.3, 67.4, 2.8, { fov: 70 }),
    eye('al_6', -290.9, 350.6, -302.0, 367.8, 2.8, { fov: 70 }),
    eye('al_7', -434.1, 328.9, -412.1, 328.3, 2.8, { fov: 70 }),
    eye('al_8', 154.3, 244.8, 146.8, 263.3, 2.8, { fov: 70 }),
  ],
  /** Houses and slopes nobody surveyed. */ plain: [
    eye('pl_lot', -414.8, 352, -400, 375, 2, { fov: 65 }), eye('pl_alley_a', 60, 96, 20, 80, 2.4, { fov: 70 }), eye('pl_alley_b', -330, 420, -300, 400, 2.4, { fov: 70 }), eye('pl_alley_c', -300, 560, -330, 590, 2.4, { fov: 70 }), eye('pl_alley_d', 180, 200, 210, 230, 2.4, { fov: 70 }), eye('pl_alley_e', -520, 640, -550, 660, 2.4, { fov: 70 }),
    { name: 'pl_over_a', x: 60, y: 38, z: 170, tx: 20, ty: 0, tz: 100, fov: 60 }, { name: 'pl_over_b', x: -340, y: 40, z: 470, tx: -300, ty: 0, tz: 400, fov: 60 },
  ],
  chamsari: [
    eye('ch_south_128', -416.5, 360, -414.2, 432, 2.6, { fov: 72 }), eye('ch_east_139', -415.8, 371, -400, 366, 4.2, { fov: 80 }), eye('ch_west_139', -416.2, 371, -432, 366, 4.2, { fov: 80 }),
    eye('ch_east_170', -414.8, 402, -398, 400, 4.2, { fov: 80 }), eye('ch_west_201', -414.6, 422, -430, 418, 4.2, { fov: 80 }), eye('ch_south_191', -414.8, 418, -412.4, 480, 3.4, { fov: 80 }), eye('ch_north_175', -413.9, 432, -417, 360, 2.8, { fov: 72 }),
    { name: 'ch_wall_2m', x: -412.2, y: 1.7, z: 368, tx: -408.6, ty: 1.75, tz: 366.6 }, { name: 'ch_roof', x: -421, y: 24, z: 421, tx: -411, ty: 0, tz: 388, fov: 65 },
  ],
  places: [
    eye('gate_eye', 12, 24, -6, -40, 3), eye('ogeori_eye', -392, 640, -425, 596, 4, { fov: 75 }), eye('ogeori_north', -413, 640, -404, 560, 4, { fov: 75 }), eye('godaeap_eye', 120, 130, 150, 160, 2.4, { fov: 70 }), eye('godaeap_alley', 98, 118, 60, 96, 2.4, { fov: 70 }),
    { name: 'godaeap_roof', x: 120, y: 17, z: 130, tx: 60, ty: 0, tz: 60, fov: 65 }, { name: 'city_high', x: -150, y: 170, z: 420, tx: -300, ty: 0, tz: 120, fov: 55 }, { name: 'godaeap_wall', x: 121.5, y: 1.7, z: 134, tx: 118.3, ty: 1.8, tz: 136.4 },
  ],
  ogeori: [
    eye('og_north', -411, 572, -409, 500, 3.2, { fov: 72 }), eye('og_south', -411, 470, -409, 560, 3.2, { fov: 72 }), eye('og_east_a', -411.5, 478, -400, 480, 4.2, { fov: 80 }), eye('og_east_b', -411.5, 500, -401, 501, 4.2, { fov: 80 }), eye('og_east_c', -412, 534, -402, 534, 4.2, { fov: 80 }),
    eye('og_corner', -416, 584, -398, 563, 4.4, { fov: 75 }), eye('og_west_a', -407.5, 488, -418, 486, 4.2, { fov: 80 }), eye('og_west_b', -407.5, 530, -418, 531, 4.2, { fov: 80 }), eye('og_king', -424, 600, -438, 577, 4, { fov: 75 }), { name: 'og_wall_2m', x: -404.2, y: 1.7, z: 474, tx: -400, ty: 1.6, tz: 474.8 },
  ],
  godaeap: [
    eye('gd_down', 97, -60, 52, -2, 3, { fov: 72 }), eye('gd_up', -30, 98, 14, 44, 3, { fov: 72 }), eye('gd_a', 48, -1, 57, 6, 4, { fov: 82 }), eye('gd_b', 96, -53, 105, -48, 4, { fov: 82 }), eye('gd_c', 3.5, 57, 13, 65, 4.4, { fov: 82 }), eye('gd_d', 68, -30, 79, -20, 4, { fov: 82 }), eye('gd_e', 121, -88, 130, -79, 4, { fov: 82 }),
  ],
  repeat: [eye('repeat_1', -416.5, 360, -414.2, 432, 2.6, { fov: 72 }), eye('repeat_2', 120, 130, 150, 160, 2.4, { fov: 70 }), eye('repeat_3', -416.5, 360, -414.2, 432, 2.6, { fov: 72 }), eye('repeat_4', 120, 130, 150, 160, 2.4, { fov: 70 }), eye('repeat_5', -416.5, 360, -414.2, 432, 2.6, { fov: 72 })],
  /** Flights of steps on side slopes, seen from their foot. */ steps: [
    eye('st_1', -48, -371.5, -58, -367.5, 1, { fov: 70 }), eye('st_2', -597, -157, -600, -168, 1, { fov: 70 }), eye('st_3', -193, -311, -199, -317, 1, { fov: 70 }), eye('st_4', -621, 245, -632, 251, 1, { fov: 70 }), eye('st_5', -172, 74, -184, 84, 1, { fov: 70 }),
  ],
  /** The grounds in front of the main hall, which have no poles or wires. */ campus: [ eye('cp_south', -150, -55, -150, -180, 1.7, { fov: 70 }), eye('cp_across', -100, -90, -200, -130, 1.7, { fov: 70 }), eye('cp_high', -90, -50, -170, -150, 14, { fov: 65 }), eye('cp_night', -150, -55, -150, -180, 1.7, { fov: 70, clock: 1215 }), eye('cp_lamp', -147, -131, -150, -135, 3.4, { fov: 60 }), eye('cp_road_night', -142, -129, -153, -118, 1.7, { fov: 70, clock: 1215 }) ],
  /** The main gate and the square behind it. */ gate: [ eye('la_gate', 18, 8, -20, -30, 2.5, { fov: 72 }), eye('la_plaza', -40, 10, -80, -60, 2.5, { fov: 72 }) ],
  /** Houses the survey found without shops, and the edge of the campus beside the road. */ quiet: [ eye('q_0', -449.8, 335.1, -450.5, 325.3, 3, { fov: 80 }), eye('q_1', -467.8, 357.4, -458.0, 356.8, 3, { fov: 80 }), eye('q_2', -468.2, 417.4, -458.5, 417.1, 3, { fov: 80 }), eye('q_3', -468.8, 449.1, -457.8, 448.7, 3, { fov: 80 }), eye('q_4', -468.8, 483.1, -457.8, 483.0, 3, { fov: 80 }), eye('q_5', -653.0, 767.9, -647.8, 774.5, 3, { fov: 80 }), eye('q_6', -449.2, 243.2, -449.3, 235.1, 3, { fov: 80 }) ],
  /** Upper windows after dark, and the restaurant where a white box once stood in the room. */ dark: [
    { name: 'dk_box', x: -411.5, y: 1.7, z: 370.2, tx: -406, ty: 1.5, tz: 369.9, fov: 65 },
    eye('dk_ogeori', -411, 572, -409, 500, 5, { fov: 72, clock: 1215 }), eye('dk_alley', -370.0, 430.8, -393.1, 431.5, 4, { fov: 70, clock: 1215 }), eye('dk_godaeap', 48, -1, 57, 6, 6, { fov: 82, clock: 1215 }), { name: 'dk_window', x: -411, y: 7.5, z: 500, tx: -401, ty: 8, tz: 501, fov: 50, clock: 1215 },
  ],
  night: [ eye('n_ch_south', -414.4, 362, -414.2, 432, 2.4, { fov: 66, clock: 1215, weather: 'rain' }), eye('n_ch_north', -413.9, 428, -416, 360, 2.6, { fov: 66 }), { name: 'n_shop_2m', x: -412.4, y: 1.7, z: 367.5, tx: -407, ty: 1.6, tz: 366.4 } ],
};
