/** Frames drawn behind the curtain once all shaders are there, so that the effects that build on earlier frames have some. */
export const REHEARSAL = 4;
/** Longest time in ms that shaders asked for later may keep the picture hidden. Streets that stream in would otherwise hide it for good. */
export const PATIENCE = 1200;
/** Longest time in ms to wait for one batch of shaders while the picture is hidden, also when a shader is never answered for. A town with a gap is better than none. */
export const LONGEST = 8000;
export interface Stage { /** shaders being compiled */ pending(): number; /** essential starting-view shaders being compiled; defaults to pending() when omitted */ corePending?(): number; /** resolves when all shaders asked for up to now are ready */ settled(): Promise<void>; /** forgets the frames drawn so far */ restart(): void; show(visible: boolean): void; /** whether the streets around the player are there and drawn in full */ around?(): boolean }
/** Longest time in ms that the picture waits for the streets around the player. */
export const AROUND = 5000;
/** A frame that comes later than this many ms after the one before: the computer was asleep. */
const ASLEEP = 10_000;
/** Hides the picture while parts of it are still missing: at the start and after a change of quality. The page keeps running meanwhile. */
export class Curtain {
  private state: 'closed' | 'compiling' | 'rehearsing' | 'open' = 'closed'; private frames = 0; private act = 0; private first: number | null = null; private since = 0; /** closed because of a jump: only the streets around matter, the shaders of the effects are there */ jumped = false; private readonly stage: Stage;
  /** Time in which no frame was drawn because nobody could see the page. Nothing came closer meanwhile, so the limits do not count it. */ private lost = 0; private last: number | null = null; private away = false;
  constructor(stage: Stage) { this.stage = stage; if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { this.away = true; }); }
  get open(): boolean { return this.state === 'open'; }
  close(): void { this.state = 'closed'; this.frames = 0; this.first = null; this.jumped = false; this.act++; this.stage.show(false); }
  /** Call after each drawn frame. now: ms */
  drawn(time: number): void {
    const gap = time - (this.last ?? time); this.last = time; if (this.away || gap > ASLEEP) this.lost += gap; this.away = false; const now = time - this.lost;
    this.frames++; if (this.state === 'compiling' && now - this.since > LONGEST) { this.first ??= this.since; this.rehearse(); return; }
    // The first two frames ask for all shaders of the effects.
    if (this.state === 'closed' && this.frames >= 2) this.compile(now); else if (this.state === 'rehearsing' && this.frames >= REHEARSAL) { this.first ??= now; const late = this.stage.corePending ? this.stage.corePending() : this.stage.pending(); if (!this.jumped && late > 0 && now - this.first < PATIENCE) this.compile(now); else if (this.stage.around?.() === false && now - this.first < AROUND) return; else { this.state = 'open'; this.stage.show(true); } }
  }
  /** The player was put somewhere else, where the streets are not there yet. The effects stay as they are, only what they remember of the old place goes. */
  cover(): void { /* a jump during a jump: the wait for the streets begins anew */ if (this.jumped && this.state === 'rehearsing') this.first = null; if (this.state !== 'open') return; this.first = null; this.jumped = true; this.stage.show(false); this.rehearse(); }
  private compile(now: number): void { this.state = 'compiling'; this.since = now; const act = this.act, on = (): void => { if (act === this.act) this.rehearse(); }; /* an error is reported where it happens and must not leave the screen black */ this.stage.settled().then(on, on); }
  private rehearse(): void { this.act++; this.stage.restart(); this.state = 'rehearsing'; this.frames = 0; }
}
