import type { Services } from '../../contracts/loop.ts';
import { clock } from '../../ui/format.ts';
import type { PhotoLandmark } from './catalog.ts';
import { PHOTO_CHALLENGE_COUNT, PHOTO_COMPLETE_BONUS, PHOTO_COMPLETE_TITLE } from './catalog.ts';

export interface StampToastPayload {
  readonly landmark: PhotoLandmark;
  readonly collectedCount: number;
  readonly totalCount: number;
  readonly firstTime: boolean;
  readonly completedAll: boolean;
  readonly rewardWon: number;
  readonly bonusWon: number;
  readonly headline: string;
}

export interface ViewfinderHintPayload {
  readonly landmark: PhotoLandmark;
  readonly distanceM: number;
  readonly collected: boolean;
  readonly collectedCount: number;
}

const TOAST_DURATION_S = 5.4;
const FLASH_DURATION_S = 0.22;

export const PHOTO_CHALLENGE_CSS = `
.pc-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 64;
  font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
}
.pc-flash {
  position: fixed;
  inset: 0;
  background: rgba(255, 252, 246, 0.82);
  opacity: 0;
  transition: opacity 160ms ease-out;
}
.pc-flash.on {
  opacity: 1;
}
.pc-hint {
  position: fixed;
  left: 50%;
  bottom: 136px;
  transform: translateX(-50%) translateY(8px);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 13px;
  border-radius: 999px;
  background: rgba(18, 12, 16, 0.78);
  border: 1px solid rgba(196, 30, 58, 0.65);
  color: #f9f3ee;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.32);
  opacity: 0;
  transition: opacity 140ms ease, transform 140ms ease;
}
.pc-hint.on {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
.pc-hint-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #c41e3a;
  box-shadow: 0 0 8px rgba(196, 30, 58, 0.9);
}
.pc-hint-dot.done {
  background: #36b37e;
  box-shadow: 0 0 8px rgba(54, 179, 126, 0.8);
}
.pc-hint kbd {
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.22);
  font-family: "Nanum Coding", monospace;
  font-size: 11px;
  color: #ffdce2;
}
.pc-receipt {
  position: fixed;
  top: 72px;
  right: 22px;
  width: min(352px, calc(100vw - 32px));
  background: linear-gradient(180deg, #fffdf8 0%, #f7f0e4 100%);
  color: #201518;
  border-radius: 10px;
  border: 1px solid rgba(139, 0, 41, 0.28);
  border-top: 4px solid #8b0029;
  box-shadow: 0 14px 36px rgba(24, 6, 12, 0.34);
  padding: 13px 15px 12px;
  opacity: 0;
  transform: translateY(-10px) scale(0.98);
  transition: opacity 180ms ease, transform 180ms ease;
}
.pc-receipt.on {
  opacity: 1;
  transform: translateY(0) scale(1);
}
.pc-receipt.complete {
  border-top-color: #c88a1e;
  box-shadow: 0 16px 42px rgba(139, 0, 41, 0.38);
}
.pc-receipt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px dashed rgba(139, 0, 41, 0.28);
  font-family: "Nanum Coding", monospace;
  font-size: 11px;
  color: #7b2238;
}
.pc-receipt-body {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
  align-items: center;
  padding: 10px 0 8px;
}
.pc-receipt-title {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 800;
  line-height: 1.35;
  color: #1c1014;
}
.pc-receipt-sub {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: #5a434a;
}
.pc-stamp {
  width: 58px;
  height: 58px;
  border-radius: 999px;
  border: 2.5px solid #8b0029;
  color: #8b0029;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  transform: rotate(-11deg);
  font-weight: 800;
  line-height: 1.1;
  background: rgba(139, 0, 41, 0.06);
  flex-shrink: 0;
}
.pc-stamp.dup {
  border-color: #6c6467;
  color: #6c6467;
  background: rgba(108, 100, 103, 0.08);
}
.pc-stamp-top {
  font-size: 9px;
  letter-spacing: 0.04em;
}
.pc-stamp-num {
  font-size: 14px;
  font-family: "Nanum Coding", monospace;
}
.pc-receipt-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 7px;
  border-top: 1px dashed rgba(139, 0, 41, 0.24);
  font-size: 11.5px;
  color: #6d4d56;
}
.pc-receipt-reward {
  font-family: "Nanum Coding", monospace;
  font-weight: 700;
  color: #8b0029;
}
.pc-receipt-banner {
  margin-top: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  background: linear-gradient(90deg, #8b0029 0%, #b01840 100%);
  color: #fff6e5;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}
`;

/**
 * KU Crimson stamp/receipt toast and subtle viewfinder proximity hint.
 * Completely no-ops in headless mode or when `document` is absent (Node tests).
 */
export class PhotoChallengeOverlay {
  readonly #s: Services;
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #flash: HTMLElement | null = null;
  #hint: HTMLElement | null = null;
  #hintDot: HTMLElement | null = null;
  #hintText: HTMLElement | null = null;
  #receipt: HTMLElement | null = null;
  #receiptMeta: HTMLElement | null = null;
  #receiptTime: HTMLElement | null = null;
  #receiptTitle: HTMLElement | null = null;
  #receiptSub: HTMLElement | null = null;
  #stamp: HTMLElement | null = null;
  #stampTop: HTMLElement | null = null;
  #stampNum: HTMLElement | null = null;
  #receiptFootLeft: HTMLElement | null = null;
  #receiptReward: HTMLElement | null = null;
  #receiptBanner: HTMLElement | null = null;

  #toastLeftS = 0;
  #flashLeftS = 0;
  #lastToast: StampToastPayload | null = null;
  #lastHintKey = '';

  constructor(s: Services, headless = false) {
    this.#s = s;
    this.#headless = headless || typeof document === 'undefined';
    if (!this.#headless) this.#mount();
  }

  get mounted(): boolean {
    return this.#root !== null;
  }

  get lastToast(): StampToastPayload | null {
    return this.#lastToast;
  }

  #mount(): void {
    const host = document.getElementById('ui') ?? document.body;
    if (!host) return;

    const style = document.createElement('style');
    style.dataset.module = 'photo_challenge';
    style.textContent = PHOTO_CHALLENGE_CSS;

    const root = document.createElement('div');
    root.className = 'pc-root';
    root.dataset.module = 'photo_challenge';

    const flash = document.createElement('div');
    flash.className = 'pc-flash';

    const hint = document.createElement('div');
    hint.className = 'pc-hint';
    const hintDot = document.createElement('span');
    hintDot.className = 'pc-hint-dot';
    const hintText = document.createElement('span');
    const hintKey = document.createElement('kbd');
    hintKey.textContent = 'P / K 촬영';
    hint.append(hintDot, hintText, hintKey);

    const receipt = document.createElement('aside');
    receipt.className = 'pc-receipt';
    receipt.setAttribute('role', 'status');
    receipt.setAttribute('aria-live', 'polite');

    const head = document.createElement('div');
    head.className = 'pc-receipt-head';
    const receiptMeta = document.createElement('span');
    const receiptTime = document.createElement('span');
    head.append(receiptMeta, receiptTime);

    const body = document.createElement('div');
    body.className = 'pc-receipt-body';
    const textWrap = document.createElement('div');
    const receiptTitle = document.createElement('h4');
    receiptTitle.className = 'pc-receipt-title';
    const receiptSub = document.createElement('p');
    receiptSub.className = 'pc-receipt-sub';
    textWrap.append(receiptTitle, receiptSub);

    const stamp = document.createElement('div');
    stamp.className = 'pc-stamp';
    const stampTop = document.createElement('span');
    stampTop.className = 'pc-stamp-top';
    const stampNum = document.createElement('span');
    stampNum.className = 'pc-stamp-num';
    stamp.append(stampTop, stampNum);
    body.append(textWrap, stamp);

    const foot = document.createElement('div');
    foot.className = 'pc-receipt-foot';
    const receiptFootLeft = document.createElement('span');
    const receiptReward = document.createElement('span');
    receiptReward.className = 'pc-receipt-reward';
    foot.append(receiptFootLeft, receiptReward);

    const receiptBanner = document.createElement('div');
    receiptBanner.className = 'pc-receipt-banner';
    receiptBanner.hidden = true;

    receipt.append(head, body, foot, receiptBanner);
    root.append(flash, hint, receipt);

    document.head.append(style);
    host.append(root);

    this.#style = style;
    this.#root = root;
    this.#flash = flash;
    this.#hint = hint;
    this.#hintDot = hintDot;
    this.#hintText = hintText;
    this.#receipt = receipt;
    this.#receiptMeta = receiptMeta;
    this.#receiptTime = receiptTime;
    this.#receiptTitle = receiptTitle;
    this.#receiptSub = receiptSub;
    this.#stamp = stamp;
    this.#stampTop = stampTop;
    this.#stampNum = stampNum;
    this.#receiptFootLeft = receiptFootLeft;
    this.#receiptReward = receiptReward;
    this.#receiptBanner = receiptBanner;
  }

  triggerFlash(): void {
    this.#flashLeftS = FLASH_DURATION_S;
    if (this.#flash) this.#flash.classList.add('on');
  }

  showStamp(payload: StampToastPayload): void {
    this.#lastToast = payload;
    this.#toastLeftS = payload.completedAll ? TOAST_DURATION_S + 2.0 : TOAST_DURATION_S;
    if (!this.#receipt) return;

    const at = clock(this.#s.environment.clockMinutes);
    if (this.#receiptMeta) {
      this.#receiptMeta.textContent = `KU PHOTO STAMP · #${String(payload.landmark.index).padStart(2, '0')}`;
    }
    if (this.#receiptTime) {
      this.#receiptTime.textContent = `${payload.landmark.district} · ${at}`;
    }
    if (this.#receiptTitle) {
      this.#receiptTitle.textContent = payload.headline;
    }
    if (this.#receiptSub) {
      this.#receiptSub.textContent = payload.firstTime
        ? payload.landmark.hint
        : `이미 스탬프가 기록된 명소입니다. (${payload.collectedCount}/${payload.totalCount})`;
    }
    if (this.#stamp) {
      this.#stamp.classList.toggle('dup', !payload.firstTime);
    }
    if (this.#stampTop) {
      this.#stampTop.textContent = payload.firstTime ? 'STAMPED' : 'RECORDED';
    }
    if (this.#stampNum) {
      this.#stampNum.textContent = `${payload.collectedCount}/${payload.totalCount}`;
    }
    if (this.#receiptFootLeft) {
      this.#receiptFootLeft.textContent = `안암 12경 포토북 (${payload.collectedCount}/${PHOTO_CHALLENGE_COUNT})`;
    }
    if (this.#receiptReward) {
      const total = payload.rewardWon + payload.bonusWon;
      this.#receiptReward.textContent = total > 0 ? `+₩${total.toLocaleString('ko-KR')}` : '중복 촬영 · ₩0';
    }
    if (this.#receiptBanner) {
      this.#receiptBanner.hidden = !payload.completedAll;
      if (payload.completedAll) {
        this.#receiptBanner.textContent = `칭호 "${PHOTO_COMPLETE_TITLE}" 획득 · 완주 보너스 +₩${PHOTO_COMPLETE_BONUS.toLocaleString('ko-KR')}`;
      }
    }

    this.#receipt.classList.toggle('complete', payload.completedAll);
    this.#receipt.classList.add('on');
  }

  updateHint(hint: ViewfinderHintPayload | null): void {
    if (!this.#hint || !this.#hintText || !this.#hintDot) return;
    if (!hint) {
      if (this.#lastHintKey !== '') {
        this.#lastHintKey = '';
        this.#hint.classList.remove('on');
      }
      return;
    }
    const dist = Math.round(hint.distanceM);
    const key = `${hint.landmark.id}:${dist}:${hint.collected ? 1 : 0}:${hint.collectedCount}`;
    if (key === this.#lastHintKey) return;
    this.#lastHintKey = key;
    this.#hintDot.classList.toggle('done', hint.collected);
    this.#hintText.textContent = hint.collected
      ? `안암 12경 · ${hint.landmark.shortName} (${dist}m · 기록됨)`
      : `안암 12경 [${hint.collectedCount}/${PHOTO_CHALLENGE_COUNT}] · ${hint.landmark.shortName} (${dist}m)`;
    this.#hint.classList.add('on');
  }

  frame(dt: number): void {
    if (this.#flashLeftS > 0) {
      this.#flashLeftS = Math.max(0, this.#flashLeftS - dt);
      if (this.#flashLeftS === 0 && this.#flash) this.#flash.classList.remove('on');
    }
    if (this.#toastLeftS > 0) {
      this.#toastLeftS = Math.max(0, this.#toastLeftS - dt);
      if (this.#toastLeftS === 0 && this.#receipt) this.#receipt.classList.remove('on');
    }
  }

  clear(): void {
    this.#toastLeftS = 0;
    this.#flashLeftS = 0;
    this.#lastToast = null;
    this.#lastHintKey = '';
    this.#flash?.classList.remove('on');
    this.#receipt?.classList.remove('on');
    this.#hint?.classList.remove('on');
  }

  dispose(): void {
    this.clear();
    this.#root?.remove();
    this.#style?.remove();
    this.#root = null;
    this.#style = null;
    this.#flash = null;
    this.#hint = null;
    this.#hintDot = null;
    this.#hintText = null;
    this.#receipt = null;
    this.#receiptMeta = null;
    this.#receiptTime = null;
    this.#receiptTitle = null;
    this.#receiptSub = null;
    this.#stamp = null;
    this.#stampTop = null;
    this.#stampNum = null;
    this.#receiptFootLeft = null;
    this.#receiptReward = null;
    this.#receiptBanner = null;
  }
}
