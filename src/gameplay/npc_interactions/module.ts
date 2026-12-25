import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { directorOf } from '../dynamic_events/module.ts';
import { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { IndoorSpotsManager, PHARMACY_SHIELD_S } from './indoor_spots.ts';
import type { IndoorSpotsSnapshot } from './indoor_spots.ts';
import { NpcTalkManager } from './npc_talk.ts';
import type { NpcTalkSnapshot } from './npc_talk.ts';
import { InteractionPanel } from './panel.ts';
import { RegularBook } from './regular.ts';
import type { FloatingBubble, NpcInteractionsOptions } from './types.ts';

/**
 * Notes the running Game instance per Services on its first tick (matching dynamic_events & ku_activities)
 * so src/gameplay core files remain untouched.
 */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

export interface NpcInteractionsController {
  readonly talk: NpcTalkManager;
  readonly indoor: IndoorSpotsManager;
  readonly regular: RegularBook;
  readonly panel: InteractionPanel;
  readonly isFree: boolean;
  snapshot(): {
    readonly talk: NpcTalkSnapshot;
    readonly indoor: IndoorSpotsSnapshot;
    readonly regular: ReturnType<RegularBook['snapshot']>;
    readonly bubbles: readonly Readonly<FloatingBubble>[];
  };
}

const controllers = new WeakMap<Services, NpcInteractionsController>();
/** Accessor for tests and tooling to inspect the running npc_interactions module. */
export const npcInteractionsOf = (s: Services): NpcInteractionsController | null => controllers.get(s) ?? null;

/**
 * Independent GameModule 'npc_interactions':
 * 1) Context-aware 1:1 3D NPC conversation, 3-choice bottom card, per-role affinity (SaveV1.progress['npc.affinity'])
 * 2) Wave 2 + existing indoor spots (hospital atrium kiosk, pharmacy 60s shield, beophu cafe/diner,
 *    coin karaoke 6-beat rhythm, anam bakery book quote & bread, campus major bookshelves, 12m piano NPC reaction)
 * 3) Anam commercial district regular stamp book (SaveV1.progress['shop.stamps'], 3+ visits -> 20% discount)
 */
export function createNpcInteractions(s: Services, options: NpcInteractionsOptions = {}): GameModule {
  noteGames();
  const headless = options.headless ?? false;
  const rng = s.random('npc_interactions');
  const regular = new RegularBook();

  let game: Game | null = null;
  let gameOff: (() => void)[] = [];
  let eventOff: (() => void)[] = [];
  let disposed = false;
  let pendingTalkPrompt: { key: string; text: string } | null = null;
  let freeFlag = false;

  const panel = new InteractionPanel(
    s,
    {
      onChoice: (id) => { talk.choose(id); },
      onCloseTalk: () => { talk.close(); },
      onKaraokeHit: () => { indoor.hitKaraokeBeat(); },
      onCancelKaraoke: () => { indoor.cancelKaraoke(); },
      onDismissCard: () => { indoor.dismissCard(); },
    },
    headless,
  );

  const indoor = new IndoorSpotsManager(s, rng, regular, panel);
  const talk = new NpcTalkManager(s, rng, panel, indoor);

  const detachGame = (): void => {
    for (const f of gameOff) f();
    gameOff = [];
    game = null;
    talk.attachGame(null);
    indoor.attachGame(null);
  };

  const computeFree = (g: Game | null): boolean => {
    const me = s.entities.get(s.entities.playerId);
    if (!me || me.downedS > 0 || s.hud.screen !== 'playing') return false;
    const dynBusy = (directorOf(s)?.current ?? null) !== null;
    const kuBusy = (kuManagerOf(s)?.active ?? null) !== null;
    if (dynBusy || kuBusy) return false;
    if (!g) return true;
    return (
      !g.stopped &&
      g.missions.running === null &&
      !g.opening.running &&
      !g.perks.busy &&
      g.missions.result === null
    );
  };

  const attachGame = (g: Game): void => {
    detachGame();
    game = g;
    regular.loadFromProgress(g.g.progress);
    talk.attachGame(g);
    indoor.attachGame(g);

    const { sandbox } = g;
    const prevOffers = sandbox.offers;
    sandbox.offers = () => {
      if (indoor.isKaraokeActive) {
        return { markers: [], actions: [] };
      }
      const base = prevOffers.call(sandbox);
      const isFree = computeFree(g);
      const extra = indoor.offers(isFree);
      return {
        markers: [...base.markers, ...extra.markers],
        actions: [...base.actions, ...extra.actions],
      };
    };
    gameOff.push(() => { sandbox.offers = prevOffers; });
  };

  const nearVehicles: EntityId[] = [];
  const hasNearbyVehicle = (): boolean => {
    const me = s.entities.get(s.entities.playerId);
    if (!me || me.vehicle !== null) return false;
    s.entities.query(me.position.x, me.position.z, 3.6, [EntityKind.Vehicle], nearVehicles);
    for (let i = 0; i < nearVehicles.length; i++) {
      const v = s.entities.get(nearVehicles[i]!);
      if (!v || v.authority === 'script') continue;
      if (Math.abs(v.position.y - me.position.y) <= 2.5) return true;
    }
    return false;
  };

  /** True if any mission/sandbox/indoor interactable is currently within reach of the player. */
  const hasCloserOffer = (g: Game | null): boolean => {
    const me = s.entities.get(s.entities.playerId);
    if (!me) return false;
    const offers = g ? g.sandbox.offers() : indoor.offers(true);
    for (const a of offers.actions) {
      if (gapTo(me.position, a.at) < a.radius && a.text() !== null) return true;
    }
    if (g) {
      for (const a of [...g.missions.offers().actions, ...g.town.offers().actions, ...g.perks.offers().actions]) {
        if (gapTo(me.position, a.at) < a.radius && a.text() !== null) return true;
      }
    }
    return false;
  };

  const subscribeEvents = (): void => {
    if (eventOff.length > 0) return;
    const on = <K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): void => {
      eventOff.push(s.events.on(k, f));
    };
    on('vehicle.collided', (e) => {
      if (e.impulse >= 2000) talk.noteIncident(e.at.x, e.at.z);
    });
    on('entity.downed', (e) => {
      const ent = s.entities.get(e.id);
      if (ent) talk.noteIncident(ent.position.x, ent.position.z);
    });
    on('crowd.startled', (e) => {
      talk.noteIncident(e.at.x, e.at.z);
    });
    on('entity.damaged', (e) => {
      if (e.target === s.entities.playerId) {
        indoor.onPlayerDamaged(e.amount);
      }
    });
  };

  const controller: NpcInteractionsController = {
    talk,
    indoor,
    regular,
    panel,
    get isFree(): boolean {
      return freeFlag;
    },
    snapshot() {
      return {
        talk: talk.snapshot(),
        indoor: indoor.snapshot(),
        regular: regular.snapshot(),
        bubbles: panel.listBubbles(),
      };
    },
  };

  return {
    name: 'npc_interactions',
    async init() {
      disposed = false;
      const saved = s.save.read();
      if (saved.status === 'ok') {
        regular.loadFromProgress(saved.save.progress);
        indoor.loadFromProgress(saved.save.progress);
        talk.loadFromProgress(saved.save.progress);
      }
      indoor.init();
      subscribeEvents();
      controllers.set(s, controller);
    },
    tick: {
      script({ dt }) {
        if (disposed) return;
        const g = games.get(s) ?? null;
        if (g && g !== game) attachGame(g);

        const me = s.entities.get(s.entities.playerId);
        if (!me || s.hud.screen === 'title') {
          pendingTalkPrompt = null;
          freeFlag = false;
          return;
        }

        const isFree = computeFree(game);
        freeFlag = isFree;
        panel.tick(dt);
        indoor.tick(dt, isFree);

        const suppressNpcTalk =
          !isFree ||
          me.vehicle !== null ||
          indoor.isKaraokeActive ||
          hasNearbyVehicle() ||
          hasCloserOffer(game);

        talk.tick(dt, isFree, suppressNpcTalk);

        pendingTalkPrompt = null;
        if (!suppressNpcTalk && talk.activeSession === null && talk.nearestCandidate !== null) {
          const cand = talk.nearestCandidate;
          pendingTalkPrompt = { key: 'E', text: `${cand.speaker}에게 말 걸기` };
          if (s.input.pressed('interact')) {
            talk.openTalk(cand.id);
            pendingTalkPrompt = null;
          }
        }
      },
      resolve() {
        if (disposed) return;
        talk.resolve();
        indoor.resolve();

        if (s.hud.screen !== 'playing') return;
        // Surface E prompt for NPC talk only when mission/vehicle/indoor prop did not claim HUD prompt.
        if (pendingTalkPrompt && s.hud.prompt === null && talk.activeSession === null && !indoor.isKaraokeActive) {
          s.hud.prompt = pendingTalkPrompt;
        }
        // Surface active pharmacy shield or karaoke gauge when HUD gauge is free.
        if (indoor.isKaraokeActive) {
          const k = indoor.karaokeState();
          s.hud.gauge = { label: `코노 ${k.beatIndex + 1}/${k.totalBeats}박`, value: k.beatPhase, goodWhenHigh: true };
          s.hud.prompt = { key: 'Space', text: '박자 맞추기 (Esc 중단)' };
        } else if (indoor.shieldS > 0 && s.hud.gauge === null) {
          s.hud.gauge = {
            label: `약국 보호막 ${Math.ceil(indoor.shieldS)}초`,
            value: indoor.shieldS / PHARMACY_SHIELD_S,
            goodWhenHigh: true,
          };
        }
      },
    },
    frame: {
      ui(c) {
        if (disposed) return;
        panel.frame(c, talk.activeSession, indoor.karaokeState(), indoor.activeCard);
      },
    },
    reset() {
      if (disposed) return;
      detachGame();
      talk.reset();
      indoor.reset();
      regular.reset();
      panel.clear();
      pendingTalkPrompt = null;
      freeFlag = false;
      const saved = s.save.read();
      if (saved.status === 'ok') {
        regular.loadFromProgress(saved.save.progress);
        indoor.loadFromProgress(saved.save.progress);
        talk.loadFromProgress(saved.save.progress);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      detachGame();
      for (const f of eventOff) f();
      eventOff = [];
      talk.dispose();
      indoor.dispose();
      panel.dispose();
      regular.reset();
      pendingTalkPrompt = null;
      controllers.delete(s);
    },
  };
}

export const createModule: ModuleFactory = (s) => createNpcInteractions(s);
