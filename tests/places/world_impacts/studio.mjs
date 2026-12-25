// Pictures of the module on a test street: xvfb-run -a node tests/places/world_impacts/studio.mjs [name...]
// Draws on the processor when there is no graphics card. Slow, and no evidence of speed. CHROMIUM names another browser.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { SHOTS } from './shots.mjs';

const only = process.argv.slice(2), out = process.env.OUT ?? 'out/world_impacts'; mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5900 + Math.floor(Math.random() * 90), strictPort: false } }); await server.listen();
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), headless: true, args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--no-sandbox'] }); let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 630 } }), log = []; page.setDefaultTimeout(600000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.push('pageerror ' + e.stack));
  await page.goto(server.resolvedUrls.local[0] + 'tests/places/world_impacts/studio.html'); await page.waitForFunction(() => window.impactStudio?.ready, null, { timeout: 120000 }).catch((e) => { throw new Error(e.message + '\n' + log.join('\n')); });
  const st = (name, ...a) => page.evaluate(([n, b]) => window.impactStudio[n](...b), [name, a]);
  for (const [name, f] of Object.entries(SHOTS)) { if (only.length && !only.includes(name)) continue; await f({ st, shot: async (n) => { await st('draw'); await page.screenshot({ path: out + '/' + name + '-' + n + '.jpg', type: 'jpeg', quality: 88 }); console.log(name, n, JSON.stringify(await st('state'))); } }); }
  const problems = [...new Set([...log, ...(await page.evaluate(() => window.impactStudio.problems))])]; bad = problems.length; console.log(bad ? 'problems\n' + problems.slice(0, 10).join('\n').slice(0, 6000) : 'no problems');
} catch (e) { bad = 1; console.error(e.message.slice(0, 5000)); } finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);
