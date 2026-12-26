import type { EntityState } from '../../contracts/entity.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { attempting, Detector } from './detector.ts';
import { SafePoints } from './safe_point.ts';

function occupied(s: Services, me: Readonly<EntityState>): boolean {
  if (s.hud.screen !== 'playing' || s.input.context === 'menu' || s.hud.subtitle || s.hud.result
    || me.downedS > 0 || me.health <= 0 || me.tags.has('seated') || me.tags.has('cutscene')) return true;
  // This controller already exposes the per-Services game. No global script hook.
  const game = campusJobsOf(s)?.jobs.game;
  if (game && (game.body.frozen || game.opening.view || game.missions.view || game.voice.busy || game.perks.busy)) return true;
  const npc = npcInteractionsOf(s);
  return !!(npc?.talk.activeSession || npc?.indoor.isKaraokeActive || npc?.indoor.activeCard
    || worldInteractionsOf(s)?.seats.sitting || campusShuttleOf(s)?.phase);
}

/** Runs after physics and gameplay, before player.resolve copies the vehicle pose.
 * No scene objects, frame handler or per-tick storage. */
export const createModule: ModuleFactory = (s) => {
  const points = new SafePoints(), detector = new Detector();
  let tracked: Readonly<EntityState> | null = null;
  const toast: HudState['toasts'][number] = { id: -3041, title: '안전한 위치로 이동했습니다', body: '', tone: 'info', untilTick: 0 };
  const writePose = (e: EntityState): void => {
    e.position.x = points.target.x; e.position.y = points.target.y; e.position.z = points.target.z;
    e.yaw = points.yaw; e.pitch = e.roll = 0;
    e.velocity.x = e.velocity.y = e.velocity.z = 0;
  };
  const reset = (): void => {
    tracked = null; detector.reset(); points.clear();
    const list = s.hud.toasts, at = list.indexOf(toast);
    if (at >= 0) list.splice(at, 1);
    toast.untilTick = 0;
  };
  return {
    name: 'stuck_recovery',
    async init() { points.prepare(s); },
    reset, dispose: reset,
    tick: {
      resolve({ dt, tick }) {
        if (toast.untilTick && tick >= toast.untilTick) {
          const at = s.hud.toasts.indexOf(toast);
          if (at >= 0) s.hud.toasts.splice(at, 1);
          toast.untilTick = 0;
        }
        const me = s.entities.get(s.entities.playerId);
        const body = me && (me.vehicle === null ? me : s.entities.get(me.vehicle));
        if (!body || !me || body.authority !== 'physics' || occupied(s, me)) {
          detector.reset(); return;
        }
        if (tracked !== body) { tracked = body; detector.reset(); points.clear(); }
        const driving = me.vehicle !== null;
        const car = driving ? s.physics.vehicle(body.id) : null;
        const walker = driving ? null : s.physics.character(body.id);
        const controller = car ?? walker;
        if (!controller || controller.thrown || s.input.context !== (driving ? 'vehicle' : 'foot')) {
          detector.reset(); return;
        }
        const up = driving ? Math.cos(body.pitch) * Math.cos(body.roll) : 1;
        // Resting on a physical floor is authoritative even far below the
        // terrain. In particular there is no allocating ground query per tick
        // inside a subway station.
        const contact = walker?.grounded || (car && car.wheels[0]?.contact && car.feel.state !== 'down');
        const lost = !contact && points.lost(s, body);
        const reason = detector.step(body, dt, attempting(s.input, driving), up < 0.25, lost);
        if (!reason) {
          if (contact && tick % 12 === 0 && up > 0.85 && Math.abs(body.velocity.y) < 1.2) {
            points.remember(body.position, body.yaw, driving);
          }
          return;
        }
        if (reason === 'stuck' && !points.obstructed(s, body, driving)) return;
        if (!points.find(s, body, driving, lost)) return;
        controller.teleport(points.target, points.yaw);
        s.entities.mutate(body.id, 'physics', writePose);
        if (driving && me.authority === 'script') s.entities.mutate(me.id, 'script', writePose);
        detector.reset(6);
        points.clear();
        toast.body = lost ? '근처의 안전한 바닥으로 옮겼어요.' : driving ? '차량을 다시 세웠어요.' : '장애물에서 벗어났어요.';
        const voice = campusJobsOf(s)?.jobs.game?.voice;
        if (voice) voice.toast(toast.title, toast.body, 'info', 3);
        else {
          toast.untilTick = tick + 180;
          if (!s.hud.toasts.includes(toast)) s.hud.toasts.push(toast);
        }
      },
    },
  };
};
