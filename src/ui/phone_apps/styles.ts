import { POSTCARD } from './photo_mode.ts';

export const PHONE_APPS_CSS = `/* Anam Phone Apps — zero-slop neutral chrome + KU crimson focus & live signals only. */
#ui.pa-photo-active > .ui,
#ui.pa-photo-active .pa-dock {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* The studio shows its own aim badge, so the general landmark hint would only repeat it. */
#ui.pa-photo-active .pc-hint {
  display: none;
}

.pa-root {
  --pa-bg: #f6f7f6;
  --pa-surface: #ffffff;
  --pa-surface-2: #eceeed;
  --pa-surface-3: #e0e3e2;
  --pa-ink: #14171a;
  --pa-muted: #525a60;
  --pa-border: #cfd5d6;
  --pa-border-strong: #1c2024;
  --pa-crimson: #8b1029;
  --pa-crimson-soft: rgba(139, 16, 41, 0.1);
  --pa-dark-bg: rgba(16, 18, 21, 0.88);
  --pa-dark-surface: rgba(255, 255, 255, 0.1);
  --pa-dark-surface-active: rgba(255, 255, 255, 0.2);
  --pa-dark-ink: #f4f5f3;
  --pa-dark-muted: rgba(244, 245, 243, 0.72);
  --pa-dark-border: rgba(255, 255, 255, 0.16);
  --pa-radius: 14px;
  --pa-radius-sm: 8px;

  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
  font: 400 clamp(13px, calc(10px + 0.34vw), 16px)/1.45 "Plex KR", "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  color: var(--pa-ink);
  word-break: keep-all;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}

.pa-root *,
.pa-root *::before,
.pa-root *::after {
  box-sizing: border-box;
  margin: 0;
}

:where(.pa-root) button,
:where(.pa-root) input {
  font: inherit;
  color: inherit;
}

:where(.pa-root) button {
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
  text-align: left;
  transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease, transform 120ms ease, opacity 160ms ease;
}

:where(.pa-root) button:active:not(:disabled) {
  transform: scale(0.985);
}

:where(.pa-root) button:disabled,
:where(.pa-root) button[aria-disabled="true"] {
  opacity: 0.48;
  cursor: not-allowed;
}

.pa-root :focus {
  outline: none;
}

.pa-root :focus-visible {
  outline: 2px solid var(--pa-crimson);
  outline-offset: 2px;
}

.pa-root svg {
  display: block;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.pa-root kbd {
  display: inline-grid;
  place-items: center;
  min-width: 1.5em;
  padding: 0.1em 0.38em;
  border-radius: 4px;
  font: 700 0.84em/1.2 "Nanum Coding", monospace;
  background: var(--pa-surface-2);
  color: var(--pa-ink);
}

/* ---- Dedicated quick dock trigger (visible only while playing) */
.pa-dock {
  position: absolute;
  right: 1.4em;
  top: 28%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 5px;
  border-radius: 12px;
  background: var(--pa-dark-bg);
  border: 1px solid var(--pa-dark-border);
  backdrop-filter: blur(10px);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease, transform 180ms ease;
}

.pa-dock.on {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

/* Beside the interface of the game the buttons lie in one row right below its ledger, so the slips have all the height under them.
   --hud-em and --hud-gap are the font size and the margin of src/ui/ui.css, which also keeps this row free (--dock). */
#ui:has(> .ui) .pa-dock {
  --hud-em: clamp(14px, calc(9px + 0.47vw), 26px);
  --hud-gap: calc(1.5 * var(--hud-em));
  top: calc(var(--hud-gap) + 2.8 * var(--hud-em));
  right: var(--hud-gap);
  bottom: auto;
  flex-direction: row;
  transform: none;
}

#ui:has(> .ui.large) .pa-dock {
  --hud-em: clamp(16px, calc(11px + 0.52vw), 30px);
}

/* A pursuit opens the warning notice below the ledger. */
#ui:has(.notice.on) .pa-dock {
  top: calc(var(--hud-gap) + 14.4 * var(--hud-em));
}

/* Cards that take this corner for a few seconds, and maps and cards that wait for an answer. K and the phone key still work. */
#ui:has(.pc-receipt.on, .ccx-card, .verdict.on, .ccx-panel, .cst-map, .cq-root) .pa-dock {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.pa-dock-btn {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 11px;
  border-radius: 8px;
  color: var(--pa-dark-ink);
  font-size: 0.9em;
  font-weight: 500;
  white-space: nowrap;
}

.pa-dock-btn:hover {
  background: var(--pa-dark-surface);
}

.pa-dock-btn svg {
  width: 17px;
  height: 17px;
}

.pa-dock-btn kbd {
  background: rgba(255, 255, 255, 0.14);
  color: var(--pa-dark-ink);
  font-size: 0.78em;
}

.pa-badge {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--pa-crimson);
  color: #ffffff;
  font-size: 0.76em;
  font-weight: 600;
  line-height: 1;
}

.pa-badge[hidden] {
  display: none;
}

/* ---- Lightweight 1-line Everytime toast */
.pa-eta-toast {
  position: absolute;
  left: 50%;
  top: 5.4em;
  transform: translate(-50%, -10px);
  max-width: min(36em, calc(100vw - 24px));
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 13px;
  border-radius: 10px;
  background: var(--pa-surface);
  color: var(--pa-ink);
  border: 1px solid var(--pa-border-strong);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 200ms ease, transform 220ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.pa-eta-toast.on {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translate(-50%, 0);
}

.pa-eta-toast-main {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
}

.pa-eta-tag {
  flex: none;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--pa-crimson-soft);
  color: var(--pa-crimson);
  font-size: 0.8em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-eta-toast-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.pa-eta-toast-key {
  flex: none;
  font-size: 0.82em;
  color: var(--pa-muted);
  white-space: nowrap;
}

.pa-icon-close {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  color: var(--pa-muted);
}

.pa-icon-close:hover {
  background: var(--pa-surface-2);
  color: var(--pa-ink);
}

.pa-icon-close svg {
  width: 15px;
  height: 15px;
}

/* ---- Anam FM Radio mini toast */
.pa-radio-toast {
  position: absolute;
  left: 50%;
  bottom: 6.2em;
  transform: translate(-50%, 10px);
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(30em, calc(100vw - 24px));
  padding: 9px 14px;
  border-radius: 10px;
  background: var(--pa-dark-bg);
  color: var(--pa-dark-ink);
  border: 1px solid var(--pa-dark-border);
  backdrop-filter: blur(10px);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 200ms ease, transform 220ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.pa-radio-toast.on {
  opacity: 1;
  visibility: visible;
  transform: translate(-50%, 0);
}

.pa-radio-freq {
  flex: none;
  font: 700 0.86em/1 "Nanum Coding", monospace;
  padding: 4px 7px;
  border-radius: 5px;
  background: var(--pa-dark-surface);
  color: var(--pa-dark-ink);
}

.pa-radio-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.pa-radio-meta strong {
  font-size: 0.94em;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pa-radio-meta span {
  font-size: 0.82em;
  color: var(--pa-dark-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pa-radio-vol {
  flex: none;
  display: flex;
  align-items: center;
  gap: 7px;
  padding-left: 10px;
  border-left: 1px solid var(--pa-dark-border);
}

.pa-radio-vol-track {
  width: 52px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.2);
  overflow: hidden;
}

.pa-radio-vol-fill {
  display: block;
  height: 100%;
  background: #f4f5f3;
  transform-origin: left center;
}

.pa-radio-vol-num {
  min-width: 3.1ch;
  text-align: right;
  font: 600 0.82em/1 "Nanum Coding", monospace;
  color: var(--pa-dark-muted);
}

/* ---- Smartphone Apps Drawer */
.pa-drawer {
  position: absolute;
  right: 2.2em;
  top: 50%;
  transform: translateY(-50%) scale(0.985);
  width: min(25.5em, calc(100vw - 24px));
  height: min(44em, calc(100dvh - 36px));
  display: flex;
  flex-direction: column;
  background: var(--pa-bg);
  border: 1px solid var(--pa-border-strong);
  border-radius: 18px;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease, transform 200ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

/* The phone is 22.5em wide and stands 3.4em from the edge, measured in the font size of src/ui/ui.css, which grows further than the one here. */
.pa-drawer.docked-beside {
  --hud-em: clamp(14px, calc(9px + 0.47vw), 26px);
  right: calc(26.9 * var(--hud-em));
  width: min(25.5em, calc(100vw - 26.9 * var(--hud-em) - 12px));
}

#ui:has(> .ui.large) .pa-drawer.docked-beside {
  --hud-em: clamp(16px, calc(11px + 0.52vw), 30px);
}

.pa-drawer.on {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translateY(-50%) scale(1);
}

.pa-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px 10px;
  background: var(--pa-surface);
  border-bottom: 1px solid var(--pa-border);
  flex: none;
}

.pa-drawer-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.pa-drawer-title h2 {
  font-size: 1.04em;
  font-weight: 600;
  text-wrap: balance;
}

.pa-drawer-clock {
  font: 600 0.86em/1 "Nanum Coding", monospace;
  color: var(--pa-muted);
}

.pa-tabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 3px;
  padding: 5px;
  background: var(--pa-surface-2);
  border-bottom: 1px solid var(--pa-border);
  flex: none;
}

.pa-tab {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 36px;
  padding: 0 2px;
  border-radius: 8px;
  font-size: 0.88em;
  font-weight: 500;
  color: var(--pa-muted);
  white-space: nowrap;
}

.pa-tab:hover {
  color: var(--pa-ink);
  background: rgba(20, 23, 26, 0.05);
}

.pa-tab[aria-selected="true"] {
  background: var(--pa-surface);
  color: var(--pa-ink);
  font-weight: 600;
  border: 1px solid var(--pa-border);
}

.pa-tab svg {
  width: 15px;
  height: 15px;
}

/* Five tabs leave no room beside the label, so the count sits on the corner of the icon. */
.pa-tab .pa-badge {
  position: absolute;
  top: 1px;
  left: 1px;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
}

.pa-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 13px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-width: thin;
  scrollbar-color: #98a0a5 transparent;
}

/* ---- Everytime Feed Tab */
.pa-filter-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.pa-chip {
  min-height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 0.84em;
  color: var(--pa-muted);
  background: var(--pa-surface-2);
  border: 1px solid transparent;
}

.pa-chip:hover {
  background: var(--pa-surface-3);
  color: var(--pa-ink);
}

.pa-chip[aria-pressed="true"] {
  background: var(--pa-ink);
  color: #ffffff;
  font-weight: 600;
}

.pa-post-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pa-card {
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
  border-radius: 10px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pa-post-btn {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pa-card.pa-clickable:hover {
  background: var(--pa-surface-2);
}

.pa-post-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.8em;
  color: var(--pa-muted);
}

.pa-post-meta-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pa-board-label {
  font-weight: 600;
  color: var(--pa-ink);
}

.pa-new-mark {
  color: var(--pa-crimson);
  font-weight: 600;
}

.pa-post-title {
  font-size: 0.98em;
  font-weight: 600;
  line-height: 1.35;
  text-wrap: pretty;
}

.pa-post-body {
  font-size: 0.9em;
  color: var(--pa-muted);
  line-height: 1.48;
  text-wrap: pretty;
}

.pa-post-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.82em;
  color: var(--pa-muted);
  padding-top: 2px;
}

.pa-stats {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pa-stat-like {
  color: var(--pa-crimson);
  font-weight: 600;
}

.pa-detail-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pa-btn-sec {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
  font-size: 0.88em;
  font-weight: 500;
  color: var(--pa-ink);
  white-space: nowrap;
}

.pa-btn-sec:hover:not(:disabled, [aria-disabled="true"]) {
  background: var(--pa-surface-2);
}

.pa-btn-sec[aria-pressed="true"] {
  border-color: var(--pa-crimson);
  color: var(--pa-crimson);
  background: var(--pa-crimson-soft);
  font-weight: 600;
}

.pa-btn-pri {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 14px;
  border-radius: 8px;
  background: var(--pa-ink);
  color: #ffffff;
  font-size: 0.9em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-btn-pri:hover:not(:disabled, [aria-disabled="true"]) {
  background: #2b3136;
}

.pa-comments {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--pa-border);
}

.pa-comment {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--pa-surface-2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pa-comment-head {
  display: flex;
  justify-content: space-between;
  font-size: 0.8em;
  color: var(--pa-muted);
}

.pa-comment-head strong {
  color: var(--pa-ink);
  font-weight: 600;
}

.pa-comment-form {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}

.pa-input {
  flex: 1;
  min-width: 0;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--pa-border);
  background: var(--pa-surface);
  font-size: 0.9em;
}

/* ---- AnamCar Tab */
.pa-summary-strip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
}

.pa-summary-strip small {
  display: block;
  font-size: 0.8em;
  color: var(--pa-muted);
}

.pa-summary-strip strong {
  font-size: 1.02em;
  font-weight: 600;
}

.pa-fleet-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pa-fleet-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 10px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
}

.pa-fleet-row strong {
  font-size: 0.96em;
  font-weight: 600;
}

.pa-fleet-row p {
  font-size: 0.82em;
  color: var(--pa-muted);
}

.pa-fleet-spec {
  font: 500 0.78em/1.2 "Nanum Coding", monospace;
  color: var(--pa-muted);
}

.pa-status-msg {
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--pa-surface-2);
  font-size: 0.86em;
  color: var(--pa-ink);
}

.pa-status-msg.err {
  background: var(--pa-crimson-soft);
  color: var(--pa-crimson);
  font-weight: 500;
}

.pa-meter {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--pa-surface-2);
  overflow: hidden;
}

.pa-meter-fill {
  display: block;
  height: 100%;
  background: var(--pa-ink);
}

.pa-meter-fill.warn {
  background: var(--pa-crimson);
}

/* ---- Photo Tab */
.pa-gallery {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}

.pa-shot {
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
  border-radius: 10px;
  overflow: hidden;
}

.pa-shot img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  background: #14171a;
}

.pa-shot-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  font-size: 0.84em;
}

.pa-shot-foot a {
  color: var(--pa-ink);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}

/* ---- Radio Tab */
.pa-station-row {
  width: 100%;
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 2px 10px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--pa-surface);
  border: 1px solid var(--pa-border);
}

.pa-station-row:hover {
  background: var(--pa-surface-2);
}

.pa-station-row[aria-checked="true"] {
  background: var(--pa-surface-2);
  border-color: var(--pa-border-strong);
}

.pa-station-freq {
  font: 700 0.82em/1 "Nanum Coding", monospace;
  color: var(--pa-muted);
  min-width: 8ch;
}

.pa-station-row[aria-checked="true"] .pa-station-freq {
  color: var(--pa-crimson);
}

.pa-station-row strong {
  font-size: 0.94em;
  font-weight: 600;
}

.pa-station-row small {
  grid-column: 2 / 4;
  font-size: 0.82em;
  color: var(--pa-muted);
}

.pa-slider-row {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 10px;
  align-items: center;
}

.pa-slider {
  width: 100%;
  accent-color: var(--pa-ink);
  cursor: pointer;
}

.pa-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--pa-muted);
  font-size: 0.9em;
  line-height: 1.5;
}

/* ---- Campus Tab. The drawer takes the ivory, ink and crimson of the codex and the postcard while it is shown. */
.pa-drawer[data-tab="campus"] {
  --pa-bg: #f6f1e7;
  --pa-surface: #f6f1e7;
  --pa-surface-2: #ece4d4;
  --pa-ink: #1a1715;
  --pa-muted: #5c544c;
  --pa-border: rgba(26, 23, 21, 0.24);
  --pa-border-strong: #1a1715;
  --pa-crimson: #8b0029;
  color: var(--pa-ink);
}

.pa-campus {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pa-campus section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pa-campus section + section {
  padding-top: 12px;
  border-top: 1px solid var(--pa-ink);
}

.pa-campus h3 {
  padding-bottom: 2px;
  font-size: 1.12em;
  font-weight: 600;
}

.pa-campus h4 {
  font-size: 0.92em;
  font-weight: 600;
}

.pa-campus-now,
.pa-campus-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pa-campus-now {
  justify-content: flex-start;
}

.pa-campus-clock {
  font: 700 2.1em/1.1 "Nanum Coding", monospace;
  letter-spacing: -0.04em;
}

.pa-campus-sky {
  flex: 1;
  font-weight: 600;
  color: var(--pa-crimson);
}

.pa-campus-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  font-size: 0.92em;
  white-space: nowrap;
}

.pa-campus-switch i {
  width: 14px;
  height: 14px;
  border: 1px solid var(--pa-ink);
}

.pa-campus-switch[aria-checked="true"] {
  font-weight: 600;
}

.pa-campus-switch[aria-checked="true"] i {
  background: var(--pa-crimson);
  border-color: var(--pa-crimson);
  box-shadow: inset 0 0 0 2px var(--pa-bg);
}

.pa-campus-notice {
  font-size: 0.86em;
  color: var(--pa-crimson);
}

/* The live region stays in the page, so a screen reader hears the notice when it appears. */
.pa-campus-notice:empty {
  position: absolute;
}

.pa-campus-picks {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: 6px;
}

.pa-campus-pick {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 4px 2px;
  border: 1px solid rgba(26, 23, 21, 0.4);
  border-radius: 2px;
  font-size: 0.9em;
  line-height: 1.3;
  text-align: center;
  white-space: nowrap;
}

.pa-campus-pick small {
  font: 400 0.88em/1.2 "Nanum Coding", monospace;
  color: var(--pa-muted);
}

.pa-campus-pick:hover:not(:disabled) {
  border-color: var(--pa-crimson);
  color: var(--pa-crimson);
}

.pa-campus-pick[aria-pressed="true"],
.pa-campus-pick[aria-pressed="true"]:hover:not(:disabled) {
  background: var(--pa-ink);
  border-color: var(--pa-ink);
  color: var(--pa-bg);
  font-weight: 600;
}

.pa-campus-pick[aria-pressed="true"] small {
  color: var(--pa-bg);
}

.pa-campus-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pa-campus-row + .pa-campus-row {
  padding-top: 8px;
  border-top: 1px solid var(--pa-border);
}

.pa-campus-line > span {
  font-size: 0.86em;
  color: var(--pa-muted);
}

.pa-campus-line > .pa-campus-count {
  font: 700 1em/1.2 "Nanum Coding", monospace;
  color: var(--pa-ink);
  white-space: nowrap;
}

.pa-campus-track {
  height: 7px;
  border: 1px solid var(--pa-ink);
}

.pa-campus-track i {
  display: block;
  height: 100%;
  background: var(--pa-crimson);
  transform: scaleX(0);
  transform-origin: left center;
}

.pa-campus-note {
  font-size: 0.86em;
  color: var(--pa-muted);
}

.pa-campus-note:empty {
  display: none;
}

.pa-campus-open {
  flex: none;
  min-height: 32px;
  padding: 0 12px;
  border-radius: 2px;
  background: var(--pa-crimson);
  color: var(--pa-bg);
  font-size: 0.86em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-campus-open:hover:not(:disabled) {
  background: var(--pa-ink);
}

/* ---- Photo Mode Studio Overlay */
.pa-photo-hud {
  --pm-mat: 0px;
  --pm-band: 0px;
  --pm-panel: rgba(26, 23, 21, 0.9);
  --pm-ivory: #f6f1e7;
  --pm-muted: rgba(246, 241, 231, 0.72);
  --pm-line: rgba(246, 241, 231, 0.26);

  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease;
}

.pa-photo-hud.on {
  opacity: 1;
  visibility: visible;
}

.pa-photo-hud.postcard {
  --pm-mat: ${POSTCARD.mat}vmin;
  --pm-band: ${POSTCARD.band}vmin;
}

.pa-photo-hud :focus-visible {
  outline-color: var(--pm-ivory);
}

.pa-photo-drag {
  position: absolute;
  inset: 0;
  pointer-events: auto;
  cursor: grab;
}

.pa-photo-drag.dragging {
  cursor: grabbing;
}

.pa-pm-tone {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

/* Rule of thirds. Drawn in the page only, so it never reaches a saved picture. */
.pa-pm-grid {
  position: absolute;
  inset: var(--pm-mat) var(--pm-mat) var(--pm-band);
  display: none;
  pointer-events: none;
}

.pa-pm-grid.on {
  display: block;
}

.pa-pm-grid::before,
.pa-pm-grid::after {
  content: "";
  position: absolute;
  border: 0 solid rgba(246, 241, 231, 0.52);
  filter: drop-shadow(0 0 1px rgba(26, 23, 21, 0.6));
}

.pa-pm-grid::before {
  inset: 0 33.3333%;
  border-width: 0 1px;
}

.pa-pm-grid::after {
  inset: 33.3333% 0;
  border-width: 1px 0;
}

/* Same sizes as drawPostcardFrame() in photo_mode.ts */
.pa-pm-postcard {
  position: absolute;
  inset: 0;
  display: none;
  overflow: hidden;
  pointer-events: none;
}

.pa-pm-postcard.on {
  display: block;
}

.pa-pm-window {
  position: absolute;
  inset: var(--pm-mat) var(--pm-mat) var(--pm-band);
  box-shadow: 0 0 0 100vmax ${POSTCARD.ivory};
}

.pa-pm-window::after {
  content: "";
  position: absolute;
  inset: -${POSTCARD.keyline}vmin;
  border: 1px solid ${POSTCARD.crimson};
}

.pa-pm-caption {
  position: absolute;
  left: var(--pm-mat);
  right: var(--pm-mat);
  bottom: 0;
  height: calc(var(--pm-band) - ${POSTCARD.keyline}vmin);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1em;
  font: 600 max(${POSTCARD.minCaptionPx}px, ${POSTCARD.caption}vmin)/1.2 ${POSTCARD.font};
  white-space: nowrap;
  color: ${POSTCARD.ink};
}

.pa-pm-credit {
  color: ${POSTCARD.crimson};
}

.pa-pm-place {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pa-pm-center {
  position: absolute;
  left: 50%;
  top: calc(var(--pm-mat) + 4.6em);
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 24px);
  pointer-events: none;
}

.pa-pm-aim {
  display: none;
  padding: 6px 14px;
  border: 1px solid #f6f1e7;
  border-radius: 2px;
  background: #8b0029;
  color: #f6f1e7;
  font-size: 0.9em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-pm-aim.on {
  display: block;
}

.pa-pm-aim.done {
  border-color: #1a1715;
  background: #f6f1e7;
  color: #1a1715;
}

.pa-photo-top {
  position: absolute;
  left: calc(var(--pm-mat) + 1.4em);
  right: calc(var(--pm-mat) + 1.4em);
  top: calc(var(--pm-mat) + 1.2em);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
}

.pa-photo-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  border-radius: 2px;
  background: var(--pm-panel);
  color: var(--pm-ivory);
  border: 1px solid var(--pm-line);
  pointer-events: auto;
  font-size: 0.88em;
}

.pa-photo-bar {
  position: absolute;
  left: 50%;
  bottom: calc(var(--pm-band) + 1.4em);
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100vw - 2 * var(--pm-mat) - 24px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px 14px;
  padding: 10px 14px;
  border-radius: 2px;
  background: var(--pm-panel);
  color: var(--pm-ivory);
  border: 1px solid var(--pm-line);
  pointer-events: auto;
}

.pa-photo-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pa-photo-label {
  font-size: 0.78em;
  color: var(--pm-muted);
  white-space: nowrap;
}

.pa-seg {
  display: inline-flex;
  border: 1px solid var(--pm-line);
  border-radius: 2px;
}

.pa-seg button {
  min-height: 30px;
  padding: 0 9px;
  font-size: 0.84em;
  color: var(--pm-muted);
  white-space: nowrap;
}

.pa-seg button + button {
  border-left: 1px solid var(--pm-line);
}

.pa-seg button:hover {
  color: var(--pm-ivory);
}

.pa-seg button[aria-pressed="true"] {
  background: var(--pm-ivory);
  color: #1a1715;
  font-weight: 600;
}

.pa-photo-hud kbd {
  margin-left: 5px;
  padding: 0;
  min-width: 0;
  background: none;
  color: inherit;
  opacity: 0.72;
}

.pa-photo-hud .pa-slider {
  width: 84px;
  accent-color: var(--pm-ivory);
}

.pa-shutter {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 15px;
  border: 1px solid #8b0029;
  border-radius: 2px;
  background: #8b0029;
  color: #f6f1e7;
  font-size: 0.9em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-shutter:hover {
  background: #a10a35;
}

.pa-shutter svg {
  width: 17px;
  height: 17px;
}

.pa-btn-pri svg,
.pa-btn-sec svg,
.pa-photo-btn svg {
  width: 16px;
  height: 16px;
}

.pa-photo-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--pm-line);
  border-radius: 2px;
  color: var(--pm-ivory);
  font-size: 0.84em;
  white-space: nowrap;
}

.pa-photo-btn:hover {
  background: rgba(246, 241, 231, 0.14);
}

/* The grid and the postcard stay, because they belong to the composition. */
.pa-photo-hud.ui-hidden .pa-pm-aim,
.pa-photo-hud.ui-hidden .pa-photo-bar,
.pa-photo-hud.ui-hidden .pa-photo-top-info {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.pa-photo-flash {
  position: absolute;
  inset: 0;
  background: #ffffff;
  opacity: 0;
  pointer-events: none;
}

.pa-photo-flash.on {
  animation: pa-flash 220ms ease-out;
}

@keyframes pa-flash {
  from { opacity: 0.82; }
  to { opacity: 0; }
}

.pa-photo-saved {
  padding: 7px 14px;
  border-radius: 2px;
  background: var(--pm-panel);
  color: var(--pm-ivory);
  border: 1px solid var(--pm-line);
  font-size: 0.88em;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease;
}

.pa-photo-saved.on {
  opacity: 1;
  visibility: visible;
}

/* ---- Responsive breakpoints (tablet & mobile) */
@media (max-width: 960px) {
  .pa-dock {
    top: auto;
    right: 0.85rem;
    bottom: 5.5rem;
    transform: none;
  }

  .pa-drawer,
  .pa-drawer.docked-beside {
    left: 0.75rem;
    right: 0.75rem;
    top: auto;
    bottom: 0.75rem;
    width: auto;
    height: min(76dvh, 580px);
    transform: translateY(10px);
  }

  .pa-drawer.on,
  .pa-drawer.docked-beside.on {
    transform: translateY(0);
  }

  /* No room beside the phone: the tabs lie below it, and a press on one opens its page as a sheet over the phone. */
  #ui .pa-drawer.docked-beside {
    width: auto;
    right: 0.75rem;
  }

  .pa-drawer.docked-beside:not(.expanded) {
    height: auto;
  }

  .pa-drawer.docked-beside:not(.expanded) .pa-drawer-head,
  .pa-drawer.docked-beside:not(.expanded) .pa-body {
    display: none;
  }

  .pa-drawer.docked-beside:not(.expanded) .pa-tab[aria-selected="true"] {
    border-color: transparent;
    background: none;
    color: var(--pa-muted);
    font-weight: 500;
  }

  #ui:has(.pa-drawer.docked-beside.on) .phone {
    top: 0.75rem;
    right: auto;
    left: 50%;
    width: min(22.5em, calc(100vw - 1.5rem));
    height: min(43em, calc(100dvh - 2.25rem - 52px));
    transform: translateX(-50%);
  }

  .pa-tab,
  .pa-btn-pri,
  .pa-btn-sec,
  .pa-chip,
  .pa-dock-btn {
    min-height: 40px;
  }

  .pa-icon-close {
    width: 40px;
    height: 40px;
  }

  .pa-photo-bar {
    bottom: calc(var(--pm-band) + 0.75rem);
    padding: 8px 10px;
    gap: 8px;
  }
}

/* From here down src/ui/ui.css has a narrower margin. */
@media (max-width: 900px) {
  #ui:has(> .ui) .pa-dock {
    --hud-gap: var(--hud-em);
  }
}

/* The info line wraps here, so the badge moves below it. */
@media (max-width: 600px) {
  .pa-pm-center {
    top: calc(var(--pm-mat) + 7.4em);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pa-root *,
  .pa-photo-flash {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}

/* ---- The phone camera uses the whole view, so nothing of the apps may cover it. */
#ui:has(.ui.shooting) .pa-eta-toast,
#ui:has(.ui.shooting) .pa-drawer,
#ui:has(.ui.shooting) .pa-dock {
  display: none;
}
`;
