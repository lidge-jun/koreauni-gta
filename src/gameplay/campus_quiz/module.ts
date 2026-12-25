import { BufferGeometry, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, RingGeometry, Vector3 } from 'three/webgpu';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { QuizCard } from './card.ts';
import { CULL_DISTANCE_M, MARKER_RADIUS_M, MODULE_NAME, QUESTION_COUNT, QUIZ_SPOTS } from './catalog.ts';
import { QuizController } from './controller.ts';
import type { RoundSnapshot } from './controller.ts';

/** Notes the running Game of each Services on its first tick, as campus_jobs and the other gameplay modules do. */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

// ---- markers on the ground

const CRIMSON = new Color(0x8b0029), IVORY = new Color(0xf6f1e7), UP = new Vector3(0, 1, 0);
/** Top of the disc above the ground, metres. Its side reaches below the ground, so a slight slope shows no gap. */
const TOP_M = 0.07, FOOT_M = 0.12, NIGHT_GLOW = 0.4;

/** A crimson disc with an ivory ring and question mark, in one geometry with colours at its corners. */
function buildMarker(): BufferGeometry {
  const position: number[] = [], normal: number[] = [], colour: number[] = [];
  const add = (part: BufferGeometry, c: Color): void => {
    const flat = part.index ? part.toNonIndexed() : part;
    position.push(...flat.getAttribute('position').array);
    normal.push(...flat.getAttribute('normal').array);
    for (let i = 0; i < flat.getAttribute('position').count; i++) colour.push(c.r, c.g, c.b);
    if (flat !== part) flat.dispose();
    part.dispose();
  };
  /** x to the right and y away from the reader, as on paper. */
  const lay = (part: BufferGeometry, x: number, y: number): BufferGeometry => part.translate(x, y, 0).rotateX(-Math.PI / 2).translate(0, TOP_M + 0.006, 0);
  add(new CylinderGeometry(MARKER_RADIUS_M, MARKER_RADIUS_M, TOP_M + FOOT_M, 40).translate(0, (TOP_M - FOOT_M) / 2, 0), CRIMSON);
  add(lay(new RingGeometry(0.62, 0.68, 40), 0, 0), IVORY);
  add(lay(new RingGeometry(0.12, 0.23, 24, 1, -Math.PI / 2, Math.PI * 1.5), 0, 0.17), IVORY);
  add(lay(new PlaneGeometry(0.11, 0.17), 0, -0.135), IVORY);
  add(lay(new CircleGeometry(0.075, 16), 0, -0.33), IVORY);
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  out.setAttribute('color', new Float32BufferAttribute(colour, 3));
  return out;
}

/** The four markers in one draw call. No lights, no shadows, no colliders. */
export class QuizMarkers {
  readonly root = new Group();
  readonly mesh: InstancedMesh;
  readonly #s: Services;
  readonly #material: MeshStandardMaterial;
  readonly #places: readonly Matrix4[];
  /** Bit n is set while marker n is drawn. */
  #shown = -1;
  #gone = false;

  constructor(s: Services) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.#material = new MeshStandardMaterial({ name: MODULE_NAME + '.marker', vertexColors: true, roughness: 0.7, metalness: 0, emissive: CRIMSON, emissiveIntensity: 0 });
    this.mesh = new InstancedMesh(buildMarker(), this.#material, QUIZ_SPOTS.length);
    this.mesh.name = MODULE_NAME + '.markers';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.#places = QUIZ_SPOTS.map(({ at: [x, z], yaw }) => {
      const g = s.world.ground(x, z), turn = new Quaternion().setFromAxisAngle(UP, yaw);
      if (g) turn.premultiply(new Quaternion().setFromUnitVectors(UP, new Vector3(g.normal.x, g.normal.y, g.normal.z).normalize()));
      return new Matrix4().compose(new Vector3(x, g?.y ?? s.world.terrainHeight(x, z), z), turn, new Vector3(1, 1, 1));
    });
    this.root.add(this.mesh);
    s.scene.add(this.root);
    this.cull();
  }

  get drawCalls(): number { return !this.#gone && this.mesh.visible ? 1 : 0; }

  /** Draws only what lies within CULL_DISTANCE_M of the camera on the ground plane. */
  cull({ x, z } = this.#s.camera.position): void {
    if (this.#gone) return;
    let mask = 0;
    QUIZ_SPOTS.forEach(({ at }, i) => { if (Math.hypot(at[0] - x, at[1] - z) <= CULL_DISTANCE_M) mask |= 1 << i; });
    if (mask === this.#shown) return;
    this.#shown = mask;
    let n = 0;
    this.#places.forEach((m, i) => { if (mask & (1 << i)) this.mesh.setMatrixAt(n++, m); });
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (n > 0) this.mesh.computeBoundingSphere();
  }

  light(night: number): void {
    if (!this.#gone) this.#material.emissiveIntensity = NIGHT_GLOW * Math.min(1, Math.max(0, Number.isFinite(night) ? night : 0));
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.root.removeFromParent();
    this.root.clear();
    this.mesh.geometry.dispose();
    this.#material.dispose();
    this.mesh.dispose();
  }
}

// ---- module

/** For looking only: every value is read from the running game, and nothing can be set. */
export interface CampusQuizAPI {
  readonly solvedCount: number;
  readonly totalCount: number;
  readonly open: boolean;
  readonly round: RoundSnapshot | null;
}
declare global {
  interface Window {
    __campusQuiz?: CampusQuizAPI;
  }
}

export interface CampusQuizOptions {
  /** Keeps the card off the page. */
  readonly headless?: boolean;
}

interface Live { readonly quiz: QuizController; readonly card: QuizCard; readonly markers: QuizMarkers; readonly api: CampusQuizAPI }
const running = new WeakMap<Services, Live>();
/** For tests and tools. */
export const campusQuizOf = (s: Services): Live | null => running.get(s) ?? null;

const PICK_KEYS: Readonly<Record<string, number>> = { Digit1: 1, Numpad1: 1, Digit2: 2, Numpad2: 2, Digit3: 3, Numpad3: 3, Digit4: 4, Numpad4: 4 };
const isTyping = (target: EventTarget | null): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/** GameModule 'campus_quiz': four places on the campus where E opens a round of three questions. Register it after campusJobs and before city. */
export function createCampusQuiz(s: Services, options: CampusQuizOptions = {}): GameModule {
  noteGames();
  let live: Live | null = null;
  let off: (() => void)[] = [];
  /** The mouse was steering the view when the card opened. */
  let hadPointer = false;
  let releasing = false;
  let wasOpen = false;
  const hasPage = (): boolean => !(options.headless ?? false) && typeof document !== 'undefined';

  /** The card needs the mouse. It goes back to the view when the player closes the card. */
  const follow = (): void => {
    const quiz = live?.quiz, isOpen = (quiz?.round ?? null) !== null;
    if (!hasPage() || isOpen === wasOpen) return;
    wasOpen = isOpen;
    if (isOpen) {
      hadPointer = document.pointerLockElement !== null;
      if (!hadPointer) return;
      releasing = true;
      document.exitPointerLock();
      return;
    }
    const back = quiz?.lastClose === 'closed' || quiz?.lastClose === 'done' || quiz?.lastClose === 'left';
    if (!back || !hadPointer || document.pointerLockElement !== null) return;
    const view = document.getElementById('view');
    view?.focus({ preventScroll: true });
    void Promise.resolve(view?.requestPointerLock()).catch(() => { /* the browser may refuse; a click on the view asks again */ });
  };
  const show = (): void => {
    follow();
    live?.card.draw();
  };
  const close = (): void => { if (live?.quiz.close('closed')) show(); };
  const next = (): void => { if (live?.quiz.next()) show(); };

  const onKey = (e: KeyboardEvent): void => {
    const quiz = live?.quiz;
    if (!quiz?.round || s.hud.screen !== 'playing' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    const n = PICK_KEYS[e.code];
    if (e.code !== 'Escape' && n === undefined) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (n === undefined) close();
    else if (quiz.choose(n)) show();
  };

  /**
   * src/ui answers a released mouse with the pause menu. Letting go for the card is no pause, so that one event ends here. When the player
   * has clicked the view and then presses Escape, the browser only lets go of the mouse. That closes the card.
   */
  const onPointer = (e: Event): void => {
    if (document.pointerLockElement !== null) return;
    if (releasing) {
      releasing = false;
      e.stopImmediatePropagation();
    } else if (live?.quiz.round && s.hud.screen === 'playing' && document.hasFocus()) {
      e.stopImmediatePropagation();
      hadPointer = false;
      close();
    }
  };

  const stop = (): void => {
    for (const f of off) f();
    off = [];
    live?.quiz.detach();
    live?.card.dispose();
    live?.markers.dispose();
    if (typeof window !== 'undefined' && live && window.__campusQuiz === live.api) delete window.__campusQuiz;
    if (live && running.get(s) === live) running.delete(s);
    live = null;
    hadPointer = releasing = wasOpen = false;
  };

  return {
    name: MODULE_NAME,
    async init() {
      stop();
      const quiz = new QuizController(s);
      const api: CampusQuizAPI = Object.freeze({
        get solvedCount() { return quiz.solvedCount; },
        get totalCount() { return QUESTION_COUNT; },
        get open() { return quiz.round !== null; },
        get round() { return quiz.snapshot(); },
      });
      live = { quiz, card: new QuizCard(quiz, { close, next }, options.headless), markers: new QuizMarkers(s), api };
      running.set(s, live);
      if (typeof window !== 'undefined') {
        window.__campusQuiz = api;
        window.addEventListener('keydown', onKey, true);
        off.push(() => { window.removeEventListener('keydown', onKey, true); });
      }
      if (hasPage()) {
        document.addEventListener('pointerlockchange', onPointer, true);
        off.push(() => { document.removeEventListener('pointerlockchange', onPointer, true); });
      }
    },
    tick: {
      script() {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        live.quiz.attach(game);
        live.quiz.tick();
      },
      resolve() {
        // Somebody may have got into a car or into trouble during this very tick.
        live?.quiz.tick();
        live?.quiz.resolve();
      },
    },
    frame: {
      stream() { live?.markers.cull(); },
      animate() { live?.markers.light(s.environment.night); },
      ui() {
        // The rules may stand still behind a menu, so the card has to leave here.
        live?.quiz.tick();
        show();
      },
    },
    reset() {
      live?.quiz.detach();
      games.delete(s);
      show();
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusQuiz(s);
