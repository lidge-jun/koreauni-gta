/** The heavy Korean gothic of the city for the canvas of this module. The city loads the same file, so nothing is downloaded twice. */
import type { AssetPort } from '../../contracts/assets.ts';

const ASSET = 'city.font.gothic', FAMILY = 'anam-subway-gothic';
/** Font list for the canvas. */
export const FONT_STACK = '"' + FAMILY + '", "Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

/** Without the file the signs are still written, in the Korean font of the system. */
export async function loadSubwayFont(assets: AssetPort | undefined): Promise<void> {
  if (!assets || typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts || !assets.has(ASSET)) return;
  if ([...document.fonts].some((f) => f.family.replace(/["']/g, '') === FAMILY)) return;
  try { document.fonts.add(await new FontFace(FAMILY, await assets.load<ArrayBuffer>(ASSET)).load()); }
  catch (e) { console.warn('anam_subway_craft: the sign font could not be loaded, the system font is used', e); }
}
