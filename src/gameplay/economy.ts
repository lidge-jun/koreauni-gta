/** Money, credits, unlocks and fees. Pure rules, no services. */
export const TOTAL_CREDITS = 130, GRADUATION_CREDITS = 100;
/** Rewards for repeating the same activity without doing anything else. */
export const STREAK = [1, 0.85, 0.7] as const;
export const streakFactor = (repeats: number): number => STREAK[Math.min(STREAK.length - 1, Math.max(0, repeats))];
/** Won are paid in steps of 100. */
export const payout = (base: number, repeats: number, bonus = 0): number => Math.round((base * streakFactor(repeats) + bonus) / 100) * 100;

export interface CreditClaim { credits: number; reasons: string[] }
/** First clear pays the activity's credits, the first gold medal one more. */
export function claimCredits(first: boolean, firstGold: boolean, value: number): CreditClaim {
  const reasons: string[] = [];
  let credits = 0;
  if (first) { credits += value; reasons.push(`첫 완료 ${value}학점`); }
  if (firstGold) { credits += 1; reasons.push('금메달 1학점'); }
  return { credits, reasons };
}
export const isUnlocked = (needed: number, credits: number): boolean => credits >= needed;

export const FREE_TREATMENTS = 3;
/** Hospital bill: three free visits, then 8 percent of the balance up to 30,000 won. A coupon halves it. */
export function hospitalFee(money: number, visits: number, coupon: boolean): number {
  if (visits < FREE_TREATMENTS) return 0;
  return Math.round((Math.min(30000, Math.max(0, money) * 0.08) * (coupon ? 0.5 : 1)) / 10) * 10;
}
/** Interview after being caught: 5 percent of the balance up to 20,000 won. */
export const captureFee = (money: number): number => Math.round(Math.min(20000, Math.max(0, money) * 0.05) / 10) * 10;
/** Every lit shop sign earns 1,000 won per game day; at most three days pile up. */
export const shopIncome = (lit: number, days: number): number => lit * 1000 * Math.min(3, Math.max(0, Math.floor(days)));
