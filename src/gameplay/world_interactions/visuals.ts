import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { KIOSKS, MONUMENTS, SEATS } from './catalog.ts';
import type { KioskKind } from './catalog.ts';

const UP = new Vector3(0, 1, 0);

function merge(parts: BufferGeometry[]): BufferGeometry {
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('world_interactions/visuals: failed to merge procedural geometry');
  return geo;
}

/** Simple campus wooden-slat & stone-leg bench (feet at y=0, facing +Z). */
function benchGeometry(): BufferGeometry {
  const seat = new BoxGeometry(1.48, 0.08, 0.48);
  seat.translate(0, 0.44, 0);
  const back = new BoxGeometry(1.48, 0.34, 0.07);
  back.translate(0, 0.68, -0.2);
  const legL = new BoxGeometry(0.12, 0.44, 0.42);
  legL.translate(-0.58, 0.22, 0);
  const legR = new BoxGeometry(0.12, 0.44, 0.42);
  legR.translate(0.58, 0.22, 0);
  return merge([seat, back, legL, legR]);
}

/** Clean upright campus kiosk / vending / ATM totem (feet at y=0, facing +Z). */
function kioskGeometry(): BufferGeometry {
  const base = new BoxGeometry(0.92, 0.14, 0.68);
  base.translate(0, 0.07, 0);
  const body = new BoxGeometry(0.84, 1.72, 0.58);
  body.translate(0, 1.0, 0);
  const visor = new BoxGeometry(0.88, 0.08, 0.66);
  visor.translate(0, 1.9, 0.04);
  return merge([base, body, visor]);
}

/** Subtle stone plinth + angled plaque marker for campus monuments (feet at y=0). */
function plaqueGeometry(): BufferGeometry {
  const pedestal = new BoxGeometry(0.46, 0.96, 0.34);
  pedestal.translate(0, 0.48, 0);
  const plate = new BoxGeometry(0.54, 0.14, 0.4);
  plate.rotateX(0.32);
  plate.translate(0, 1.0, 0.02);
  return merge([pedestal, plate]);
}

const KIOSK_COLORS: Readonly<Record<KioskKind, number>> = {
  vending: 0xb7243a,
  printer: 0xd08935,
  atm: 0x267f5f,
  library_seat: 0x2f5e9c,
};

/**
 * Lightweight instanced visual markers for campus facilities that do not already
 * sit on an existing district 3D prop.
 *
 * Budget: strictly <= 3 InstancedMeshes (3 draw calls total, <= 4 ceiling), 0 MB external files.
 */
export class WorldInteractionVisuals {
  readonly meshes: readonly InstancedMesh[];
  private readonly s: Pick<Services, 'scene' | 'world'>;
  private disposed = false;

  constructor(s: Pick<Services, 'scene' | 'world'>, headless = false) {
    this.s = s;
    if (headless) {
      this.meshes = [];
      return;
    }

    const created: InstancedMesh[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const one = new Vector3(1, 1, 1);
    const col = new Color();

    const groundY = (x: number, z: number): number =>
      s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z);

    // 1) Campus seats without an existing district prop (1 draw call)
    const freeSeats = SEATS.filter((x) => !x.hasProp);
    if (freeSeats.length > 0) {
      const mesh = new InstancedMesh(
        benchGeometry(),
        new MeshStandardMaterial({ color: 0x8f6b4b, roughness: 0.85, metalness: 0.05 }),
        freeSeats.length,
      );
      mesh.name = 'world_interactions.benches';
      for (let i = 0; i < freeSeats.length; i++) {
        const seat = freeSeats[i]!;
        const y = groundY(seat.at[0], seat.at[1]);
        // Offset bench slightly behind player interaction stand spot so the player doesn't spawn inside it.
        const bx = seat.at[0] - Math.sin(seat.yaw) * 0.55;
        const bz = seat.at[1] - Math.cos(seat.yaw) * 0.55;
        const by = groundY(bx, bz);
        m.compose(p.set(bx, Number.isFinite(by) ? by : y, bz), q.setFromAxisAngle(UP, seat.yaw), one);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, col.setHex(seat.kind === 'steps' ? 0x9e9a92 : 0x8e6645));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      s.scene.add(mesh);
      created.push(mesh);
    }

    // 2) Campus kiosks without an existing district prop (1 draw call)
    const freeKiosks = KIOSKS.filter((x) => !x.hasProp);
    if (freeKiosks.length > 0) {
      const mesh = new InstancedMesh(
        kioskGeometry(),
        new MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.18 }),
        freeKiosks.length,
      );
      mesh.name = 'world_interactions.kiosks';
      for (let i = 0; i < freeKiosks.length; i++) {
        const k = freeKiosks[i]!;
        const kx = k.at[0] - Math.sin(k.yaw) * 0.7;
        const kz = k.at[1] - Math.cos(k.yaw) * 0.7;
        const ky = groundY(kx, kz);
        m.compose(p.set(kx, Number.isFinite(ky) ? ky : groundY(k.at[0], k.at[1]), kz), q.setFromAxisAngle(UP, k.yaw), one);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, col.setHex(KIOSK_COLORS[k.kind]));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      s.scene.add(mesh);
      created.push(mesh);
    }

    // 3) Monument plaques without an existing hero statue prop (1 draw call)
    const freeMonuments = MONUMENTS.filter((x) => !x.hasProp);
    if (freeMonuments.length > 0) {
      const mesh = new InstancedMesh(
        plaqueGeometry(),
        new MeshStandardMaterial({ color: 0x7c1c2c, roughness: 0.62, metalness: 0.25 }),
        freeMonuments.length,
      );
      mesh.name = 'world_interactions.plaques';
      for (let i = 0; i < freeMonuments.length; i++) {
        const mon = freeMonuments[i]!;
        const mx = mon.at[0] - Math.sin(mon.yaw) * 0.65;
        const mz = mon.at[1] - Math.cos(mon.yaw) * 0.65;
        const my = groundY(mx, mz);
        m.compose(p.set(mx, Number.isFinite(my) ? my : groundY(mon.at[0], mon.at[1]), mz), q.setFromAxisAngle(UP, mon.yaw), one);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      s.scene.add(mesh);
      created.push(mesh);
    }

    this.meshes = created;
  }

  get drawCalls(): number {
    return this.meshes.length;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const mesh of this.meshes) {
      this.s.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
  }
}
