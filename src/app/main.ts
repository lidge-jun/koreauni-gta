import { PerspectiveCamera, Scene } from 'three/webgpu';
import manifest from 'virtual:assets';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { QualityTier } from '../contracts/quality.ts';
import { QUALITY_TIERS } from '../contracts/quality.ts';
import { emptyHud } from '../contracts/hud.ts';
import { createInput } from '../input/keyboard.ts';
import { LANDMARKS } from '../world/landmarks.ts';
import { createAssets } from './assets.ts';
import { createCamera } from './camera.ts';
import { createEntityStore } from './entities.ts';
import { createEnvironment } from './environment.ts';
import { createErrorLog } from './errors.ts';
import { createEventBus } from './events.ts';
import { createLoop } from './loop.ts';
import { createEmptySim } from './no_sim.ts';
import { createPlaces } from './places.ts';
import { createPlayer } from './player.ts';
import { createQuality } from './quality.ts';
import { createRandom } from './random.ts';
import { NoWebGpuError, createMaterials, createRenderer } from '../render/module.ts';
import { pace } from '../render/send.ts';
import { browserStorage, createSave } from './save.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = el<HTMLCanvasElement>('view'), status = el('status'), go = el<HTMLButtonElement>('go'), startScreen = el('start');
const fill = document.getElementById('fill'), pctEl = document.getElementById('pct'), tipEl = document.getElementById('tip'), captionEl = document.getElementById('caption');
const track = document.querySelector<HTMLElement>('.track');
const params = new URLSearchParams(location.search), test = params.get('test') === '1';
const tier = (QUALITY_TIERS as readonly string[]).includes(params.get('quality') ?? '') ? (params.get('quality') as QualityTier) : 'medium';

const unset = <T extends object>(name: string): T => new Proxy({} as T, { get(_, key) { throw new Error(`services.${name}.${String(key)} was used before a module provided it`); } });

const LABELS: Readonly<Record<string, string>> = {
  environment: '날씨·하늘 시간축 준비',
  world: '안암동·고려대 지도 불러오는 중',
  physics: '물리 엔진 초기화 중',
  sim: '안암 교통·군중 시뮬레이션 깨우는 중',
  medice: '안암병원·아이스링크 준비 중',
  gameplay: '미션·활동 데이터 불러오는 중',
  dynamic_events: '캠퍼스·안암·참살이·법후·병원 돌발 이벤트 48종 준비 중',
  ku_activities: '고려대 시그니처 미니게임·활동 5종 준비 중',
  city: '참살이길·안암동 거리·간판 생성 중',
  campus: '정문·본관·중앙광장 불러오는 중',
  biz_inchon: '경영본관·현차관·인촌기념관 준비 중',
  posco_lib: 'LG-POSCO경영관·중앙도서관 준비 중',
  sk_samsung: 'SK미래관·백주년기념삼성관 준비 중',
  media_jeonggyeong: '미디어관·상남정경관 준비 중',
  piville: '파이빌99 준비 중',
  hana_sci: '하나스퀘어·과학도서관 준비 중',
  science_plaza: '자연계 중앙광장(지상·B1) 준비 중',
  anam_interiors: '한투스퀘어·안암역·참살이길 상점 준비 중',
  tripo_heroes: '호상·다람쥐 동상·참살이길 포장마차 배치 중',
  chamsari_life: '참살이길·안암오거리·고대앞 거리 소품 배치 중',
  anam_front_district: '참살이길·고대앞·안암오거리·고려대역 거리 소품·실내 준비 중',
  campus_gates: '정후·법후·해송법학도서관·캠퍼스 담장 준비 중',
  beophu_district: '법후 먹자골목·원룸촌·카페·식당 준비 중',
  humanities_hall: '인문사회관(로비·아트리움·대강의실) 준비 중',
  hospital_district: '안암병원 메디컴플렉스·의과대학·약국거리 준비 중',
  actors: '행인·차량·호랑이·고양이 배치 중',
  street_life: '캠퍼스 고양이 버찌·시간대별 생활감·행인 리액션 연결 중',
  worldImpacts: '가로수·가로등·소화전 파괴 물리 연결 중',
  anam_atmosphere: '안암 계절·날씨 대기 연출(낙엽·우산·안개·눈발) 준비 중',
  audio: '캠퍼스 공간 음향·라디오 연결 중',
  audio_polish: '안암 거리 환경음·지하철 울림·발소리 폴리시 연결 중',
  player: '학생 캐릭터 준비 중',
  places: '실내 구역 연결 중',
  camera: '카메라 리그 준비 중',
  ui: '지도·미니맵·스마트폰 UI 준비 중',
  phone_apps: '에브리타임·안암카·포토모드·라디오 연결 중',
  renderer: 'WebGPU 빛·그림자·셰이더 예열 중',
};
const SLIDE_CAPTIONS = ['고려대학교 정문', '중앙광장 · SK미래관 · 백주년기념삼성관', '고려대학교 본관', '안암 참살이길'];
const TIPS = [
  'M 키로 전체 지도를 열어 35개 캠퍼스·안암 건물 문 앞까지 바로 길 안내를 받을 수 있습니다.',
  '시속 22km 이상으로 달리는 차에서 E를 누르면 몸을 말고 도로 위로 뛰어내립니다.',
  '좌클릭 또는 F 키 연타로 3연타 콤보, 달리며 F 키로 숄더 태클, 달리며 Space로 장애물을 뛰어넘을 수 있습니다.',
  '하나스퀘어 B1 피아노 앞에서 E를 누르면 직접 연주하고 용돈을 받을 수 있습니다.',
  '달리기(Shift) 중 C 키로 슬라이딩, 주행 중 Space 키로 드리프트, 정지 후 Q 키로 확성기를 울릴 수 있습니다.',
  'P 키로 스마트폰을 열어 미션 진행 상황·화질 설정·시간대를 조절해 보세요.',
  '본관·SK미래관·인문사회관·메디컴플렉스·닥터브이 코인노래방·안암책빵 등 35개 장소로 걸어 들어갈 수 있습니다.',
];

let slideTimer = 0, tipTimer = 0;
function startShow(): void {
  const imgs = [...startScreen.querySelectorAll<HTMLImageElement>('.bg img')];
  let si = 0, ti = 0;
  if (imgs.length > 1) {
    slideTimer = window.setInterval(() => {
      imgs[si]!.classList.remove('on');
      si = (si + 1) % imgs.length;
      imgs[si]!.classList.add('on');
      if (captionEl) captionEl.textContent = SLIDE_CAPTIONS[si] ?? '';
    }, 5200);
  }
  if (tipEl) {
    tipTimer = window.setInterval(() => {
      ti = (ti + 1) % TIPS.length;
      tipEl.style.opacity = '0';
      window.setTimeout(() => { tipEl.textContent = TIPS[ti]!; tipEl.style.opacity = '1'; }, 280);
    }, 4600);
  }
}
function stopShow(): void { clearInterval(slideTimer); clearInterval(tipTimer); }

let shownPct = 4;
function setProgress(pct: number, text: string): void {
  shownPct = Math.max(shownPct, Math.min(100, Math.round(pct)));
  status.textContent = text;
  if (fill) fill.style.width = `${shownPct}%`;
  if (pctEl) pctEl.textContent = `${shownPct}%`;
  if (track) track.setAttribute('aria-valuenow', String(shownPct));
}

/** Calm frames once the starting view and nearby streets are ready before lifting the loading cover. */
const LOOK_FRAMES = 4;
/**
 * Longest time in ms for that. A graphics driver that is slow the first time goes on beside the title, where streets stay hidden until they are whole.
 * While there is no picture at all the loading screen stays, up to the second limit: behind the title there would be nothing but black.
 */
const AROUND_MOST_MS = 3500, PICTURE_MOST_MS = 12000;
/** Ticks after the start in which the player has arrived where the saved game goes on. From then on the camera says which streets are needed. */
const NEXT_TICKS = 120;
/**
 * The user interface with its pictures held back. Its first frame takes the loading screen away, and until now that was the very first frame of the
 * game: streets, landmarks and shaders all came after it, in steps of up to a second.
 */
const heldBack = (m: GameModule, held: () => boolean): GameModule => {
  const { stream, ui } = m.frame ?? {}; return { ...m, frame: { ...m.frame, stream(c) { if (!held()) stream?.(c); }, ui(c) { if (!held()) ui?.(c); } } };
};

async function boot(): Promise<void> {
  startShow();
  // Asked for before anything else, so the parts of the game load while the graphics engine starts.
  const parts = import('./modules.ts'); parts.catch(() => { /* reported where it is waited for */ });
  let tickNow = () => 0;
  const errors = createErrorLog(() => tickNow());
  errors.attach();
  const seed = Number(params.get('seed') ?? 20261223) >>> 0, random = createRandom(seed);
  setProgress(6, 'WebGPU 그래픽 엔진을 깨우는 중…');
  const view = await createRenderer(canvas, errors, test);
  const assets = createAssets(manifest, import.meta.env.BASE_URL);
  assets.detect(view.renderer);
  // Pre-fetch large shared renderer textures in parallel right away so renderer.init() does not stall at the end.
  for (const id of ['env.scans.albedo.1k', 'env.scans.detail.1k', 'env.openness', 'env.baked.index']) {
    if (assets.port.has(id)) void assets.port.load(id).catch(() => {});
  }
  const input = createInput(), entities = createEntityStore(), events = createEventBus((w, e) => { errors.add('module', e, w); }), environment = createEnvironment();
  const places = createPlaces(() => s, (w, e) => { errors.add('module', e, w); }, assets);
  pace.covered = true;
  const s: Services = {
    world: unset('world'), physics: unset('physics'), sim: createEmptySim(), materials: createMaterials(), environment: environment.port,
    entities, events, input: input.port, assets: assets.port, places: places.registry, quality: createQuality(tier), save: createSave(browserStorage(), (message, cause) => { errors.add('module', new Error(message, { cause })); }), hud: emptyHud(),
    scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n) => random.stream(n),
  };
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig);
  let played = 0;
  const housekeeping: GameModule = {
    name: 'places', init: async () => {}, dispose() {},
    tick: { resolve({ tick }) { if (s.hud.screen !== 'title' && s.scene.userData.cityNext && ++played > NEXT_TICKS) delete s.scene.userData.cityNext; if (tick % 15 === 0) { const p = entities.get(entities.playerId); if (p) places.update(p.position.x, p.position.y, p.position.z, tick); } } },
  };
  const { MODULES } = await parts, modules: GameModule[] = [environment.module, ...MODULES.map((m) => m(s)).map((m) => (m.name === 'ui' ? heldBack(m, () => pace.covered) : m)), player.module, housekeeping, cam.module, view.createModule(s)];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); },
    afterTick() { events.flush(); },
    onError(m, phase, e) { errors.add('module', e, `${m}/${phase}`); },
  });
  tickNow = () => loop.tick;

  // Initialize by true dependency waves: core (world -> physics + sim) -> all places/city/actors in parallel -> ui -> renderer.
  const byName = new Map(modules.map((m) => [m.name, m]));
  const runOne = async (m: GameModule, pct: number): Promise<void> => {
    setProgress(pct, `${LABELS[m.name] ?? '리소스 준비 중'}…`);
    await m.init();
  };
  await runOne(byName.get('environment')!, 8);
  await runOne(byName.get('world')!, 12);
  setProgress(18, '물리 엔진과 안암 교통 시뮬레이션을 깨우는 중…');
  await Promise.all([byName.get('physics')!.init(), byName.get('sim')!.init()]);

  const wave2 = modules.filter((m) => !['environment', 'world', 'physics', 'sim', 'ui', 'renderer'].includes(m.name));
  let done = 0;
  setProgress(24, `캠퍼스 26개 건물·실내·거리 불러오는 중… (0/${wave2.length})`);
  await Promise.all(wave2.map(async (m) => {
    await m.init();
    done++;
    const pct = 24 + (done / wave2.length) * 58;
    const nextLabel = done < wave2.length ? `${LABELS[m.name] ?? m.name} 완료` : '캠퍼스 건물·거리 로딩 완료';
    setProgress(pct, `${nextLabel} (${done}/${wave2.length})`);
  }));

  await runOne(byName.get('ui')!, 85);
  await runOne(byName.get('renderer')!, 90);

  const start = LANDMARKS.mainGate, g = s.world.ground(start.x, start.z);
  if (!g) throw new Error('the start point has no ground');
  player.control.spawn({ x: start.x, y: g.y + 0.02, z: start.z }, start.yaw);
  const begin = (): void => {
    stopShow();
    window.removeEventListener('keydown', onReadyKey);
    if (test) startScreen.remove();
    else { startScreen.classList.add('leaving'); window.setTimeout(() => { startScreen.remove(); }, 360); }
    s.hud.screen = 'playing';
    input.port.setContext('foot');
    canvas.focus();
  };
  const onReadyKey = (e: KeyboardEvent): void => {
    if (go.disabled || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    go.click();
  };
  // The game already runs behind the loading screen. Prewarm either the saved spot or the new-game intro landing (LG-POSCO).
  const saved = s.save.read();
  if (saved.status === 'ok') {
    s.scene.userData.cityNext = { x: saved.save.player.position.x, z: saved.save.player.position.z };
  } else {
    s.scene.userData.cityNext = { x: 126, z: -165 };
    await Promise.resolve(s.places.get('lg_posco')?.load('exterior')).catch(() => {});
  }
  let last = performance.now();
  view.renderer.setAnimationLoop((now: number) => { const dt = (now - last) / 1000; last = now; if (loop.mode === 'realtime') loop.advance(Math.max(0, dt)); });
  const left = (): number => view.waiting() + (view.hidden() ? 1 : 0);
  const begun = performance.now();
  cam.rig.yaw = start.yaw; cam.rig.snap();
  for (let calm = 0, most = 1; calm < LOOK_FRAMES && performance.now() - begun < (view.hidden() ? PICTURE_MOST_MS : AROUND_MOST_MS);) {
    await new Promise<void>((next) => { requestAnimationFrame(() => { next(); }); });
    const n = left(); calm = n === 0 ? calm + 1 : 0; most = Math.max(most, n);
    setProgress(92 + 7 * (1 - n / most), '정문 주변 거리·건물 마무리 중…');
  }
  cam.rig.yaw = start.yaw; cam.rig.snap(); pace.covered = false;
  input.attach(canvas);
  if (test) {
    const { createTestApi } = await import('../testing/api.ts');
    window.__game = createTestApi({ s, loop, input, player: player.control, rig: cam.rig, view, random, errors, assets, places, begin, seed });
  }
  setProgress(100, '등교 준비 완료 — WASD 이동 · 마우스 시점 · Shift 달리기 · M 지도 · E 탑승/상호작용');
  go.disabled = false;
  go.onclick = () => { begin(); void Promise.resolve(canvas.requestPointerLock()).catch(() => { /* a click on the view asks again */ }); };
  window.addEventListener('keydown', onReadyKey);
}

boot().catch((e: unknown) => {
  stopShow();
  go.hidden = true;
  status.textContent = e instanceof NoWebGpuError
    ? '이 브라우저에서 WebGPU를 켤 수 없습니다.\n최신 Chrome이나 Edge에서 하드웨어 가속을 켜고 다시 열어 주세요.'
    : `시작하지 못했습니다.\n${e instanceof Error ? e.message : String(e)}`;
  document.documentElement.dataset.bootError = e instanceof Error ? `${e.message}\n${e.stack}` : String(e);
  console.error(e);
});
