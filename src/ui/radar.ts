import type { HudState } from '../contracts/hud.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { arrow, doorSeal, drawRoute, MAP, pin, seal, type Carto } from './carto.ts';
import { Cell, h } from './dom.ts';
import { layOut, type Box, type HallMark } from './halls.ts';
import type { Guide } from './waypoint.ts';

const BAKE = 2;
const PAPER_WARM = '#f6f1e7';
const INK_DARK = '#1a1715';
const CRIMSON_KU = '#8b0029';

export interface RadarView {
  x: number;
  z: number;
  /** radians, up on the dial */
  heading: number;
  /** radians */
  facing: number;
  speed: number;
  driving: boolean;
}

export interface DistrictZoneSpec {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly priority?: number;
}

/** Named Korea University & Anam districts in world coordinates (metres). */
export const CAMPUS_DISTRICTS: readonly DistrictZoneSpec[] = [
  { id: 'main_gate', name: '정문', x: 4.5, z: -1, radius: 56, priority: 4 },
  { id: 'central_plaza', name: '중앙광장', x: -29.5, z: -36, radius: 95, priority: 3 },
  { id: 'main_hall', name: '본관', x: -145, z: -130, radius: 95, priority: 3 },
  { id: 'democracy_plaza', name: '민주광장', x: -160, z: 148, radius: 92, priority: 3 },
  { id: 'sk_future', name: 'SK미래관', x: -95, z: 16, radius: 52, priority: 4 },
  { id: 'samsung_centennial', name: '백주년기념관', x: 16, z: -112, radius: 60, priority: 4 },
  { id: 'inchon_hall', name: '인촌기념관', x: -283, z: -154, radius: 78, priority: 3 },
  { id: 'central_library', name: '중앙도서관', x: 8, z: -273, radius: 78, priority: 3 },
  { id: 'business_school', name: '경영대학', x: 90, z: -235, radius: 95, priority: 3 },
  { id: 'humanities_hall', name: '인문사회관', x: -254, z: 67, radius: 70, priority: 3 },
  { id: 'jeonghu', name: '정후', x: -355, z: 165, radius: 72, priority: 3 },
  { id: 'beophu_gate', name: '법후', x: -95, z: -325, radius: 98, priority: 3 },
  { id: 'beophu_street', name: '법후', x: 35, z: -535, radius: 175, priority: 2 },
  { id: 'anam_station', name: '안암역', x: -430, z: 214, radius: 85, priority: 4 },
  { id: 'chamsari', name: '참살이길', x: -410, z: 425, radius: 145, priority: 2 },
  { id: 'anam_ogeori', name: '안암오거리', x: -412, z: 610, radius: 135, priority: 3 },
  { id: 'anam_hospital', name: '안암병원', x: -620, z: 115, radius: 185, priority: 2 },
  { id: 'science_campus', name: '자연계 캠퍼스', x: -635, z: 465, radius: 175, priority: 2 },
  { id: 'ku_campus', name: '고려대 캠퍼스', x: -135, z: -75, radius: 295, priority: 1 },
];

/** Resolves world (x, z) coordinates to an understated Korean district/zone name. */
export function resolveDistrict(x: number, z: number): string {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return '안암동';
  let best: DistrictZoneSpec | null = null;
  let bestScore = Infinity;
  for (const zone of CAMPUS_DISTRICTS) {
    const d = Math.hypot(x - zone.x, z - zone.z);
    if (d > zone.radius) continue;
    const norm = d / zone.radius;
    const score = norm - (zone.priority ?? 1) * 0.04;
    if (score < bestScore) {
      bestScore = score;
      best = zone;
    }
  }
  return best ? best.name : '안암동';
}

export interface CompassBearing {
  readonly code: string;
  readonly label: string;
  readonly degrees: number;
}

const COMPASS_SECTORS: readonly (readonly [string, string])[] = [
  ['N', '북'],
  ['NE', '북동'],
  ['E', '동'],
  ['SE', '남동'],
  ['S', '남'],
  ['SW', '남서'],
  ['W', '서'],
  ['NW', '북서'],
];

/** Converts radar heading (radians, 0 = North up) to an 8-point compass bearing. */
export function compassBearing(heading: number): CompassBearing {
  const safe = Number.isFinite(heading) ? heading : 0;
  const deg = (((-safe * 180) / Math.PI) % 360 + 360) % 360;
  const sector = COMPASS_SECTORS[Math.round(deg / 45) % 8]!;
  return { code: sector[0], label: sector[1], degrees: Math.round(deg) % 360 };
}

export interface CampusLandmarkDot {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly kind: 'landmark' | 'activity';
}

/** Curated campus landmarks & activity hubs rendered as subtle non-overlapping micro-dots. */
export const CAMPUS_LANDMARKS: readonly CampusLandmarkDot[] = [
  { id: 'main_gate', name: '정문', x: 4.5, z: -0.8, kind: 'landmark' },
  { id: 'central_plaza', name: '중앙광장', x: -29.5, z: -28.5, kind: 'activity' },
  { id: 'main_hall', name: '본관', x: -153.2, z: -136.6, kind: 'landmark' },
  { id: 'democracy_plaza', name: '민주광장', x: -160, z: 148, kind: 'activity' },
  { id: 'sk_future', name: 'SK미래관', x: -94.9, z: 15.6, kind: 'landmark' },
  { id: 'samsung_centennial', name: '백주년기념관', x: 15.8, z: -112.2, kind: 'landmark' },
  { id: 'central_library', name: '중앙도서관', x: 7.9, z: -273.1, kind: 'landmark' },
  { id: 'inchon_hall', name: '인촌기념관', x: -282.9, z: -153.5, kind: 'landmark' },
  { id: 'business_main', name: '경영본관', x: 72.2, z: -246.5, kind: 'landmark' },
  { id: 'piville', name: '파이빌99', x: -327, z: 171.5, kind: 'activity' },
  { id: 'anam_station', name: '안암역', x: -430, z: 214, kind: 'landmark' },
  { id: 'chamsari', name: '참살이길', x: -407, z: 440, kind: 'activity' },
  { id: 'anam_ogeori', name: '안암오거리', x: -412, z: 610, kind: 'activity' },
  { id: 'beophu', name: '법후', x: 35, z: -535, kind: 'activity' },
  { id: 'anam_hospital', name: '안암병원', x: -620, z: 125, kind: 'landmark' },
  { id: 'hana_square', name: '하나스퀘어', x: -673, z: 386.8, kind: 'activity' },
  { id: 'science_plaza', name: '자연계 중앙광장', x: -612.3, z: 526.1, kind: 'activity' },
];

export interface PlacedDot {
  readonly dot: CampusLandmarkDot;
  readonly x: number;
  readonly y: number;
}

/** Filters and places campus landmark micro-dots without overlapping existing radar markers, player center, or each other. */
export function placeLandmarkDots(
  landmarks: readonly CampusLandmarkDot[],
  project: (x: number, z: number) => [number, number] | null,
  occupied: readonly (readonly [number, number])[],
  center: readonly [number, number],
  minMarkerGap: number,
  minDotGap: number,
): PlacedDot[] {
  const placed: PlacedDot[] = [];
  for (const dot of landmarks) {
    const p = project(dot.x, dot.z);
    if (!p) continue;
    const [px, py] = p;
    if (Math.hypot(px - center[0], py - center[1]) < minMarkerGap) continue;
    let blocked = false;
    for (let i = 0; i < occupied.length; i++) {
      const o = occupied[i]!;
      if (Math.hypot(px - o[0], py - o[1]) < minMarkerGap) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (let i = 0; i < placed.length; i++) {
      const prev = placed[i]!;
      if (Math.hypot(px - prev.x, py - prev.y) < minDotGap) {
        blocked = true;
        break;
      }
    }
    if (!blocked) placed.push({ dot, x: px, y: py });
  }
  return placed;
}

type BakedCanvas = OffscreenCanvas | HTMLCanvasElement;

/** Round map in the corner. The city is painted once into a picture, so a frame only turns and copies it. */
export class Radar {
  readonly canvas = document.createElement('canvas');
  readonly topLabel: HTMLElement;
  readonly bottomLabel: HTMLElement;
  readonly #dirText = new Cell(h('span.radar-dir', null, '북'));
  readonly #zoneText = new Cell(h('span.radar-zone-name', null, '안암동'));
  readonly #g: CanvasRenderingContext2D;
  readonly #city: BakedCanvas;
  readonly #x0: number;
  readonly #z0: number;
  #range = 85;
  #size = 0;
  #ratio = 1;
  readonly #spots: number[] = [];
  readonly #halls: readonly HallMark[];
  readonly #names = new Map<string, HTMLCanvasElement>();
  #district = '안암동';
  #bearing: CompassBearing = { code: 'N', label: '북', degrees: 0 };
  #mountedTo: Element | null = null;

  constructor(world: WorldQuery, carto: Carto, halls: readonly HallMark[]) {
    this.#halls = halls;
    this.#g = this.canvas.getContext('2d')!;
    this.canvas.className = 'radar';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', '주변 지도');

    this.topLabel = h('div.radar-head', { 'aria-hidden': 'true' }, h('em.radar-n', null, 'N'), this.#dirText.el);
    this.bottomLabel = h('div.radar-zone', { 'aria-hidden': 'true' }, this.#zoneText.el);

    const b = world.bounds;
    this.#x0 = b.minX;
    this.#z0 = b.minZ;
    const w = Math.max(1, Math.ceil((b.maxX - b.minX) * BAKE));
    const hh = Math.max(1, Math.ceil((b.maxZ - b.minZ) * BAKE));
    if (typeof OffscreenCanvas !== 'undefined') {
      this.#city = new OffscreenCanvas(w, hh);
    } else {
      const fallback = document.createElement('canvas');
      fallback.width = w;
      fallback.height = hh;
      this.#city = fallback;
    }
    const g = this.#city.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (g) {
      g.fillStyle = MAP.paper;
      g.fillRect(0, 0, this.#city.width, this.#city.height);
      g.setTransform(BAKE, 0, 0, BAKE, -b.minX * BAKE, -b.minZ * BAKE);
      carto.draw(g, BAKE);
      // The browser only notes what is drawn and paints it when the picture is first read: a large part of a quarter of a second in the first frame
      // of the game. Reading one pixel here does that behind the loading screen.
      const probe = document.createElement('canvas');
      probe.width = probe.height = 1;
      probe.getContext('2d')?.drawImage(this.#city, 0, 0, 1, 1, 0, 0, 1, 1);
    }
  }

  get currentDistrict(): string {
    return this.#district;
  }

  get currentBearing(): CompassBearing {
    return this.#bearing;
  }

  resize(): void {
    this.#ratio = Math.min(2, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1);
    const s = Math.round(this.canvas.clientWidth * this.#ratio);
    if (s > 0 && s !== this.#size) {
      this.#size = s;
      this.canvas.width = this.canvas.height = s;
    }
  }

  #ensureChrome(): void {
    const host = this.canvas.parentElement;
    if (!host || host === this.#mountedTo) return;
    this.#mountedTo = host;
    host.append(this.topLabel, this.bottomLabel);
  }

  #syncLabels(v: RadarView): void {
    const nextDistrict = resolveDistrict(v.x, v.z);
    const nextBearing = compassBearing(v.heading);
    const changed = nextDistrict !== this.#district || nextBearing.code !== this.#bearing.code;
    this.#district = nextDistrict;
    this.#bearing = nextBearing;
    this.#dirText.text(nextBearing.label);
    this.#zoneText.text(nextDistrict);
    if (changed) {
      this.canvas.dataset.district = nextDistrict;
      this.canvas.dataset.bearing = nextBearing.code;
      this.canvas.setAttribute('aria-label', `주변 지도 · ${nextDistrict} · ${nextBearing.label}`);
    }
  }

  /** A name with a pale edge, painted once per size. */
  #name(text: string, px: number): HTMLCanvasElement {
    const key = `${text}:${px}`;
    let c = this.#names.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    const font = `600 ${px}px "Plex KR", sans-serif`;
    const edge = Math.max(2, px * 0.28);
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width + edge * 2);
    c.height = Math.ceil(px * 1.3 + edge);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = edge;
    g.strokeStyle = PAPER_WARM;
    g.strokeText(text, c.width / 2, c.height / 2);
    g.fillStyle = INK_DARK;
    g.fillText(text, c.width / 2, c.height / 2);
    this.#names.set(key, c);
    return c;
  }

  draw(v: RadarView, hud: Readonly<HudState>, guide: Guide, routeFrom: number, dt: number): void {
    this.#ensureChrome();
    this.#syncLabels(v);

    const S = this.#size;
    if (S === 0) return;
    const g = this.#g;
    const c = S / 2;
    const edge = S * 0.055;
    const R = c - edge;
    const want = v.driving ? 110 + Math.min(1, v.speed / 22) * 110 : 78;
    this.#range += (want - this.#range) * (1 - Math.exp(-dt / 0.6));
    const k = R / this.#range;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    g.fillStyle = PAPER_WARM;
    g.beginPath();
    g.arc(c, c, c - 1, 0, Math.PI * 2);
    g.fill();

    g.save();
    g.beginPath();
    g.arc(c, c, R - 2 * this.#ratio, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = MAP.paper;
    g.fillRect(0, 0, S, S);
    g.translate(c, c);
    g.rotate(v.heading);
    g.scale(k, k);
    g.translate(-v.x, -v.z);

    // Copy only the part under the dial.
    const r = this.#range * 1.03;
    const sx = Math.max(0, (v.x - r - this.#x0) * BAKE);
    const sz = Math.max(0, (v.z - r - this.#z0) * BAKE);
    const ex = Math.min(this.#city.width, (v.x + r - this.#x0) * BAKE);
    const ez = Math.min(this.#city.height, (v.z + r - this.#z0) * BAKE);
    if (ex > sx && ez > sz) {
      g.drawImage(this.#city, sx, sz, ex - sx, ez - sz, sx / BAKE + this.#x0, sz / BAKE + this.#z0, (ex - sx) / BAKE, (ez - sz) / BAKE);
    }
    if (hud.route) drawRoute(g, hud.route, routeFrom, (4.5 * this.#ratio) / k, { x: v.x, z: v.z, r });
    else if (guide.route) drawRoute(g, guide.route, Math.max(0, guide.next - 1), (4.5 * this.#ratio) / k, { x: v.x, z: v.z, r });
    g.restore();

    const cos = Math.cos(v.heading);
    const sin = Math.sin(v.heading);
    const size = Math.round(S * 0.094);
    const inner = R - size * 0.62;
    const put = (x: number, z: number, keep: boolean): [number, number] | null => {
      const dx = (x - v.x) * k;
      const dz = (z - v.z) * k;
      let px = dx * cos - dz * sin;
      let py = dx * sin + dz * cos;
      const d = Math.hypot(px, py);
      if (d > inner) {
        if (!keep) return null;
        px *= inner / d;
        py *= inner / d;
      }
      return [c + px, c + py];
    };

    const occupied: [number, number][] = [];
    // A row of shops would be a heap of seals: one stands for those it would cover.
    let n = 0;
    const spots = this.#spots;
    for (const m of hud.markers) {
      if (m.kind === 'objective') continue;
      const p = put(m.position.x, m.position.z, false);
      if (!p) continue;
      let free = true;
      for (let i = 0; i < n && free; i += 2) free = Math.hypot(spots[i]! - p[0], spots[i + 1]! - p[1]) > size * 0.8;
      if (!free) continue;
      spots[n++] = p[0];
      spots[n++] = p[1];
      occupied.push(p);
      g.drawImage(seal(m.kind, size), Math.round(p[0] - size / 2), Math.round(p[1] - size / 2));
    }
    for (const m of hud.markers) {
      if (m.kind !== 'objective') continue;
      const p = put(m.position.x, m.position.z, true)!;
      occupied.push(p);
      const big = Math.round(size * 1.12);
      g.drawImage(seal(m.kind, big), Math.round(p[0] - big / 2), Math.round(p[1] - big / 2));
    }

    const doorSpots = this.#doors(put, n, hud, size, c, inner);
    for (const ds of doorSpots) occupied.push(ds);

    if (guide.target) {
      const p = put(guide.target.x, guide.target.z, true)!;
      occupied.push(p);
      pin(g, p[0], p[1] + size * 0.3, size * 0.62);
    }

    // Subtle non-overlapping micro-dots for major campus landmarks & activity hubs.
    const dots = placeLandmarkDots(
      CAMPUS_LANDMARKS,
      (x, z) => put(x, z, false),
      occupied,
      [c, c],
      size * 0.78,
      size * 0.48,
    );
    const haloR = Math.max(2.6, this.#ratio * 2.8);
    const dotR = Math.max(1.5, this.#ratio * 1.75);
    for (const d of dots) {
      g.fillStyle = PAPER_WARM;
      g.beginPath();
      g.arc(d.x, d.y, haloR, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = d.dot.kind === 'activity' ? CRIMSON_KU : INK_DARK;
      g.beginPath();
      g.arc(d.x, d.y, dotR, 0, Math.PI * 2);
      g.fill();
    }

    arrow(g, c, c, S * 0.043, v.heading - v.facing);

    // Rim: health on the left half, breath on the right half.
    const mid = c - edge * 0.5;
    const half = Math.PI * 0.44;
    g.lineCap = 'butt';
    g.lineWidth = edge * 0.54;
    for (const [from, value, colour, dir] of [
      [Math.PI, hud.health / 100, hud.health < 35 ? CRIMSON_KU : INK_DARK, 1],
      [0, hud.stamina, '#5b6469', -1],
    ] as const) {
      g.strokeStyle = '#d7d2c8';
      g.beginPath();
      g.arc(c, c, mid, from - half, from + half);
      g.stroke();
      const fill = Math.min(1, Math.max(0, value));
      if (fill > 0.004) {
        g.strokeStyle = colour;
        g.beginPath();
        if (dir === 1) g.arc(c, c, mid, from - half, from - half + 2 * half * fill);
        else g.arc(c, c, mid, from + half - 2 * half * fill, from + half);
        g.stroke();
      }
    }

    // Subtle editorial 1px hairline border around the dial bezel.
    g.strokeStyle = 'rgba(26, 23, 21, 0.24)';
    g.lineWidth = Math.max(1, this.#ratio);
    g.beginPath();
    g.arc(c, c, c - Math.max(1, this.#ratio) * 0.5, 0, Math.PI * 2);
    g.stroke();

    // Rotating North pip ('N') in KU crimson on warm ivory ring.
    const nx = c + Math.sin(v.heading) * mid;
    const ny = c - Math.cos(v.heading) * mid;
    const pr = edge * 0.88;
    g.fillStyle = PAPER_WARM;
    g.beginPath();
    g.arc(nx, ny, pr + Math.max(1, this.#ratio * 0.8), 0, Math.PI * 2);
    g.fill();
    g.fillStyle = CRIMSON_KU;
    g.beginPath();
    g.arc(nx, ny, pr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = PAPER_WARM;
    g.font = `700 ${Math.round(pr * 1.32)}px "Nanum Coding", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', nx, ny + pr * 0.05);
  }

  /** Buildings to walk into, with their names. They give way to everything the game itself marks and to the player in the middle. */
  #doors(
    put: (x: number, z: number, keep: boolean) => [number, number] | null,
    marks: number,
    hud: Readonly<HudState>,
    size: number,
    c: number,
    inner: number,
  ): [number, number][] {
    const near: { m: HallMark; x: number; y: number; w: number; name: HTMLCanvasElement }[] = [];
    const px = Math.round(size * 0.68);
    for (const m of this.#halls) {
      const p = put(m.x, m.z, false);
      if (!p) continue;
      const name = this.#name(m.hall.name, px);
      near.push({ m, x: p[0], y: p[1], w: name.width, name });
    }
    if (!near.length) return [];
    const g = this.#g;
    const half = size / 2;
    const taken: Box[] = [[c - half, c - half, c + half, c + half]];
    const own = Math.round(size * 0.9);
    near.sort((a, b) => Math.hypot(a.x - c, a.y - c) - Math.hypot(b.x - c, b.y - c));
    for (let i = 0; i < marks; i += 2) {
      taken.push([this.#spots[i]! - half, this.#spots[i + 1]! - half, this.#spots[i]! + half, this.#spots[i + 1]! + half]);
    }
    for (const m of hud.markers) {
      if (m.kind === 'objective') {
        const p = put(m.position.x, m.position.z, true)!;
        taken.push([p[0] - half, p[1] - half, p[0] + half, p[1] + half]);
      }
    }
    const reach = inner + half;
    const laid = layOut(
      near,
      {
        size: own,
        line: near[0]!.name.height,
        fits: (b) => Math.max(Math.hypot(b[0] - c, b[1] - c), Math.hypot(b[2] - c, b[1] - c), Math.hypot(b[0] - c, b[3] - c), Math.hypot(b[2] - c, b[3] - c)) < reach,
      },
      taken,
    );
    const placedDoors: [number, number][] = [];
    laid.forEach((q, i) => {
      if (!q) return;
      const { m, name } = near[i]!;
      placedDoors.push([q.seal[0], q.seal[1]]);
      g.drawImage(doorSeal(own, m.hall.rooms), Math.round(q.seal[0] - own / 2), Math.round(q.seal[1] - own / 2));
      if (q.tag) g.drawImage(name, Math.round(q.tag[0] - name.width / 2), Math.round(q.tag[1] - name.height / 2));
    });
    return placedDoors;
  }

  /** Releases cached label canvases and detaches radar DOM chrome. */
  dispose(): void {
    this.#names.clear();
    this.#spots.length = 0;
    this.#size = 0;
    this.#mountedTo = null;
    this.topLabel.remove?.();
    this.bottomLabel.remove?.();
    this.canvas.remove?.();
  }
}
