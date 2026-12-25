export const PATCH: string;
export const FILES: string[];
export function applied(): boolean;
export function merged(): Map<string, string>;
export function wiring(only?: string): { name: string; enforce: 'pre'; load(id: string): string | null };
