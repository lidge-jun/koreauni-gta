/** What the studio photographs. Functions given to st() run in the page. */
const row = (keys, gap = 0.95, more = {}) => keys.map((key, i) => ({ key, x: (i - (keys.length - 1) / 2) * gap, z: 0, yaw: 0, ...more }));
export const SHEETS = {
  async shader({ st, save }) { await st((s) => { s.cast([{ key: 'studentA', x: 0, z: 0 }, { key: 'sedan', x: 4, z: 3 }]); s.look(0, 1.5, -5, 0, 1, 0); s.step(5); }); for (const n of await st((s) => s.names())) { if (!/crowd|traffic/.test(n)) continue; const c = await st((s, k) => s.shader(k), n); save(n.replace(/ /g, '_') + '.wgsl', c.vertexShader + '\n//// fragment\n' + c.fragmentShader); } },
  async people({ st, shot }) {
    await st((s, l) => { s.hero({ x: 60, z: 60 }); s.cast(l); s.look(0, 1.35, -6.2, 0, 0.95, 0, 40); s.step(40); }, row(['studentA', 'studentB', 'resident', 'studentC', 'studentD', 'shopkeeper', 'assistant', 'studentB'])); await shot('people-stand');
    await st((s, l) => { s.cast(l); s.step(50); s.look(0, 1.35, -6.2 - 1.2, 0, 0.95, -1.2, 40); }, row(['studentC', 'studentD', 'studentA', 'resident', 'studentB', 'studentA', 'studentD', 'studentC'], 0.95, { speed: 1.4, behaviour: 16 })); await shot('people-walk');
    await st((s) => { s.look(0.35, 1.5, -2.9, -0.1, 1.15, -1.2, 45); }); await shot('people-near');
  },
  async cars({ st, shot }) {
    await st((s) => { s.hero({ x: 60, z: 60 }); s.cast([0, 1, 2].map((i) => ({ key: 'sedan', x: (i - 1) * 3, z: 0, yaw: [0.5, 0, Math.PI - 0.4][i], colour: [900, 21000, 47000][i] }))); s.look(0, 1.7, -8.5, 0, 0.6, 0, 42); s.step(5); }); await shot('cars-day');
    await st((s) => { s.look(-4.6, 1.3, -3.6, -2.8, 0.6, 0, 48); }); await shot('cars-near');
    await st((s) => { s.night(true); s.look(0, 1.7, -8.5, 0, 0.6, 0, 42); s.step(5); }); await shot('cars-night'); await st((s) => { s.night(false); });
  },
  /** The player's own model from all sides, close up, and in every state. */
  async student({ st, shot }) {
    const at = (eye, to, fov = 40, n = 30) => st((s, a) => { s.look(...a[0], ...a[1], a[2]); s.step(a[3]); }, [eye, to, fov, n]);
    await st((s) => { s.cast([]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.step(60); }); for (const [n, e] of [['front', [0.5, 1.4, -2.9]], ['back', [-0.3, 1.5, 2.9]], ['left', [-2.9, 1.3, -0.4]], ['right', [2.9, 1.3, -0.4]]]) { await at(e, [0, 0.95, 0]); await shot('student-' + n); }
    await at([0.12, 1.64, -0.62], [0, 1.64, 0], 34, 2); await shot('student-face'); await at([-0.45, 1.66, -0.5], [0, 1.62, 0], 34, 2); await shot('student-face-side'); await at([0, 1.45, 1.1], [0, 1.25, 0], 44, 2); await shot('student-print');
    await at([0.02, 1.64, -0.55], [0.02, 1.62, 0], 30, 2); for (let i = 0; i < 700 && (await st(() => window.__actors.lids())) < 0.95; i++) await st((s) => { s.step(1); }); await shot('student-blink');
    for (const [n, v] of [['walk', 1.4], ['jog', 4.6], ['sprint', 7.2]]) { await st((s, a) => { s.z = 0; for (let i = 0; i < 90; i++) { s.z -= a / 60; s.hero({ x: 0, y: 0, z: s.z, vz: -a }); s.step(1); } }, v); for (let k = 0; k < 4; k++) { await st((s, a) => { for (let i = 0; i < a[1]; i++) { s.z -= a[0] / 60; s.hero({ x: 0, y: 0, z: s.z, vz: -a[0] }); s.step(1); } s.look(3.1, 1.0, s.z - 0.5, 0, 0.9, s.z, 38); }, [v, Math.max(4, Math.round((v < 2 ? 1.35 : 3.4) / v * 60 / 4))]); await shot('student-' + n + k); } }
    await st((s) => { s.look(0.5, 1.5, s.z - 3, 0, 0.95, s.z, 40); }); await shot('student-sprint-front'); await st((s) => { s.look(-0.4, 1.7, s.z + 3.2, 0, 0.95, s.z, 40); }); await shot('student-sprint-back');
    await st((s) => { s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.step(40); s.feel.state = 'slide'; s.feel.tip = 1; s.hero({ vz: -6 }); s.step(30); s.look(2.4, 0.9, -1.4, 0, 0.4, 0, 42); }); await shot('student-slide'); await st((s) => { s.feel.tip = 0; s.hero({ vz: -4 }); s.step(25); }); await shot('student-brake'); await st((s) => { s.feel.state = 'ground'; s.hero({ vz: 0 }); s.step(60); });
    await st((s) => { s.look(2.0, 0.9, -1.8, 0, 0.8, 0, 46); s.body.grounded = false; s.feel.airS = 0.4; s.hero({ y: 0.5, vy: 3, vz: -4 }); s.step(12); }); await shot('student-air'); await st((s) => { s.body.grounded = true; s.feel.airS = 0; s.feel.shock = 8; s.hero({ y: 0, vy: 0, vz: 0 }); s.step(5); }); await shot('student-landing'); await st((s) => { s.feel.shock = 0; s.step(40); });
    await st((s) => { s.hero({ downedS: 2 }); s.step(110); s.look(1.8, 1.4, -1.6, 0, 0.15, 0.2, 46); }); await shot('student-down'); await st((s) => { s.hero({ downedS: 0 }); s.step(45); }); await shot('student-rise'); await st((s) => { s.step(120); });
    for (const [key, w] of [['scooter', 2], ['kickboard', 2], ['sedan', 4], ['patrolCart', 4], ['officeChair', 0]]) { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 100)); await st((s, a) => { s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); if (a[0] === 'officeChair') s.body.profile = 'chair'; s.ride(a[0], a[1]); if (a[0] === 'sedan') s.look(-1.75, 1.35, -1.7, -0.38, 0.95, 0.1, 42); else s.look(2.0, 1.3, -1.5, 0, 0.75, 0, 46); s.step(90); }, [key, w]); await shot('student-' + key); await st((s) => { s.body.profile = 'foot'; s.ride(null); s.step(60); }); }
    await st((s) => { s.ride('tiger'); s.body.profile = 'mount'; s.step(80); s.look(2.8, 1.6, -2.2, 0, 1.0, 0, 46); }); await shot('student-tiger'); await st((s) => { s.body.profile = 'foot'; s.ride(null); s.step(60); });
    await st((s) => { s.night(true); s.wet(1); s.look(0.6, 1.4, -2.6, 0, 0.95, 0, 42); s.step(30); }); await shot('student-night-wet');
  },
  async hero({ st, shot }) {
    await st((s) => { s.cast([]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.look(1.2, 1.5, -2.8, 0, 1.0, 0, 42); s.step(30); }); await shot('hero-stand');
    await st((s) => { s.ride('scooter', 2); s.look(2.2, 1.4, -2.6, 0, 0.8, 0, 42); s.step(30); }); await shot('hero-scooter'); await st((s) => { s.look(0.75, 1.45, -0.75, 0.15, 1.0, -0.15, 45); }); await shot('hero-grip');
    await st((s) => { s.feel.lean = 0.45; s.steer(0.2); s.look(0.4, 1.4, 4, 0, 0.8, 0, 42); s.step(30); }); await shot('hero-lean'); await st((s) => { s.feel.lean = 0; s.steer(0); s.ride(null); });
    await st((s) => { s.hero({ x: 30, z: 0 }); s.step(5); s.ride('sedan', 4); s.look(28.6, 1.35, -1.9, 29.62, 0.9, 0, 42); s.step(90); }); await shot('hero-sedan'); await st((s) => { s.ride(null); });
  },
  async coats({ st, shot }) {
    await st((s) => { s.hero({ x: 60, z: 60 }); s.cast(Array.from({ length: 48 }, (_, i) => ({ key: i % 2 ? 'studentA' : 'studentB', x: (i - 24) * 0.9, z: 0 }))); s.look(0, 1.5, -20, 0, 1, 0, 90); s.step(5); });
    for (const [n, speed] of [['stand', 0], ['walk', 1.4]]) { const found = await st((s, v) => { const c = s.pick('top.coat', 6, v); s.look(0, 1.35, v ? -5.4 : -4.6, 0, 0.9, v ? -0.8 : 0, 45); s.step(v ? 34 : 40); return c; }, speed); if (found < 6) throw new Error('only ' + found + ' coats: ' + (await st((s) => JSON.stringify(s.tops())))); await shot('coats-' + n); }
  },
  /** The player from 0.7 m and 2 m. */
  async heroface({ st, shot }) {
    await st((s) => { s.cast([]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.look(0, 1.60, -0.78, 0, 1.58, 0, 34); s.step(60); }); await shot('heroface-front');
    await st((s) => { s.look(0.50, 1.62, -0.58, 0, 1.58, 0, 34); s.step(2); }); await shot('heroface-side');
    await st((s) => { s.look(-0.55, 1.66, 0.62, 0, 1.57, 0, 34); s.step(2); }); await shot('heroface-back');
    await st((s) => { s.look(0.7, 1.35, -2.1, 0, 0.95, 0, 48); s.step(2); }); await shot('heroface-2m');
  },
  /** Every face, hair style and jacket of the crowd from close by. */
  async faces({ st, shot }) {
    for (const [n, keys] of [['a', ['studentA', 'studentB', 'studentC', 'studentD', 'studentA']], ['b', ['studentB', 'studentA', 'resident', 'studentD', 'assistant']], ['c', ['studentD', 'studentC', 'studentB', 'resident', 'studentA']]]) {
      await st((s, l) => { s.hero({ x: 60, z: 60 }); s.cast(l); s.look(0, 1.52, -1.75, 0, 1.40, 0, 38); s.step(40); }, row(keys, 0.52)); await shot('faces-' + n);
      if (n === 'a') for (const [i, x] of [[0, -0.52], [1, 0.52]]) { await st((s, a) => { s.look(a + 0.25, 1.54, -0.70, a, 1.50, 0, 36); s.step(2); }, x); await shot('faces-near' + i); }
    }
  },
  /** Bags over the shoulder. */
  async totes({ st, shot }) {
    await st((s) => { s.hero({ x: 60, z: 60 }); s.cast(Array.from({ length: 120 }, (_, i) => ({ key: i % 2 ? 'studentA' : 'studentB', x: (i - 60) * 0.9, z: 0 }))); s.look(0, 1.5, -20, 0, 1, 0, 120); s.step(5); });
    const n = await st((s) => { const c = s.pickBag('bag.tote', 4); s.look(1.2, 1.35, -3.4, 0, 1.0, 0, 48); s.step(60); return c; }); if (n < 4) throw new Error('only ' + n + ' totes'); await shot('totes');
  },
  /** Eyes of the four male and four female faces, one after the other, open and at different moments. */
  async eyes({ st, shot }) {
    for (const key of ['studentA', 'studentB', 'resident']) { await st((s, k) => { s.hero({ x: 60, z: 60 }); s.cast([0, 1, 2, 3].map((i) => ({ key: k, x: (i - 1.5) * 0.36, z: 0 }))); s.look(0, 1.56, -1.0, 0, 1.52, 0, 48); s.step(50); }, key); await shot('eyes-' + key); }
  },
  /** The open neck of shirts and blouses. */
  async necks({ st, shot }) {
    await st((s) => { s.hero({ x: 60, z: 60 }); s.cast(Array.from({ length: 160 }, (_, i) => ({ key: i % 3 ? 'studentB' : 'shopkeeper', x: (i - 80) * 0.9, z: 0 }))); s.look(0, 1.5, -20, 0, 1, 0, 120); s.step(5); });
    for (const top of ['top.blouse', 'top.shirt']) { const n = await st((s, t) => { const c = s.pick(t, 3, 0); s.look(0, 1.5, -1.9, 0, 1.32, 0, 45); s.step(60); return c; }, top); if (n < 1) throw new Error('nobody wears ' + top); await shot('necks-' + top.slice(4)); }
  },
  async levels({ st, shot }) {
    for (const [n, d, f] of [['near', 2.4, 45], ['fine', 7, 17], ['mid', 20, 6.5], ['far', 60, 2.2]]) { await st((s, a) => { s.hero({ x: 90, z: 90 }); s.cast(['studentA', 'studentB', 'studentD'].map((key, i) => ({ key, x: (i - 1) * 0.8, z: 0, yaw: 0, speed: 0, behaviour: 0 }))); s.look(0, 1.3, -a[0], 0, 1.0, 0, a[1]); s.step(20); }, [d, f]); await shot('levels-' + n); }
  },
  /** Every lamp of a car by night on a wet road, from close by and from far away. */
  async lamps({ st, shot }) {
    const kinds = (z) => [{ key: 'sedan', x: -7.5, z, flags: 8, colour: 900 }, { key: 'suv', x: -4.5, z, speed: 0, hazard: true, colour: 21000 }, { key: 'hatchback', x: -1.5, z, speed: 1.2, turn: 0.2, colour: 47000 }, { key: 'taxi', x: 1.5, z, speed: 1.2, turn: -0.2, colour: 100 }, { key: 'sedan', x: 4.5, z, speed: -0.9, colour: 33000 }, { key: 'van', x: 7.5, z, speed: 0, colour: 5000 }];
    await st((s, l) => { s.hero({ x: 90, z: 90 }); s.night(true); s.wet(1); s.cast(l); s.look(0, 2.2, 12, 0, 0.6, 0, 60); s.step(66); }, kinds(0)); await shot('lamps-rear-wet');
    await st((s, l) => { s.cast(l); s.look(0, 2.0, 60, 0, 0.8, 0, 22); s.step(66); }, kinds(0)); await shot('lamps-rear-60m');
    await st((s, l) => { s.cast(l); s.look(0, 3.0, 150, 0, 0.8, 0, 10); s.step(66); }, kinds(0)); await shot('lamps-rear-150m');
    await st((s, l) => { s.cast(l); s.look(3, 1.8, -20, 0, 0.6, 0, 50); s.step(40); }, kinds(0)); await shot('lamps-front-wet');
    await st((s, l) => { s.wet(0); s.cast(l); s.look(0, 2.2, 12, 0, 0.6, 0, 60); s.step(66); }, kinds(0)); await shot('lamps-rear-dry');
    await st((s, l) => { s.night(false); s.cast(l); s.step(66); }, kinds(0)); await shot('lamps-rear-day');
  },
  /** The player's own headlights, seen from the driver's follow camera. */
  async headlights({ st, shot }) {
    for (const wet of [0, 1]) { await st((s, w) => { s.night(true); s.wet(w); s.cast([{ key: 'sedan', x: 2.2, z: -17, colour: 21000 }, { key: 'studentA', x: -3.4, z: -13 }, { key: 'studentB', x: 3.8, z: -9 }]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.ride('sedan', 4); s.look(0, 2.4, 6.4, 0, 0.7, -8, 60); s.step(90); }, wet); await shot('headlights-' + (wet ? 'wet' : 'dry')); await st((s) => { s.look(14, 6, -8, 0, 0, -9, 60); s.step(3); }); await shot('headlights-side-' + (wet ? 'wet' : 'dry')); await st((s) => { s.ride(null); }); }
    await st((s) => { s.night(false); s.wet(0); });
  },
  /** Ambulance and patrol cart with their beacons on, at four moments. */
  async beacons({ st, shot }) {
    const l = [{ key: 'ambulance', x: -2.4, z: 0, yaw: 2.6, flags: 16 }, { key: 'patrolCart', x: 2.6, z: 1, yaw: 3.5, flags: 16 }, { key: 'sedan', x: 6.4, z: -3, yaw: 3.1, colour: 900 }, { key: 'studentA', x: 0.4, z: 3 }];
    await st((s, c) => { s.hero({ x: 90, z: 90 }); s.night(true); s.wet(1); s.cast(c); s.look(0.6, 2.0, 9.5, 0.4, 1.0, 0, 55); s.step(60); }, l); for (let i = 0; i < 4; i++) { await shot('beacons-' + i); await st((s) => { s.step(13); }); }
    await st((s) => { s.look(1, 4, 90, 0.4, 1, 0, 14); s.step(10); }); await shot('beacons-90m'); await st((s) => { s.night(false); s.wet(0); s.look(0.6, 2.0, 9.5, 0.4, 1.0, 0, 55); s.step(20); }); await shot('beacons-day');
  },
  /** Paint and glass from close by, dry and in the rain. */
  async paint({ st, shot }) {
    const l = [{ key: 'sedan', x: 0, z: 0, yaw: 0.7, colour: 900 }, { key: 'suv', x: 3.4, z: 1.6, yaw: 0.7, colour: 21000 }];
    await st((s, c) => { s.hero({ x: 90, z: 90 }); s.cast(c); s.look(-1.6, 1.45, -4.2, 0.2, 0.7, 0, 42); s.step(5); }, l); await shot('paint-dry'); await st((s) => { s.look(-1.5, 1.25, -1.9, -0.6, 0.85, -0.9, 38); }); await shot('paint-dry-near');
    await st((s) => { s.wet(1); s.step(30); }); await shot('paint-wet-near'); await st((s) => { s.look(-1.6, 1.45, -4.2, 0.2, 0.7, 0, 42); }); await shot('paint-wet'); await st((s) => { s.wet(0); });
  },
  /** A walk across the campus: thirty students, and one row from two metres. */
  async campus({ st, shot }) {
    const l = Array.from({ length: 34 }, (_, i) => ({ key: ['studentA', 'studentB', 'studentC', 'studentD'][i % 4], x: ((i * 2.37) % 8.4) - 4.2, z: -((i * 5.31) % 17), yaw: i % 5 === 0 ? 3.1 : 0.05, speed: i % 7 === 3 ? 0 : 1.15 + (i % 4) * 0.12, behaviour: i % 7 === 3 ? 19 : 16, flags: i % 11 === 4 ? 512 : 0 }));
    await st((s, c) => { s.hero({ x: 90, z: 90 }); s.cast(c); s.look(0.4, 1.65, -19, 0, 1.1, -6, 48); s.step(80); }, l); await shot('campus-crowd');
    await st((s) => { s.look(0.9, 1.6, -13.5, 0, 1.15, -8, 48); s.step(2); }); await shot('campus-near');
  },
  /** Moves that change while somebody walks: phone, umbrella, waiting to cross, jumping aside. */
  async moves({ st, shot }) {
    const l = row(['studentA', 'studentB', 'studentC', 'studentD', 'studentA', 'studentB', 'studentC'], 0.95);
    await st((s, c) => { s.hero({ x: 90, z: 90 }); s.cast(c); s.look(0, 1.35, -6.2, 0, 0.95, 0, 42); s.step(90); }, l.map((c) => ({ ...c, behaviour: 17 }))); await shot('moves-waitcross');
    await st((s, c) => { s.cast(c); s.look(0, 1.35, -6.2 - 2.4, 0, 0.95, -2.2, 42); s.step(36); }, l.map((c) => ({ ...c, speed: 3.7, behaviour: 20, flags: 2 }))); await shot('moves-dodge');
    await st((s, c) => { s.cast(c); s.wet(1); s.look(0, 1.35, -6.2 - 1.2, 0, 1.05, -1.2, 42); s.step(50); }, l.map((c) => ({ ...c, speed: 1.4, behaviour: 16, flags: 256 }))); await shot('moves-umbrella'); await st((s) => { s.wet(0); });
  },
  /** The tiger from close by, alone and with the player on its back. */
  async tiger({ st, shot }) {
    await st((s) => { s.cast([]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.ride('tiger'); s.body.profile = 'mount'; s.look(3.0, 1.5, -1.9, 0, 0.95, 0, 45); }); for (let i = 0; i < 40; i++) { await st((s) => { s.step(1); }); if (i > 10 && (await st((s) => s.names())).length) break; await new Promise((r) => setTimeout(r, 150)); }
    await st((s) => { s.step(80); }); await shot('tiger-ridden'); await st((s) => { s.look(0.9, 1.5, -1.9, 0, 1.0, -0.6, 45); s.step(2); }); await shot('tiger-face');
    await st((s) => { s.look(1.35, 1.35, 0.55, 0, 1.12, 0.05, 45); s.step(2); }); await shot('tiger-seat');
    await st((s) => { s.held.megaphone = 1; s.look(2.0, 1.4, -2.6, 0, 0.95, -0.4, 45); s.step(40); }); await shot('tiger-roar'); await st((s) => { s.held.megaphone = 0; s.step(30); });
    const run = (n, v) => st((s, a) => { s.feel.strideHz = a[1] / 5.2; for (let i = 0; i < a[0]; i++) { s.z = (s.z ?? 0) - a[1] / 60; s.feel.stride = (s.feel.stride + a[1] / 5.2 / 60) % 1; const p = { x: 0, y: 0, z: s.z }; s.entities.mutate(s.entities.get(s.player).vehicle, 'physics', (e) => { e.position.z = s.z; e.velocity.z = -a[1]; }); s.hero({ ...p, vz: -a[1] }); s.look(3.4, 1.3, s.z - 0.6, 0, 0.9, s.z, 45); s.step(1); } }, [n, v]);
    await run(70, 15); for (let i = 0; i < 4; i++) { await run(5, 15); await shot('tiger-gallop' + i); } await run(60, 6); await shot('tiger-trot');
    await st((s) => { s.feel.strideHz = 0; s.body.profile = 'foot'; s.ride(null); });
  },
  /** Seats and landings of the player: soles, hands and hips against what carries them. */
  async seats({ st, shot }) {
    for (const [key, w] of [['scooter', 2], ['kickboard', 2], ['patrolCart', 4], ['officeChair', 0]]) { for (let i = 0; i < 30; i++) { if (key === 'officeChair' || key === 'scooter') break; await new Promise((r) => setTimeout(r, 100)); } await st((s, a) => { s.cast([]); s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); if (a[0] === 'officeChair') s.body.profile = 'chair'; s.ride(a[0], a[1]); s.look(2.3, 1.1, -0.9, 0, 0.7, 0, 45); s.step(80); }, [key, w]); await shot('seats-' + key); await st((s) => { s.body.profile = 'foot'; s.ride(null); s.step(60); }); }
    await st((s) => { s.hero({ x: 0, y: 0, z: 0, yaw: 0 }); s.look(2.0, 0.7, -1.5, 0, 0.55, 0, 42); s.step(30); s.body.grounded = false; s.feel.airS = 0.4; s.hero({ y: 0.6, vy: -5 }); s.step(12); }); await shot('seats-air');
    await st((s) => { s.body.grounded = true; s.feel.airS = 0; s.feel.shock = 8; s.hero({ y: 0 }); s.step(5); }); await shot('seats-landing'); await st((s) => { s.feel.shock = 0; s.step(40); });
    for (const [n, v] of [['walk', 1.5], ['jog', 4], ['sprint', 7]]) { await st((s, a) => { s.z = 0; for (let i = 0; i < 70 + a; i++) { s.z -= a / 60; s.hero({ x: 0, y: 0, z: s.z, vz: -a }); s.look(2.4, 0.9, s.z - 0.9, 0, 0.8, s.z, 45); s.step(1); } }, v); await shot('seats-' + n); }
  },
  /** What a frame of the same street costs: a crowd of 150 and 60 vehicles, by day, by night and in the rain. */
  async cost({ st, save }) {
    const l = [...Array.from({ length: 150 }, (_, i) => ({ key: ['studentA', 'studentB', 'studentC', 'studentD', 'resident'][i % 5], x: ((i * 7.31) % 26) - 13, z: -((i * 3.17) % 70), speed: i % 6 ? 1.3 : 0, behaviour: i % 6 ? 16 : 19 })), ...Array.from({ length: 60 }, (_, i) => ({ key: ['sedan', 'taxi', 'hatchback', 'scooter'][i % 4], x: i % 2 ? 16 : -16, z: -((i * 5.9) % 170), yaw: i % 2 ? 0 : Math.PI, flags: i % 3 ? 0 : 8 }))], out = {};
    for (const [name, night, wet] of [['day', false, 0], ['night', true, 0], ['rain', true, 1]]) { await st((s, a) => { s.hero({ x: 0, y: 0, z: 3 }); s.night(a[1]); s.wet(a[2]); s.cast(a[0]); s.look(0, 2.2, 8, 0, 1.0, -20, 60); s.step(30); }, [l, night, wet]); await st((s) => s.draw()); out[name] = await st((s) => s.cost(160)); }
    await st((s) => { s.night(false); s.wet(0); }); console.log('cost', JSON.stringify(out)); save('cost.json', JSON.stringify(out));
  },
};
