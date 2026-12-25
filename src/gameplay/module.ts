import type { GameModule, ModuleFactory, Services } from '../contracts/loop.ts';
import { KINDS } from './activities/index.ts';
import { checkContent, fetchContent } from './content.ts';
import type { Content } from './content.ts';
import { Game } from './game.ts';
import { setCurrent } from './inspect.ts';

export const contentSpecs = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.spec]));
/** Needs world, physics and sim. Register it before the city, so that streaming follows the camera of the first flight. */
export function createGameplay(s: Services, source: () => Promise<Content>): GameModule {
  let game: Game | null = null;
  return {
    name: 'gameplay',
    async init() { game = new Game(s, await source()); setCurrent(game); },
    tick: { script: (c) => { game?.script(c); }, control: (c) => { game?.control(c); }, resolve: (c) => { game?.resolve(c); } },
    frame: { stream: (c) => { game?.camera(c); } },
    reset(seed) { game?.reset(seed); },
    dispose() { game?.dispose(); game = null; setCurrent(null); },
  };
}
export const createModule: ModuleFactory = (s) => createGameplay(s, async () => checkContent(await fetchContent(document.baseURI), contentSpecs));
