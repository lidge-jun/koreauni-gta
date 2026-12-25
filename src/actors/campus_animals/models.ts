import {
  BoxGeometry,
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  SphereGeometry,
} from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Prepares a primitive BufferGeometry for vertex-colored merging:
 * converts to non-indexed, strips UV (so all shapes share identical attribute schemas),
 * ensures normals exist, and paints a uniform vertex color.
 */
function paintPart(raw: BufferGeometry, hex: number): BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const count = geo.attributes.position!.count;
  const col = new Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('campus_animals/models: failed to merge multi-part animal geometry');
  merged.computeBoundingSphere();
  return merged;
}

export interface SquirrelGeometries {
  readonly body: BufferGeometry;
  readonly tail: BufferGeometry;
}

/**
 * Multi-part lightweight campus squirrel (local -Z forward, feet at y=0).
 * 2 geometries => 2 InstancedMesh draw calls for all squirrels.
 */
export function buildSquirrelGeometries(): SquirrelGeometries {
  const parts: BufferGeometry[] = [];

  // Torso (arched back)
  const torso = new SphereGeometry(0.085, 10, 8);
  torso.scale(0.85, 0.85, 1.48);
  torso.translate(0, 0.11, 0.01);
  parts.push(paintPart(torso, 0xd99b66));

  // Cream belly
  const belly = new SphereGeometry(0.068, 8, 6);
  belly.scale(0.75, 0.65, 1.25);
  belly.translate(0, 0.085, -0.01);
  parts.push(paintPart(belly, 0xf2e3cc));

  // Head
  const head = new SphereGeometry(0.056, 10, 8);
  head.scale(0.95, 0.9, 1.15);
  head.translate(0, 0.17, -0.11);
  parts.push(paintPart(head, 0xd99b66));

  // Snout + nose
  const snout = new SphereGeometry(0.026, 8, 6);
  snout.scale(0.9, 0.78, 1.15);
  snout.translate(0, 0.16, -0.165);
  parts.push(paintPart(snout, 0xe8c9a8));

  const nose = new SphereGeometry(0.01, 6, 5);
  nose.translate(0, 0.162, -0.19);
  parts.push(paintPart(nose, 0x1b1512));

  // Pointed ears & dark eyes
  for (const side of [-1, 1] as const) {
    const ear = new ConeGeometry(0.018, 0.044, 6);
    ear.rotateZ(-side * 0.22);
    ear.translate(side * 0.036, 0.225, -0.095);
    parts.push(paintPart(ear, 0xb87544));

    const eye = new SphereGeometry(0.01, 6, 5);
    eye.translate(side * 0.036, 0.18, -0.145);
    parts.push(paintPart(eye, 0x111010));

    // Hind haunches + front paws
    const hind = new SphereGeometry(0.045, 8, 6);
    hind.scale(0.75, 1.0, 1.15);
    hind.translate(side * 0.052, 0.058, 0.07);
    parts.push(paintPart(hind, 0xc7844f));

    const paw = new BoxGeometry(0.024, 0.048, 0.032);
    paw.translate(side * 0.042, 0.024, -0.075);
    parts.push(paintPart(paw, 0xd4a47a));
  }

  // Bushy curved multi-lobe tail (pivoted at tail base 0,0,0)
  const tailParts: BufferGeometry[] = [];
  const t1 = new SphereGeometry(0.046, 8, 6);
  t1.scale(0.82, 1.25, 0.9);
  t1.translate(0, 0.045, 0.035);
  tailParts.push(paintPart(t1, 0xc97f45));

  const t2 = new SphereGeometry(0.062, 8, 6);
  t2.scale(0.88, 1.45, 0.95);
  t2.translate(0, 0.135, 0.065);
  tailParts.push(paintPart(t2, 0xd9965c));

  const t3 = new SphereGeometry(0.052, 8, 6);
  t3.scale(0.85, 1.2, 1.05);
  t3.translate(0, 0.225, 0.03);
  tailParts.push(paintPart(t3, 0xe8b480));

  return {
    body: mergeParts(parts),
    tail: mergeParts(tailParts),
  };
}

export interface DogGeometries {
  readonly body: BufferGeometry;
  readonly leg: BufferGeometry;
  readonly tail: BufferGeometry;
}

/**
 * Multi-part lightweight neighborhood dog (local -Z forward, paws at y=0).
 * 3 geometries => 3 InstancedMesh draw calls (body, 4 articulated legs, wagging tail).
 */
export function buildDogGeometries(): DogGeometries {
  const parts: BufferGeometry[] = [];

  // Torso
  const torso = new SphereGeometry(0.165, 12, 10);
  torso.scale(0.86, 0.92, 1.92);
  torso.translate(0, 0.42, 0.0);
  parts.push(paintPart(torso, 0xf2ece4));

  // Warm chest
  const chest = new SphereGeometry(0.145, 10, 8);
  chest.scale(0.88, 1.02, 0.95);
  chest.translate(0, 0.43, -0.22);
  parts.push(paintPart(chest, 0xfaf6f0));

  // Neck + Korea University crimson collar
  const neck = new CylinderGeometry(0.088, 0.115, 0.16, 10);
  neck.rotateX(0.35);
  neck.translate(0, 0.53, -0.28);
  parts.push(paintPart(neck, 0xf2ece4));

  const collar = new CylinderGeometry(0.098, 0.104, 0.036, 12);
  collar.rotateX(0.35);
  collar.translate(0, 0.525, -0.275);
  parts.push(paintPart(collar, 0x99172e));

  // Head + muzzle + nose
  const head = new SphereGeometry(0.115, 12, 10);
  head.scale(0.95, 0.92, 1.08);
  head.translate(0, 0.62, -0.355);
  parts.push(paintPart(head, 0xf2ece4));

  const muzzle = new BoxGeometry(0.095, 0.075, 0.13);
  muzzle.translate(0, 0.585, -0.465);
  parts.push(paintPart(muzzle, 0xf7f2ea));

  const nose = new SphereGeometry(0.024, 8, 6);
  nose.translate(0, 0.605, -0.532);
  parts.push(paintPart(nose, 0x1a1514));

  // Ears + eyes
  for (const side of [-1, 1] as const) {
    const ear = new ConeGeometry(0.044, 0.11, 6);
    ear.rotateZ(-side * 0.25);
    ear.rotateX(-0.12);
    ear.translate(side * 0.082, 0.725, -0.335);
    parts.push(paintPart(ear, 0xd1c4b4));

    const eye = new SphereGeometry(0.017, 6, 6);
    eye.translate(side * 0.056, 0.642, -0.448);
    parts.push(paintPart(eye, 0x161210));
  }

  // Articulated leg (pivoted at hip/shoulder 0,0,0 extending down 0.34m to paw)
  const legParts: BufferGeometry[] = [];
  const shaft = new CylinderGeometry(0.038, 0.028, 0.31, 8);
  shaft.translate(0, -0.155, 0);
  legParts.push(paintPart(shaft, 0xeae2d6));

  const paw = new SphereGeometry(0.036, 8, 6);
  paw.scale(0.95, 0.62, 1.35);
  paw.translate(0, -0.315, -0.016);
  legParts.push(paintPart(paw, 0xf5efe6));

  // Articulated wagging tail (pivoted at base 0,0,0 curving upward & back)
  const tailParts: BufferGeometry[] = [];
  const tBase = new CylinderGeometry(0.022, 0.034, 0.22, 8);
  tBase.rotateX(-0.62);
  tBase.translate(0, 0.085, 0.07);
  tailParts.push(paintPart(tBase, 0xe8ded0));

  const tTip = new SphereGeometry(0.028, 8, 6);
  tTip.scale(0.85, 1.25, 0.9);
  tTip.translate(0, 0.18, 0.145);
  tailParts.push(paintPart(tTip, 0xf7f2ea));

  return {
    body: mergeParts(parts),
    leg: mergeParts(legParts),
    tail: mergeParts(tailParts),
  };
}

export interface PigeonGeometries {
  readonly body: BufferGeometry;
  readonly wing: BufferGeometry;
}

/**
 * Multi-part lightweight campus pigeon (local -Z forward, feet at y=0).
 * 2 geometries => 2 InstancedMesh draw calls (12 bodies + 24 articulated left/right wings).
 */
export function buildPigeonGeometries(): PigeonGeometries {
  const parts: BufferGeometry[] = [];

  // Plump torso
  const torso = new SphereGeometry(0.075, 10, 8);
  torso.scale(0.86, 0.92, 1.55);
  torso.translate(0, 0.125, 0.01);
  parts.push(paintPart(torso, 0xc2cad4));

  // Iridescent teal-purple neck ring
  const neck = new CylinderGeometry(0.036, 0.052, 0.075, 8);
  neck.rotateX(0.32);
  neck.translate(0, 0.185, -0.075);
  parts.push(paintPart(neck, 0x458077));

  // Head + beak + eyes
  const head = new SphereGeometry(0.038, 8, 8);
  head.translate(0, 0.228, -0.098);
  parts.push(paintPart(head, 0x7d8794));

  const beak = new ConeGeometry(0.011, 0.042, 6);
  beak.rotateX(-Math.PI / 2);
  beak.translate(0, 0.224, -0.145);
  parts.push(paintPart(beak, 0xd98e32));

  for (const side of [-1, 1] as const) {
    const eye = new SphereGeometry(0.007, 6, 5);
    eye.translate(side * 0.026, 0.236, -0.115);
    parts.push(paintPart(eye, 0x161618));

    // Coral-pink legs
    const leg = new CylinderGeometry(0.007, 0.006, 0.082, 6);
    leg.translate(side * 0.024, 0.041, 0.005);
    parts.push(paintPart(leg, 0xc9695e));
  }

  // Fan tail feathers
  const tail = new BoxGeometry(0.072, 0.014, 0.125);
  tail.rotateX(-0.18);
  tail.translate(0, 0.115, 0.145);
  parts.push(paintPart(tail, 0x525a66));

  // Articulated feathered wing (pivoted at shoulder 0,0,0 extending out along +X; left wing mirrors X)
  const wingParts: BufferGeometry[] = [];
  const upperWing = new BoxGeometry(0.16, 0.016, 0.115);
  upperWing.translate(0.08, 0, 0.01);
  wingParts.push(paintPart(upperWing, 0xb8c2ce));

  const wingBar = new BoxGeometry(0.15, 0.018, 0.024);
  wingBar.translate(0.085, 0.002, 0.035);
  wingParts.push(paintPart(wingBar, 0x3b424d));

  const tip = new BoxGeometry(0.095, 0.012, 0.085);
  tip.rotateY(-0.22);
  tip.translate(0.19, 0, 0.028);
  wingParts.push(paintPart(tip, 0x4b5360));

  return {
    body: mergeParts(parts),
    wing: mergeParts(wingParts),
  };
}
