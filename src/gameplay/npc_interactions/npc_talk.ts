import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { EntityKind, SIM_INDEX_LIMIT, indexOf } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import { ROLES, quarters, roleOf } from '../../actors/npc_roles.ts';
import type { Quarter, Role } from '../../actors/npc_roles.ts';
import { cue } from '../../audio/cues.ts';
import type { Game } from '../game.ts';
import {
  buildDirectionReply,
  buildGiftReply,
  buildGreetReply,
  buildGreeting,
  speakerNameOf,
} from './dialogue.ts';
import { readTalkDeedsV4, talkDeedsV4Of } from './dialogue_campus.ts';
import { mergeProgressIntoSave } from './regular.ts';
import {
  MAX_NPC_AFFINITY,
  NPC_AFFINITY_SAVE_KEY,
  NPC_GIFT_PRICE,
  NPC_TALK_LEAVE_M,
  NPC_TALK_RADIUS_M,
  clamp,
  directionTo,
  dist2D,
  emptyRoleAffinities,
  formatWon,
  npcRoleAffinityKey,
  packRoleAffinities,
  resolveCampusZone,
  timeBandOf,
  unpackRoleAffinities,
  wrapAngle,
} from './types.ts';
import type {
  DialogueContext,
  FloatingBubble,
  NearbyLandmarkHint,
  StudentRank,
  TalkChoice,
  TalkChoiceId,
  TalkSession,
} from './types.ts';

const INCIDENT_MEMORY_S = 18;
const INCIDENT_RADIUS_M = 35;
const TALK_COOLDOWN_S = 0.45;
const GRATITUDE_ANIM_S = 2.6;

export interface BubbleEmitter {
  show(
    key: string,
    entityId: EntityId,
    speaker: string | null,
    text: string,
    durationS: number,
    tag: FloatingBubble['tag'],
    yOffset?: number,
  ): void;
}

export interface TalkTarget {
  readonly id: EntityId;
  readonly role: Role;
  readonly studentRank: StudentRank;
  readonly speaker: string;
  readonly badge: string;
  readonly distanceM: number;
}

export interface LandmarkProvider {
  listHints(): readonly { readonly label: string; readonly kind: 'mission' | 'shop' | 'indoor'; readonly x: number; readonly z: number }[];
}

export interface NpcTalkSnapshot {
  readonly session: TalkSession | null;
  readonly candidate: TalkTarget | null;
  readonly affinities: Readonly<Record<Role, number>>;
  readonly recentIncident: boolean;
  readonly borrowedNpcId: EntityId | null;
}

function explicitRoleFromTags(tags: ReadonlySet<string>): Role | null {
  for (const r of ROLES) {
    if (tags.has(`role:${r}`)) return r;
  }
  return null;
}

function studentRankOf(id: EntityId): StudentRank {
  const bucket = (indexOf(id) * 7 + (id >>> 20)) % 3;
  if (bucket === 0) return 'senior';
  if (bucket === 1) return 'junior';
  return 'peer';
}

/**
 * 1:1 context-aware 3D NPC conversation, 3-choice interaction, and per-role affinity (0..5) persisted
 * in SaveV1.progress['npc.affinity'] (packed) and SaveV1.progress['npc.affinity.<role>'].
 */
export class NpcTalkManager {
  private readonly s: Services;
  private readonly rng: () => number;
  private readonly bubbles: BubbleEmitter;
  private readonly landmarks: LandmarkProvider;
  private game: Game | null = null;
  private quarterFn: ((x: number, z: number) => Quarter) | null = null;

  private readonly affinities: Record<Role, number> = emptyRoleAffinities();
  private readonly nearPeds: EntityId[] = [];

  private session: TalkSession | null = null;
  private sessionCtx: DialogueContext | null = null;
  private candidate: TalkTarget | null = null;
  private pendingBorrowId: EntityId | null = null;
  private borrowedNpcId: EntityId | null = null;
  private gratitudeNpc: { id: EntityId; remainingS: number; baseYaw: number; phase: number } | null = null;
  private cooldownS = 0;

  private lastIncident: { x: number; z: number; remainingS: number } | null = null;
  private saveLoaded = false;
  /** Campus lines told since the game began. */
  private readonly heard = new Set<string>();

  constructor(s: Services, rng: () => number, bubbles: BubbleEmitter, landmarks: LandmarkProvider) {
    this.s = s;
    this.rng = rng;
    this.bubbles = bubbles;
    this.landmarks = landmarks;
  }

  attachGame(game: Game | null): void {
    this.game = game;
    if (game) {
      this.loadFromProgress(game.g.progress);
    }
  }

  get activeSession(): TalkSession | null {
    return this.session;
  }

  get nearestCandidate(): TalkTarget | null {
    return this.candidate;
  }

  affinityOf(role: Role): number {
    return this.affinities[role] ?? 0;
  }

  snapshot(): NpcTalkSnapshot {
    return {
      session: this.session,
      candidate: this.candidate,
      affinities: { ...this.affinities },
      recentIncident: this.hasRecentIncidentNearPlayer(),
      borrowedNpcId: this.borrowedNpcId,
    };
  }

  /** Record a nearby collision / downed / startled incident for contextual NPC remarks. */
  noteIncident(x: number, z: number): void {
    this.lastIncident = { x, z, remainingS: INCIDENT_MEMORY_S };
  }

  hasRecentIncidentNear(x: number, z: number): boolean {
    if (!this.lastIncident || this.lastIncident.remainingS <= 0) return false;
    return dist2D(x, z, this.lastIncident.x, this.lastIncident.z) <= INCIDENT_RADIUS_M;
  }

  private hasRecentIncidentNearPlayer(): boolean {
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return false;
    return this.hasRecentIncidentNear(me.position.x, me.position.z);
  }

  loadFromSave(): void {
    this.saveLoaded = true;
    if (this.game) {
      this.loadFromProgress(this.game.g.progress);
      return;
    }
    try {
      const res = this.s.save.read();
      if (res.status === 'ok') {
        this.loadFromProgress(res.save.progress);
        return;
      }
    } catch {
      // A save out of reach is treated like a damaged one.
    }
    for (const r of ROLES) this.affinities[r] = 0;
  }

  loadFromProgress(progress: Readonly<Record<string, number>>): void {
    this.saveLoaded = true;
    const unpacked = unpackRoleAffinities(progress[NPC_AFFINITY_SAVE_KEY] ?? 0);
    for (const r of ROLES) {
      const perRole = progress[npcRoleAffinityKey(r)];
      if (typeof perRole === 'number' && Number.isFinite(perRole) && perRole >= 0) {
        this.affinities[r] = clamp(Math.floor(perRole), 0, MAX_NPC_AFFINITY);
      } else {
        this.affinities[r] = clamp(unpacked[r] ?? 0, 0, MAX_NPC_AFFINITY);
      }
    }
  }

  private persistAffinities(): void {
    const packed = packRoleAffinities(this.affinities);
    const patch: Record<string, number> = { [NPC_AFFINITY_SAVE_KEY]: packed };
    for (const r of ROLES) {
      const v = this.affinities[r] ?? 0;
      if (v > 0) patch[npcRoleAffinityKey(r)] = v;
    }

    if (this.game) {
      Object.assign(this.game.g.progress, patch);
      this.game.save();
    } else {
      try {
        mergeProgressIntoSave(this.s.save, patch, this.s.environment.clockMinutes);
      } catch {
        // The talk goes on. The affinity stays in memory and is written with the next change.
      }
    }
  }

  /** Resolve NPC role using npc_roles.ts plus tag/archetype fallbacks. */
  resolveRole(e: Readonly<EntityState>): Role {
    const tagged = explicitRoleFromTags(e.tags);
    if (tagged) return tagged;
    this.quarterFn ??= quarters(this.s.world);
    const seed = ((indexOf(e.id) * 0.6180339887) % 1 + 1) % 1;
    const role = roleOf({
      key: e.archetype,
      seed,
      tags: e.tags,
      vehicle: null,
      quarter: this.quarterFn(e.position.x, e.position.z),
      wears: null,
    });
    if (role) return role;
    if (e.archetype === 'assistant') return 'guard';
    if (e.archetype === 'shopkeeper') return 'shopkeeper';
    if (e.archetype === 'studentB' || e.archetype === 'studentD') return 'student_f';
    return 'student_m';
  }

  private isTalkablePed(e: Readonly<EntityState>, playerY: number): boolean {
    if (e.kind !== EntityKind.Ped) return false;
    if (e.downedS > 0 || e.health <= 0) return false;
    if (Math.abs(e.position.y - playerY) > 1.8) return false;
    if (e.tags.has('hostile') || e.tags.has('mission') || e.tags.has('event')) return false;
    return true;
  }

  /** Find nearest non-hostile 3D NPC within 2.6m of the player. */
  findCandidate(): TalkTarget | null {
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me || me.vehicle !== null || me.downedS > 0) return null;

    this.s.entities.query(me.position.x, me.position.z, NPC_TALK_RADIUS_M, [EntityKind.Ped], this.nearPeds);
    let best: { e: Readonly<EntityState>; d: number } | null = null;
    for (let i = 0; i < this.nearPeds.length; i++) {
      const e = this.s.entities.get(this.nearPeds[i]!);
      if (!e || !this.isTalkablePed(e, me.position.y)) continue;
      const d = dist2D(me.position.x, me.position.z, e.position.x, e.position.z);
      if (d <= NPC_TALK_RADIUS_M && (!best || d < best.d)) {
        best = { e, d };
      }
    }
    if (!best) return null;
    const role = this.resolveRole(best.e);
    const rank = studentRankOf(best.e.id);
    const { speaker, badge } = speakerNameOf(role, rank);
    return { id: best.e.id, role, studentRank: rank, speaker, badge, distanceM: best.d };
  }

  private currentMoney(): number {
    return this.game ? this.game.g.money : this.s.hud.money;
  }

  private currentCredits(): number {
    return this.game ? this.game.g.credits : this.s.hud.credits;
  }

  private currentWarningLevel(): number {
    return this.game ? this.game.warning.level : this.s.hud.warning;
  }

  private buildChoices(greeted: boolean, gifted: boolean): readonly TalkChoice[] {
    const money = this.currentMoney();
    return [
      {
        id: 1,
        label: '인사하기 / 안부 묻기',
        sublabel: greeted ? '한 번 더 이야기 듣기' : '호감도 +1 · 캠퍼스 팁',
        enabled: true,
      },
      {
        id: 2,
        label: '길 / 소문 묻기',
        sublabel: '가까운 미션·상가·실내 방향 안내',
        enabled: true,
      },
      {
        id: 3,
        label: `커피/간식 건네기 (${formatWon(NPC_GIFT_PRICE)})`,
        sublabel: gifted
          ? '이미 감사 인사를 받았어요'
          : money >= NPC_GIFT_PRICE
            ? '호감도 +2 · 체력·스태미나 보답'
            : `잔액 부족 (보유 ${formatWon(money)})`,
        enabled: !gifted,
      },
    ];
  }

  private buildContextFor(npc: Readonly<EntityState>, role: Role, studentRank: StudentRank): DialogueContext {
    const me = this.s.entities.get(this.s.entities.playerId);
    const pos = me?.position ?? npc.position;
    const groundHit = this.s.world.ground(pos.x, pos.z, pos.y + 0.5);
    const clockMinutes = this.s.environment.clockMinutes;
    return {
      role,
      studentRank,
      clockMinutes,
      timeBand: timeBandOf(clockMinutes),
      weather: this.s.environment.weather,
      zone: resolveCampusZone(pos, groundHit?.placeId),
      credits: this.currentCredits(),
      warningLevel: this.currentWarningLevel(),
      affinity: this.affinityOf(role),
      recentIncident: this.hasRecentIncidentNear(pos.x, pos.z),
      // Read once for each talk. The running game is newer than its save and costs no parsing.
      ...(this.game ? talkDeedsV4Of(this.game.g.progress) : readTalkDeedsV4(this.s.save)),
      heard: this.heard,
    };
  }

  /** Open 1:1 conversation with a nearby NPC (or specific NPC id). */
  openTalk(targetId?: EntityId): TalkSession | null {
    if (!this.saveLoaded) this.loadFromSave();
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me || me.vehicle !== null || me.downedS > 0) return null;

    let target: TalkTarget | null = null;
    if (targetId !== undefined) {
      const e = this.s.entities.get(targetId);
      if (!e || !this.isTalkablePed(e, me.position.y)) return null;
      const d = dist2D(me.position.x, me.position.z, e.position.x, e.position.z);
      if (d > NPC_TALK_LEAVE_M) return null;
      const role = this.resolveRole(e);
      const studentRank = studentRankOf(e.id);
      const { speaker, badge } = speakerNameOf(role, studentRank);
      target = { id: e.id, role, studentRank, speaker, badge, distanceM: d };
    } else {
      target = this.candidate ?? this.findCandidate();
    }
    if (!target) return null;

    const npc = this.s.entities.get(target.id);
    if (!npc) return null;

    if (this.session && this.session.npcId !== target.id) {
      this.close();
    }

    const ctx = this.buildContextFor(npc, target.role, target.studentRank);
    const greeting = buildGreeting(ctx, this.rng);
    this.sessionCtx = ctx;
    interactionsOf(this.s)?.talkTo(npc.id);
    this.session = {
      npcId: target.id,
      role: target.role,
      speaker: target.speaker,
      roleBadge: target.badge,
      affinity: ctx.affinity,
      zone: ctx.zone,
      greeting,
      reply: null,
      replyTone: 'info',
      greeted: false,
      gifted: false,
      choices: this.buildChoices(false, false),
    };

    if (npc.authority === 'sim' && indexOf(npc.id) < SIM_INDEX_LIMIT) {
      this.pendingBorrowId = npc.id;
    } else if (npc.authority === 'script') {
      const faceYaw = yawOf(me.position.x - npc.position.x, me.position.z - npc.position.z);
      this.s.entities.mutate(npc.id, 'script', (q) => {
        q.yaw = faceYaw;
        q.velocity.x = 0;
        q.velocity.z = 0;
      });
    }

    cue('open');
    this.bubbles.show(`talk:${npc.id}`, npc.id, target.speaker, greeting, 4.0, 'talk', 1.98);
    return this.session;
  }

  /** Execute choice [1], [2], or [3] in the active conversation. */
  choose(choiceId: TalkChoiceId): { ok: boolean; reply: string; affinity: number; moneySpent: number } {
    const ses = this.session;
    const ctx = this.sessionCtx;
    if (!ses || !ctx) return { ok: false, reply: '', affinity: 0, moneySpent: 0 };

    const me = this.s.entities.get(this.s.entities.playerId);
    const npc = this.s.entities.get(ses.npcId);
    if (!me || !npc) {
      this.close();
      return { ok: false, reply: '', affinity: 0, moneySpent: 0 };
    }

    if (choiceId === 1) {
      let nextAff = this.affinityOf(ses.role);
      if (!ses.greeted) {
        nextAff = clamp(nextAff + 1, 0, MAX_NPC_AFFINITY);
        this.affinities[ses.role] = nextAff;
        this.persistAffinities();
      }
      const nextCtx: DialogueContext = { ...ctx, affinity: nextAff };
      const reply = buildGreetReply(nextCtx, this.rng);
      interactionsOf(this.s)?.play('waveGreet');
      this.sessionCtx = nextCtx;
      this.session = {
        ...ses,
        affinity: nextAff,
        greeted: true,
        reply,
        replyTone: 'good',
        choices: this.buildChoices(true, ses.gifted),
      };
      cue('select');
      this.bubbles.show(`talk:${npc.id}`, npc.id, ses.speaker, reply, 4.5, 'talk', 1.98);
      if (!ses.greeted && this.game) {
        this.game.voice.toast(`${ses.speaker} 호감도 +1`, `현재 친밀도 ${nextAff}/${MAX_NPC_AFFINITY}`, 'good', 3.5);
      }
      return { ok: true, reply, affinity: nextAff, moneySpent: 0 };
    }

    if (choiceId === 2) {
      const hints = this.collectNearbyHints(me.position);
      const reply = buildDirectionReply(ctx, hints, this.rng);
      this.session = {
        ...ses,
        reply,
        replyTone: 'info',
        choices: this.buildChoices(ses.greeted, ses.gifted),
      };
      cue('page');
      this.bubbles.show(`talk:${npc.id}`, npc.id, ses.speaker, reply, 4.8, 'talk', 1.98);
      return { ok: true, reply, affinity: ses.affinity, moneySpent: 0 };
    }

    // Choice [3]: 커피/간식 건네기 (₩1,500)
    if (ses.gifted) {
      const reply = '방금 주신 커피 맛있게 마시고 있어요! 정말 고마워요.';
      this.session = { ...ses, reply, replyTone: 'info', choices: this.buildChoices(ses.greeted, true) };
      return { ok: false, reply, affinity: ses.affinity, moneySpent: 0 };
    }

    const balance = this.currentMoney();
    if (balance < NPC_GIFT_PRICE) {
      const reply = `잔액이 부족합니다. 커피/간식을 건네려면 ${formatWon(NPC_GIFT_PRICE)}이 필요해요.`;
      this.session = {
        ...ses,
        reply,
        replyTone: 'warn',
        choices: this.buildChoices(ses.greeted, false),
      };
      cue('error');
      this.game?.voice.toast('잔액 부족', `${formatWon(NPC_GIFT_PRICE)}이 필요합니다`, 'bad', 3);
      return { ok: false, reply, affinity: ses.affinity, moneySpent: 0 };
    }

    // Deduct ₩1,500
    if (this.game) {
      this.game.pay(-NPC_GIFT_PRICE, 'npc_gift');
    } else {
      this.s.hud.money = Math.max(0, this.s.hud.money - NPC_GIFT_PRICE);
      this.s.events.emit('money.changed', { delta: -NPC_GIFT_PRICE, balance: this.s.hud.money, reason: 'npc_gift' });
    }

    const nextAff = clamp(this.affinityOf(ses.role) + 2, 0, MAX_NPC_AFFINITY);
    this.affinities[ses.role] = nextAff;
    this.persistAffinities();

    const rewardSummary = this.applyGiftReward(ses.role, nextAff);
    const nextCtx: DialogueContext = { ...ctx, affinity: nextAff };
    const { reply, bubble } = buildGiftReply(nextCtx, nextAff, rewardSummary);

    this.sessionCtx = nextCtx;
    this.session = {
      ...ses,
      affinity: nextAff,
      gifted: true,
      reply,
      replyTone: 'good',
      choices: this.buildChoices(ses.greeted, true),
    };

    // Trigger NPC gratitude gesture & floating bubble.
    this.gratitudeNpc = { id: npc.id, remainingS: GRATITUDE_ANIM_S, baseYaw: npc.yaw, phase: 0 };
    this.bubbles.show(`gift:${npc.id}`, npc.id, ses.speaker, bubble, 4.2, 'gift', 2.02);
    cue('coffee');
    this.game?.voice.toast(`${ses.speaker} 선물 완료`, `호감도 +2 (${nextAff}/${MAX_NPC_AFFINITY}) · ${rewardSummary}`, 'good', 4.5);
    return { ok: true, reply, affinity: nextAff, moneySpent: NPC_GIFT_PRICE };
  }

  private applyGiftReward(role: Role, nextAffinity: number): string {
    const me = this.s.entities.get(this.s.entities.playerId);
    if (me) {
      const healTo = role === 'doctor' || role === 'nurse' ? me.maxHealth : Math.min(me.maxHealth, me.health + 25);
      this.s.entities.mutate(me.id, me.authority, (e) => {
        e.health = healTo;
      });
    }
    if (this.game) {
      this.game.sandbox.eats.coffeeS = Math.max(this.game.sandbox.eats.coffeeS, 30);
      this.game.body.boost(6, 8.2);
    }

    if (role === 'doctor' || role === 'nurse') {
      if (this.game) this.game.body.guard = true;
      return '체력 완전 회복 · 넘어짐 방어 버프';
    }
    if (role === 'shopkeeper' || role === 'rider') {
      const tip = 600;
      if (this.game) {
        this.game.pay(tip, 'npc_thanks');
      } else {
        this.s.hud.money += tip;
        this.s.events.emit('money.changed', { delta: tip, balance: this.s.hud.money, reason: 'npc_thanks' });
      }
      return `체력 +25 · 스태미나 버프 · 답례 용돈 ${formatWon(tip)}`;
    }
    if (role === 'professor') {
      if (this.game && nextAffinity >= MAX_NPC_AFFINITY && !this.game.has('npc.prof.credit')) {
        this.game.g.progress['npc.prof.credit'] = 1;
        this.game.credit(1, 'npc_professor');
        this.game.save();
        return '체력 +25 · 스태미나 버프 · 교수님 추천 학점 +1!';
      }
      return '체력 +25 · 스태미나 버프 · 전공 시험 핵심 팁';
    }
    if (role === 'guard') {
      if (this.game && this.game.warning.points > 0) {
        this.game.warning.reset(Math.max(0, this.game.warning.points - 10));
        return '체력 +25 · 스태미나 버프 · 경비원 선처(경고 완화)';
      }
      return '체력 +25 · 스태미나 버프 · 안전 지름길 팁';
    }
    return '체력 +25 · 스태미나 버프 · 캠퍼스 꿀팁';
  }

  private collectNearbyHints(from: { x: number; z: number }): NearbyLandmarkHint[] {
    const raw: { label: string; kind: 'mission' | 'shop' | 'indoor'; x: number; z: number }[] = [
      ...this.landmarks.listHints(),
    ];

    // Add registered places
    for (const p of this.s.places.all()) {
      raw.push({ label: p.label, kind: 'indoor', x: p.center.x, z: p.center.z });
    }

    // Add game activities & eats if Game is attached
    if (this.game) {
      for (const e of this.game.content.map.eats) {
        raw.push({ label: e.label, kind: 'shop', x: e.at[0], z: e.at[1] });
      }
      for (const a of this.game.content.activities) {
        if (this.game.missions.closed(a) === null) {
          raw.push({ label: a.title, kind: 'mission', x: a.at[0], z: a.at[1] });
        }
      }
    }

    const seen = new Set<string>();
    const out: NearbyLandmarkHint[] = [];
    for (const item of raw) {
      if (seen.has(item.label)) continue;
      const d = dist2D(from.x, from.z, item.x, item.z);
      if (d < 4 || d > 950) continue;
      seen.add(item.label);
      const { direction, distanceM } = directionTo(from, item);
      out.push({ label: item.label, kind: item.kind, direction, distanceM });
    }

    out.sort((a, b) => a.distanceM - b.distanceM);
    return out.slice(0, 3);
  }

  close(): void {
    interactionsOf(this.s)?.talkTo(null);
    this.session = null;
    this.sessionCtx = null;
    this.pendingBorrowId = null;
    this.cooldownS = TALK_COOLDOWN_S;
    this.releaseBorrowed();
  }

  private releaseBorrowed(): void {
    if (this.borrowedNpcId === null) return;
    const id = this.borrowedNpcId;
    this.borrowedNpcId = null;
    const e = this.s.entities.get(id);
    if (e && e.authority === 'script') {
      this.s.entities.setAuthority(id, 'sim');
      try {
        this.s.sim.release(id);
      } catch {
        // Sim may have already despawned or reset the agent.
      }
    }
  }

  tick(dt: number, free: boolean, suppressCandidate: boolean): void {
    if (!this.saveLoaded) this.loadFromSave();
    this.cooldownS = Math.max(0, this.cooldownS - dt);

    if (this.lastIncident) {
      this.lastIncident.remainingS -= dt;
      if (this.lastIncident.remainingS <= 0) this.lastIncident = null;
    }

    // Animate NPC gratitude gesture (gentle cheerful sway)
    if (this.gratitudeNpc) {
      this.gratitudeNpc.remainingS -= dt;
      this.gratitudeNpc.phase += dt * 10;
      const gNpc = this.s.entities.get(this.gratitudeNpc.id);
      if (!gNpc || this.gratitudeNpc.remainingS <= 0) {
        this.gratitudeNpc = null;
      } else if (gNpc.authority === 'script') {
        const sway = Math.sin(this.gratitudeNpc.phase) * 0.18;
        const targetYaw = this.gratitudeNpc.baseYaw + sway;
        this.s.entities.mutate(gNpc.id, 'script', (q) => {
          q.yaw = targetYaw;
          q.velocity.x = 0;
          q.velocity.z = 0;
        });
      }
    }

    const me = this.s.entities.get(this.s.entities.playerId);
    const playing = this.s.hud.screen === 'playing';

    // Validate open session
    if (this.session) {
      const npc = this.s.entities.get(this.session.npcId);
      const invalid =
        !playing ||
        !free ||
        !me ||
        me.vehicle !== null ||
        me.downedS > 0 ||
        !npc ||
        npc.downedS > 0 ||
        dist2D(me.position.x, me.position.z, npc.position.x, npc.position.z) > NPC_TALK_LEAVE_M;
      if (invalid) {
        this.close();
      } else if (npc.authority === 'script' && (!this.gratitudeNpc || this.gratitudeNpc.id !== npc.id)) {
        const wantYaw = yawOf(me.position.x - npc.position.x, me.position.z - npc.position.z);
        const turn = wrapAngle(wantYaw - npc.yaw);
        this.s.entities.mutate(npc.id, 'script', (q) => {
          q.yaw += clamp(turn, -8 * dt, 8 * dt);
          q.velocity.x = 0;
          q.velocity.z = 0;
        });
      }
    }

    // Scan for talkable NPC candidate when idle & free
    if (!playing || !free || suppressCandidate || this.session !== null || this.cooldownS > 0) {
      this.candidate = null;
      return;
    }
    this.candidate = this.findCandidate();
  }

  /** Phase 'resolve': borrow sim ped safely when talking, and release if session closed. */
  resolve(): void {
    if (this.pendingBorrowId !== null && this.session && this.pendingBorrowId === this.session.npcId) {
      const id = this.pendingBorrowId;
      this.pendingBorrowId = null;
      const e = this.s.entities.get(id);
      if (e && e.authority === 'sim' && indexOf(id) < SIM_INDEX_LIMIT) {
        try {
          this.s.sim.takeover(id);
          this.s.entities.setAuthority(id, 'script');
          this.borrowedNpcId = id;
        } catch {
          this.borrowedNpcId = null;
        }
      }
    }
    if (!this.session && this.borrowedNpcId !== null) {
      this.releaseBorrowed();
    }
  }

  reset(): void {
    this.close();
    this.candidate = null;
    this.gratitudeNpc = null;
    this.lastIncident = null;
    this.cooldownS = 0;
    this.saveLoaded = false;
    this.heard.clear();
  }

  dispose(): void {
    this.reset();
    this.game = null;
    this.quarterFn = null;
  }
}
