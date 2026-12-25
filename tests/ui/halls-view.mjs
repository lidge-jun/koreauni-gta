/**
 * The badge in every building, both maps and a marked destination in the running game:
 * tools/remote.sh <lane> --gpu xvfb-run -a -s "-screen 0 1920x1080x24" node tools/qa/play.mjs ../../../tests/ui/halls-view --out out/a/b/c   (pictures in out/tests/ui/halls-view)
 */
import { mainHall, ROOMS } from './halls-rooms.mjs';
export default async function ({ game, check, page, shot }) {
  const text = () => page.evaluate(() => { const e = document.querySelector('.street'); return { text: e.classList.contains('on') ? e.textContent : null, indoors: e.classList.contains('indoors') }; });
  const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: 780, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 5000, credits: 9, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], settings: {}, progress: {} };
  await game('ready'); await game('start', { seed: 1234, clockMinutes: 780, weather: 'clear', save }); await game('setClock', 'manual'); await game('step', 30);
  for (const [file, at, want, indoors] of ROOMS) { await game('teleport', at); await game('ready'); await game('step', 90); await page.waitForTimeout(150); const s = await text(); check(want, s.text === want && s.indoors === indoors, s); await shot(file); }
  await game('teleport', mainHall); await game('step', 90); await shot('dial-main-hall'); const dial = page.locator('.dial'); await dial.screenshot({ path: 'out/tests/ui/halls-view/dial.png' });
  await game('press', 'map', 2); await game('step', 4); await page.waitForTimeout(500); await shot('map-near');
  const list = await page.evaluate(() => [...document.querySelectorAll('.place')].map((e) => e.textContent)); for (const n of ['본관', '정문', 'SK미래관', '백주년기념삼성관', 'LG-POSCO경영관', '중앙도서관', '미디어관', '상남정경관', '하나스퀘어', '과학도서관', '안암병원', '아이스링크']) check('the list has ' + n, list.some((t) => t.startsWith('문' + n)));
  for (let i = 0; i < 9; i++) await page.keyboard.press('Minus'); await page.waitForTimeout(300); await shot('map-far');
  const pick = page.locator('.place', { hasText: '하나스퀘어' }).first(); await pick.click(); await page.waitForTimeout(300); const goal = await page.evaluate(() => document.querySelector('.target').textContent); check('the list marks a destination with a way to it', /^목적지 하나스퀘어[\d.]+k?m$/.test(goal), goal); await shot('map-hana');
  await page.locator('.tick', { hasText: '실내 개방 건물' }).click(); await page.waitForTimeout(200); check('the marks can be turned off', !(await page.evaluate(() => [...document.querySelectorAll('.place')].some((e) => e.textContent.startsWith('문SK')))) ); await shot('map-off');
  await page.locator('.tick', { hasText: '실내 개방 건물' }).click(); for (let i = 0; i < 4; i++) await page.locator('.zoom').first().click(); await page.locator('.place', { hasText: '상남정경관' }).first().click(); await page.waitForTimeout(200);
  // Pictures are only painted while the game steps; a click looks for the marks where they were painted last.
  // A click on the middle of the sheet, where the building now lies. Zoomed out, the edge of the map would hold it off the middle.
  await page.locator('.plain', { hasText: '목적지 지우기' }).click(); await game('step', 4); const b = await page.locator('.sheet canvas').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(200); const again = await page.evaluate(() => document.querySelector('.target').textContent); check('a click on the mark leads to the building', again.startsWith('목적지 상남정경관'), again); await shot('map-click');
  await page.keyboard.press('Escape'); await game('step', 30); await shot('guide-on-dial');
}
