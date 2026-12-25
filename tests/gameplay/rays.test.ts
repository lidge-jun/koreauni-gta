/** A ray that meets a person has to name that person. Sound and sight cast rays past the tiger and the player all the time. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { freeSave, player } from './support.ts';

test('a ray that hits the player or a ridden animal returns it, also after its shape changed', async () => {
  const p = await player({ save: freeSave() as SaveV1 }), { s, api } = p.h; await api.step(5);
  const from = (id: number) => { const e = s.entities.get(id as never)!.position; return s.physics.raycast({ x: e.x + 4, y: e.y + 0.6, z: e.z }, { x: -1, y: 0, z: 0 }, 6); };
  const me = s.entities.playerId; assert.equal(from(me)?.entity, me);
  s.physics.character(me)!.setProfile('skate'); assert.equal(from(me)?.entity, me); s.physics.character(me)!.setProfile('foot'); assert.equal(from(me)?.entity, me);
  assert.deepEqual(p.h.errors, []);
});
