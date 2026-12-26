/** Real Chromium Web Audio. Set AUDIO_ASSETS to the directory containing the shipped
 * manifest.json, sounds.json and shots.ogg when the audio pack is outside public/. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer } from 'vite';
import type { AssetEntry } from '../../src/contracts/assets.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { BEDS, renderBed } from '../../src/audio/beds.ts';
import { cue, onCue } from '../../src/audio/cues.ts';
import { ACOUSTICS, Rooms, SPACES, echo, muffle } from '../../src/audio/rooms.ts';
import { bedLevels } from '../../src/audio/surroundings.ts';
import { render, SOUNDS, type MadeName } from '../../src/audio/synth.ts';
import { doppler, Shelter, type Stage } from '../../src/audio/voices.ts';
import { harness } from '../gameplay/harness.ts';

test('cash cues bound the number of repeats even when a reward amount arrives as a step', () => {
  const steps: number[] = [], off = onCue((_, n) => steps.push(n));
  try { for (const n of [0, 1, 2, 1500, Infinity, NaN, -2]) cue('money', n); } finally { off(); }
  cue('money', 1);
  assert.deepEqual(steps, [0, 1, 2, 2, 0, 0, 0]);
});

test('weather and enclosure stay in range with missing distances and invalid samples', () => {
  for (const v of [NaN, Infinity, -Infinity, -2, 2]) {
    const levels = bedLevels({ university: true, mainRoad: v, water: v, surface: 'grass', night: v, rain: v, covered: false });
    assert.ok(Object.values(levels).every((n) => n >= 0 && n <= 1));
    assert.ok(muffle(v).hz >= 420 && muffle(v).hz <= 20000);
    if (!Number.isFinite(v)) assert.equal(doppler(v), 1);
  }
});

test('Anam exit, underground passage, platform and street above a mapped tunnel', async () => {
  const { s } = await harness(), station = s.places.get('anam_station')!, rooms = new Rooms(s);
  for (const id of ['exit1', 'concourse', 'platform', 'exit4']) {
    const p = station.anchors.find((a) => a.id === 'anam.' + id)!.position;
    rooms.update(p, 0.2);
    if (id.startsWith('exit')) { assert.equal(rooms.now, null); assert.equal(rooms.shut, 0); }
    else { assert.equal(rooms.now?.placeId, station.id); assert.ok(rooms.shut > 0.9); }
  }
  s.camera.position.set(-426, 4.3, 216.3);
  const shelter = new Shelter(s);
  assert.equal(shelter.probe({ x: -432, y: 2.75, z: 219 }, null), 1);
  assert.equal(shelter.probe({ x: -432, y: 2.75, z: 226 }, null), 0);
  const road = s.world.roads.find((r) => r.tunnel && r.kind === 'service')!, surface = road.points[4];
  rooms.update(surface, 1);
  assert.equal(rooms.shut, 0);
  rooms.update({ ...surface, y: surface.y - 4 }, 1);
  assert.ok(rooms.shut > 0.8 && rooms.now && ACOUSTICS[rooms.now.zone].space === 'stone');
  rooms.update(surface, 1);
  assert.equal(rooms.shut, 0);
});

const rates = [44100, 48000];
for (const sr of rates) test('all synthetic shots, room responses and ambient loops at ' + sr, async () => {
  for (const name of Object.keys(SOUNDS) as MadeName[]) {
    const d = render(name, sr);
    assert.ok(d.every((v) => Math.abs(v) < 1) && d.some((v) => Math.abs(v) > 0.1), name);
    assert.ok(Math.abs(d[0]) + Math.abs(d[d.length - 1]) < 0.001, name);
  }
  for (const space of Object.keys(SPACES) as (keyof typeof SPACES)[]) for (const right of [true, false]) {
    const d = echo(space, sr, right);
    assert.ok(d.every(Number.isFinite) && d.some((v) => Math.abs(v) > 0.01));
    assert.equal(d.findIndex((v) => v !== 0), Math.round(sr * SPACES[space].pre) + 1);
    assert.equal(Math.abs(d.at(-1)!), 0);
  }
  for (const [name, bed] of Object.entries(BEDS)) {
    const d = await renderBed(name, sr);
    let sum = 0, step = 0;
    for (let i = 0; i < d.length; i++) {
      sum += d[i] ** 2;
      if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
    }
    assert.ok(Math.abs(Math.sqrt(sum / d.length) - bed.rms) < 1e-5, name);
    assert.ok(Math.abs(d[0] - d.at(-1)!) <= step && d.every((v) => Math.abs(v) < 1), name);
  }
});

let browser: Browser, page: Page, server: Awaited<ReturnType<typeof createServer>>;
const audio = process.env.AUDIO_ASSETS ?? 'public/assets/audio';
before(async () => {
  server = await createServer({ configFile: false, publicDir: false, appType: 'custom', logLevel: 'error',
    optimizeDeps: { noDiscovery: true }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  server.middlewares.use((req, res, next) => {
    if (req.url === '/tests/audio/') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><script type="importmap">{"imports":{"three/webgpu":"/node_modules/three/build/three.webgpu.js"}}</script>');
    } else if (req.url === '/assets/audio/sounds.json' || req.url === '/assets/audio/shots.ogg') {
      res.end(readFileSync(join(audio, req.url.split('/').at(-1)!)));
    } else if (req.url === '/data/world.json' || req.url === '/data/nav.bin') {
      res.end(readFileSync('public' + req.url));
    } else next();
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  page = await browser.newPage();
  await page.goto(server.resolvedUrls!.local[0] + 'tests/audio/');
  await prepareStage();
});
after(async () => { await browser?.close(); await server?.close(); });

for (const sr of rates) {
  test('mute starts silent, releases smoothly, and keeps the outside filtered at ' + sr, async () => {
    const levels = await page.evaluate(async (sr) => {
      const { Mixer } = await import('../../src/audio/mixer.ts');
      const ctx = new OfflineAudioContext(2, sr * 3, sr), mix = new Mixer(ctx);
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.frequency.value = 4000; gain.gain.value = 0.04;
      tone.connect(gain).connect(mix.out('ambience', true)); tone.start();
      mix.volume('master', 0);
      const unmute = ctx.suspend(0.2), enter = ctx.suspend(0.6), leave = ctx.suspend(1.85);
      const pending = ctx.startRendering();
      await unmute; mix.volume('master', 1); await ctx.resume();
      await enter; mix.shelter(1); mix.space('stone', 0.4); await ctx.resume();
      await leave; mix.shelter(0); mix.space(null, 0); await ctx.resume();
      const d = (await pending).getChannelData(0);
      return [0, 0.45, 0.65, 1.6, 2.7].map((t) => {
        const w = d.slice(t * sr, (t + 0.1) * sr);
        return Math.sqrt(w.reduce((sum, v) => sum + v * v, 0) / w.length);
      });
    }, sr);
    const [mute, open, entering, closed, again] = levels;
    assert.ok(mute < 1e-6, 'startup RMS ' + mute);
    assert.ok(open > 0.01 && entering > open * 0.3 && entering < open);
    assert.ok(closed < open / 40 && Math.abs(again / open - 1) < 0.1, levels.join(', '));
  });

  test('bad parameters do not poison later automation at ' + sr, async () => {
    const peak = await page.evaluate(async (sr) => {
      const { Mixer } = await import('../../src/audio/mixer.ts');
      const ctx = new OfflineAudioContext(2, sr, sr), mix = new Mixer(ctx);
      for (const n of [NaN, -Infinity, Infinity, -1]) {
        mix.shelter(n); mix.space('room', n); mix.duck('effects', n, n); mix.hit(n, n); mix.volume('master', n);
      }
      mix.shelter(0); mix.space(null, 0); mix.duck('effects', 1, 0.1); mix.volume('master', 1);
      const src = ctx.createOscillator(); src.connect(mix.out('effects', true)); src.start();
      return (await ctx.startRendering()).getChannelData(0).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
    }, sr);
    assert.ok(peak > 0.05 && peak < 1, String(peak));
  });
}

test('rail joints have a finite attack at every wheel, including the loop seam', async () => {
  for (const sr of rates) {
    const d = await renderBed('bed_subway', sr);
    let peakStep = 0;
    for (let i = 0; i < d.length; i++) peakStep = Math.max(peakStep, Math.abs(d[i] - d[(i || d.length) - 1]));
    assert.ok(peakStep < 0.01, sr + ' rail step ' + peakStep);
  }
});

declare global {
  interface Window {
    audioServices: () => Services;
    audioStage: (ctx: OfflineAudioContext) => Promise<Stage>;
  }
}

async function prepareStage(): Promise<void> {
  const entries = JSON.parse(readFileSync(join(audio, 'manifest.json'), 'utf8')) as AssetEntry[];
  await page.evaluate(async (entries) => {
    const { createAssets } = await import('../../src/app/assets.ts');
    const { Library } = await import('../../src/audio/library.ts');
    const { Mixer } = await import('../../src/audio/mixer.ts');
    const { Rooms } = await import('../../src/audio/rooms.ts');
    const { Shelter } = await import('../../src/audio/voices.ts');
    const { PerspectiveCamera, Scene } = await import('three/webgpu');
    const { createWorld } = await import('../../src/world/world.ts');
    const { createSave } = await import('../../src/app/save.ts');
    const { createEventBus } = await import('../../src/app/events.ts');
    const { createPlaces } = await import('../../src/app/places.ts');
    const world = createWorld(await (await fetch('/data/world.json')).json(), await (await fetch('/data/nav.bin')).arrayBuffer());
    const { createRandom } = await import('../../src/app/random.ts');
    const fail = (_: string, e: unknown): never => { throw e; };
    window.audioServices = () => {
      const places = createPlaces(() => s, fail);
      const ports: Partial<Services> = { world, camera: new PerspectiveCamera(), scene: new Scene(),
        events: createEventBus(fail), save: createSave(localStorage), places: places.registry, assets: createAssets(entries, '/').port };
      const s = ports as Services;
      return s;
    };
    const s = window.audioServices();
    window.audioStage = async (ctx) => {
      const lib = new Library(s.assets, ctx);
      await lib.start(['shots']);
      return { s, mix: new Mixer(ctx), lib, rooms: new Rooms(s), shelter: new Shelter(s),
        rng: createRandom(7).stream('audio'), fail: (e) => { throw e; } };
    };
  }, entries);
}

for (const sr of rates) {
  test('invalid shots reserve no slots, short clips and all surface footsteps play at ' + sr, async () => {
    const result = await page.evaluate(async (sr) => {
      const { Shots } = await import('../../src/audio/voices.ts');
      const ctx = new OfflineAudioContext(2, 10 * sr, sr), o = await window.audioStage(ctx), shots = new Shots(o);
      const rejected: string[] = [];
      for (const options of [{ gain: NaN }, { delay: -1 }, { rate: Infinity }, { length: 0 }, { rate: 0 },
        { at: { x: NaN, y: 0, z: 1 } }]) {
        try { shots.play('step_grass', options); } catch (e) { rejected.push(String(e)); }
      }
      const bad = shots.count;
      shots.play('crash_heavy', { length: 0.02, rate: 1.8 });
      await shots.prepare();
      const floors = ['asphalt', 'stone', 'grass', 'dirt', 'stairs', 'water', 'indoor', 'ice',
        'marble1', 'marble2', 'marble3', 'wood1', 'wood2', 'wood3'];
      floors.forEach((floor, i) => shots.play('step_' + floor, { delay: 0.4 + i * 0.65 }));
      const d = (await ctx.startRendering()).getChannelData(0);
      const peaks = floors.map((_, i) => {
        const k = Math.floor(sr * (0.4 + i * 0.65));
        return d.slice(k, k + 0.4 * sr).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
      });
      return { bad, rejected, peaks, live: shots.count, short: d.slice(0, sr * 0.1).some((v) => Math.abs(v) > 0.001) };
    }, sr);
    assert.deepEqual(result.rejected, []);
    assert.equal(result.bad, 0); assert.equal(result.live, 0); assert.ok(result.short);
    assert.ok(result.peaks.every((v) => v > 0.01 && v < 1), result.peaks.join(', '));
  });

  test('30 voices and a quietest-voice steal leave no active sources at ' + sr, async () => {
    const result = await page.evaluate(async (sr) => {
      const { Shots } = await import('../../src/audio/voices.ts');
      const ctx = new OfflineAudioContext(2, sr * 3, sr), stage = await window.audioStage(ctx);
      const shots = new Shots(stage), names = Object.keys(stage.lib.table.shots);
      const sources: AudioBufferSourceNode[] = [], make = ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource = () => { const node = make(); sources.push(node); return node; };
      await shots.prepare();
      shots.play('rumble', { gain: 0.1, bus: 'ambience' });
      for (const n of names.slice(0, 29)) shots.play(n, { gain: 0.8, length: 0.8, delay: 0.5 });
      const full = shots.count, when = ctx.suspend(0.15), rendering = ctx.startRendering();
      await when;
      shots.play('ui_press', { gain: 0.02 });
      const rejected = sources.length;
      shots.play('ui_press', { bus: 'ui', gain: 1, delay: 0.35 });
      const afterSteal = shots.count;
      for (const n of ['ui_alarm', 'slam', 'step_wood1', 'step_marble1']) shots.play(n, { gain: 1, delay: 0.35 });
      await ctx.resume();
      const buffer = await rendering;
      let peak = 0, jump = 0;
      for (let c = 0; c < 2; c++) {
        const d = buffer.getChannelData(c);
        for (let i = 1; i < d.length; i++) {
          peak = Math.max(peak, Math.abs(d[i]));
          if (i > sr * 0.155 && i < sr * 0.19) jump = Math.max(jump, Math.abs(d[i] - d[i - 1]));
        }
      }
      return { full, rejected, afterSteal, live: shots.count, peak, jump, made: sources.length,
        retained: sources.filter((v) => v.onended !== null).length };
    }, sr);
    assert.equal(result.full, 30); assert.equal(result.afterSteal, 30); assert.equal(result.rejected, 30);
    assert.equal(result.made, 35); assert.equal(result.live, 0);
    assert.ok(result.peak > 0.1 && result.peak <= 0.890001, JSON.stringify(result));
    assert.ok(result.jump < 0.01, JSON.stringify(result));
    assert.equal(result.retained, 0);
  });

  test('late duplicate of a scheduled note cannot steal another slot at ' + sr, async () => {
    const counts = await page.evaluate(async (sr) => {
      const { Shots } = await import('../../src/audio/voices.ts');
      const ctx = new OfflineAudioContext(2, sr * 3, sr), shots = new Shots(await window.audioStage(ctx));
      const counts: number[] = [];
      for (const delay of [0, 0.3, 0.01, 0.6, 0.9, 1.2]) {
        shots.play('ui_money', { delay }); counts.push(shots.count);
      }
      await ctx.startRendering();
      return [...counts, shots.count];
    }, sr);
    assert.deepEqual(counts, [1, 2, 2, 3, 4, 4, 0]);
  });
}

test('all mixer controls accept finite corrections after a bad frame', async () => {
  const errors = await page.evaluate(async () => {
    const { Mixer } = await import('../../src/audio/mixer.ts');
    const ctx = new OfflineAudioContext(2, 48000, 48000), mix = new Mixer(ctx);
    const failures: string[] = [];
    for (const n of [0.5, NaN, Infinity, -1, 0.5]) {
      for (const [key, run] of Object.entries({
        shelter: () => mix.shelter(n), echo: () => mix.space('stone', n), hit: () => mix.hit(n, n),
        duck: () => mix.duck('ambience', n, n), volume: () => mix.volume('master', n),
      })) {
        try { run(); } catch (e) { failures.push(key + ' ' + n + ' ' + e); }
      }
    }
    return failures;
  });
  assert.deepEqual(errors, []);
});

test('a loud later event can replace a rejected quiet event in the same frame', async () => {
  const started = await page.evaluate(async () => {
    const { Shots } = await import('../../src/audio/voices.ts');
    const ctx = new OfflineAudioContext(2, 144000, 48000), stage = await window.audioStage(ctx);
    const shots = new Shots(stage), names = Object.keys(stage.lib.table.shots);
    const make = ctx.createBufferSource.bind(ctx);
    let sources = 0;
    ctx.createBufferSource = () => { sources++; return make(); };
    for (const name of names.slice(0, 30)) shots.play(name, { gain: 0.3, length: 0.5 });
    shots.play('ui_money', { gain: 0.02 });
    shots.play('ui_money', { gain: 0.9 });
    await ctx.startRendering();
    return sources;
  });
  assert.equal(started, 31);
});

test('visibility recovers an interrupted context and disposal closes it while assets are loading', async () => {
  // Delay only the network. Keep the native AudioContext and its actual state transitions.
  const gate = Promise.withResolvers<void>();
  await page.route('**/assets/audio/sounds.json', async (r) => { await gate.promise; await r.abort(); }, { times: 1 });
  try {
    const states = await page.evaluate(async () => {
      const { createModule } = await import('../../src/audio/module.ts');
      const s = window.audioServices();
      const audio = createModule(s), resume = AudioContext.prototype.resume;
      let ctx: AudioContext, started: Promise<void>;
      AudioContext.prototype.resume = function () { ctx = this; return started = resume.call(this); };
      try {
        await audio.init(); window.dispatchEvent(new Event('pointerdown')); await started!;
        await ctx!.suspend(); document.dispatchEvent(new Event('visibilitychange')); await started!;
        const restored = ctx!.state;
        audio.dispose();
        const closed = ctx!.state;
        if (closed !== 'closed') await ctx!.close();
        return [restored, closed];
      } finally { AudioContext.prototype.resume = resume; }
    });
    assert.deepEqual(states, ['running', 'closed']);
  } finally { gate.resolve(); }
});

for (const sr of rates) {
  test('Three camera yaw swaps ears and a source four times farther loses 12 dB at ' + sr, async () => {
    const powers = await page.evaluate(async (sr) => {
      const { Shots } = await import('../../src/audio/voices.ts');
      const results: number[][] = [];
      for (const [yaw, dx] of [[0, 0.5], [Math.PI, 0.5], [0, 2]]) {
        const ctx = new OfflineAudioContext(2, sr, sr), stage = await window.audioStage(ctx);
        const camera = stage.s.camera;
        camera.position.set(8, 2, 5); camera.rotation.y = yaw; camera.updateMatrixWorld();
        stage.mix.listen(camera.matrixWorld.elements);
        const bad = [...camera.matrixWorld.elements]; bad[12] = 43; bad[14] = NaN;
        stage.mix.listen(bad);
        new Shots(stage).play('step_asphalt', { gain: 0.025, near: 0.5, at: { x: 8 + dx, y: 2, z: 5 } });
        const buffer = await ctx.startRendering();
        results.push([0, 1].map((n) => buffer.getChannelData(n).reduce((sum, v) => sum + v * v, 0)));
      }
      return results;
    }, sr);
    const [[left, right], [turned, other], [, far]] = powers;
    assert.ok(right > 0.001 && left < right / 100 && other < turned / 100);
    assert.ok(Math.abs(powerRatioDb(turned, right)) < 0.2 && Math.abs(powerRatioDb(far, right) + 12) < 0.5, JSON.stringify(powers));
  });

  test('room changes preserve the reverb tail, then decay to silence at ' + sr, async () => {
    const power = await page.evaluate(async (sr) => {
      const { Mixer } = await import('../../src/audio/mixer.ts');
      const ctx = new OfflineAudioContext(2, 4 * sr, sr), mix = new Mixer(ctx);
      await mix.prepare(() => Promise.resolve());
      mix.space('stone', 0.5);
      const osc = ctx.createOscillator(), volume = ctx.createGain();
      osc.frequency.value = 330; volume.gain.value = 0.15;
      osc.connect(volume).connect(mix.out('effects', false)); osc.start(0.5); osc.stop(0.7);
      const door = ctx.suspend(0.7), exit = ctx.suspend(0.85), result = ctx.startRendering();
      await door; mix.space('room', 0.2); await ctx.resume();
      await exit; mix.space(null, 0); await ctx.resume();
      const d = (await result).getChannelData(0);
      return [0.55, 0.9, 1.7, 3.6].map((t) => d.slice(t * sr, (t + 0.1) * sr).reduce((p, v) => p + v * v, 0));
    }, sr);
    assert.ok(power[0] > power[1] && power[1] > 1e-4 && power[1] > 10 * power[2] && power[3] < 1e-8, power.join(', '));
  });
}
function powerRatioDb(a: number, b: number): number { return 10 * Math.log10(a / b); }

test('a playing bed fades on disposal, releases its buffer once and cannot restart', async () => {
  const result = await page.evaluate(async () => {
    const { Loop } = await import('../../src/audio/voices.ts');
    const ctx = new OfflineAudioContext(2, 48000, 48000), stage = await window.audioStage(ctx);
    await stage.lib.load('bed_subway');
    const hold = stage.lib.hold.bind(stage.lib), refs: number[] = [];
    stage.lib.hold = (id, delta) => { refs.push(delta); hold(id, delta); };
    const loop = new Loop(stage, 'bed_subway', 'ambience', { near: 3 });
    loop.at({ x: 0, y: 0, z: -2 }); loop.set(0.4);
    const stop = ctx.suspend(0.5), pending = ctx.startRendering();
    await stop; loop.dispose(); loop.dispose(); loop.set(1); await ctx.resume();
    const d = (await pending).getChannelData(0);
    const peak = (a: number, b: number): number => d.slice(a * 48000, b * 48000).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
    return { refs, playing: loop.playing, bed: peak(0.3, 0.4), tail: peak(0.516, 0.518), end: peak(0.8, 1) };
  });
  assert.deepEqual(result.refs, [1, -1]); assert.equal(result.playing, false);
  assert.ok(result.bed > 0.01 && result.tail > 1e-6 && result.end === 0, JSON.stringify(result));
});

test('repeated hits duck ambience, recover, and the ceiling holds under correlated overload', async () => {
  for (const sr of rates) {
    const levels = await page.evaluate(async (sr) => {
      const { Mixer } = await import('../../src/audio/mixer.ts');
      const ctx = new OfflineAudioContext(2, sr * 2, sr), mix = new Mixer(ctx);
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      gain.gain.value = 0.02;
      tone.connect(gain).connect(mix.out('ambience', false)); tone.start();
      gain.gain.setValueAtTime(100, 1.6);
      const a = ctx.suspend(0.3), b = ctx.suspend(0.36), pending = ctx.startRendering();
      await a; mix.hit(0.7, 0.1); await ctx.resume();
      await b; mix.hit(0.8, 0.25); await ctx.resume();
      const d = (await pending).getChannelData(0);
      return [0.2, 0.48, 1.4, 1.61].map((t) => d.slice(t * sr, (t + 0.08) * sr).reduce((p, v) => Math.max(p, Math.abs(v)), 0));
    }, sr);
    const [open, duck, released, loud] = levels;
    assert.ok(open > 0.01 && duck < open * 0.25 && released > open * 0.95, levels.join(', '));
    assert.ok(loud > 0.8 && loud <= 0.890001, levels.join(', '));
  }
});

test('a real document hide suspends audio even before decoding completes', async () => {
  const gate = Promise.withResolvers<void>();
  await page.route('**/assets/audio/sounds.json', async (r) => { await gate.promise; await r.abort(); }, { times: 1 });
  try {
    const request = page.waitForRequest('**/assets/audio/sounds.json');
    await page.evaluate(async () => {
      const { createModule } = await import('../../src/audio/module.ts');
      const audio = createModule(window.audioServices()), suspend = AudioContext.prototype.suspend;
      AudioContext.prototype.suspend = function () {
        if (document.hidden) localStorage.setItem('hidden-audio-state', this.state);
        return suspend.call(this);
      };
      const resume = AudioContext.prototype.resume;
      let started: Promise<void>;
      AudioContext.prototype.resume = function () { return started = resume.call(this); };
      await audio.init();
      window.dispatchEvent(new Event('pointerdown'));
      await started!;
    });
    await request;
    await page.reload();
    assert.equal(await page.evaluate(() => localStorage.getItem('hidden-audio-state')), 'running');
  } finally { gate.resolve(); }
});
