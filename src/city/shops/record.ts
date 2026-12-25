/**
 * One shop is one record in assets-src/city/shops/<area>.json. All geometry and sign art of the shop comes from it.
 * Lengths are metres. u runs along the frontage from its left end as seen from the street, y is height above the shop floor.
 */
export type Flag = 'confirmed' | 'assumed';
export type Colour = string;

export type SignType = 'fascia' | 'channel' | 'projecting' | 'vertical' | 'window' | 'banner' | 'poster' | 'menu';
export interface TextLine {
  text: string;
  /** Position of the text centre (or start with align left) inside the sign, 0..1 from the left and from the top. */ x: number; y: number;
  /** Letter height as a part of the sign height. */ size: number;
  colour: Colour; font: 'gothic' | 'black' | 'round' | 'square' | 'pen' | 'serif';
  align?: 'left' | 'center'; /** Letters stacked downwards. */ stacked?: boolean; outline?: Colour;
}
export type Art = 'bowl' | 'cup' | 'chicken' | 'fish' | 'gimbap' | 'mic' | 'scissors' | 'pizza' | 'burger' | 'beer' | 'noodle' | 'bread' | 'dice' | 'moon' | 'leaf' | 'dumbbell' | 'pin' | 'pill' | 'meat' | 'icecream' | 'star';
export interface SignSpec {
  type: SignType; flag: Flag;
  /** Left end along the frontage and bottom height. */ u: number; y: number;
  size: readonly [number, number]; /** Distance the box stands out from the wall. */ depth: number;
  bg: Colour; /** Colour of the box sides. */ edge?: Colour; border?: Colour;
  lit: 'face' | 'letters' | 'spot' | 'bulbs' | 'none';
  text: readonly TextLine[];
  /** Own simple picture in place of a logo or photo. x, y, size as in TextLine. */ art?: readonly { kind: Art; x: number; y: number; size: number; colour: Colour }[];
  /** Horizontal colour bands from the top, parts of the height. */ bands?: readonly { from: number; to: number; colour: Colour }[];
  /** Rectified photo in the local reference folder; replaces the drawn face. */ photo?: string;
}
export type Bay =
  | { kind: 'door'; width: number; style: 'swing' | 'sliding' | 'double' | 'steel'; recess?: number }
  | { kind: 'window'; width: number; /** height of the wall below the glass */ sill: number; panes?: number; folding?: boolean }
  | { kind: 'wall'; width: number }
  | { kind: 'shutter'; width: number }
  /** Open passage for cars, dark towards the back. */ | { kind: 'garage'; width: number }
  | { kind: 'stairs'; width: number; dir: 'up' | 'down' };
export type InteriorKind = 'restaurant' | 'cafe' | 'convenience' | 'retail' | 'bar' | 'fastfood' | 'salon' | 'karaoke' | 'office' | 'dark';
export type FrontItem = {
  kind: 'aBoard' | 'crates' | 'plant' | 'scooter' | 'bin' | 'stool' | 'table' | 'bannerStand' | 'gasBottles' | 'cone' | 'claw' | 'box' | 'bags' | 'heater' | 'vending';
  flag: Flag; u: number; /** distance from the wall */ out: number; /** radians, 0 faces the street */ yaw?: number; colour?: Colour; text?: string; art?: Art;
};
export interface ShopRecord {
  id: string; name: string; category: string;
  building: string; poi: string | null;
  /** Middle of the frontage. */ position: readonly [number, number];
  /** Frontage width. */ width: number;
  /** 0 ground, 1 first upper floor, -1 basement. Upper and basement shops only place signs. */ floor: number;
  front: null | {
    height: number; bays: readonly Bay[]; frame: Colour; /** Wall around the glazing. */ surround: { material: WallMaterial; colour: Colour };
    /** Whole glazing set back. */ recess: number; /** Step up from the street. */ step: number;
    /** Height of a glazed band above the door line, 0 for none. */ transom: number;
  };
  awning: null | { kind: 'sloped' | 'box'; u: number; width: number; y: number; depth: number; drop: number; colour: Colour; stripe?: Colour };
  interior: null | { kind: InteriorKind; depth: number; wall: Colour; floor: Colour; accent: Colour; /** kelvin */ light: number };
  signs: readonly SignSpec[];
  outside: readonly FrontItem[];
  survey: null | { date: string; source: string };
  flags: Record<'name' | 'position' | 'width' | 'floor' | 'front' | 'awning' | 'interior', Flag>;
}
export type WallMaterial = 'redBrick' | 'granite' | 'graniteDark' | 'concrete' | 'plaster' | 'metalPanel' | 'wood' | 'tile' | /** grey stone slabs of about 0.9 m */ 'slab';
/** Look of a whole building; anything left out comes from the generator. */
export interface BuildingRecord {
  id: string; levels?: number; /** metres above the street */ height?: number;
  /** Surveyed outline, for a building the map lacks or draws too small. Its collider is then added by the city module. */ ring?: readonly (readonly [number, number])[];
  wall?: { material: WallMaterial; colour: Colour };
  upper?: { style: 'punched' | 'ribbon' | 'curtain' | 'blank'; frame: Colour; /** columns of windows on the front */ columns?: number };
  survey: null | { date: string; source: string };
  flags: Partial<Record<'levels' | 'height' | 'wall' | 'upper', Flag>>;
}
/** Street furniture and paving that the map does not know. */
export interface StreetRecord {
  road: string; /** width of the raised sidewalk on both sides */ walk: number; paving: 'sidewalk' | 'stonePaving' | 'brickPaving'; pavingColour: Colour;
  /** concrete gutter between asphalt and kerb */ gutter: number;
  lines: { colour: Colour; dash: number; gap: number; width: number } | null;
  survey: null | { date: string; source: string }; flag: Flag;
}
/** Things standing in the street, placed by map coordinates. */
export interface StreetItem {
  kind: 'pole' | 'lampPost' | 'tree' | 'streetBanner' | 'cctv' | 'roadText' | 'roadArrow' | 'roadPatch' | 'wall' | FrontItem['kind']; flag: Flag; x: number; z: number; /** metres */ height?: number; /** second end of a banner, patch or low wall */ x2?: number; z2?: number; /** metres across, for patches and road text */ width?: number; yaw?: number; text?: string; colour?: Colour; transformer?: boolean;
}
export interface ShopFile {
  area: string; note: string; streets: StreetRecord[]; items: StreetItem[]; buildings: BuildingRecord[]; shops: ShopRecord[];
  /** Measured records that take the place of estimated ones in any file. */ replacements?: { note?: string; replaces: string[]; buildings: BuildingRecord[]; shops: ShopRecord[] };
  /** Map buildings that a measured record stands for; filled in by joinSurveys. */ gone?: string[];
}
/** Applies every file's replacements: the estimates go, wherever they are, and the measured buildings and shops come in. */
export function joinSurveys(all: readonly ShopFile[]): ShopFile[] {
  // A replacement that brings no named shop must not take away shops that somebody has seen: it describes another part of the house.
  const seen = new Set(all.flatMap((f) => f.shops.filter((s) => s.name && s.flags.name === 'confirmed').map((s) => s.building))), files = all.map((f) => (f.replacements && !f.replacements.shops.some((s) => s.name) && f.replacements.replaces.some((id) => seen.has(id)) ? { ...f, replacements: undefined } : f));
  const gone = new Set(files.flatMap((f) => f.replacements?.replaces ?? [])), incoming = new Set(files.flatMap((f) => f.replacements?.buildings.map((b) => b.id) ?? [])); for (const id of incoming) gone.delete(id);
  return files.map((f) => ({ ...f, gone: f.replacements ? f.replacements.replaces.filter((id) => gone.has(id)) : [], buildings: [...f.buildings.filter((b) => !gone.has(b.id) && !incoming.has(b.id)), ...(f.replacements?.buildings ?? [])], shops: [...f.shops.filter((s) => !gone.has(s.building) && !incoming.has(s.building)), ...(f.replacements?.shops ?? [])].map(wordless), replacements: undefined }));
}
/** An entrance, garage or store room without a name gets no empty sign board. */
const PLAIN: ReadonlySet<string> = new Set(['residence', 'parking', 'storage']);
const wordless = (s: ShopRecord): ShopRecord => (s.name || !PLAIN.has(s.category) ? s : { ...s, signs: s.signs.filter((q) => q.photo || q.art?.length || q.text.some((t) => t.text.trim())) });

/** Returns every problem found; an empty list means the file can be built. */
export function checkShopFile(f: ShopFile, known: (building: string) => boolean): string[] {
  const bad: string[] = [], ids = new Set<string>(), hex = /^#[0-9a-f]{6}$/i;
  const colour = (w: string, c: string | undefined): void => { if (c !== undefined && !hex.test(c)) bad.push(`${w}: colour ${c}`); };
  for (const b of f.buildings) {
    if (!known(b.id) && !b.ring) bad.push(`building ${b.id} is not on the map`);
    for (const k of ['levels', 'height', 'wall', 'upper'] as const) {
      if (b[k] !== undefined && !b.flags[k]) bad.push(`building ${b.id}: ${k} has no confirmed/assumed flag`);
      if (b.flags[k] === 'confirmed' && !b.survey) bad.push(`building ${b.id}: ${k} is confirmed without a survey`);
    }
    colour(b.id, b.wall?.colour); colour(b.id, b.upper?.frame);
  }
  for (const s of f.shops) {
    const w = `shop ${s.id}`;
    if (ids.has(s.id)) bad.push(`${w}: used twice`); ids.add(s.id);
    if (!known(s.building) && !f.buildings.some((b) => b.id === s.building)) bad.push(`${w}: building ${s.building} is not on the map`);
    if (!(s.width > 0.5)) bad.push(`${w}: width ${s.width}`);
    for (const k of ['name', 'position', 'width', 'floor', 'front', 'awning', 'interior'] as const) if (s.flags[k] !== 'confirmed' && s.flags[k] !== 'assumed') bad.push(`${w}: ${k} has no confirmed/assumed flag`);
    const confirmed = Object.values(s.flags).includes('confirmed') || s.signs.some((q) => q.flag === 'confirmed') || s.outside.some((q) => q.flag === 'confirmed');
    if (confirmed && !s.survey) bad.push(`${w}: confirmed values without a survey date`);
    if (s.floor === 0 && !s.front) bad.push(`${w}: ground floor shop without a front`);
    if (s.front) {
      const sum = s.front.bays.reduce((n, b) => n + b.width, 0);
      if (Math.abs(sum - s.width) > 0.02) bad.push(`${w}: bays add up to ${sum.toFixed(2)} of ${s.width}`);
      colour(w, s.front.frame); colour(w, s.front.surround.colour);
    }
    if (s.interior) for (const c of [s.interior.wall, s.interior.floor, s.interior.accent]) colour(w, c);
    for (const q of s.signs) {
      if (!(q.size[0] > 0 && q.size[1] > 0)) bad.push(`${w}: sign size ${q.size}`);
      if (!q.flag) bad.push(`${w}: sign without a flag`);
      colour(w, q.bg); colour(w, q.border); for (const t of q.text) colour(w, t.colour);
      if (q.text.some((t) => /\d{2,4}-\d{3,4}(-\d{4})?/.test(t.text))) bad.push(`${w}: phone number on a sign`);
    }
  }
  return bad;
}
