import type { Services } from '../../contracts/loop.ts';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Turns the view behind the player. The camera belongs to src/app and takes its direction from input.look alone, so the turn goes in there,
 * as one movement of the mouse: the next frame that reads input.look gets the missing angles on top, and after that the port is as before.
 * The returned function takes the movement back if no frame has read it.
 */
export function aimCamera(s: Pick<Services, 'input' | 'camera'>, yaw: number, pitch: number): () => void {
  const { input, camera } = s, own = Object.getOwnPropertyDescriptor(input, 'look'), { look } = input;
  if (!own?.configurable || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return () => {};
  let open = true;
  const restore = (): void => {
    if (!open) return;
    open = false;
    Object.defineProperty(input, 'look', own);
  };
  Object.defineProperty(input, 'look', {
    configurable: true,
    enumerable: true,
    get() {
      restore();
      return { dx: look.dx + wrap(yaw - camera.rotation.y), dy: look.dy + (pitch - camera.rotation.x) };
    },
  });
  return restore;
}
