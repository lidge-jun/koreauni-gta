import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import type { Weather } from '../../contracts/environment.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { InputContext } from '../../contracts/input.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { cue } from '../../audio/cues.ts';
import { clock } from '../format.ts';
import { resolvePlaceName } from './everytime.ts';

export type TimePresetId = 'current' | 'day' | 'sunset' | 'night';
export type FilterPresetId = 'none' | 'film' | 'cinema' | 'mono' | 'crimson';

export interface TimePreset {
  id: TimePresetId;
  label: string;
  clockMinutes: number | null;
  weather: Weather | null;
}

export interface FilterPreset {
  id: FilterPresetId;
  label: string;
  cssFilter: string;
  /** Opacity of the darkened corners. */
  vignette: number;
  /** Corner colour as "r,g,b". Defaults to a neutral near-black. */
  vignetteRgb?: string;
  /** Faint colour laid over the middle of the picture. */
  wash?: string;
}

export interface CapturedPhoto {
  id: number;
  url: string;
  filename: string;
  place: string;
  at: string;
  timePreset: TimePresetId;
  filterPreset: FilterPresetId;
  postcard: boolean;
}

export interface PostcardCaption {
  place: string;
  at: string;
}

export const TIME_PRESETS: readonly TimePreset[] = [
  { id: 'current', label: '현재', clockMinutes: null, weather: null },
  { id: 'day', label: '주간', clockMinutes: 13 * 60 + 30, weather: 'clear' },
  { id: 'sunset', label: '노을', clockMinutes: 17 * 60 + 55, weather: 'clear' },
  { id: 'night', label: '야경', clockMinutes: 21 * 60 + 30, weather: 'clear' },
];

export const FILTER_PRESETS: readonly FilterPreset[] = [
  { id: 'none', label: '원본', cssFilter: 'none', vignette: 0 },
  { id: 'film', label: '필름', cssFilter: 'contrast(1.08) saturate(0.86) sepia(0.18) brightness(0.98)', vignette: 0.28 },
  { id: 'cinema', label: '시네마', cssFilter: 'contrast(1.14) saturate(1.12) brightness(0.95)', vignette: 0.18 },
  { id: 'mono', label: '흑백', cssFilter: 'grayscale(1) contrast(1.22) brightness(1.02)', vignette: 0.22 },
  {
    id: 'crimson',
    label: '크림슨 엽서',
    cssFilter: 'contrast(1.06) saturate(0.92) sepia(0.24) hue-rotate(-10deg) brightness(1.03)',
    vignette: 0.26,
    vignetteRgb: '88,0,26',
    wash: 'rgba(139,0,41,0.04)',
  },
];

/** Postcard look, shared by the live preview (styles.ts) and the saved picture. Sizes are percent of the shorter side. */
export const POSTCARD = {
  ivory: '#f6f1e7',
  crimson: '#8b0029',
  ink: '#1a1715',
  credit: 'KOREA UNIV. · ANAM',
  mat: 4,
  band: 10,
  /** Distance of the hairline outside the picture window. */
  keyline: 0.8,
  caption: 2.1,
  minCaptionPx: 11,
  font: '"Plex KR", "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
} as const;

/** Below 1 browsers store colour at half resolution, which turns the 1px crimson hairline into a dull brown. */
export const POSTCARD_JPEG_QUALITY = 1;

/** Colours in the middle and in the corners of a preset, or null when it has no vignette. */
export function vignetteStops(preset: FilterPreset): { inner: string; outer: string } | null {
  if (preset.vignette <= 0) return null;
  return {
    inner: preset.wash ?? 'rgba(0,0,0,0)',
    outer: `rgba(${preset.vignetteRgb ?? '10,12,15'},${preset.vignette})`,
  };
}

/** Lays the ivory mat, the crimson hairline and the caption over a picture that already fills the canvas. */
export function drawPostcardFrame(ctx: CanvasRenderingContext2D, width: number, height: number, caption: PostcardCaption): void {
  const unit = Math.min(width, height) / 100;
  const mat = Math.round(POSTCARD.mat * unit);
  const band = Math.round(POSTCARD.band * unit);
  ctx.fillStyle = POSTCARD.ivory;
  ctx.fillRect(0, 0, width, mat);
  ctx.fillRect(0, height - band, width, band);
  ctx.fillRect(0, mat, mat, height - mat - band);
  ctx.fillRect(width - mat, mat, mat, height - mat - band);

  const gap = Math.max(2, Math.round(POSTCARD.keyline * unit));
  ctx.strokeStyle = POSTCARD.crimson;
  ctx.lineWidth = 1;
  ctx.strokeRect(mat - gap + 0.5, mat - gap + 0.5, width - 2 * (mat - gap) - 1, height - mat - band + 2 * gap - 1);

  const size = Math.max(POSTCARD.minCaptionPx, Math.round(POSTCARD.caption * unit));
  const y = height - (band - gap) / 2;
  const half = Math.max(1, width / 2 - mat - size);
  ctx.font = `600 ${size}px ${POSTCARD.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = POSTCARD.crimson;
  ctx.fillText(POSTCARD.credit, mat, y, half);
  ctx.textAlign = 'right';
  ctx.fillStyle = POSTCARD.ink;
  ctx.fillText(`${caption.place} · ${caption.at}`, width - mat, y, half);
}

const MIN_RADIUS = 1.4;
const MAX_RADIUS = 38;
const MIN_PITCH = -1.25;
const MAX_PITCH = 1.35;
const MIN_FOV = 28;
const MAX_FOV = 85;
const MAX_PAN_DIST = 45;
const PAN_SPEED = 11;
const MAX_GALLERY = 8;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Snapshot {
  screen: HudState['screen'];
  inputContext: InputContext;
  clockMinutes: number;
  timeScale: number;
  weather: Weather;
  fov: number;
  position: Vec3;
  rotation: { x: number; y: number; z: number };
  canvasFilter: string;
}

export class PhotoModeController {
  active = false;
  uiHidden = false;
  /** Rule-of-thirds guide. Drawn by the view only, so it never reaches a saved picture. */
  gridEnabled = false;
  /** Postcard mat in the preview and in the saved picture. */
  postcardEnabled = false;
  timePreset: TimePresetId = 'current';
  filterPreset: FilterPresetId = 'none';
  readonly target: Vec3 = { x: 0, y: 1.5, z: 0 };
  readonly anchor: Vec3 = { x: 0, y: 1.5, z: 0 };
  yaw = 0;
  pitch = 0.22;
  radius = 5.5;
  fov = 54;
  readonly photos: CapturedPhoto[] = [];

  onStateChange: (active: boolean) => void = () => {};
  onCapture: (photo: CapturedPhoto) => void = () => {};
  onChange: () => void = () => {};

  readonly #s: Services;
  readonly #canvas: HTMLCanvasElement | null;
  #snapshot: Snapshot | null = null;
  #captureQueued = false;
  #nextPhotoId = 1;
  /** Goes up on dispose, so a picture that is still being encoded is dropped. */
  #generation = 0;
  readonly #held = new Set<string>();

  constructor(s: Services, canvas: HTMLCanvasElement | null = null) {
    this.#s = s;
    this.#canvas = canvas;
  }

  get canEnter(): boolean {
    if (this.active) return false;
    const sc = this.#s.hud.screen;
    return sc === 'playing' || sc === 'phone' || sc === 'result';
  }

  enter(): boolean {
    if (!this.canEnter) return false;
    const { environment, hud, input, camera, entities } = this.#s;
    const me = entities.get(entities.playerId);
    const vehicle = me && me.vehicle !== null ? entities.get(me.vehicle) : null;
    const focus = vehicle ?? me;

    this.#snapshot = {
      screen: hud.screen === 'phone' ? 'playing' : hud.screen,
      inputContext: input.context === 'menu' ? (vehicle ? 'vehicle' : 'foot') : input.context,
      clockMinutes: environment.clockMinutes,
      timeScale: environment.timeScale,
      weather: environment.weather,
      fov: camera.fov,
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      rotation: { x: camera.rotation.x, y: camera.rotation.y, z: camera.rotation.z },
      canvasFilter: this.#canvas?.style.filter ?? '',
    };

    const fx = focus ? focus.position.x : camera.position.x;
    const fy = focus ? focus.position.y + (vehicle ? 1.3 : 1.45) : camera.position.y;
    const fz = focus ? focus.position.z : camera.position.z;
    this.anchor.x = this.target.x = fx;
    this.anchor.y = this.target.y = fy;
    this.anchor.z = this.target.z = fz;

    const dx = camera.position.x - fx;
    const dy = camera.position.y - fy;
    const dz = camera.position.z - fz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.5 && dist < MAX_RADIUS) {
      this.radius = clamp(dist, MIN_RADIUS, MAX_RADIUS);
      this.yaw = Math.atan2(dx, dz);
      this.pitch = clamp(Math.asin(clamp(dy / dist, -0.98, 0.98)), MIN_PITCH, MAX_PITCH);
    } else {
      this.radius = vehicle ? 7.2 : 5.2;
      this.yaw = (focus?.yaw ?? 0) + 0.45;
      this.pitch = 0.22;
    }

    this.fov = 54;
    this.timePreset = 'current';
    this.filterPreset = 'none';
    this.uiHidden = false;
    this.gridEnabled = false;
    this.postcardEnabled = false;
    this.active = true;
    interactionsOf(this.#s)?.camera(true);
    this.#held.clear();

    // Pause gameplay & freeze world clock cleanly.
    environment.timeScale = 0;
    hud.screen = 'paused';
    input.setContext('menu');
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch { /* ignore */ }
    }

    this.applyFilter();
    this.applyCamera();
    cue('open');
    this.onStateChange(true);
    this.onChange();
    return true;
  }

  exit(): boolean {
    if (!this.active) return false;
    this.active = false;
    interactionsOf(this.#s)?.camera(false);
    this.uiHidden = false;
    this.gridEnabled = false;
    this.postcardEnabled = false;
    this.#captureQueued = false;
    this.#held.clear();

    const snap = this.#snapshot;
    this.#snapshot = null;
    if (snap) {
      const { environment, hud, input, camera } = this.#s;
      environment.setClock(snap.clockMinutes);
      environment.setWeather(snap.weather, 0);
      environment.timeScale = snap.timeScale;
      camera.fov = snap.fov;
      camera.position.set(snap.position.x, snap.position.y, snap.position.z);
      camera.rotation.set(snap.rotation.x, snap.rotation.y, snap.rotation.z);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (this.#canvas) this.#canvas.style.filter = snap.canvasFilter;
      input.setContext(snap.inputContext);
      hud.screen = snap.screen;
    } else if (this.#canvas) {
      this.#canvas.style.filter = '';
    }

    cue('back');
    this.onStateChange(false);
    this.onChange();
    return true;
  }

  toggle(): boolean {
    return this.active ? this.exit() : this.enter();
  }

  setTimePreset(id: TimePresetId): void {
    if (!this.active) return;
    const preset = TIME_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    this.timePreset = id;
    if (preset.clockMinutes === null) {
      if (this.#snapshot) {
        this.#s.environment.setClock(this.#snapshot.clockMinutes);
        this.#s.environment.setWeather(this.#snapshot.weather, 0);
      }
    } else {
      this.#s.environment.setClock(preset.clockMinutes);
      if (preset.weather) this.#s.environment.setWeather(preset.weather, 0);
    }
    cue('toggle');
    this.onChange();
  }

  setFilterPreset(id: FilterPresetId): void {
    if (!this.active) return;
    if (!FILTER_PRESETS.some((p) => p.id === id)) return;
    this.filterPreset = id;
    this.applyFilter();
    cue('toggle');
    this.onChange();
  }

  setFov(fov: number): void {
    if (!this.active) return;
    this.fov = clamp(Math.round(fov), MIN_FOV, MAX_FOV);
    this.applyCamera();
    this.onChange();
  }

  toggleUiHidden(): void {
    if (!this.active) return;
    this.uiHidden = !this.uiHidden;
    this.onChange();
  }

  toggleGrid(): void {
    if (!this.active) return;
    this.gridEnabled = !this.gridEnabled;
    cue('toggle');
    this.onChange();
  }

  togglePostcard(): void {
    if (!this.active) return;
    this.postcardEnabled = !this.postcardEnabled;
    cue('toggle');
    this.onChange();
  }

  /** Place and in-game time as printed on the picture. */
  caption(): PostcardCaption {
    return { place: resolvePlaceName(this.#s, this.target), at: clock(this.#s.environment.clockMinutes) };
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    if (!this.active) return;
    this.yaw = Math.atan2(Math.sin(this.yaw + deltaYaw), Math.cos(this.yaw + deltaYaw));
    this.pitch = clamp(this.pitch + deltaPitch, MIN_PITCH, MAX_PITCH);
  }

  zoom(factor: number): void {
    if (!this.active) return;
    this.radius = clamp(this.radius * factor, MIN_RADIUS, MAX_RADIUS);
  }

  pan(forward: number, right: number, up: number, dt: number): void {
    if (!this.active || (forward === 0 && right === 0 && up === 0)) return;
    const speed = PAN_SPEED * (0.45 + this.radius * 0.08) * Math.min(0.1, Math.max(0, dt));
    // Camera sits at (+sin(yaw), +cos(yaw)) from target, so forward direction into scene is (-sin(yaw), -cos(yaw)).
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);

    let nx = this.target.x + (fx * forward + rx * right) * speed;
    let nz = this.target.z + (fz * forward + rz * right) * speed;
    let ny = this.target.y + up * speed * 0.85;

    const offX = nx - this.anchor.x;
    const offZ = nz - this.anchor.z;
    const dist = Math.hypot(offX, offZ);
    if (dist > MAX_PAN_DIST) {
      const k = MAX_PAN_DIST / dist;
      nx = this.anchor.x + offX * k;
      nz = this.anchor.z + offZ * k;
    }

    const groundY = this.#s.world?.ground?.(nx, nz, ny + 4)?.y ?? this.anchor.y - 1.5;
    ny = clamp(ny, groundY + 0.3, this.anchor.y + 28);

    this.target.x = nx;
    this.target.y = ny;
    this.target.z = nz;
  }

  setKeyHeld(code: string, down: boolean): void {
    if (down) this.#held.add(code);
    else this.#held.delete(code);
  }

  clearKeys(): void {
    this.#held.clear();
  }

  /** Called in frame.stream (after camera.module, before actors & renderer). */
  stepStream(dt: number): void {
    if (!this.active) return;
    const forward = (this.#held.has('KeyW') || this.#held.has('ArrowUp') ? 1 : 0) - (this.#held.has('KeyS') || this.#held.has('ArrowDown') ? 1 : 0);
    const right = (this.#held.has('KeyD') || this.#held.has('ArrowRight') ? 1 : 0) - (this.#held.has('KeyA') || this.#held.has('ArrowLeft') ? 1 : 0);
    const up = (this.#held.has('KeyE') ? 1 : 0) - (this.#held.has('KeyQ') ? 1 : 0);
    if (forward !== 0 || right !== 0 || up !== 0) {
      this.pan(forward, right, up, dt);
    }
    this.applyCamera();
  }

  applyCamera(): void {
    const cam = this.#s.camera;
    const cp = Math.cos(this.pitch);
    const px = this.target.x + Math.sin(this.yaw) * cp * this.radius;
    const py = this.target.y + Math.sin(this.pitch) * this.radius;
    const pz = this.target.z + Math.cos(this.yaw) * cp * this.radius;

    cam.position.set(px, py, pz);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    cam.lookAt(this.target.x, this.target.y, this.target.z);
    cam.updateMatrixWorld();
  }

  applyFilter(): void {
    if (!this.#canvas) return;
    const preset = FILTER_PRESETS.find((p) => p.id === this.filterPreset);
    this.#canvas.style.filter = !preset || preset.cssFilter === 'none' ? '' : preset.cssFilter;
  }

  /**
   * Queues one picture for the end of this frame. Returns false while an earlier request is still waiting.
   *
   * photo_challenge wraps this method, records the stamp when it returns true and then ignores the next
   * 'shutter' cue, but only until its next tick. The cue therefore has to follow in the same task. If it
   * waited for flushCapture(), a tick would come first and the same picture would be recorded twice.
   */
  requestCapture(): boolean {
    if (!this.active || this.#captureQueued) return false;
    this.#captureQueued = true;
    if (this.#canvas && typeof document !== 'undefined') queueMicrotask(() => { cue('shutter'); });
    return true;
  }

  /**
   * Called in frame.ui. Uses queueMicrotask so the copy executes right after frame.render
   * finishes drawing the WebGPU swapchain buffer for this frame.
   */
  flushCapture(): void {
    if (!this.#captureQueued) return;
    this.#captureQueued = false;
    const src = this.#canvas;
    if (!src || typeof document === 'undefined') return;
    queueMicrotask(() => {
      this.#captureCanvas(src);
    });
  }

  #captureCanvas(src: HTMLCanvasElement): void {
    const width = Math.max(1, src.width || src.clientWidth || 1280);
    const height = Math.max(1, src.height || src.clientHeight || 720);
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    const preset = FILTER_PRESETS.find((p) => p.id === this.filterPreset);
    if (preset && preset.cssFilter !== 'none') ctx.filter = preset.cssFilter;
    ctx.drawImage(src, 0, 0, width, height);
    ctx.filter = 'none';

    const stops = preset ? vignetteStops(preset) : null;
    if (stops) {
      const grad = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.34, width / 2, height / 2, Math.hypot(width, height) * 0.56);
      grad.addColorStop(0, stops.inner);
      grad.addColorStop(1, stops.outer);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    const { place, at } = this.caption();
    const { timePreset, filterPreset, postcardEnabled: postcard } = this;
    if (postcard) {
      drawPostcardFrame(ctx, width, height, { place, at });
    } else {
      const stamp = `안암 · ${place} ${at}`;
      const fontSize = Math.max(16, Math.round(height * 0.024));
      ctx.font = `600 ${fontSize}px "Nanum Coding", monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.16));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(12,14,17,0.75)';
      ctx.strokeText(stamp, width - 24, height - 20);
      ctx.fillStyle = '#f4f5f3';
      ctx.fillText(stamp, width - 24, height - 20);
    }

    const id = this.#nextPhotoId++;
    const number = `${at.replace(':', '')}-${String(id).padStart(2, '0')}`;
    // Postcards are finished prints and go out as JPEG. Plain pictures stay lossless PNG.
    const mime = postcard ? 'image/jpeg' : 'image/png';
    const quality = postcard ? POSTCARD_JPEG_QUALITY : undefined;
    const filename = postcard ? `anam-postcard-${number}.jpg` : `anam-photo-${number}.png`;
    const record = (url: string): void => {
      const photo: CapturedPhoto = {
        id,
        url,
        filename,
        place,
        at,
        timePreset,
        filterPreset,
        postcard,
      };
      this.photos.unshift(photo);
      while (this.photos.length > MAX_GALLERY) {
        const old = this.photos.pop()!;
        if (old.url.startsWith('blob:')) URL.revokeObjectURL(old.url);
      }
      // Trigger the download right away.
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      this.onCapture(photo);
      this.onChange();
    };

    const generation = this.#generation;
    if (typeof out.toBlob === 'function') {
      out.toBlob((blob) => {
        if (!blob || generation !== this.#generation) return;
        record(URL.createObjectURL(blob));
      }, mime, quality);
    } else if (typeof out.toDataURL === 'function') {
      record(out.toDataURL(mime, quality));
    }
  }

  dispose(): void {
    this.#generation++;
    if (this.active) this.exit();
    for (const p of this.photos.splice(0)) {
      if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
    }
    this.#held.clear();
  }
}
