import type { Services } from '../contracts/loop.ts';
import { TOPICS, type TopicName } from './board_lines.ts';
import { clock } from './format.ts';

export interface Reply { who: string; text: string; at: string }
export interface Post { id: number; topic: TopicName; title: string; body: string; at: string; likes: number; liked: boolean; replies: Reply[]; read: boolean }
interface Growing { post: Post; /** seconds until the next one */ wait: number; left: string[]; likes: number; likeS: number }
interface Facts { n?: number | string; title?: string; /** Overrides the place of the player. */ place?: string }
const KEEP = 40, QUIET_S = 6;

/** Anonymous campus board. Posts come from what the player just did; replies and likes keep arriving while anyone looks at it. */
export class Board {
  readonly posts: Post[] = []; version = 0; onPost: (p: Post) => void = () => {};
  readonly #s: Services; readonly #place: () => string; #rng: () => number; #next = 1; #t = 0; #last = -99; #idle = 40; #growing: Growing[] = []; #waiting: { topic: TopicName; facts: Facts; at: number }[] = []; readonly #rested = new Map<TopicName, number>(); readonly #turn = new Map<TopicName, number>(); #weather = ''; #hour = -1;
  constructor(s: Services, place: () => string) { this.#s = s; this.#place = place; this.#rng = s.random('ui.board'); }
  get unread(): number { let n = 0; for (const p of this.posts) if (!p.read) n++; return n; }
  /** Something happened. A topic that was just discussed is left alone. */
  about(topic: TopicName, facts: Facts = {}, delayS = 1.5): void {
    if (this.#t < (this.#rested.get(topic) ?? 0)) return; this.#rested.set(topic, this.#t + TOPICS[topic].rest);
    // The place is where it happened, even when the post is written a moment later.
    this.#waiting.push({ topic, facts: { place: this.#place(), ...facts }, at: this.#t + delayS }); if (this.#waiting.length > 5) this.#waiting.shift();
  }
  #write(topic: TopicName, facts: Facts): void {
    const all = TOPICS[topic], turn = this.#turn.get(topic) ?? Math.floor(this.#rng() * all.posts.length), [title, body] = all.posts[turn % all.posts.length], fill = (v: string): string => v.replace(/\{(\w+)\}/g, (_m, k: string) => String(facts[k as keyof Facts] ?? '')); this.#turn.set(topic, turn + 1);
    const replies: string[] = all.replies.map(fill); for (let i = replies.length - 1; i > 0; i--) { const j = Math.floor(this.#rng() * (i + 1)); [replies[i], replies[j]] = [replies[j], replies[i]]; }
    const post: Post = { id: this.#next++, topic, title: fill(title), body: fill(body), at: clock(this.#s.environment.clockMinutes), likes: 0, liked: false, replies: [], read: false };
    this.posts.unshift(post); if (this.posts.length > KEEP) { const old = this.posts.pop()!; this.#growing = this.#growing.filter((g) => g.post !== old); }
    this.#growing.push({ post, wait: 2.5 + this.#rng() * 3, left: replies.slice(0, 2 + Math.floor(this.#rng() * (replies.length - 1))), likes: 3 + Math.floor(this.#rng() ** 2 * 90), likeS: 1 }); this.#last = this.#t; this.version++; this.onPost(post);
  }
  /** Runs behind menus too, so the phone fills while it is open. */
  tick(dt: number, playing: boolean): void {
    this.#t += dt; const { environment: e } = this.#s;
    if (this.#waiting.length && this.#t - this.#last > QUIET_S) { const i = this.#waiting.findIndex((w) => w.at <= this.#t); if (i >= 0) { const [w] = this.#waiting.splice(i, 1); this.#write(w.topic, w.facts); } }
    if (playing) {
      const hour = Math.floor(e.clockMinutes / 60); if (hour !== this.#hour) { const first = this.#hour === -1; this.#hour = hour; const topic = hour === 8 || hour === 9 ? 'morning' : hour === 12 ? 'lunch' : hour < 5 || hour === 23 ? 'night' : null; if (topic) this.about(topic, {}, first ? 6 : 2); else if (first) this.about('idle', {}, 6); }
      if (e.weather !== this.#weather) { this.#weather = e.weather; if (e.weather === 'rain') this.about('rain', {}, 8); }
      this.#idle -= dt; if (this.#idle <= 0) { this.#idle = 90 + this.#rng() * 60; this.about('idle'); }
    }
    let changed = false;
    for (const g of this.#growing) {
      g.wait -= dt; g.likeS -= dt;
      if (g.wait <= 0 && g.left.length) { const n = g.post.replies.length + 1; g.post.replies.push({ who: `익명${n}`, text: g.left.shift()!, at: clock(e.clockMinutes) }); g.wait = 4 + this.#rng() * 9; changed = true; }
      if (g.likeS <= 0 && g.likes > 0) { const n = Math.min(g.likes, 1 + Math.floor(this.#rng() * 4)); g.likes -= n; g.post.likes += n; g.likeS = 1.5 + this.#rng() * 2.5; changed = true; }
    }
    if (changed) { this.version++; this.#growing = this.#growing.filter((g) => g.left.length > 0 || g.likes > 0); }
  }
  /** The list has been looked at. */
  seen(): void { if (this.unread) { for (const p of this.posts) p.read = true; this.version++; } }
  like(p: Post): void { p.liked = !p.liked; p.likes += p.liked ? 1 : -1; this.version++; }
  clear(): void { this.posts.length = 0; this.#growing = []; this.#waiting = []; this.#rested.clear(); this.#turn.clear(); this.#t = 0; this.#last = -99; this.#idle = 40; this.#hour = -1; this.#weather = ''; this.#rng = this.#s.random('ui.board'); this.version++; }
}
