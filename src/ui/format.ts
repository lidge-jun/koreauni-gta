/** Made once while the game loads: the browser reads its tables for numbers when the first one is written, which took 25 ms of the first frame. */
const NUMBERS = new Intl.NumberFormat('ko-KR');
export const won = (n: number): string => `${NUMBERS.format(Math.round(n))}원`;
export const clock = (minutes: number): string => { const m = ((Math.floor(minutes) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
/** Seconds left, rounded up so that 0:00 only appears when the time is over. */
export const countdown = (s: number): string => { const v = Math.max(0, Math.ceil(s - 1e-6)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
export const distance = (m: number): string => (m < 1000 ? `${Math.round(m / 5) * 5}m` : `${(m / 1000).toFixed(1)}km`);
/** Subject, object and direction particles after a Korean word. */
export function particle(word: string, withFinal: string, without: string): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${word}${without}`;
  const last = c % 28;
  return `${word}${last !== 0 && !(withFinal === '으로' && last === 8) ? withFinal : without}`;
}
/** Streets that people know by another name than the one on the address plate. */
const KNOWN_AS: Readonly<Record<string, string>> = { 고려대로24길: '참살이길' };
export const streetName = (name: string): string => KNOWN_AS[name] ?? name;
export const LEVELS = [
  { by: '조교', seal: '주의', line: '조교가 이름을 묻는 중' }, { by: '학사팀', seal: '면담', line: '학사팀이 면담을 잡는 중' }, { by: '학과장', seal: '경고', line: '순찰 카트와 드론 출동' },
  { by: '학장', seal: '제적', line: '제적 예고, 도로 통제 중' }, { by: '총장', seal: '불가', line: '졸업이 당신을 피하는 중' },
] as const;
export const MARKER_KINDS = {
  objective: { glyph: '할', label: '할 일' }, activity: { glyph: '활', label: '활동' }, shop: { glyph: '상', label: '가게' }, tiger: { glyph: '호', label: '호랑이' }, kiosk: { glyph: '접', label: '무인 접수기' }, hospital: { glyph: '병', label: '병원' },
} as const;
/** Buildings to walk into. They are places, no markers of the game, so they stand beside the kinds above. */
export const HALL_KIND = { glyph: '문', label: '실내 개방 건물' } as const;
