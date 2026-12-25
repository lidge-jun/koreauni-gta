/* tslint:disable */
/* eslint-disable */

export class Sim {
    free(): void;
    [Symbol.dispose](): void;
    static abi_version(): number;
    static archetype_hash(): number;
    commands_ptr(): number;
    curr_ptr(): number;
    escape(): number;
    events_ptr(): number;
    last_error(): string;
    /**
     * False when the file is unusable. last_error() then names the reason.
     */
    load_nav(bytes: Uint8Array | number[]): boolean;
    constructor(seed: number, max_agents: number, max_obstacles: number, max_commands: number);
    obstacles_ptr(): number;
    prev_ptr(): number;
    pursuers(): number;
    /**
     * 0 none, 1 suspicious, 2 chasing, 3 searching.
     */
    pursuit_state(): number;
    reset(seed: number): void;
    state_hash(): number;
    /**
     * Returns the number of events, or 0xffffffff when the call itself is wrong.
     */
    step(tick: number, dt: number, obstacles: number, commands: number): number;
    warning(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_sim_free: (a: number, b: number) => void;
    readonly sim_abi_version: () => number;
    readonly sim_archetype_hash: () => number;
    readonly sim_commands_ptr: (a: number) => number;
    readonly sim_curr_ptr: (a: number) => number;
    readonly sim_escape: (a: number) => number;
    readonly sim_events_ptr: (a: number) => number;
    readonly sim_last_error: (a: number) => [number, number];
    readonly sim_load_nav: (a: number, b: number, c: number) => number;
    readonly sim_new: (a: number, b: number, c: number, d: number) => number;
    readonly sim_obstacles_ptr: (a: number) => number;
    readonly sim_prev_ptr: (a: number) => number;
    readonly sim_pursuers: (a: number) => number;
    readonly sim_pursuit_state: (a: number) => number;
    readonly sim_reset: (a: number, b: number) => void;
    readonly sim_state_hash: (a: number) => number;
    readonly sim_step: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly sim_warning: (a: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
