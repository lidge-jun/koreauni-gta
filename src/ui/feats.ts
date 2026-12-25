import type { HudState } from '../contracts/hud.ts';

/** src/gameplay decides what counts as a trick and pays for it. Here its notices are recognised, counted and given a comment. */
export type Family = 'miss' | 'drift' | 'jump' | 'wheelie' | 'combo' | 'camera' | 'warning';
type Toast = HudState['toasts'][number];
const HEADS: readonly (readonly [RegExp, Family])[] = [[/^니어미스/, 'miss'], [/^드리프트/, 'drift'], [/^점프/, 'jump'], [/^윌리/, 'wheelie'], [/^콤보/, 'combo'], [/^과속 ?단속/, 'camera'], [/^학사경고 \d단계/, 'warning']];
/** Notices about driving and warnings are drawn as a large card; everything else stays a receipt. */
export const familyOf = (t: Pick<Toast, 'title'>): Family | null => HEADS.find(([r]) => r.test(t.title))?.[1] ?? null;
/** "니어미스 ×3" is the third in a row. */
export const countIn = (title: string): number | null => { const m = /[×x](\d+)\s*$/.exec(title); return m ? Number(m[1]) : null; };

export const COMBO_S = 5;
/** Tricks that follow each other within a few seconds count together. */
export class Combo {
  count = 0; left = 0;
  add(known: number | null = null): number { this.count = known ?? (this.left > 0 ? this.count + 1 : 1); this.left = COMBO_S; return this.count; }
  tick(dt: number): void { if (this.left > 0) { this.left = Math.max(0, this.left - dt); if (this.left === 0) this.count = 0; } }
  drop(): void { this.count = 0; this.left = 0; }
}
export const gradeOf = (combo: number): string => (['C+', 'B', 'B+', 'A', 'A+'] as const)[Math.min(4, Math.max(0, combo - 1))];

const LINES: Partial<Record<Family, readonly string[]>> = {
  miss: ['보험사가 숨을 골랐습니다', '수강신청보다 아슬아슬했습니다', '종이 한 장, 그것도 이면지 차이', '백미러가 먼저 인사했습니다'],
  drift: ['전과 신청보다 깔끔한 옆걸음', '타이어가 재수강을 신청했습니다', '아스팔트에 서명을 남겼습니다', '직진은 교양, 옆길은 전공'],
  jump: ['공강보다 짧고 등록금보다 높게', '중력에 휴학계를 냈습니다', '착지까지 한 학기 걸렸습니다', '무릎이 이의 신청을 준비합니다'],
  wheelie: ['앞바퀴 휴학 중', '앞바퀴는 비대면 수업입니다', '한 바퀴로도 이수가 됩니다'],
  combo: ['물건값은 상상으로 청구됩니다', '정리는 다음 근로장학생에게', '거리 미화의 반대말을 배웠습니다'],
  camera: ['졸업 사진보다 잘 나왔습니다', '눈은 뜨고 있었습니다', '벌점은 학점이 아닙니다'],
};
/** A comment for the card; turn picks the next one each time. */
export const comment = (f: Family, turn: number): string => { const l = LINES[f]; return l ? l[turn % l.length] : ''; };
/** First number with a decimal point or a unit of seconds, such as the length of a jump. */
export const secondsIn = (body: string): number => Number(/([\d.]+)초/.exec(body)?.[1] ?? 0);
