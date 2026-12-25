import type { Game } from './game.ts';

let current: Game | null = null;
export const setCurrent = (g: Game | null): void => { current = g; };
/** Read-only view of the running game for automated play. The HUD is what a player sees; nothing here changes the game. */
export function inspect() {
  if (!current) throw new Error('gameplay is not running');
  const { hud } = current.s;
  return {
    hud: structuredClone(hud), running: current.missions.running, missions: structuredClone(current.g.missions), progress: { ...current.g.progress }, collectibles: [...current.g.collectibles],
    closed: Object.fromEntries([...current.content.activities, ...current.content.missions].map((a) => [a.id, current!.missions.closed(a)])), cameraFree: current.opening.view === null, warningPoints: current.warning.points,
  };
}
/** Lets the next start of the test interface load its save, as opening the page again would. */
export function restart(seed: number): void { if (!current) throw new Error('gameplay is not running'); current.reset(seed); }
export type Inspection = ReturnType<typeof inspect>;
