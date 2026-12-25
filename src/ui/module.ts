import type { HudState } from '../contracts/hud.ts';
import type { Action, InputContext } from '../contracts/input.ts';
import type { GameModule, ModuleFactory } from '../contracts/loop.ts';
import type { BuildingInfo } from '../contracts/world.ts';
import { cue, radioState, STATIONS } from '../audio/cues.ts';
import { ARCHETYPES, type ArchetypeKey } from '../contracts/archetypes.ts';
import { Board } from './board.ts';
import { Carto } from './carto.ts';
import { h } from './dom.ts';
import { cycleFocus, moveFocus, PadMenu, type Direction } from './focus.ts';
import { Combo, countIn, familyOf, secondsIn, type Family } from './feats.ts';
import { LEVELS, streetName } from './format.ts';
import { buildingName, hallMarks, whereIn, type Whereabouts } from './halls.ts';
import { choices, Hud, refuses } from './hud.ts';
import { Inbox } from './inbox.ts';
import { MapScreen } from './mapscreen.ts';
import { Phone } from './phone.ts';
import { Photo } from './photo.ts';
import { Portals } from './portal.ts';
import { featCard } from './punch.ts';
import { Radar } from './radar.ts';
import { rideOf } from './ride.ts';
import { settings } from './settings.ts';
import { Credits, Pause, Result, Title, type Nav } from './sheets.ts';
import { ahead, Guide } from './waypoint.ts';
import css from './ui.css?inline';

const FONTS = [['ui.font.text', 'Plex KR', '400'], ['ui.font.strong', 'Plex KR', '600'], ['ui.font.code', 'Nanum Coding', '400'], ['ui.font.codeBold', 'Nanum Coding', '700'], ['ui.font.notice', 'Nanum Notice', '800']] as const;
type Screen = HudState['screen'];
export interface UiStats { /** Milliseconds of script per frame with the ticks before it, newest last. */ ms: number[] }
declare global { interface Window { /** Present only with ?test=1, for review pictures. */ __ui?: { hud: HudState; stats: UiStats; /** Values that replace what gameplay writes. */ hold: Partial<HudState>; board: Board; /** Shows a card the way gameplay would cause it. */ card(title: string, body: string): void } } }
/** Metres from the middle of a place without floors within which the player is there. */
const GATE_M = 16;
const PICKS: Partial<Record<string, Action>> = { A: 'moveLeft', W: 'moveForward', D: 'moveRight', S: 'moveBack' };
const ARROWS: Partial<Record<string, Direction>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/**
 * Draws HudState and every menu. It opens and closes menus by writing hud.screen, the one field it may change; src/gameplay stands
 * still behind a menu and switches between 'playing' and 'result' by itself. The result slip lies over the running game and is no menu.
 */
export const createModule: ModuleFactory = (s): GameModule => {
  const host = document.getElementById('ui'), view = document.getElementById('view') as HTMLCanvasElement | null; if (!host || !view) throw new Error('the page has no #ui or #view');
  const root = h('div.ui', null), style = h('style', null, css), near: BuildingInfo[] = [], stats: UiStats = { ms: [] }, off: (() => void)[] = [];
  let hud: Hud, radar: Radar, map: MapScreen, phone: Phone, title: Title, pause: Pause, credits: Credits, result: Result, photo: Photo, guide: Guide, portals: Portals, inbox: Inbox, board: Board; const combo = new Combo(); const pad = new PadMenu();
  let shown: Screen | null = null, back: Screen = 'playing', context: InputContext = 'foot', locked = false, slow = 0, street: string | null = null, here: Whereabouts | null = null, routeAt = 0, route: HudState['route'] = null, songUntil = 0, lastSong: string | null = null, time = 0, duskAt = 0;
  let now = 0, tickMs = 0, seenToast = 0, praised = 0, chosen: { text: string; ask: string; tick: number } | null = null, warnLine: string | null = null, warnedAt = -99, fast = 0, notedAt = -99, askedShout = -1, shoutAt = -99, letOff = -99, stations = -1;
  const relock = h('div.relock', null, '화면을 클릭하면 시점을 움직일 수 있습니다');

  const me = () => s.entities.get(s.entities.playerId);
  /** The player sits in something with an engine, so there is a radio. */
  const driven = (): boolean => { const v = me()?.vehicle; return v !== undefined && v !== null && s.physics.vehicle(v) !== null; };
  const place = (): string => here?.text ?? street ?? '안암동';
  /** Building or street without the room, for sentences. */
  const area = (): string => here?.name ?? street ?? '안암동';
  /** The building whose floor is under the player. Places without floors, such as the gate, count from close by. */
  const whereabouts = (p: { x: number; y: number; z: number }): Whereabouts | null => {
    const on = s.world.ground(p.x, p.z, p.y)?.placeId, place = on ? s.places.get(on) : null; if (place) return whereIn(place, p);
    const gate = s.places.all().find((q) => q.floors.length === 0 && Math.hypot(q.center.x - p.x, q.center.z - p.z) < GATE_M); if (!gate) return null; const name = gate.label.replace(/^고려대학교\s*(?=\S)/, ''); return { name, room: null, indoors: false, text: name };
  };
  const lock = (): void => { void Promise.resolve(view.requestPointerLock()).catch(() => { relock.classList.add('on'); }); };
  const nav: Nav = {
    place,
    begin() { nav.go('playing'); },
    go(next) {
      if (next === 'title') { location.reload(); return; }
      if (next === 'map' || next === 'phone') back = shown === 'paused' || shown === 'phone' ? shown : 'playing';
      s.hud.screen = next; sync(); if (next === 'playing') lock();
    },
  };
  const layer = (screen: Screen | null): { root: HTMLElement } | null => ({ title, paused: pause, map, phone, credits, result: null, playing: null })[screen ?? 'playing'];
  /** Brings the page in line with hud.screen, whoever changed it. */
  const sync = (): void => {
    const next = s.hud.screen === 'result' ? 'playing' : s.hud.screen; if (next === shown) return; const before = shown; shown = next;
    photo.close(); layer(before)?.root.classList.remove('on'); layer(next)?.root.classList.add('on'); root.dataset.screen = next;
    if (next === 'playing') { if (s.input.context === 'menu') s.input.setContext(context); if (before !== null && before !== 'title') cue('back'); view.focus({ preventScroll: true }); return; }
    if (s.input.context !== 'menu') context = s.input.context; s.input.setContext('menu'); relock.classList.remove('on'); if (document.pointerLockElement) document.exitPointerLock(); pad.arm();
    if (next === 'title') title.show(); else if (next === 'paused') { cue('open'); pause.show(); } else if (next === 'credits') credits.show('credits'); else if (next === 'map') { cue('open'); map.open(); map.root.querySelector<HTMLElement>('canvas')?.focus({ preventScroll: true }); } else if (next === 'phone') { cue('open'); phone.open(); }
  };
  const leave = (): void => {
    if (photo.active) { photo.close(); return; }
    if (shown === 'title') { title.back(); return; } if (shown === 'paused') { if (!pause.back()) nav.go('playing'); return; } if (shown === 'phone' && phone.back()) return;
    if (shown === 'credits') { credits.back(); return; } nav.go(shown === 'map' || shown === 'phone' ? back : 'playing');
  };
  const steer = (dir: Direction): void => {
    const now = document.activeElement;
    if (shown === 'map' && map.focused) { map.pan(dir === 'left' ? -1 : dir === 'right' ? 1 : 0, dir === 'up' ? -1 : dir === 'down' ? 1 : 0); return; }
    if (now instanceof HTMLInputElement && now.type === 'range' && (dir === 'left' || dir === 'right')) { if (dir === 'left') now.stepDown(); else now.stepUp(); now.dispatchEvent(new Event('input')); return; }
    if (now instanceof HTMLElement && now.classList.contains('scroll') && now.tabIndex === 0 && (dir === 'up' || dir === 'down')) { const y = now.scrollTop; now.scrollTop += dir === 'up' ? -90 : 90; if (now.scrollTop !== y) return; }
    const active = layer(shown)?.root; if (active && moveFocus(active, dir)) cue('move');
  };
  const key = (e: KeyboardEvent): void => {
    if (host.classList.contains('pa-photo-active')) return;
    if (photo.active) { if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); photo.close(); } else if (e.code === 'Enter') { e.stopImmediatePropagation(); if (!e.repeat) photo.take(); } else if (e.code === 'Tab' || e.code === 'KeyM') { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (shown === 'playing') { if (e.code === 'KeyR' && !e.repeat && driven()) { cue('toggle'); radioState.next(); } return; }
    if (shown === null) return;
    // Menus take the keyboard, so the game never sees these keys.
    e.stopImmediatePropagation(); const dir = ARROWS[e.code], active = layer(shown)!.root;
    if (e.code === 'Escape' || (e.code === 'KeyM' && shown === 'map')) { e.preventDefault(); if (!e.repeat) leave(); } else if (e.code === 'Tab') { e.preventDefault(); if (e.target === document.body && !active.contains(document.activeElement)) moveFocus(active, 'down'); else cycleFocus(active, e.shiftKey); cue('move'); } else if (dir) { e.preventDefault(); steer(dir); }
    else if (shown === 'map' && map.focused) { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); map.confirm(); } else if (e.code === 'Equal' || e.code === 'NumpadAdd') map.zoom(1.3); else if (e.code === 'Minus' || e.code === 'NumpadSubtract') map.zoom(1 / 1.3); }
    else if (e.code === 'Enter' && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'checkbox') { e.preventDefault(); document.activeElement.click(); }
  };
  const lockChange = (): void => {
    if (document.pointerLockElement) { locked = true; relock.classList.remove('on'); return; } if (!locked) return; locked = false;
    if (host.classList.contains('pa-photo-active')) return;
    if (photo.active) photo.close(); else if (shown === 'playing') nav.go('paused');
  };
  const gamepad = (): void => {
    for (const b of pad.poll()) {
      if (b === 'back') leave(); else if (b === 'up' || b === 'down' || b === 'left' || b === 'right') steer(b); else if (shown === 'map' && (b === 'less' || b === 'more')) map.zoom(b === 'more' ? 1.3 : 1 / 1.3);
      else if (b === 'ok') { if (photo.active) photo.take(); else if (shown === 'map' && map.focused) map.confirm(); else (document.activeElement as HTMLElement | null)?.click(); }
    }
  };
  /** Twice a second: names and routes. */
  const lookAround = (dt: number): void => {
    const p = me(); if (!p) return; const { x, z } = p.position, v = p.vehicle === null ? null : s.entities.get(p.vehicle), driving = driven();
    const road = s.world.nearestRoad(x, z, { maxDistance: 18 }); here = whereabouts(p.position); street = here?.text ?? null;
    if (!street) {
      if (road?.name) street = streetName(road.name); else { near.length = 0; s.world.buildingsIn(x, z, 70, near); let best: BuildingInfo | null = null, d = Infinity; for (const b of near) { if (!b.name || /\d동$|^\d+$/.test(b.name)) continue; let e = Infinity; for (const [a, c] of b.ring) e = Math.min(e, Math.hypot(a - x, c - z)); if (e < d) { d = e; best = b; } } if (best) street = `${buildingName(best)} 앞`; }
    }
    const open = radioState.open; if (stations !== -1 && open.length > stations) hud.note('라디오', `새 방송이 잡힙니다. ${open[open.length - 1].name}`, 7); stations = open.length;
    const there = portals.reached(x, z, driving); if (there) guide.set(null); if (guide.update(x, z, driving, dt) || there) { cue('credit'); inbox.add('지도', '표시한 목적지에 도착했습니다.'); }
  };
  const draw = (dt: number, alpha: number): void => {
    void alpha; const p = me(); if (!p) return; time += dt; slow += dt; if (slow > 0.5) { lookAround(slow); slow = 0; }
    if (shown !== 'playing') return;
    const v = p.vehicle === null ? null : s.entities.get(p.vehicle), cam = s.camera.matrixWorld.elements, heading = Math.atan2(cam[8], cam[10]), speed = v ? Math.hypot(v.velocity.x, v.velocity.z) : 0, ride = rideOf(s, p);
    if (s.hud.route !== route) { route = s.hud.route; routeAt = 0; } if (route) routeAt = ahead(route, p.position.x, p.position.z, routeAt);
    const r = radioState.now, station = ride.engine && r.station ? STATIONS[r.station - 1] : null, fm = window.__anamFmDj, song = ride.engine ? (fm?.onAir ? `${fm.frequency} ${fm.station}` : station ? `${station.name}${r.song ? `, ${r.song}` : ''}` : '라디오 꺼짐') : null; if (song !== lastSong) { lastSong = song; songUntil = time + 4; }
    if (time > duskAt) { duskAt = time + 2; root.classList.toggle('dusk', s.environment.night > 0.55); } hud.update(s.hud, s.environment.clockMinutes, settings.now); hud.street(street, time < songUntil ? song : null, here?.indoors ?? false); hud.ride(ride, s.input, board.unread, settings.now, dt); hud.punch.tick(dt, combo.left, s.hud.result !== null);
    radar.draw({ x: p.position.x, z: p.position.z, heading, facing: v?.yaw ?? p.yaw, speed, driving: v !== null }, s.hud, guide, Math.max(0, routeAt - 1), dt);
  };
  /** Large card for a trick. Gameplay counts for itself when it writes a number behind the title. */
  const praise = (family: Family, title: string, body: string): void => {
    const n = family === 'camera' ? 0 : combo.add(countIn(title)); hud.punch.show(featCard(family, title, body, n, praised++));
    if (family === 'camera') { cue('snap'); board.about('camera'); return; } const long = secondsIn(body); if (family === 'jump' && long >= 1.2) board.about('jump', { n: long }); else if (family === 'drift' && long >= 2) board.about('drift', { n: long }); else if (family === 'combo') board.about('smash'); cue(family === 'miss' ? 'miss' : 'punch', n - 1); if (n >= 3) board.about('combo', { n });
  };
  /** Presses that deserve an answer of their own. Runs before gameplay reads the same keys, so the prompt is the one on screen. */
  const presses = (tick: number): void => {
    const p = me(); if (shown !== 'playing' || !p || p.downedS > 0) return; const q = s.hud.prompt;
    if (s.input.pressed('interact')) { if (q?.key === 'E') { const no = refuses(q.text, s.hud.money); hud.answer(q.text, !no); cue(no ? 'error' : 'press'); } else if (p.vehicle !== null) cue('press'); }
    const list = choices(q), picked = list?.find((c) => s.input.pressed(PICKS[c.cap] ?? 'aim')); if (picked) chosen = { text: picked.text, ask: q!.text, tick };
    if (s.input.pressed('megaphone') || s.input.pressed('roar')) askedShout = tick;
  };
  /** Small encounters that people write about. */
  const gossip = (title: string, body: string): void => { if (title.startsWith('다람쥐')) board.about('squirrel'); else if (/^호감도/.test(body)) { cue('cat'); board.about('cat', { title }); } else if (/^칭호 "/.test(body)) board.about('gacha', { title: /"(.+?)"/.exec(body)?.[1] }); };
  const watch = (tick: number, dt: number): void => {
    now += dt; board.tick(dt, shown === 'playing'); const p = me(); if (!p || shown !== 'playing') return; combo.tick(dt);
    // A question may ignore the first moments, so the answer counts when the question has gone.
    if (chosen) { if (s.hud.prompt?.text !== chosen.ask) { hud.answer(chosen.text, true); cue('press'); chosen = null; } else if (tick - chosen.tick > 3) chosen = null; }
    if (askedShout >= 0 && tick - askedShout >= 3) { if (shoutAt < askedShout && tick - shoutAt < 480) { hud.answer('목을 쉬는 중입니다. 잠시 뒤에 다시', false); cue('error'); } askedShout = -1; }
    for (const t of s.hud.toasts) { if (t.id <= seenToast) continue; seenToast = t.id; const f = familyOf(t); if (f === 'warning') warnLine = t.body; else if (f) praise(f, t.title, t.body); else gossip(t.title, t.body); }
    const ride = rideOf(s, p);     fast = ride.engine && ride.speed > 14 && street ? fast + dt : 0; if (fast > 1.5) { fast = 0; board.about('speeding', { n: Math.round(ride.speed * 3.6) }); }
  };
  const mission = (id: string, ok: boolean): void => {
    if (id === 'opening') return; if (/deliver/.test(id)) { board.about(ok ? 'delivery' : 'deliveryFail'); return; } if (/^race|attend/.test(id)) { board.about(ok ? 'attend' : 'attendFail'); return; }
    const title = s.hud.result?.title; if (title) board.about(ok ? 'done' : 'failed', { title });
  };
  /** What happens in the game, as far as the cards and the board care. */
  const listen = (): void => {
    const mine = (id: unknown): boolean => id === s.entities.playerId;
    off.push(
      s.events.on('warning.changed', ({ from, to }) => {
        if (to > from) { const l = LEVELS[Math.min(5, to) - 1]; hud.punch.show({ family: 'warning', title: `학사경고 ${to}단계`, note: '', body: warnLine ?? l.line, seal: l.seal, combo: 0, tone: 'warn' }); warnedAt = now; cue('alarm', to - 1); board.about(`warn${Math.min(5, to) as 1 | 2 | 3 | 4 | 5}`, { n: to + 1 }); }
        else { hud.punch.show({ family: 'clear', title: to === 0 ? '경고 해제' : `학사경고 ${to}단계로 내려감`, note: '', body: to === 0 ? '오늘은 그냥 재학생입니다' : '조금만 더 버티면 됩니다', seal: '해제', combo: 0, tone: 'good' }); cue('relief'); if (to === 0 && now - letOff > 3) board.about('escaped'); } warnLine = null;
      }),
      s.events.on('player.caught', () => { letOff = now; board.about('caught'); }), s.events.on('player.respawned', () => { letOff = now; board.about('hospital'); }),
      s.events.on('vehicle.entered', ({ vehicle, actor }) => { if (!mine(actor)) return; const a = s.entities.get(vehicle)?.archetype; if (a === 'tiger') board.about('tigerRide'); else if (a === 'officeChair') board.about('chair'); }),
      s.events.on('crowd.startled', ({ at }) => { const p = me(); if (!p || askedShout < 0 || Math.hypot(at.x - p.position.x, at.z - p.position.z) > 3) return; shoutAt = askedShout; board.about(rideOf(s, p).kind === 'tiger' ? 'roar' : 'megaphone'); }),
      s.events.on('vehicle.collided', ({ vehicle, other, impulse }) => { const seat = me()?.vehicle ?? null, a = s.entities.get(vehicle); if (seat === null || (vehicle !== seat && other !== seat) || !a || impulse < 250) return; if (impulse / ARCHETYPES[a.archetype as ArchetypeKey].massKg > 4) { combo.drop(); board.about('crash'); } }),
      s.events.on('entity.damaged', ({ source, target, cause }) => { if (cause === 'melee' && source !== null && mine(source) && !mine(target)) board.about('shove'); }),
      s.events.on('mission.changed', ({ id, state }) => { if (state === 'completed' || state === 'failed') mission(id, state === 'completed'); }),
      s.events.on('credits.changed', ({ delta }) => { if (delta > 0) board.about('credit', { n: delta }, 5); }), s.events.on('money.changed', ({ reason }) => { if (reason === 'tree-squirrel') board.about('thief'); else if (reason === 'eat') board.about('eat'); }),
    );
    board.onPost = (p) => { if (shown === 'phone') cue('post'); else if (shown === 'playing' && now - notedAt > 18 && now - warnedAt > 3) { notedAt = now; hud.note('안암 게시판', p.title); } };
  };
  const titleView = (t: number): void => {
    // Slow crane over the main gate towards the main hall.
    const a = 0.83 + Math.sin(t * 0.045) * 0.16, r = 46, c = s.camera, g = s.world.terrainHeight(-8, 8), x = Math.sin(a) * r - 6, z = Math.cos(a) * r - 4; c.position.set(x, g + 11 + Math.sin(t * 0.06) * 2, z); c.lookAt(-120, g + 16, -104); if (Math.abs(c.fov - 46) > 0.01) { c.fov = 46; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  };

  return {
    name: 'ui',
    async init() {
      await Promise.all(FONTS.map(async ([id, family, weight]) => { const f = new FontFace(family, await s.assets.load<ArrayBuffer>(id), { weight }); document.fonts.add(await f.load()); }));
      const carto = new Carto(s.world), halls = hallMarks(s.places.all()); guide = new Guide(s); portals = new Portals(s, guide); inbox = new Inbox(s); board = new Board(s, area); hud = new Hud(); radar = new Radar(s.world, carto, halls); photo = new Photo(s, view, place, (on) => { root.classList.toggle('shooting', on); if (on) { view.focus({ preventScroll: true }); lock(); } else { if (document.pointerLockElement) document.exitPointerLock(); phone.open('photos'); } });
      title = new Title(s, nav); pause = new Pause(s, nav); credits = new Credits(s, nav); result = new Result(); map = new MapScreen(s, carto, guide, halls, () => { nav.go(back); }); phone = new Phone(s, nav, guide, inbox, photo, board);
      hud.dial.append(radar.canvas); root.append(portals.sign.root, hud.root, result.root, relock, photo.root, title.root, pause.root, credits.root, map.root, phone.root); document.head.append(style); host.append(root);
      inbox.start(); listen(); inbox.onNew = () => { if (shown === 'phone') cue('buzz'); }; const large = (): void => { root.classList.toggle('large', settings.now.largeText); radar.resize(); }; large(); off.push(settings.on(large));
      if (settings.now.quality && !new URLSearchParams(location.search).has('quality')) s.quality.set(settings.now.quality);
      off.push(s.events.on('money.changed', ({ delta }) => { if (delta > 0) cue('money', delta >= 10000 ? 2 : delta >= 3000 ? 1 : 0); else cue('pay'); }), s.events.on('credits.changed', ({ delta }) => { if (delta > 0) cue('credit'); }), s.events.on('mission.changed', ({ state }) => { if (state === 'offered') cue('offer'); }));
      const resize = (): void => { radar.resize(); }; addEventListener('keydown', key, true); document.addEventListener('pointerlockchange', lockChange); addEventListener('resize', resize); resize();
      off.push(() => { removeEventListener('keydown', key, true); document.removeEventListener('pointerlockchange', lockChange); removeEventListener('resize', resize); }); s.scene.userData.uiStats = stats; if (new URLSearchParams(location.search).get('test') === '1') window.__ui = { hud: s.hud, stats, hold: {}, board, card: (title, body) => { const f = familyOf({ title }); if (f) praise(f, title, body); } };
    },
    tick: {
      input({ tick }) {
        presses(tick);
        // The keyboard reaches this only while playing; a gamepad also closes menus with the button that opened them.
        const want = s.input.pressed('pause') ? 'paused' : s.input.pressed('map') ? 'map' : s.input.pressed('phone') ? 'phone' : null;
        if (want && shown !== 'title' && shown !== null) nav.go(shown === 'playing' ? want : 'playing');
      },
      resolve({ tick, dt }) { const t = performance.now(); inbox.follow(); watch(tick, dt); tickMs += performance.now() - t; },
    },
    frame: {
      stream() { if (shown === 'title') titleView(time); photo.lens(); },
      ui({ frameDt, alpha }) {
        if (window.__ui) Object.assign(s.hud, window.__ui.hold); const t = performance.now(); if (shown === null) document.getElementById('start')?.remove();
        sync(); if (shown === 'playing') result.update(s.hud.result); if (shown !== 'playing') gamepad(); if (shown === 'map') map.frame(); else if (shown === 'phone') phone.frame();
        draw(frameDt, alpha); portals.update(frameDt, shown !== 'title' && shown !== null && !photo.active, me()?.position); photo.frame(); stats.ms.push(performance.now() - t + tickMs); tickMs = 0; if (stats.ms.length > 1200) stats.ms.splice(0, 600);
      },
    },
    reset() { board.clear(); combo.drop(); hud.punch.clear(); now = 0; seenToast = 0; chosen = null; warnLine = null; warnedAt = notedAt = letOff = shoutAt = -99; askedShout = -1; fast = 0; inbox.clear(); guide.set(null); portals.clear(); here = null; street = null; },
    dispose() { for (const f of off) f(); inbox.dispose(); photo.dispose(); portals.dispose(); root.remove(); style.remove(); },
  };
};
