import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { BubblePool } from './bubbles.ts';
import { clamp, dist2D, pick, wrapAngle } from './types.ts';
import type { DistrictZone, SchedulePeriod } from './types.ts';

/** 08:40..09:05 morning class rush (in minutes from midnight). */
export const MORNING_RUSH_START = 8 * 60 + 40; // 520
export const MORNING_RUSH_END = 9 * 60 + 5; // 545
/** 12:00..13:15 Chamsari / Beophu lunch parade. */
export const LUNCH_START = 12 * 60; // 720
export const LUNCH_END = 13 * 60 + 15; // 795
/** 19:00..22:30 Chamsari / Ogeori evening gatherings & Hospital shift/ER atmosphere. */
export const EVENING_START = 19 * 60; // 1140
export const EVENING_END = 22 * 60 + 30; // 1350

const MAX_SCHEDULE_PEDS = 4;
const PED_DESPAWN_DIST_M = 62;
const BUBBLE_INTERVAL_S = 3.8;

const LECTURE_HALLS: readonly { readonly name: string; readonly x: number; readonly z: number }[] = [
  { name: '본관', x: -140, z: -128 },
  { name: 'SK미래관', x: -89, z: 65 },
  { name: '인문사회관', x: -210, z: -85 },
  { name: '과학도서관', x: -594, z: 542 },
  { name: '하나스퀘어', x: -716, z: 372 },
];

const MORNING_LINES = [
  '아 1교시 출석 끝났다...',
  '9시 수업인데 뛰어야 해!',
  '교수님 5분만 늦게 들어오세요 제발',
  '지각이다 지각!!',
  '커피 살 시간도 없네 ㅠㅠ',
] as const;

const LUNCH_CHAMSARI_LINES = [
  '오늘 참살이 뭐 먹지? 제육 vs 국밥',
  '점심시간 순삭이네 빨리 가자!',
  '줄 서기 전에 먼저 가서 자리 잡아!',
  '식후 아아 한 잔 필수지~',
] as const;

const LUNCH_BEOPHU_LINES = [
  '법후 식당 줄 길려나?',
  '오늘 법후 제육 땡긴다!',
  '점심 먹고 카페 법후 가자~',
  '오후 수업 전에 빨리 먹어야 해!',
] as const;

const EVENING_GATHERING_LINES = [
  '수업 끝났다! 오늘 1차 어디야?',
  '오거리에서 애들 만나기로 했어!',
  '안암 밤공기 좋다~ 파전에 막걸리?',
  '팀플 끝난 기념으로 치킨 가자!',
] as const;

const HOSPITAL_EVENING_LINES = [
  '나이트 교대 시간 다 됐다!',
  '응급실 구급차 들어옵니다, 길 비켜주세요!',
  '이브닝 인계 마치고 바로 내려갈게요',
  '안암병원 앞은 조용히 해 주세요',
] as const;

const STUDENT_ARCHETYPES = ['studentA', 'studentB', 'studentC', 'studentD'] as const;

interface SchedulePed {
  readonly id: EntityId;
  readonly role: 'rush' | 'lunch' | 'evening' | 'hospital';
  readonly speed: number;
  targetX: number;
  targetZ: number;
  originX: number;
  originZ: number;
  returning: boolean;
  bubbleCooldownS: number;
}

/** Classify game clock minutes (0..1440) into the active campus/Anam daily schedule period. */
export function periodOf(clockMinutes: number): SchedulePeriod {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  if (m >= MORNING_RUSH_START && m <= MORNING_RUSH_END) return 'morning_rush';
  if (m >= LUNCH_START && m <= LUNCH_END) return 'lunch_parade';
  if (m >= EVENING_START && m <= EVENING_END) return 'evening_life';
  return 'normal';
}

/** Classify world (x, z) coordinates into named campus & Anam districts. */
export function districtOf(x: number, z: number): DistrictZone {
  if (dist2D(x, z, -630, 145) <= 165) return 'hospital';
  if (dist2D(x, z, -412, 620) <= 140) return 'ogeori';
  if (dist2D(x, z, -414, 410) <= 155) return 'chamsari';
  if (dist2D(x, z, 35, -535) <= 155) return 'beophu';
  if (dist2D(x, z, -95, -80) <= 240 || dist2D(x, z, -620, 440) <= 185) return 'campus';
  return 'other';
}

/** Nearest campus lecture hall to (x, z). */
export function nearestLectureHall(x: number, z: number): { readonly name: string; readonly x: number; readonly z: number } {
  let best = LECTURE_HALLS[0]!;
  let bestD = Infinity;
  for (const h of LECTURE_HALLS) {
    const d = dist2D(x, z, h.x, h.z);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

export interface ScheduleSnapshot {
  readonly period: SchedulePeriod;
  readonly district: DistrictZone;
  readonly activeRole: 'rush' | 'lunch' | 'evening' | 'hospital' | null;
  readonly pedCount: number;
  readonly peds: readonly { readonly id: EntityId; readonly role: SchedulePed['role']; readonly speed: number; readonly targetX: number; readonly targetZ: number }[];
}

/**
 * Time-of-day campus & Anam life director:
 * - 08:40~09:05: Morning class rush toward lecture halls with late-for-class bubbles
 * - 12:00~13:15: Chamsari-gil & Beophu lunch parades
 * - 19:00~22:30: Chamsari-gil & Anam Ogeori evening gatherings + Anam Hospital shift-change & ER atmosphere
 *
 * Uses a tiny bounded pool of script-owned ambient peds plus read-only speech bubbles on nearby sim peds.
 */
export class CampusSchedule {
  private readonly s: Services;
  private readonly bubbles: BubblePool;
  private readonly rng: () => number;
  private readonly peds: SchedulePed[] = [];
  private readonly nearPeds: EntityId[] = [];
  private readonly simBubbleCooldown = new Map<EntityId, number>();

  private period: SchedulePeriod = 'normal';
  private district: DistrictZone = 'other';
  private activeRole: SchedulePed['role'] | null = null;
  private scanTick = 0;
  private ambientBubbleTimerS = 1.5;

  constructor(s: Services, bubbles: BubblePool, rng: () => number) {
    this.s = s;
    this.bubbles = bubbles;
    this.rng = rng;
  }

  get count(): number {
    return this.peds.length;
  }

  snapshot(): ScheduleSnapshot {
    return {
      period: this.period,
      district: this.district,
      activeRole: this.activeRole,
      pedCount: this.peds.length,
      peds: this.peds.map((p) => ({
        id: p.id,
        role: p.role,
        speed: p.speed,
        targetX: p.targetX,
        targetZ: p.targetZ,
      })),
    };
  }

  private resolveRole(period: SchedulePeriod, district: DistrictZone): SchedulePed['role'] | null {
    if (period === 'morning_rush' && district === 'campus') return 'rush';
    if (period === 'lunch_parade' && (district === 'chamsari' || district === 'beophu')) return 'lunch';
    if (period === 'evening_life') {
      if (district === 'hospital') return 'hospital';
      if (district === 'chamsari' || district === 'ogeori') return 'evening';
    }
    return null;
  }

  private linesFor(role: SchedulePed['role'], district: DistrictZone): readonly string[] {
    switch (role) {
      case 'rush': return MORNING_LINES;
      case 'lunch': return district === 'beophu' ? LUNCH_BEOPHU_LINES : LUNCH_CHAMSARI_LINES;
      case 'evening': return EVENING_GATHERING_LINES;
      case 'hospital': return HOSPITAL_EVENING_LINES;
    }
  }

  private speakerFor(role: SchedulePed['role'], index: number): string {
    switch (role) {
      case 'rush': return '지각생';
      case 'lunch': return '학생';
      case 'evening': return '안암 행인';
      case 'hospital': return index % 2 === 0 ? '간호사' : '전공의';
    }
  }

  private findSpotNear(x: number, z: number, refY: number, minR: number, maxR: number): { x: number; y: number; z: number } | null {
    for (let attempt = 0; attempt < 8; attempt++) {
      const a = this.rng() * Math.PI * 2;
      const r = minR + this.rng() * (maxR - minR);
      const cx = x + Math.cos(a) * r;
      const cz = z + Math.sin(a) * r;
      if (this.s.world.buildingAt(cx, cz)) continue;
      const g = this.s.world.ground(cx, cz, refY + 1.0);
      if (g && Math.abs(g.y - refY) < 4) return { x: cx, y: g.y, z: cz };
    }
    return null;
  }

  private spawnGroup(role: SchedulePed['role'], district: DistrictZone, px: number, py: number, pz: number): void {
    const needed = MAX_SCHEDULE_PEDS - this.peds.length;
    if (needed <= 0) return;

    const hall = nearestLectureHall(px, pz);
    const baseSpot = this.findSpotNear(px, pz, py, 6, 15);
    if (!baseSpot) return;

    for (let i = 0; i < needed; i++) {
      const idx = this.peds.length;
      const spreadX = role === 'lunch' || role === 'evening' ? (i % 2 === 0 ? -0.9 : 0.9) : (this.rng() - 0.5) * 8;
      const spreadZ = role === 'lunch' || role === 'evening' ? Math.floor(i / 2) * 1.4 : (this.rng() - 0.5) * 8;
      let sx = baseSpot.x + spreadX;
      let sz = baseSpot.z + spreadZ;
      if (this.s.world.buildingAt(sx, sz)) {
        sx = baseSpot.x;
        sz = baseSpot.z;
      }
      const g = this.s.world.ground(sx, sz, baseSpot.y + 0.8);
      if (!g) continue;

      let targetX = sx;
      let targetZ = sz;
      let speed = 1.4;
      let archetype: string = STUDENT_ARCHETYPES[idx % STUDENT_ARCHETYPES.length]!;
      const tags = new Set<string>(['street_life', 'schedule', `schedule:${role}`]);

      if (role === 'rush') {
        targetX = hall.x;
        targetZ = hall.z;
        speed = 2.9 + this.rng() * 0.6;
      } else if (role === 'lunch') {
        if (district === 'beophu') {
          // Walk along Beophu diner <-> cafe row
          const toCafe = dist2D(sx, sz, 87, -558) > dist2D(sx, sz, -10, -527);
          targetX = toCafe ? 85 : -10;
          targetZ = toCafe ? -555 : -527;
        } else {
          // Walk along Chamsari-gil north-south food strip
          const goSouth = sz < 420;
          targetX = -414 + spreadX * 0.5;
          targetZ = goSouth ? 495 : 335;
        }
        speed = 1.35 + this.rng() * 0.25;
      } else if (role === 'evening') {
        // Stroll & gather along Chamsari / Anam Ogeori nightlife strip
        const toOgeori = district === 'chamsari';
        targetX = toOgeori ? -412 + spreadX : -414 + spreadX;
        targetZ = toOgeori ? 560 + spreadZ : 460 + spreadZ;
        speed = 1.05 + this.rng() * 0.25;
        if (idx === 3) archetype = 'resident';
      } else {
        // Hospital shift-change & ER staff (nurses / resident doctors)
        const toBay = dist2D(sx, sz, -652, 203) > dist2D(sx, sz, -605, 65);
        targetX = toBay ? -652 : -605;
        targetZ = toBay ? 203 : 65;
        speed = 1.9 + this.rng() * 0.35;
        archetype = idx % 2 === 0 ? 'studentB' : 'resident';
        tags.add(idx % 2 === 0 ? 'name:간호사' : 'name:전공의');
      }

      const id = this.s.entities.spawn(EntityKind.Ped, {
        authority: 'script',
        archetype,
        position: { x: sx, y: g.y, z: sz },
        yaw: yawOf(targetX - sx, targetZ - sz),
        tags,
      });

      this.peds.push({
        id,
        role,
        speed,
        targetX,
        targetZ,
        originX: sx,
        originZ: sz,
        returning: false,
        bubbleCooldownS: 0.4 + idx * 1.4,
      });
    }
  }

  private clearPeds(): void {
    for (const p of this.peds) {
      this.bubbles.remove(`sched:${p.id}`);
      if (this.s.entities.get(p.id)) this.s.entities.despawn(p.id);
    }
    this.peds.length = 0;
  }

  private emitSimPedBubble(role: SchedulePed['role'], district: DistrictZone, px: number, pz: number): void {
    this.s.entities.query(px, pz, 24, [EntityKind.Ped], this.nearPeds);
    for (let i = 0; i < this.nearPeds.length; i++) {
      const id = this.nearPeds[i]!;
      if (this.simBubbleCooldown.has(id)) continue;
      const e = this.s.entities.get(id);
      if (!e || e.downedS > 0 || e.tags.has('mission') || e.tags.has('street_life')) continue;
      this.simBubbleCooldown.set(id, 12);
      const speaker = this.speakerFor(role, id & 3);
      this.bubbles.show(`sched:${id}`, id, speaker, pick(this.linesFor(role, district), this.rng), 2.8, 'schedule', 1.95);
      return;
    }
  }

  tick(dt: number): void {
    if (this.s.hud.screen !== 'playing') return;
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return;

    // Decay sim ped bubble cooldowns
    for (const [id, left] of this.simBubbleCooldown) {
      if (left <= dt) this.simBubbleCooldown.delete(id);
      else this.simBubbleCooldown.set(id, left - dt);
    }

    const nextPeriod = periodOf(this.s.environment.clockMinutes);
    const nextDistrict = districtOf(me.position.x, me.position.z);
    const nextRole = this.resolveRole(nextPeriod, nextDistrict);

    const changed = nextRole !== this.activeRole;
    this.period = nextPeriod;
    this.district = nextDistrict;
    this.activeRole = nextRole;

    if (changed) {
      this.clearPeds();
      this.ambientBubbleTimerS = 0.6;
    }

    if (nextRole === null) return;

    // Periodic spawn & ambient bubble check (4 Hz)
    if (this.scanTick-- <= 0) {
      this.scanTick = 14;
      if (this.peds.length < MAX_SCHEDULE_PEDS) {
        this.spawnGroup(nextRole, nextDistrict, me.position.x, me.position.y, me.position.z);
      }
    }

    this.ambientBubbleTimerS -= dt;
    if (this.ambientBubbleTimerS <= 0) {
      this.ambientBubbleTimerS = BUBBLE_INTERVAL_S;
      this.emitSimPedBubble(nextRole, nextDistrict, me.position.x, me.position.z);
    }

    // Step scripted schedule peds
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!;
      const e = this.s.entities.get(p.id);
      if (!e) {
        this.bubbles.remove(`sched:${p.id}`);
        this.peds.splice(i, 1);
        continue;
      }
      if (e.downedS > 0 || dist2D(e.position.x, e.position.z, me.position.x, me.position.z) > PED_DESPAWN_DIST_M) {
        this.bubbles.remove(`sched:${p.id}`);
        this.s.entities.despawn(p.id);
        this.peds.splice(i, 1);
        continue;
      }

      const tx = p.returning ? p.originX : p.targetX;
      const tz = p.returning ? p.originZ : p.targetZ;
      const dx = tx - e.position.x;
      const dz = tz - e.position.z;
      const d = Math.hypot(dx, dz);

      if (d < 1.6) {
        p.returning = !p.returning;
      }

      let vx = 0;
      let vz = 0;
      let nx = e.position.x;
      let ny = e.position.y;
      let nz = e.position.z;

      if (d > 0.1) {
        const dirX = dx / d;
        const dirZ = dz / d;
        const step = Math.min(p.speed * dt, d);
        const cx = e.position.x + dirX * step;
        const cz = e.position.z + dirZ * step;
        if (!this.s.world.buildingAt(cx, cz)) {
          const g = this.s.world.ground(cx, cz, e.position.y + 0.5);
          if (g && Math.abs(g.y - e.position.y) < 1.0) {
            nx = cx;
            ny = g.y;
            nz = cz;
            vx = dirX * p.speed;
            vz = dirZ * p.speed;
          } else {
            p.returning = !p.returning;
          }
        } else {
          p.returning = !p.returning;
        }
      }

      const wantYaw = Math.hypot(vx, vz) > 0.05 ? yawOf(vx, vz) : e.yaw;
      const turn = wrapAngle(wantYaw - e.yaw);
      this.s.entities.mutate(p.id, 'script', (q) => {
        q.position.x = nx;
        q.position.y = ny;
        q.position.z = nz;
        q.velocity.x = vx;
        q.velocity.y = 0;
        q.velocity.z = vz;
        q.yaw += clamp(turn, -7 * dt, 7 * dt);
      });

      p.bubbleCooldownS -= dt;
      if (p.bubbleCooldownS <= 0 && dist2D(nx, nz, me.position.x, me.position.z) <= 24) {
        p.bubbleCooldownS = 7.5 + this.rng() * 4.5;
        const speaker = this.speakerFor(p.role, i);
        this.bubbles.show(`sched:${p.id}`, p.id, speaker, pick(this.linesFor(p.role, nextDistrict), this.rng), 2.8, 'schedule', 1.95);
      }
    }
  }

  reset(): void {
    this.clearPeds();
    this.simBubbleCooldown.clear();
    this.period = 'normal';
    this.district = 'other';
    this.activeRole = null;
    this.scanTick = 0;
    this.ambientBubbleTimerS = 1.5;
  }

  dispose(): void {
    this.reset();
  }
}
