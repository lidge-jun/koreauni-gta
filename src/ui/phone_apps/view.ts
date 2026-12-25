import type { Services } from '../../contracts/loop.ts';
import { cue } from '../../audio/cues.ts';
import { photoChallengeOf } from '../../gameplay/photo_challenge/module.ts';
import { clock, won } from '../format.ts';
import { ANAMCAR_FLEET, type AnamCarService } from './anamcar.ts';
import { CampusPanel, type CampusHub } from './campus_hub.ts';
import type { BoardCategory, EverytimeFeed, FeedPost } from './everytime.ts';
import { FILTER_PRESETS, POSTCARD, TIME_PRESETS, vignetteStops, type FilterPresetId, type PhotoModeController, type TimePresetId } from './photo_mode.ts';
import type { RadioWidget } from './radio_widget.ts';
import { PHONE_APPS_CSS } from './styles.ts';

export type PhoneTab = 'everytime' | 'anamcar' | 'photo' | 'radio' | 'campus';

const ICON_PATHS = {
  feed: 'M4 5h16v14H4zM8 9h8M8 13h6',
  car: 'M4 13l2-5h12l2 5v5h-2v-1H6v1H4zM7 14h.01M17 14h.01',
  camera: 'M4 8h3.5l1.5-2.5h6L16.5 8H20v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  radio: 'M4 9h16v10H4zM7 9l8-4M8.5 14a2 2 0 1 0 0 .01M14 13h3M14 16h3',
  campus: 'M3 20h18M5 20V10l7-5 7 5v10M10 20v-6h4v6',
  close: 'M6 6l12 12M18 6L6 18',
} as const;

const svgIcon = (path: string): SVGSVGElement => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  s.append(p);
  return s;
};

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') return false;
  const tag = (target as { tagName?: string }).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean((target as { isContentEditable?: boolean }).isContentEditable);
};

/** The zoom slider is an input too, but nobody types into it, so shortcuts keep working after it was used. */
const takesText = (target: EventTarget | null): boolean =>
  isTypingTarget(target) && (target as { type?: string }).type !== 'range';

const FILTER_KEY = /^(?:Digit|Numpad)([1-9])$/;

export interface ViewDeps {
  s: Services;
  host: HTMLElement;
  canvas: HTMLCanvasElement | null;
  feed: EverytimeFeed;
  photo: PhotoModeController;
  anamcar: AnamCarService;
  radio: RadioWidget;
  campus: CampusHub;
}

const ETA_TOAST_DURATION_S = 4.6;
const PHOTO_SAVED_DURATION_S = 2.6;
/** How often the aim badge and the postcard caption follow the camera. */
const PHOTO_LIVE_INTERVAL_S = 0.12;

export class PhoneAppsView {
  readonly root: HTMLElement;
  readonly #style: HTMLStyleElement;
  readonly #deps: ViewDeps;
  readonly #off: (() => void)[] = [];

  #drawerOpen = false;
  #standaloneOpen = false;
  #activeTab: PhoneTab = 'everytime';
  #boardFilter: '전체' | BoardCategory = '전체';
  #selectedPostId: number | null = null;
  #anamcarNotice: { text: string; error: boolean } | null = null;

  #etaToastPost: FeedPost | null = null;
  #etaToastLeftS = 0;
  #photoSavedLeftS = 0;
  #photoLiveLeftS = 0;
  #lastClock = '';
  /** Built when the tab is opened for the first time. */
  #campusPanel: CampusPanel | null = null;
  #dragging = false;
  #lastPointerX = 0;
  #lastPointerY = 0;

  // Core DOM handles
  readonly #dock: HTMLElement;
  readonly #dockBadge: HTMLElement;
  readonly #etaToast: HTMLElement;
  readonly #etaToastTag: HTMLElement;
  readonly #etaToastText: HTMLElement;
  readonly #radioToast: HTMLElement;
  readonly #radioFreq: HTMLElement;
  readonly #radioName: HTMLElement;
  readonly #radioSong: HTMLElement;
  readonly #radioVolFill: HTMLElement;
  readonly #radioVolNum: HTMLElement;
  readonly #drawer: HTMLElement;
  readonly #drawerClock: HTMLElement;
  readonly #tabButtons = new Map<PhoneTab, HTMLButtonElement>();
  readonly #tabFeedBadge: HTMLElement;
  readonly #body: HTMLElement;
  readonly #photoHud: HTMLElement;
  readonly #photoDrag: HTMLElement;
  readonly #photoInfo: HTMLElement;
  readonly #photoBar: HTMLElement;
  readonly #photoFlash: HTMLElement;
  readonly #photoSaved: HTMLElement;
  readonly #photoTone: HTMLElement;
  readonly #photoGrid: HTMLElement;
  readonly #photoPostcard: HTMLElement;
  readonly #photoPlace: HTMLElement;
  readonly #photoAim: HTMLElement;
  readonly #timeButtons = new Map<TimePresetId, HTMLButtonElement>();
  readonly #filterButtons = new Map<FilterPresetId, HTMLButtonElement>();
  readonly #gridButton: HTMLButtonElement;
  readonly #postcardButton: HTMLButtonElement;
  readonly #fovSlider: HTMLInputElement;
  readonly #shutterLabel: HTMLElement;

  constructor(deps: ViewDeps) {
    this.#deps = deps;
    this.#style = document.createElement('style');
    this.#style.textContent = PHONE_APPS_CSS;
    this.root = el('div', 'pa-root');
    this.root.dataset.module = 'phone_apps';

    // 1. Dedicated Quick Dock
    this.#dock = el('div', 'pa-dock');
    this.#dock.addEventListener('mousedown', (e) => { e.stopPropagation(); });
    this.#dockBadge = el('span', 'pa-badge');
    this.#dockBadge.hidden = true;

    const openAppsBtn = el('button', 'pa-dock-btn');
    openAppsBtn.type = 'button';
    openAppsBtn.setAttribute('aria-label', '안암 스마트폰 앱 열기');
    openAppsBtn.append(svgIcon(ICON_PATHS.feed), el('span', undefined, '에타 · 안암카'), this.#dockBadge);
    openAppsBtn.addEventListener('click', () => {
      cue('select');
      this.openStandalone('everytime');
    });

    const openPhotoBtn = el('button', 'pa-dock-btn');
    openPhotoBtn.type = 'button';
    openPhotoBtn.setAttribute('aria-label', '포토 모드 켜기');
    openPhotoBtn.append(svgIcon(ICON_PATHS.camera), el('span', undefined, '포토 모드'), el('kbd', undefined, 'K'));
    openPhotoBtn.addEventListener('click', () => {
      this.#deps.photo.toggle();
    });
    this.#dock.append(openAppsBtn, openPhotoBtn);

    // 2. Everytime 1-line Toast
    this.#etaToast = el('div', 'pa-eta-toast');
    this.#etaToast.setAttribute('role', 'status');
    this.#etaToastTag = el('span', 'pa-eta-tag', '에브리타임');
    this.#etaToastText = el('span', 'pa-eta-toast-text', '');
    const etaToastMain = el('button', 'pa-eta-toast-main');
    etaToastMain.type = 'button';
    etaToastMain.append(this.#etaToastTag, this.#etaToastText, el('span', 'pa-eta-toast-key', 'P 열람'));
    etaToastMain.addEventListener('click', () => {
      const id = this.#etaToastPost?.id ?? null;
      this.#etaToastLeftS = 0;
      this.#renderToasts();
      this.openStandalone('everytime', id);
    });
    const etaClose = el('button', 'pa-icon-close');
    etaClose.type = 'button';
    etaClose.setAttribute('aria-label', '알림 닫기');
    etaClose.append(svgIcon(ICON_PATHS.close));
    etaClose.addEventListener('click', () => {
      this.#etaToastLeftS = 0;
      this.#renderToasts();
    });
    this.#etaToast.append(etaToastMain, etaClose);

    // 3. Anam FM Radio Mini Toast
    this.#radioToast = el('div', 'pa-radio-toast');
    this.#radioToast.setAttribute('role', 'status');
    this.#radioFreq = el('span', 'pa-radio-freq', 'FM 91.9');
    this.#radioName = el('strong', undefined, '참살이 에프엠');
    this.#radioSong = el('span', undefined, '');
    const radioMeta = el('div', 'pa-radio-meta');
    radioMeta.append(this.#radioName, this.#radioSong);
    const radioVol = el('div', 'pa-radio-vol');
    const volTrack = el('div', 'pa-radio-vol-track');
    this.#radioVolFill = el('i', 'pa-radio-vol-fill');
    volTrack.append(this.#radioVolFill);
    this.#radioVolNum = el('span', 'pa-radio-vol-num', '70%');
    radioVol.append(volTrack, this.#radioVolNum);
    this.#radioToast.append(this.#radioFreq, radioMeta, radioVol);

    // 4. Smartphone Apps Drawer
    this.#drawer = el('section', 'pa-drawer');
    this.#drawer.setAttribute('role', 'dialog');
    this.#drawer.setAttribute('aria-label', '안암 스마트폰 앱');
    this.#drawer.dataset.tab = this.#activeTab;
    const head = el('header', 'pa-drawer-head');
    const titleWrap = el('div', 'pa-drawer-title');
    this.#drawerClock = el('span', 'pa-drawer-clock', '17:10');
    titleWrap.append(el('h2', undefined, '안암 앱'), this.#drawerClock);
    const drawerClose = el('button', 'pa-icon-close');
    drawerClose.type = 'button';
    drawerClose.setAttribute('aria-label', '앱 닫기');
    drawerClose.append(svgIcon(ICON_PATHS.close));
    drawerClose.addEventListener('click', () => {
      cue('back');
      this.closeDrawer();
    });
    head.append(titleWrap, drawerClose);

    const tabs = el('nav', 'pa-tabs');
    tabs.setAttribute('role', 'tablist');
    this.#tabFeedBadge = el('span', 'pa-badge');
    this.#tabFeedBadge.hidden = true;

    const tabSpecs: readonly [PhoneTab, string, keyof typeof ICON_PATHS][] = [
      ['everytime', '에타', 'feed'],
      ['anamcar', '안암카', 'car'],
      ['photo', '포토', 'camera'],
      ['radio', '라디오', 'radio'],
      ['campus', '캠퍼스', 'campus'],
    ];
    for (const [id, label, iconKey] of tabSpecs) {
      const btn = el('button', 'pa-tab');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(id === this.#activeTab));
      btn.append(svgIcon(ICON_PATHS[iconKey]), el('span', undefined, label));
      if (id === 'everytime') btn.append(this.#tabFeedBadge);
      btn.addEventListener('click', () => {
        cue('select');
        this.selectTab(id);
      });
      this.#tabButtons.set(id, btn);
      tabs.append(btn);
    }

    this.#body = el('div', 'pa-body');
    this.#drawer.append(head, tabs, this.#body);

    // 5. Photo Mode Studio HUD
    this.#photoHud = el('div', 'pa-photo-hud');
    this.#photoDrag = el('div', 'pa-photo-drag');
    this.#photoTone = el('div', 'pa-pm-tone');
    this.#photoGrid = el('div', 'pa-pm-grid');
    this.#photoGrid.setAttribute('aria-hidden', 'true');
    this.#photoPostcard = el('div', 'pa-pm-postcard');
    this.#photoPlace = el('span', 'pa-pm-place');
    const caption = el('div', 'pa-pm-caption');
    caption.append(el('span', 'pa-pm-credit', POSTCARD.credit), this.#photoPlace);
    this.#photoPostcard.append(el('div', 'pa-pm-window'), caption);
    const photoTop = el('div', 'pa-photo-top');
    this.#photoInfo = el('div', 'pa-photo-pill pa-photo-top-info');
    const photoTopActions = el('div', 'pa-photo-pill');
    const hideUiBtn = el('button', 'pa-photo-btn', 'UI 숨김 (H)');
    hideUiBtn.type = 'button';
    hideUiBtn.addEventListener('click', () => {
      this.#deps.photo.toggleUiHidden();
    });
    const exitPhotoBtn = el('button', 'pa-photo-btn', '나가기 (ESC)');
    exitPhotoBtn.type = 'button';
    exitPhotoBtn.addEventListener('click', () => {
      this.#deps.photo.exit();
    });
    photoTopActions.append(hideUiBtn, exitPhotoBtn);
    photoTop.append(this.#photoInfo, photoTopActions);

    this.#gridButton = this.#photoToggle('그리드', 'G', () => { this.#deps.photo.toggleGrid(); });
    this.#postcardButton = this.#photoToggle('엽서', 'F', () => { this.#deps.photo.togglePostcard(); });
    this.#fovSlider = el('input', 'pa-slider');
    this.#shutterLabel = el('span');
    this.#photoBar = this.#buildPhotoBar();
    this.#photoFlash = el('div', 'pa-photo-flash');
    this.#photoAim = el('div', 'pa-pm-aim');
    this.#photoAim.setAttribute('role', 'status');
    this.#photoSaved = el('div', 'pa-photo-saved', '사진 저장됨');
    const photoCenter = el('div', 'pa-pm-center');
    photoCenter.append(this.#photoAim, this.#photoSaved);
    this.#photoHud.append(this.#photoDrag, this.#photoTone, this.#photoPostcard, this.#photoGrid, photoTop, photoCenter, this.#photoBar, this.#photoFlash);

    this.root.append(this.#dock, this.#etaToast, this.#radioToast, this.#drawer, this.#photoHud);
    document.head.append(this.#style);
    deps.host.append(this.root);

    this.#wireEvents();
    this.#renderBody();
    this.#renderPhotoHud();
    this.#renderToasts();
  }

  get drawerOpen(): boolean {
    return this.#drawerOpen;
  }

  get activeTab(): PhoneTab {
    return this.#activeTab;
  }

  openStandalone(tab: PhoneTab = 'everytime', postId: number | null = null): void {
    if (this.#deps.photo.active) return;
    if (this.#isBlockedScreen()) return;
    this.#standaloneOpen = true;
    this.#drawerOpen = true;
    this.#activeTab = tab;
    this.#selectedPostId = postId;
    if (tab === 'everytime') this.#deps.feed.markAllRead();
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch { /* ignore */ }
    }
    this.#syncDrawerVisibility();
    this.#renderTabs();
    this.#renderBody();
  }

  closeDrawer(): void {
    this.#standaloneOpen = false;
    if (this.#deps.s.hud.screen === 'phone') {
      this.#deps.s.hud.screen = 'playing';
    }
    this.#drawerOpen = false;
    this.#syncDrawerVisibility();
  }

  selectTab(tab: PhoneTab): void {
    this.#activeTab = tab;
    if (tab !== 'everytime') this.#selectedPostId = null;
    if (tab === 'everytime') this.#deps.feed.markAllRead();
    this.#renderTabs();
    this.#renderBody();
  }

  #isBlockedScreen(): boolean {
    const sc = this.#deps.s.hud.screen;
    if (sc === 'title' || sc === 'credits' || sc === 'map' || sc === 'paused') return true;
    return typeof document !== 'undefined' && document.getElementById('start') !== null;
  }

  #isDriven(): boolean {
    const { entities, physics } = this.#deps.s;
    const v = entities.get(entities.playerId)?.vehicle;
    return v !== undefined && v !== null && physics.vehicle(v) !== null;
  }

  #wireEvents(): void {
    const { feed, photo, anamcar, radio } = this.#deps;

    feed.onPublish = (post) => {
      if (this.#deps.s.hud.screen === 'playing' && !photo.active && !this.#drawerOpen) {
        this.#etaToastPost = post;
        this.#etaToastLeftS = ETA_TOAST_DURATION_S;
        this.#renderToasts();
      }
      if (this.#drawerOpen && this.#activeTab === 'everytime') {
        feed.markAllRead();
      }
    };

    feed.onChange = () => {
      this.#renderBadges();
      if (this.#drawerOpen && this.#activeTab === 'everytime') this.#renderBody();
    };

    anamcar.onChange = () => {
      if (this.#drawerOpen && this.#activeTab === 'anamcar') this.#renderBody();
    };

    anamcar.onDispatched = (label, roadName) => {
      feed.notifyAnamCar(label, roadName);
    };

    radio.onChange = () => {
      this.#renderToasts();
      if (this.#drawerOpen && this.#activeTab === 'radio') this.#renderBody();
    };

    photo.onStateChange = (active) => {
      this.#deps.host.classList.toggle('pa-photo-active', active);
      if (active) {
        this.#standaloneOpen = false;
        this.#drawerOpen = false;
        this.#etaToastLeftS = 0;
        this.#dock.classList.toggle('on', false);
        this.#syncDrawerVisibility();
      }
      this.#renderPhotoHud();
      this.#updatePhotoLive();
      this.#renderToasts();
    };

    photo.onCapture = (shot) => {
      this.#photoSaved.textContent = `${shot.postcard ? '엽서' : '사진'} 저장됨 · ${shot.filename}`;
      this.#photoSavedLeftS = PHOTO_SAVED_DURATION_S;
      this.#photoFlash.classList.remove('on');
      void this.#photoFlash.offsetWidth;
      this.#photoFlash.classList.add('on');
      this.#renderPhotoHud();
      if (this.#drawerOpen && this.#activeTab === 'photo') this.#renderBody();
    };

    photo.onChange = () => {
      this.#renderPhotoHud();
      this.#updatePhotoLive();
    };

    // Keyboard capture listener — runs cleanly and guards title/menus/inputs.
    const onKeyDown = (e: KeyboardEvent): void => {
      if (photo.active) {
        if (e.code === 'Escape' || (e.code === 'KeyK' && !e.repeat)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          photo.exit();
          return;
        }
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          e.stopImmediatePropagation();
          photo.requestCapture();
          return;
        }
        if (e.code === 'KeyH' && !e.repeat) {
          e.preventDefault();
          e.stopImmediatePropagation();
          photo.toggleUiHidden();
          return;
        }
        if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !takesText(e.target)) {
          const filter = FILTER_PRESETS[Number(FILTER_KEY.exec(e.code)?.[1] ?? 0) - 1];
          if (filter || e.code === 'KeyG' || e.code === 'KeyF') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (filter) photo.setFilterPreset(filter.id);
            else if (e.code === 'KeyG') photo.toggleGrid();
            else photo.togglePostcard();
            return;
          }
        }
        if (
          e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' ||
          e.code === 'KeyQ' || e.code === 'KeyE' ||
          e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight'
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          photo.setKeyHeld(e.code, true);
          return;
        }
        if (e.code === 'KeyM' || e.code === 'KeyP' || e.code === 'Tab' || e.code === 'KeyR') {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }

      if (isTypingTarget(e.target) || this.#isBlockedScreen()) return;

      if (e.code === 'Escape' && this.#standaloneOpen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeDrawer();
        return;
      }

      if (e.code === 'KeyK' && !e.repeat && this.#deps.s.hud.screen === 'playing') {
        // The phone camera also counts clicks as pictures, so the two cameras never run together.
        if (this.#deps.host.querySelector?.('.ui.shooting')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        photo.enter();
        return;
      }

      if (
        e.code === 'KeyR' &&
        !e.repeat &&
        this.#deps.s.hud.screen === 'playing' &&
        !this.#isDriven() &&
        this.#deps.s.input.context !== 'ride'
      ) {
        e.preventDefault();
        radio.cycleOnFoot();
      }
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      if (photo.active) {
        photo.setKeyHeld(e.code, false);
      }
    };

    const onBlur = (): void => {
      photo.clearKeys();
      this.#dragging = false;
      this.#photoDrag.classList.remove('dragging');
    };

    // Orbit mouse & wheel handlers for Photo Mode.
    const onPointerDown = (e: PointerEvent): void => {
      if (!photo.active || e.button !== 0) return;
      this.#dragging = true;
      this.#lastPointerX = e.clientX;
      this.#lastPointerY = e.clientY;
      this.#photoDrag.classList.add('dragging');
      try { this.#photoDrag.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!photo.active || !this.#dragging) return;
      const dx = e.clientX - this.#lastPointerX;
      const dy = e.clientY - this.#lastPointerY;
      this.#lastPointerX = e.clientX;
      this.#lastPointerY = e.clientY;
      photo.orbit(-dx * 0.006, dy * 0.005);
    };

    const onPointerUp = (): void => {
      if (!this.#dragging) return;
      this.#dragging = false;
      this.#photoDrag.classList.remove('dragging');
    };

    const onWheel = (e: WheelEvent): void => {
      if (!photo.active) return;
      e.preventDefault();
      photo.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    this.#photoDrag.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    this.#photoDrag.addEventListener('wheel', onWheel, { passive: false });

    this.#off.push(() => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      this.#photoDrag.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      this.#photoDrag.removeEventListener('wheel', onWheel);
    });
  }

  frame(dt: number): void {
    const { s, photo } = this.#deps;

    if (this.#etaToastLeftS > 0) {
      this.#etaToastLeftS = Math.max(0, this.#etaToastLeftS - dt);
      if (this.#etaToastLeftS === 0) this.#renderToasts();
    }
    if (this.#photoSavedLeftS > 0) {
      this.#photoSavedLeftS = Math.max(0, this.#photoSavedLeftS - dt);
      if (this.#photoSavedLeftS === 0) this.#photoSaved.classList.remove('on');
    }
    if (photo.active) {
      this.#photoLiveLeftS -= dt;
      if (this.#photoLiveLeftS <= 0) this.#updatePhotoLive();
    }

    const t = clock(s.environment.clockMinutes);
    if (t !== this.#lastClock) {
      this.#lastClock = t;
      this.#drawerClock.textContent = t;
    }

    const blocked = this.#isBlockedScreen();
    const phoneScreenOn = s.hud.screen === 'phone' && !photo.active;
    const wantDrawer = !photo.active && (phoneScreenOn || (this.#standaloneOpen && s.hud.screen === 'playing' && !blocked));
    if (wantDrawer !== this.#drawerOpen) {
      this.#drawerOpen = wantDrawer;
      if (!wantDrawer) this.#standaloneOpen = false;
      if (wantDrawer && this.#activeTab === 'everytime') this.#deps.feed.markAllRead();
      this.#syncDrawerVisibility();
      if (wantDrawer) this.#renderBody();
    } else if (wantDrawer) {
      this.#drawer.classList.toggle('docked-beside', phoneScreenOn);
      if (this.#activeTab === 'campus') this.#campusPanel?.frame(dt);
    }

    const showDock = !photo.active && !this.#drawerOpen && s.hud.screen === 'playing' && !blocked;
    this.#dock.classList.toggle('on', showDock);

    this.#renderBadges();
    photo.flushCapture();
  }

  #syncDrawerVisibility(): void {
    const phoneScreenOn = this.#deps.s.hud.screen === 'phone' && !this.#deps.photo.active;
    this.#drawer.classList.toggle('docked-beside', phoneScreenOn);
    this.#drawer.classList.toggle('on', this.#drawerOpen);
  }

  #renderBadges(): void {
    const unread = Math.min(99, this.#deps.feed.unreadCount);
    const label = unread > 0 ? String(unread) : '';
    this.#dockBadge.hidden = unread === 0;
    this.#dockBadge.textContent = label;
    this.#tabFeedBadge.hidden = unread === 0;
    this.#tabFeedBadge.textContent = label;
  }

  #renderTabs(): void {
    this.#drawer.dataset.tab = this.#activeTab;
    for (const [id, btn] of this.#tabButtons) {
      btn.setAttribute('aria-selected', String(id === this.#activeTab));
    }
  }

  #renderToasts(): void {
    const blocked = this.#isBlockedScreen() || this.#deps.photo.active;
    const showEta = !blocked && !this.#drawerOpen && this.#etaToastLeftS > 0 && this.#etaToastPost !== null;
    if (showEta && this.#etaToastPost) {
      this.#etaToastTag.textContent = `에타 · ${this.#etaToastPost.board}`;
      this.#etaToastText.textContent = this.#etaToastPost.title;
    }
    this.#etaToast.classList.toggle('on', showEta);

    const r = this.#deps.radio.snapshot();
    const showRadio = !blocked && r.toastVisible;
    if (showRadio) {
      this.#radioFreq.textContent = r.frequency;
      this.#radioName.textContent = r.stationName;
      this.#radioSong.textContent = r.song;
      this.#radioVolFill.style.transform = `scaleX(${r.volume})`;
      this.#radioVolNum.textContent = `${r.volumePct}%`;
    }
    this.#radioToast.classList.toggle('on', showRadio);
  }

  #renderBody(): void {
    this.#body.replaceChildren();
    if (this.#activeTab === 'everytime') this.#renderEverytime();
    else if (this.#activeTab === 'anamcar') this.#renderAnamCar();
    else if (this.#activeTab === 'photo') this.#renderPhotoTab();
    else if (this.#activeTab === 'radio') this.#renderRadioTab();
    else this.#renderCampusTab();
  }

  #renderEverytime(): void {
    const { feed } = this.#deps;
    if (this.#selectedPostId !== null) {
      const post = feed.posts.find((p) => p.id === this.#selectedPostId);
      if (post) {
        this.#renderPostDetail(post);
        return;
      }
      this.#selectedPostId = null;
    }

    const filters: readonly ('전체' | BoardCategory)[] = ['전체', '실시간 제보', '캠퍼스 목격', '자유게시판', '교통·생활'];
    const filterRow = el('div', 'pa-filter-row');
    for (const f of filters) {
      const chip = el('button', 'pa-chip', f);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(this.#boardFilter === f));
      chip.addEventListener('click', () => {
        cue('toggle');
        this.#boardFilter = f;
        this.#renderBody();
      });
      filterRow.append(chip);
    }
    this.#body.append(filterRow);

    const visible = this.#boardFilter === '전체' ? feed.posts : feed.posts.filter((p) => p.board === this.#boardFilter);
    if (visible.length === 0) {
      this.#body.append(
        el('p', 'pa-empty', '아직 올라온 글이 없습니다. 안암로에서 운전하거나 소화전·피아노·활동을 즐기면 실시간으로 글이 올라옵니다.'),
      );
      return;
    }

    const list = el('div', 'pa-post-list');
    for (const post of visible) {
      const card = el('article', 'pa-card pa-clickable');
      const btn = el('button', 'pa-post-btn');
      btn.type = 'button';

      const meta = el('div', 'pa-post-meta');
      const metaLeft = el('span', 'pa-post-meta-left');
      metaLeft.append(el('span', 'pa-board-label', post.board), el('span', undefined, post.place));
      if (!post.read) metaLeft.append(el('span', 'pa-new-mark', '새 글'));
      meta.append(metaLeft, el('span', undefined, post.at));

      const foot = el('div', 'pa-post-foot');
      const stats = el('span', 'pa-stats');
      stats.append(el('span', 'pa-stat-like', `공감 ${post.likes}`), el('span', undefined, `댓글 ${post.comments.length}`));
      foot.append(el('span', undefined, '익명'), stats);

      btn.append(meta, el('h3', 'pa-post-title', post.title), el('p', 'pa-post-body', post.body), foot);
      btn.addEventListener('click', () => {
        cue('select');
        post.read = true;
        this.#selectedPostId = post.id;
        this.#renderBadges();
        this.#renderBody();
      });
      card.append(btn);
      list.append(card);
    }
    this.#body.append(list);
  }

  #renderPostDetail(post: FeedPost): void {
    const bar = el('div', 'pa-detail-bar');
    const backBtn = el('button', 'pa-btn-sec', '목록으로');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      cue('back');
      this.#selectedPostId = null;
      this.#renderBody();
    });
    const likeBtn = el('button', 'pa-btn-sec', `공감 ${post.likes}`);
    likeBtn.type = 'button';
    likeBtn.setAttribute('aria-pressed', String(post.liked));
    likeBtn.addEventListener('click', () => {
      cue('toggle');
      this.#deps.feed.toggleLike(post.id);
    });
    bar.append(backBtn, likeBtn);

    const card = el('article', 'pa-card');
    const meta = el('div', 'pa-post-meta');
    meta.append(el('span', 'pa-board-label', `${post.board} · ${post.place}`), el('span', undefined, `익명 ${post.at}`));
    card.append(meta, el('h3', 'pa-post-title', post.title), el('p', 'pa-post-body', post.body));

    const comments = el('div', 'pa-comments');
    if (post.comments.length === 0) {
      comments.append(el('p', 'pa-empty', '실시간 댓글이 곧 달립니다.'));
    } else {
      for (const c of post.comments) {
        const row = el('div', 'pa-comment');
        const head = el('div', 'pa-comment-head');
        head.append(el('strong', undefined, c.who), el('span', undefined, c.at));
        row.append(head, el('p', 'pa-post-body', c.text));
        comments.append(row);
      }
    }

    const form = el('form', 'pa-comment-form');
    const input = el('input', 'pa-input');
    input.type = 'text';
    input.placeholder = '익명 댓글 남기기';
    input.maxLength = 140;
    const submit = el('button', 'pa-btn-pri', '등록');
    submit.type = 'submit';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.#deps.feed.addUserComment(post.id, input.value)) {
        cue('post');
        input.value = '';
      }
    });
    form.append(input, submit);
    card.append(comments, form);

    this.#body.append(bar, card);
  }

  #renderAnamCar(): void {
    const { anamcar } = this.#deps;
    const balance = anamcar.balance();
    const road = anamcar.previewNearestRoad();

    const strip = el('div', 'pa-summary-strip');
    const left = el('div');
    left.append(el('small', undefined, '보유 잔액'), el('strong', undefined, won(balance)));
    const right = el('div');
    right.style.textAlign = 'right';
    right.append(
      el('small', undefined, '가장 가까운 배차 도로'),
      el('strong', undefined, road ? `${road.roadName} (${road.distanceM}m)` : '탐색 불가'),
    );
    strip.append(left, right);
    this.#body.append(strip);

    if (this.#anamcarNotice) {
      this.#body.append(el('div', `pa-status-msg${this.#anamcarNotice.error ? ' err' : ''}`, this.#anamcarNotice.text));
    }

    // Emergency Repair Card
    const rep = anamcar.getRepairStatus();
    const repCard = el('section', 'pa-card');
    const repHead = el('div', 'pa-post-meta');
    repHead.append(
      el('span', 'pa-board-label', '긴급 차량 수리'),
      el('span', undefined, rep.vehicleLabel ? `${rep.vehicleLabel}${rep.inVehicle ? ' 탑승 중' : ' 인근'}` : '차량 없음'),
    );
    const meter = el('div', 'pa-meter');
    const fill = el('i', `pa-meter-fill${rep.damagePct >= 40 || rep.flipped ? ' warn' : ''}`);
    fill.style.width = `${Math.max(0, 100 - rep.damagePct)}%`;
    meter.append(fill);

    const repFoot = el('div', 'pa-post-foot');
    const condText = !rep.vehicleId
      ? '차량에 타거나 가까이서 수리 호출'
      : rep.flipped
        ? '차량 전복됨 · 즉시 복구 가능'
        : rep.damagePct > 0
          ? `차체 내구도 ${100 - rep.damagePct}%`
          : '차체 상태 양호 (100%)';
    const repBtn = el('button', 'pa-btn-sec', rep.needsRepair ? `긴급 수리 ${won(rep.cost)}` : '정상');
    repBtn.type = 'button';
    repBtn.disabled = !rep.needsRepair || balance < rep.cost;
    repBtn.addEventListener('click', () => {
      const res = anamcar.repairCurrentVehicle();
      this.#anamcarNotice = { text: res.message, error: !res.ok };
      this.#renderBody();
    });
    repFoot.append(el('span', undefined, condText), repBtn);
    repCard.append(repHead, meter, repFoot);
    this.#body.append(repCard);

    // Vehicle Fleet Dispatch List
    const fleet = el('div', 'pa-fleet-list');
    const cd = Math.ceil(anamcar.cooldownS);
    for (const item of ANAMCAR_FLEET) {
      const row = el('div', 'pa-fleet-row');
      const info = el('div');
      info.append(
        el('strong', undefined, item.name),
        el('p', undefined, item.summary),
        el('span', 'pa-fleet-spec', `최고 ${item.topSpeedKmh}km/h · ${won(item.cost)}`),
      );
      const btn = el('button', 'pa-btn-pri', cd > 0 ? `${cd}초 대기` : '호출');
      btn.type = 'button';
      btn.disabled = cd > 0 || balance < item.cost || !road;
      btn.addEventListener('click', () => {
        const res = anamcar.callVehicle(item.archetype);
        this.#anamcarNotice = { text: res.message, error: !res.ok };
        this.#renderBody();
      });
      row.append(info, btn);
      fleet.append(row);
    }
    this.#body.append(fleet);
  }

  #renderPhotoTab(): void {
    const { photo } = this.#deps;
    const hero = el('section', 'pa-card');
    hero.append(
      el('h3', 'pa-post-title', '안암 포토 스튜디오'),
      el('p', 'pa-post-body', '게임을 멈추고 카메라, 시간대, 필터를 골라 사진을 저장합니다. 엽서 프레임(F)을 켜면 장소와 시각이 적힌 엽서로 저장됩니다.'),
    );
    const launchBtn = el('button', 'pa-btn-pri', '포토 모드 시작 (K)');
    launchBtn.type = 'button';
    launchBtn.addEventListener('click', () => {
      photo.enter();
    });
    hero.append(launchBtn);
    this.#body.append(hero);

    if (photo.photos.length === 0) {
      this.#body.append(el('p', 'pa-empty', '아직 촬영한 사진이 없습니다. K 키 또는 위 버튼으로 포토 모드를 열어 보세요.'));
      return;
    }

    const gallery = el('div', 'pa-gallery');
    for (const shot of photo.photos) {
      const fig = el('figure', 'pa-shot');
      const img = el('img');
      img.src = shot.url;
      img.alt = `${shot.place}에서 찍은 사진`;
      const foot = el('figcaption', 'pa-shot-foot');
      foot.append(el('span', undefined, `${shot.place} · ${shot.at}`));
      const dl = el('a', undefined, '저장');
      dl.href = shot.url;
      dl.download = shot.filename;
      foot.append(dl);
      fig.append(img, foot);
      gallery.append(fig);
    }
    this.#body.append(gallery);
  }

  #renderRadioTab(): void {
    const { radio } = this.#deps;
    const snap = radio.snapshot();

    const nowCard = el('section', 'pa-card');
    const nowMeta = el('div', 'pa-post-meta');
    nowMeta.append(el('span', 'pa-board-label', `${snap.frequency} · ${snap.stationName}`), el('span', undefined, snap.onPhone ? '이어폰 재생 중' : '차량 연동'));
    nowCard.append(nowMeta, el('p', 'pa-post-body', snap.song));

    const volRow = el('div', 'pa-slider-row');
    const volLabel = el('span', 'pa-post-meta', '볼륨');
    const slider = el('input', 'pa-slider');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '5';
    slider.value = String(snap.volumePct);
    slider.setAttribute('aria-label', '라디오 볼륨');
    const volVal = el('span', 'pa-drawer-clock', `${snap.volumePct}%`);
    slider.addEventListener('input', () => {
      const pct = Number(slider.value);
      volVal.textContent = `${pct}%`;
      radio.setVolume(pct / 100);
    });
    volRow.append(volLabel, slider, volVal);

    const phoneBtn = el('button', 'pa-btn-sec', snap.onPhone ? '휴대폰 라디오 끄기' : '걸으면서 라디오 듣기 (R)');
    phoneBtn.type = 'button';
    phoneBtn.setAttribute('aria-pressed', String(snap.onPhone));
    phoneBtn.addEventListener('click', () => {
      radio.togglePhonePlayback();
    });

    nowCard.append(volRow, phoneBtn);
    this.#body.append(nowCard);

    const list = el('div', 'pa-post-list');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', '안암 FM 방송국');

    for (const st of snap.stations) {
      const btn = el('button', 'pa-station-row');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      const checked = snap.stationId === st.id && snap.onPhone;
      btn.setAttribute('aria-checked', String(checked));
      btn.append(el('span', 'pa-station-freq', st.frequency), el('strong', undefined, st.name), el('small', undefined, st.about));
      btn.addEventListener('click', () => {
        radio.selectStation(st.id);
      });
      list.append(btn);
    }

    const offBtn = el('button', 'pa-station-row');
    offBtn.type = 'button';
    offBtn.setAttribute('role', 'radio');
    offBtn.setAttribute('aria-checked', String(!snap.onPhone && snap.stationId === 0));
    offBtn.append(el('span', 'pa-station-freq', 'OFF'), el('strong', undefined, '라디오 끄기'), el('small', undefined, '주행·도보 중 R 키로 빠르게 채널 전환'));
    offBtn.addEventListener('click', () => {
      radio.selectStation(0);
    });
    list.append(offBtn);

    this.#body.append(list);
  }

  #renderCampusTab(): void {
    this.#campusPanel ??= new CampusPanel(this.#deps.campus, () => { this.#openCodex(); });
    this.#campusPanel.refresh();
    this.#body.append(this.#campusPanel.root);
  }

  /** The codex opens only over the running game, so the drawer closes first. */
  #openCodex(): void {
    this.closeDrawer();
    cue(window.__campusCodex?.open() ? 'open' : 'error');
  }

  #photoToggle(label: string, key: string, onClick: () => void): HTMLButtonElement {
    const b = el('button');
    b.type = 'button';
    b.setAttribute('aria-keyshortcuts', key);
    b.append(el('span', undefined, label), el('kbd', undefined, key));
    b.addEventListener('click', onClick);
    return b;
  }

  /** Built once. #renderPhotoHud() only updates states, so a slider drag or keyboard focus is never cut off. */
  #buildPhotoBar(): HTMLElement {
    const { photo } = this.#deps;
    const bar = el('div', 'pa-photo-bar');

    const timeGroup = el('div', 'pa-photo-group');
    timeGroup.append(el('span', 'pa-photo-label', '시간대'));
    const timeSeg = el('div', 'pa-seg');
    for (const preset of TIME_PRESETS) {
      const b = el('button', undefined, preset.label);
      b.type = 'button';
      b.addEventListener('click', () => {
        photo.setTimePreset(preset.id);
      });
      this.#timeButtons.set(preset.id, b);
      timeSeg.append(b);
    }
    timeGroup.append(timeSeg);

    const filterGroup = el('div', 'pa-photo-group');
    filterGroup.append(el('span', 'pa-photo-label', '필터'));
    const filterSeg = el('div', 'pa-seg');
    for (const [i, preset] of FILTER_PRESETS.entries()) {
      const b = this.#photoToggle(preset.label, String(i + 1), () => { photo.setFilterPreset(preset.id); });
      this.#filterButtons.set(preset.id, b);
      filterSeg.append(b);
    }
    filterGroup.append(filterSeg);

    const frameGroup = el('div', 'pa-photo-group');
    const frameSeg = el('div', 'pa-seg');
    frameSeg.append(this.#gridButton, this.#postcardButton);
    frameGroup.append(el('span', 'pa-photo-label', '구도'), frameSeg);

    const fovGroup = el('div', 'pa-photo-group');
    fovGroup.append(el('span', 'pa-photo-label', '화각'));
    const slider = this.#fovSlider;
    slider.type = 'range';
    slider.min = '28';
    slider.max = '85';
    slider.setAttribute('aria-label', '카메라 화각');
    slider.addEventListener('input', () => {
      photo.setFov(Number(slider.value));
    });
    fovGroup.append(slider);

    const shutter = el('button', 'pa-shutter');
    shutter.type = 'button';
    shutter.append(svgIcon(ICON_PATHS.camera), this.#shutterLabel);
    shutter.addEventListener('click', () => {
      photo.requestCapture();
    });

    bar.append(timeGroup, filterGroup, frameGroup, fovGroup, shutter);
    return bar;
  }

  #renderPhotoHud(): void {
    const { photo, s } = this.#deps;
    this.#photoHud.classList.toggle('on', photo.active);
    this.#photoHud.classList.toggle('ui-hidden', photo.uiHidden);
    this.#photoHud.classList.toggle('postcard', photo.postcardEnabled);
    this.#photoGrid.classList.toggle('on', photo.gridEnabled);
    this.#photoPostcard.classList.toggle('on', photo.postcardEnabled);
    this.#photoSaved.classList.toggle('on', photo.active && this.#photoSavedLeftS > 0);
    if (!photo.active) return;

    this.#photoInfo.textContent = `포토 모드 · ${clock(s.environment.clockMinutes)} · FOV ${photo.fov}° · WASD 이동 · 드래그 회전 · 휠 줌`;

    for (const [id, b] of this.#timeButtons) b.setAttribute('aria-pressed', String(photo.timePreset === id));
    for (const [id, b] of this.#filterButtons) b.setAttribute('aria-pressed', String(photo.filterPreset === id));
    this.#gridButton.setAttribute('aria-pressed', String(photo.gridEnabled));
    this.#postcardButton.setAttribute('aria-pressed', String(photo.postcardEnabled));
    this.#fovSlider.value = String(photo.fov);
    this.#shutterLabel.textContent = `촬영 (Space)${photo.photos.length ? ` · ${photo.photos.length}` : ''}`;

    // Same gradient as the saved picture, so the corners look the same before and after the shutter.
    const preset = FILTER_PRESETS.find((p) => p.id === photo.filterPreset);
    const stops = preset ? vignetteStops(preset) : null;
    this.#photoTone.style.background = stops ? `radial-gradient(circle farthest-corner, ${stops.inner} 34vmin, ${stops.outer} 112%)` : '';
  }

  /** Parts that follow the camera: the postcard caption and the landmark badge. */
  #updatePhotoLive(): void {
    const { photo, s } = this.#deps;
    this.#photoLiveLeftS = PHOTO_LIVE_INTERVAL_S;
    if (photo.active && photo.postcardEnabled) {
      const { place, at } = photo.caption();
      this.#photoPlace.textContent = `${place} · ${at}`;
    }

    // photo_challenge judges the picture itself, so the badge always names the landmark the shutter would record.
    const challenge = photo.active ? photoChallengeOf(s) : null;
    const landmark = challenge?.preview().bestMatch?.landmark ?? null;
    this.#photoAim.classList.toggle('on', landmark !== null);
    if (!challenge || !landmark) return;
    const done = challenge.hasStamp(landmark.id);
    const label = done ? `✓ 안암 12경 · ${landmark.name}` : `안암 12경 조준 · ${landmark.name}`;
    this.#photoAim.classList.toggle('done', done);
    if (this.#photoAim.textContent !== label) this.#photoAim.textContent = label;
  }

  dispose(): void {
    for (const off of this.#off.splice(0)) off();
    const { photo } = this.#deps;
    photo.onStateChange = () => {};
    photo.onCapture = () => {};
    photo.onChange = () => {};
    this.#deps.host.classList.remove('pa-photo-active');
    this.root.remove();
    this.#style.remove();
  }
}
