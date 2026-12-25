/** The Korean sign fonts of the city, for the canvas of this module. The city has loaded the files already, so nothing is downloaded twice. */
import type { AssetPort } from '../../contracts/assets.ts';

export type SignFont = 'black' | 'square' | 'round' | 'serif' | 'pen' | 'gothic';
const SYSTEM = '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const family = (f: SignFont): string => 'anam-sign-' + f;
/** Font list for the canvas. */
export const familyOf = (f: SignFont): string => `"${family(f)}", ${SYSTEM}`;

/** Without them the signs are still written, in the Korean font of the system. */
export async function loadSignFonts(assets: AssetPort | undefined): Promise<void> {
  if (!assets || typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return;
  await Promise.all((['black', 'square', 'round', 'serif', 'pen', 'gothic'] as const).map(async (f) => {
    const id = 'city.font.' + f;
    if (!assets.has(id) || document.fonts.check(`20px "${family(f)}"`, '안암') && [...document.fonts].some((q) => q.family.replace(/["']/g, '') === family(f))) return;
    try { document.fonts.add(await new FontFace(family(f), await assets.load<ArrayBuffer>(id)).load()); }
    catch (e) { console.warn(`anam_signage_craft: font ${id} could not be loaded, the system font is used`, e); }
  }));
}
