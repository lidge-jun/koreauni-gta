/** The same player as in the browser, on the real map and physics but without a screen. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { freeSave, player, scenario } from './support.ts';

const [{ playOpening }, { playRace }, { playDelivery }] = await Promise.all(['first5', 'race', 'delivery'].map(scenario));
const checker = (t: { diagnostic(s: string): void }) => { const failed: string[] = []; return { failed, check(what: string, ok: unknown, detail: unknown = ''): void { t.diagnostic(`${ok ? 'PASS' : 'FAIL'} ${what} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failed.push(what); } }; };

test('opening from an empty save', async (t) => {
  const p = await player({ save: null }), c = checker(t);
  await playOpening({ ...p, check: c.check });
  assert.deepEqual(p.h.errors, []); assert.deepEqual(c.failed, []);
});
test('race: failure, instant retry, clear', async (t) => {
  const p = await player({ save: freeSave() as SaveV1 }), c = checker(t);
  await playRace({ ...p, check: c.check });
  assert.deepEqual(p.h.errors, []); assert.deepEqual(c.failed, []);
});
test('delivery: failure, retry on the scooter, new address, clear', async (t) => {
  const p = await player({ save: freeSave({ player: { position: { x: -482, y: 5, z: 551 } } }) as SaveV1 }), c = checker(t);
  await playDelivery({ ...p, check: c.check });
  assert.deepEqual(p.h.errors, []); assert.deepEqual(c.failed, []);
});
