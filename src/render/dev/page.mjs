import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
/** Hands out a finished build, so nothing but the game competes for the processor. */
export async function serve(dist) {
  const server = createServer((q, r) => { const p = join(dist, normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/[\\/]$/, '/index.html')); if (!existsSync(p) || !statSync(p).isFile()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream', 'content-length': statSync(p).size, 'cache-control': 'no-store' }); createReadStream(p).pipe(r); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); return { base: 'http://127.0.0.1:' + server.address().port + '/', close() { server.close(); server.closeAllConnections(); } };
}
/**
 * A browser window without a screen, on this machine's own graphics card. The first tab is used: a tab opened later in headless Chrome gets no
 * animation frames. On a Mac the browser is started by the system and not by this shell: a shell of low priority hands that down, and on a busy
 * machine the game would then wait for its turn far longer than in the window of a player.
 */
export async function open({ width, height, dpr, channel = 'chrome', args = [] }) {
  const angle = { darwin: 'metal', linux: 'vulkan', win32: 'd3d11' }[process.platform], profile = join(tmpdir(), 'anam-page-' + process.pid), flags = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=' + angle, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...args];
  if (process.platform !== 'darwin') {
    const context = await chromium.launchPersistentContext(profile, { channel, headless: process.platform !== 'linux', ...(process.platform === 'linux' ? { env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' } } : {}), viewport: { width, height }, deviceScaleFactor: dpr, args: [...flags, ...(process.platform === 'linux' ? ['--enable-features=Vulkan', '--ozone-platform=x11'] : [])] });
    return { context, page: context.pages()[0], shoot: (path) => context.pages()[0].screenshot({ path, timeout: 240000 }), async close() { await context.close(); rmSync(profile, { recursive: true, force: true }); } };
  }
  const file = join(profile, 'DevToolsActivePort'); spawn('open', ['-g', '-n', '-a', 'Google Chrome', '--args', '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--mute-audio', '--disable-backgrounding-occluded-windows', '--window-size=' + width + ',' + height, ...flags, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; !existsSync(file); i++) { if (i > 600) throw new Error('Chrome did not start'); await new Promise((r) => setTimeout(r, 100)); } await new Promise((r) => setTimeout(r, 300));
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + readFileSync(file, 'utf8').split('\n')[0]), context = browser.contexts()[0], page = context.pages()[0], cdp = await context.newCDPSession(page); await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  // page.screenshot() would put the window back to its own size and density afterwards.
  return { context, page, async shoot(path) { writeFileSync(path, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }, async close() { const all = await browser.newBrowserCDPSession(); await all.send('Browser.close').catch(() => {}); await browser.close().catch(() => {}); await new Promise((r) => setTimeout(r, 500)); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } };
}
