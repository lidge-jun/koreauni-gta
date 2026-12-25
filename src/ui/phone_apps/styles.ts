export const PHONE_APPS_CSS = `/* Anam Phone Apps — zero-slop neutral chrome + KU crimson focus & live signals only. */
#ui.pa-photo-active > .ui,
#ui.pa-photo-active .pa-dock {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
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

:where(.pa-root) button:disabled {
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
  top: 50%;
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

.pa-drawer.docked-beside {
  right: calc(3.4em + 23.6em);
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
  grid-template-columns: repeat(4, 1fr);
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
  gap: 5px;
  min-height: 36px;
  padding: 0 6px;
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

.pa-btn-sec:hover:not(:disabled) {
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

.pa-btn-pri:hover:not(:disabled) {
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
  min-width: 5.5ch;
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

/* ---- Photo Mode Studio Overlay */
.pa-photo-hud {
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

.pa-photo-drag {
  position: absolute;
  inset: 0;
  pointer-events: auto;
  cursor: grab;
}

.pa-photo-drag.dragging {
  cursor: grabbing;
}

.pa-photo-grid {
  position: absolute;
  inset: 4.5%;
  pointer-events: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.pa-photo-grid::before,
.pa-photo-grid::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.pa-photo-grid::before {
  background:
    linear-gradient(to right, transparent 33.2%, rgba(255, 255, 255, 0.12) 33.3%, transparent 33.4%, transparent 66.5%, rgba(255, 255, 255, 0.12) 66.6%, transparent 66.7%);
}

.pa-photo-grid::after {
  background:
    linear-gradient(to bottom, transparent 33.2%, rgba(255, 255, 255, 0.12) 33.3%, transparent 33.4%, transparent 66.5%, rgba(255, 255, 255, 0.12) 66.6%, transparent 66.7%);
}

.pa-photo-top {
  position: absolute;
  left: 1.4em;
  right: 1.4em;
  top: 1.2em;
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
  border-radius: 10px;
  background: var(--pa-dark-bg);
  color: var(--pa-dark-ink);
  border: 1px solid var(--pa-dark-border);
  backdrop-filter: blur(10px);
  pointer-events: auto;
  font-size: 0.88em;
}

.pa-photo-bar {
  position: absolute;
  left: 50%;
  bottom: 1.4em;
  transform: translateX(-50%);
  max-width: calc(100vw - 24px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px 14px;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--pa-dark-bg);
  color: var(--pa-dark-ink);
  border: 1px solid var(--pa-dark-border);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}

.pa-photo-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pa-photo-label {
  font-size: 0.78em;
  color: var(--pa-dark-muted);
  white-space: nowrap;
}

.pa-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  gap: 2px;
}

.pa-seg button {
  min-height: 30px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 0.84em;
  color: var(--pa-dark-muted);
  white-space: nowrap;
}

.pa-seg button:hover {
  color: var(--pa-dark-ink);
}

.pa-seg button[aria-pressed="true"] {
  background: var(--pa-dark-surface-active);
  color: #ffffff;
  font-weight: 600;
}

.pa-shutter {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 15px;
  border-radius: 9px;
  background: #f4f5f3;
  color: #14171a;
  font-size: 0.9em;
  font-weight: 600;
  white-space: nowrap;
}

.pa-shutter:hover {
  background: #ffffff;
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
  border-radius: 7px;
  background: var(--pa-dark-surface);
  color: var(--pa-dark-ink);
  font-size: 0.84em;
  white-space: nowrap;
}

.pa-photo-btn:hover {
  background: var(--pa-dark-surface-active);
}

.pa-photo-hud.ui-hidden .pa-photo-grid,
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
  position: absolute;
  left: 50%;
  top: 4.5em;
  transform: translateX(-50%);
  padding: 7px 14px;
  border-radius: 8px;
  background: var(--pa-dark-bg);
  color: var(--pa-dark-ink);
  border: 1px solid var(--pa-dark-border);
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

  .pa-tab,
  .pa-btn-pri,
  .pa-btn-sec,
  .pa-dock-btn {
    min-height: 40px;
  }

  .pa-photo-bar {
    bottom: 0.75rem;
    padding: 8px 10px;
    gap: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pa-root *,
  .pa-photo-flash {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
`;
