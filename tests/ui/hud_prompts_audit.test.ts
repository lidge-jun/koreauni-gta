import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const REPO = resolve(import.meta.dirname, '../..');
const DATA = existsSync(resolve(REPO, 'public/data/world.json')) ? resolve(REPO, 'public/data') : '/tmp/w30_ui_hud_data';
const CAPTURES = '/tmp/w30_ui_hud_captures';
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
] as const;

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number; name: string };

test('HUD prompts, receipts, radar chrome and static frames stay inside every audit viewport', async () => {
  mkdirSync(CAPTURES, { recursive: true });
  const worldBytes = readFileSync(resolve(DATA, 'world.json'));
  const navBytes = readFileSync(resolve(DATA, 'nav.bin'));
  assert.ok(worldBytes.length > 1_000_000, 'real deployed world.json is required outside the checkout');
  assert.ok(navBytes.length > 1_000_000, 'real deployed nav.bin is required outside the checkout');

  // Exercise the real Three.js and Rapier packages that the game uses before the browser audit.
  const scene = new THREE.Scene();
  const marker = new THREE.Object3D();
  marker.position.set(-29.5, 0, -36);
  scene.add(marker);
  assert.equal(scene.children.length, 1);
  await RAPIER.init();
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const body = physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 2, 0));
  body.setLinvel({ x: 0, y: -1, z: 0 }, true);
  physics.step();
  assert.ok(body.translation().y < 2, 'Rapier must step the real dynamic body');
  physics.free();

  const server = await createServer({
    root: REPO,
    logLevel: 'error',
    plugins: [{
      name: 'w30-ui-hud-audit-fixture',
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          const path = new URL(req.url ?? '/', 'http://w30.local').pathname;
          if (path === '/__hud_audit.html') {
            res.statusCode = 200;
            res.setHeader('content-type', 'text/html; charset=utf-8');
            res.end('<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>');
            return;
          }
          if (path === '/data/world.json') {
            res.statusCode = 200;
            res.setHeader('content-type', 'application/json');
            res.end(worldBytes);
            return;
          }
          if (path === '/data/nav.bin') {
            res.statusCode = 200;
            res.setHeader('content-type', 'application/octet-stream');
            res.end(navBytes);
            return;
          }
          next();
        });
      },
    }],
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  const base = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM, headless: true } : { channel: 'chromium', headless: true });
  const page = await browser.newPage({ viewport: VIEWPORTS[0], deviceScaleFactor: 1 });
  const failures: string[] = [];
  try {
    await page.goto(`${base}__hud_audit.html`);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addStyleTag({ path: resolve(REPO, 'src/ui/ui.css') });
    await page.addStyleTag({ content: 'html,body{margin:0;width:100%;height:100%;overflow:hidden}#ui{position:fixed;inset:0;pointer-events:none}' });
    await page.evaluate(async (origin) => {
      const [{ Hud }, { Radar }, { Carto }, { createWorld }, { hallMarks }] = await Promise.all([
        import(`${origin}src/ui/hud.ts`),
        import(`${origin}src/ui/radar.ts`),
        import(`${origin}src/ui/carto.ts`),
        import(`${origin}src/world/world.ts`),
        import(`${origin}src/ui/halls.ts`),
      ]);
      const [worldFile, nav] = await Promise.all([
        fetch('/data/world.json').then((response) => response.json()),
        fetch('/data/nav.bin').then((response) => response.arrayBuffer()),
      ]);
      const world = createWorld(worldFile, nav);
      const ui = document.createElement('div');
      ui.id = 'ui';
      ui.className = 'ui';
      ui.dataset.screen = 'playing';
      document.body.append(ui);
      const hud = new Hud();
      const radar = new Radar(world, new Carto(world), hallMarks([]));
      hud.dial.append(radar.canvas);
      ui.append(hud.root);
      radar.resize();
      Object.assign(window, { __w30HudAudit: { hud, radar, world, ui } });
    }, base);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      const audit = await page.evaluate(async ({ viewport }) => {
        const auditState = (window as unknown as { __w30HudAudit: { hud: any; radar: any; world: any; ui: HTMLElement } }).__w30HudAudit;
        const { hud, radar, world, ui } = auditState;
        ui.replaceChildren(hud.root);
        ui.dataset.screen = 'playing';
        const input = { value: () => 0 };
        const settings = { keys: true, subtitles: true };
        const feel = { state: 'ground', surge: 0, airS: 0, charge: 0, accelAhead: 0, slide: 0, shock: 0 };
        const ride = { kind: 'car', id: 'audit-car', label: '세단', speed: 8, top: 28, feel, engine: true, rpm: 0.34, gear: '2', damageLevel: 'none', drifting: false };
        const state = {
          objective: '중앙도서관으로 이동',
          hint: '정문을 지나 길을 따라가세요',
          subtitle: { speaker: '안내', text: '목적지로 이동하세요', untilTick: 999 },
          prompt: { key: 'E', text: '차량에 타기' },
          timer: { label: '출석까지', remainingS: 42, warnBelowS: 8 },
          gauge: { label: '추적', value: 0.44, goodWhenHigh: false },
          markers: [
            { id: 'objective', kind: 'objective', position: { x: -29.5, y: 0, z: -36 }, label: '중앙광장' },
            { id: 'activity', kind: 'activity', position: { x: 4.5, y: 0, z: -1 }, label: '정문' },
          ],
          route: [{ x: 0, y: 0, z: 0 }, { x: -29.5, y: 0, z: -36 }],
          warning: 2,
          escape: 0.32,
          money: 12300,
          credits: 17,
          health: 76,
          stamina: 0.84,
          toasts: [
            { id: 1, title: '첫 소식', body: '긴 알림 내용이 표시됩니다', tone: 'info', untilTick: 999 },
            { id: 2, title: '둘째 소식', body: '두 번째 알림 내용입니다', tone: 'good', untilTick: 999 },
            { id: 3, title: '셋째 소식', body: '세 번째 알림 내용입니다', tone: 'bad', untilTick: 999 },
          ],
          screen: 'playing',
          result: null,
        };
        hud.update(state, 540, settings);
        hud.ride(ride, input, 3, settings, 0);
        hud.punch.show({ family: 'miss', title: '니어미스', body: '0.4m 차이 · +400원', note: '다시 해보세요', seal: 'B+', combo: 3, tone: 'feat' });
        radar.resize();
        radar.draw({ x: -29.5, z: -36, heading: 0, facing: 0, speed: 8, driving: true }, state, { route: null, target: null, next: 0 }, 0, 1 / 60);
        await new Promise<void>((resolvePaint) => requestAnimationFrame(() => resolvePaint()));
        await new Promise<void>((resolveWait) => setTimeout(resolveWait, 40));

        const rectOf = (element: Element, name: string): Box => {
          const r = element.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, name };
        };
        const shown = (element: Element): boolean => {
          const style = getComputedStyle(element);
          const r = element.getBoundingClientRect();
          return style.visibility !== 'hidden' && Number(style.opacity) > 0.05 && r.width > 1 && r.height > 1;
        };
        const hudBoxes = [...hud.root.children]
          .filter((element) => !element.classList.contains('edge') && !element.classList.contains('snap') && shown(element))
          .map((element) => rectOf(element, element.className));
        const slips = [...hud.root.querySelectorAll('.slip')].filter(shown).map((element) => rectOf(element, `slip:${element.textContent?.slice(0, 10) ?? ''}`));
        const nested = [...hud.root.querySelectorAll('.bc > *, .tr > *, .bl > *, .br > *')]
          .filter(shown)
          .map((element) => rectOf(element, element.className));
        const overlap = (a: Box, b: Box): boolean => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        const problems: string[] = [];
        for (const box of [...hudBoxes, ...slips]) {
          if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) problems.push(`${box.name} leaves ${innerWidth}x${innerHeight}`);
        }
        const compare = (left: Box[], right: Box[] = left): void => {
          for (let i = 0; i < left.length; i++) for (let j = right === left ? i + 1 : 0; j < right.length; j++) {
            if (left[i] === right[j]) continue;
            if (overlap(left[i]!, right[j]!)) problems.push(`${left[i]!.name} overlaps ${right[j]!.name}`);
          }
        };
        compare(hudBoxes.filter((box) => box.name !== 'tape'));
        compare(slips, hudBoxes.filter((box) => box.name !== 'tape'));
        compare(slips, nested);
        compare(nested);
        for (const selector of ['.todo', '.hint', '.time', '.gauge', '.ledger', '.notice', '.street', '.onair', '.prompt', '.ask', '.echo', '.sub', '.punch', '.slip', '.speed', '.tips']) {
          for (const element of [...hud.root.querySelectorAll(selector)].filter(shown)) {
            const style = getComputedStyle(element);
            if (style.overflowX === 'hidden' && element.scrollWidth > element.clientWidth + 1 && style.textOverflow !== 'ellipsis') problems.push(`${selector} clips inline content`);
          }
        }
        if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) problems.push('document scrolls outside viewport');

        const mutations: string[] = [];
        const observer = new MutationObserver((records) => mutations.push(...records.map((record) => `${record.type}:${record.attributeName ?? 'children'}:${(record.target as Element).className ?? record.target.nodeName}`)));
        observer.observe(hud.root, { subtree: true, childList: true, attributes: true, attributeOldValue: true });
        for (let i = 0; i < 3; i++) {
          hud.update(state, 540, settings);
          hud.ride(ride, input, 3, settings, 0);
          radar.draw({ x: -29.5, z: -36, heading: 0, facing: 0, speed: 8, driving: true }, state, { route: null, target: null, next: 0 }, 0, 1 / 60);
          await new Promise<void>((resolvePaint) => requestAnimationFrame(() => resolvePaint()));
        }
        observer.disconnect();

        hud.update({ ...state, prompt: { key: 'A · B', text: 'A 하나   B 둘' } }, 540, settings);
        hud.update({ ...state, prompt: { key: 'E', text: 'A 하나   B 둘' } }, 540, settings);
        const prompt = {
          plain: hud.root.querySelector('.prompt')?.classList.contains('on') ?? false,
          choices: hud.root.querySelector('.ask')?.classList.contains('on') ?? false,
          key: hud.root.querySelector('.prompt kbd')?.textContent ?? null,
        };
        return { viewport, problems, mutations, prompt, slipCount: slips.length, worldBounds: [world.bounds.minX, world.bounds.minZ, world.bounds.maxX, world.bounds.maxZ] };
      }, { viewport });
      const mutation = audit.mutations.length ? audit.mutations.join(', ') : 'none';
      if (audit.problems.length) failures.push(`${viewport.width}x${viewport.height} layout ${audit.problems.join(' | ')}`);
      if (audit.mutations.length) failures.push(`${viewport.width}x${viewport.height} static frame writes ${mutation}`);
      if (!audit.prompt.plain || audit.prompt.choices || audit.prompt.key !== 'E') failures.push(`${viewport.width}x${viewport.height} prompt state ${JSON.stringify(audit.prompt)}`);
      assert.ok(audit.worldBounds.every((value, index) => Math.abs(value - [-1116.28, -751.8, 295.72, 968.2][index]!) < 0.001));
      await page.screenshot({ path: resolve(CAPTURES, `${process.env.W30_CAPTURE_PREFIX ?? 'after'}-${viewport.width}x${viewport.height}.png`) });
    }
    assert.deepEqual(failures, [], failures.join('\n'));
  } finally {
    await browser.close();
    await server.close();
  }
});
