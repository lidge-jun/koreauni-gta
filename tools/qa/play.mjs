// Automated play on the linux box: tools/remote.sh <lane> --gpu xvfb-run -a -s "-screen 0 1920x1080x24" node tools/qa/play.mjs <scenario> [--quality high]
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, out: { type: 'string', default: 'out' }, seed: { type: 'string', default: '1234' } } });
const name = positionals[0] ?? 'walk-drive';
const { default: scenario } = await import(`./scenarios/${name}.mjs`);
const dir = `${values.out}/${name}`;
mkdirSync(dir, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false } });
await server.listen();
const url = `${server.resolvedUrls.local[0]}?test=1&seed=${values.seed}&quality=${values.quality}`;
const browser = await chromium.launch({
  channel: 'chromium', headless: false,
  env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' },
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const log = [], checks = [];
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => log.push(`[request] ${r.url()} ${r.failure()?.errorText}`));
  await page.goto(url);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null);
  if (boot) throw new Error(`boot failed: ${boot}`);
  const game = (method, ...args) => page.evaluate(([m, a]) => window.__game[m](...a), [method, args]);
  const check = (what, ok, detail = '') => { checks.push({ what, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${what} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failed = true; };
  const shot = async (file) => { await game('step', 8); await page.screenshot({ path: `${dir}/${file}.jpg`, type: 'jpeg', quality: 92 }); };
  await scenario({ game, check, shot, page, values });
  const errors = await game('errors');
  check('no game errors', errors.length === 0, errors.slice(0, 8));
  const perf = await game('perf');
  console.log('perf', JSON.stringify(perf));
  writeFileSync(`${dir}/report.json`, JSON.stringify({ name, quality: values.quality, checks, perf, errors, log }, null, 1));
} catch (e) {
  failed = true;
  console.error('scenario stopped:', e.message);
  writeFileSync(`${dir}/report.json`, JSON.stringify({ name, stopped: String(e.stack), checks, log }, null, 1));
} finally {
  if (log.length) console.log(`browser log (${log.length}):\n${[...new Set(log)].slice(0, 20).join('\n').slice(0, 4000)}`);
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
