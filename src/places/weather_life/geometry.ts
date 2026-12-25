/** Procedural shapes of 'weather_life'. Colours sit in the vertices, so one material serves a whole mesh. */
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, LatheGeometry, PlaneGeometry, TorusGeometry, Vector2 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STAND_HALF_D, STAND_HALF_W } from './sites.ts';

type Rgb = readonly [number, number, number];

/** How far the base of a stand reaches below its feet, so that it closes the gap on sloping ground, metres. */
export const STAND_FOOT_M = 0.16;
/** Height at which umbrella tips rest in a stand, metres. */
export const TRAY_TOP_M = 0.06;
export const UMBRELLA_HEIGHT_M = 0.86;

/** Linear colours. */
const STEEL: Rgb = [0.17, 0.18, 0.19], DARK: Rgb = [0.045, 0.048, 0.052], CRIMSON: Rgb = [0.24, 0.018, 0.04], HOOD: Rgb = [0.3, 0.34, 0.36];

function painted(g: BufferGeometry, colour: Rgb): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  flat.deleteAttribute('uv');
  const n = flat.getAttribute('position').count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(colour, i * 3);
  flat.setAttribute('color', new Float32BufferAttribute(c, 3));
  return flat;
}

function merged(parts: BufferGeometry[], what: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('weather_life: the parts of the ' + what + ' do not fit together');
  return g;
}

/** Flat square of two by two metres; the shader draws the outline of the water into it. */
export function createPuddleGeometry(): BufferGeometry {
  return new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
}

/** Small card with a slight curl, so that a petal catches light while it turns. */
export function createDriftGeometry(): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 2, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.35 * p.getX(i) ** 2);
  g.computeVertexNormals();
  return g;
}

/** Steel stand for eight umbrellas with a drip tray, a crimson board and a sloping rain hood. Feet at y = 0, front towards +Z. */
export function createStandGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: Rgb, tilt = 0): void => {
    parts.push(painted(new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), c));
  };
  const w = 1.04, d = 0.44, rail = 0.5;
  box(w, TRAY_TOP_M + STAND_FOOT_M, d, 0, (TRAY_TOP_M - STAND_FOOT_M) / 2, 0, DARK);
  for (const y of [0.28, rail]) {
    for (const s of [-1, 1]) {
      box(w, 0.022, 0.022, 0, y, (s * (d - 0.022)) / 2, STEEL);
      box(0.022, 0.022, d, (s * (w - 0.022)) / 2, y, 0, STEEL);
    }
  }
  box(w, 0.018, 0.018, 0, rail, 0, STEEL);
  for (const x of [-0.26, 0, 0.26]) box(0.018, 0.018, d, x, rail, 0, STEEL);
  for (const s of [-1, 1]) {
    box(0.03, rail, 0.03, (s * (w - 0.03)) / 2, rail / 2, (d - 0.03) / 2, STEEL);
    box(0.034, 1.51, 0.034, (s * (w - 0.034)) / 2, 0.755, -(d - 0.034) / 2, STEEL);
  }
  box(w - 0.07, 0.17, 0.016, 0, 1.24, -(d - 0.034) / 2, CRIMSON);
  const tilt = 0.16;
  box(STAND_HALF_W * 2 - 0.02, 0.022, (STAND_HALF_D * 2 - 0.02) / Math.cos(tilt) - 0.01, 0, 1.49, 0, HOOD, tilt);
  return merged(parts, 'umbrella stand');
}

/** Folded umbrella, tip down on y = 0 and handle up. The canopy is white and takes the colour of its instance. */
export function createUmbrellaGeometry(): BufferGeometry {
  const canopy = new LatheGeometry([[0.008, 0.05], [0.03, 0.16], [0.046, 0.38], [0.04, 0.5], [0.022, 0.6], [0.008, 0.62]].map(([r, y]) => new Vector2(r, y)), 8);
  const shaft = new CylinderGeometry(0.007, 0.005, 0.76, 5).translate(0, 0.38, 0);
  // The crook of the handle: half a ring that starts at the shaft and points down again.
  const crook = new TorusGeometry(0.038, 0.011, 5, 8, Math.PI).translate(0.038, UMBRELLA_HEIGHT_M - 0.049, 0);
  const grip = new CylinderGeometry(0.011, 0.011, 0.14, 6).translate(0, UMBRELLA_HEIGHT_M - 0.119, 0);
  return merged([painted(canopy, [1, 1, 1]), painted(shaft, [0.12, 0.12, 0.13]), painted(crook, [0.16, 0.1, 0.06]), painted(grip, [0.16, 0.1, 0.06])], 'umbrella');
}
