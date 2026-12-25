import type { Plugin } from 'vite';
export const IDS: readonly string[];
/** The changed source, or null when a file stays as it is. */
export function patch(code: string, id: string): string | null;
export const lane: () => Plugin;
