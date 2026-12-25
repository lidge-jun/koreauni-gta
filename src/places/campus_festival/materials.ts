/** Five materials, all lit by the sun and lamps of the game. After dark cloth and podium keep a faint glow so that they stay readable. */
import { DoubleSide, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, float, positionGeometry, positionLocal, sin, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { MODULE_NAME } from './sites.ts';
import { BANNER_PX, SHEET_PX } from './textures.ts';

export interface FestivalMaterials {
  readonly frame: MeshStandardNodeMaterial;
  readonly pennants: MeshStandardNodeMaterial;
  readonly banners: MeshStandardNodeMaterial;
  readonly stage: MeshStandardNodeMaterial;
  readonly confetti: MeshStandardNodeMaterial;
  /** night, rain: 0..1 */
  update(seconds: number, night: number, rain: number): void;
  dispose(): void;
}

export function createFestivalMaterials(sheet: Texture): FestivalMaterials {
  const seconds = uniform(0);
  const night = uniform(0);
  const wind = uniform(1);
  const tint = attribute('aColor', 'vec3') as unknown as Node<'vec3'>;
  const make = (name: string, roughness: number, metalness = 0): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ roughness, metalness });
    m.name = `${MODULE_NAME}.${name}`;
    return m;
  };

  const frame = make('frame', 0.55, 0.25);
  frame.colorNode = tint as never;

  // The position is on the map already when this runs, so the wind blows the same way for all of them.
  const p = positionLocal as unknown as Node<'vec3'>;
  const gust = sin(seconds.mul(2.3).add(p.x.mul(0.55)).add(p.z.mul(0.8))).add(sin(seconds.mul(3.7).add(p.x.mul(1.3))).mul(0.4));
  const blow = (weight: Node<'float'>, metres: number): Node<'vec3'> =>
    p.add(vec3(0.62, 0, 0.78).mul(gust.mul(weight).mul(wind).mul(metres))) as unknown as Node<'vec3'>;

  const pennants = make('pennants', 0.85);
  pennants.side = DoubleSide;
  pennants.colorNode = tint as never;
  pennants.positionNode = blow(positionGeometry.y.negate() as unknown as Node<'float'>, 0.11) as never;
  pennants.emissiveNode = tint.mul(night.mul(0.16)) as never;

  // Held at the upper and lower edge, the middle bellies out.
  const banners = make('banners', 0.85);
  const place = uv();
  const cell = attribute('aText', 'float') as unknown as Node<'float'>;
  const w = BANNER_PX.w / SHEET_PX;
  const h = BANNER_PX.h / SHEET_PX;
  const inset = 2 / SHEET_PX;
  const cloth = texture(sheet, vec2(cell.mul(w).add(inset).add(place.x.mul(w - inset * 2)), float(1 - h + inset).add(place.y.mul(h - inset * 2))));
  banners.colorNode = cloth.rgb as never;
  banners.positionNode = blow(float(1).sub(positionGeometry.y.mul(2).pow(2)) as unknown as Node<'float'>, 0.05) as never;
  banners.emissiveNode = cloth.rgb.mul(night.mul(0.2)) as never;

  const stage = make('stage', 0.72);
  stage.vertexColors = true;
  stage.map = sheet;
  const painted = texture(sheet, uv()).rgb.mul(attribute('color', 'vec3') as unknown as Node<'vec3'>);
  stage.emissiveNode = painted.mul(night.mul(0.12)) as never;

  const confetti = make('confetti', 0.6);
  confetti.side = DoubleSide;
  confetti.colorNode = tint as never;
  confetti.emissiveNode = tint.mul(night.mul(0.35).add(0.08)) as never;

  return {
    frame,
    pennants,
    banners,
    stage,
    confetti,
    update(s, n, r) {
      seconds.value = s;
      night.value = n;
      // Wet cloth is heavy.
      wind.value = 1 - 0.55 * r;
    },
    dispose() {
      for (const m of [frame, pennants, banners, stage, confetti]) m.dispose();
    },
  };
}
