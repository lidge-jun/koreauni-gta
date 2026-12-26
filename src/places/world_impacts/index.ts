/** Trees that hold and sway, street furniture that breaks, and what tyres throw up. */
import type { GameModule, Services } from '../../contracts/loop.ts';
import { Breakables } from './breakables.ts';
import type { Thing } from './breakables.ts';
import { CityView } from './city_view.ts';
import { Fx } from './fx.ts';
import { Grid } from './kinds.ts';
import type { Layout, TreeSpot } from './kinds.ts';
import { Solids } from './solids.ts';
import { Stock } from './stock.ts';
import { Trees } from './trees.ts';

export interface Parts { readonly things: readonly Thing[]; readonly solids: Solids; readonly trees: Trees; readonly broken: Breakables; readonly fx: Fx; readonly stock: Stock; readonly view: CityView; readonly trunks: Grid<TreeSpot>; readonly grid: Grid<Thing> }
/** plan: where everything stands. The game asks a worker for it, tests bring their own. parts is null until init has finished. */
export function createWorldImpacts(s: Services, plan: () => Promise<Layout>): GameModule & { readonly parts: Parts | null } {
  let parts: Parts | null = null, off: (() => void) | null = null;
  const module = {
    name: 'worldImpacts', get parts(): Parts | null { return parts; },
    async init(): Promise<void> {
      const layout = await plan(), things: Thing[] = layout.props.map((p, id) => ({ ...p, id, state: 'up', since: 0, held: false })), trunks = new Grid(layout.trees), grid = new Grid(things);
      const view = new CityView(s.scene), fx = new Fx(s, trunks, layout.sections), solids = new Solids(s, trunks, grid), broken = new Breakables(s, grid, solids, fx, view), trees = new Trees(s, trunks, fx, view), stock = new Stock(s, grid); parts = { things, solids, trees, broken, fx, stock, view, trunks, grid };
      off = s.events.on('vehicle.collided', (e) => { if (!broken.collided(e)) trees.collided(e); });
    },
    tick: { control({ tick, dt }: { tick: number; dt: number }): void {
      if (!parts) return; const me = s.entities.get(s.entities.playerId); if (!me) return;
      // Looks a second ahead, so that fast vehicles meet posts that are already there.
      parts.solids.update(me.position.x + me.velocity.x * 0.8, me.position.z + me.velocity.z * 0.8); parts.broken.tick(tick, dt);
    } },
    frame: { animate({ frameDt, alpha }: { frameDt: number; alpha: number }): void { if (!parts) return; const dt = Math.min(0.1, frameDt); parts.trees.frame(dt); parts.view.frame(dt); parts.trees.draw(); parts.stock.frame(parts.broken, alpha); parts.fx.frame(dt); } },
    reset(): void { if (!parts) return; parts.trees.reset(); parts.broken.reset(); parts.fx.reset(); parts.view.reset(); },
    dispose(): void { off?.(); off = null; if (!parts) return; parts.trees.reset(); parts.broken.reset(); parts.solids.clear(); parts.stock.dispose(); parts.fx.dispose(); parts.view.dispose(); parts = null; },
  };
  return module;
}
export { Breakables, CityView, Fx, Grid, Solids, Stock, Trees };
export type { Layout, Thing };
