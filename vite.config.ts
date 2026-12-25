import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import type { AssetEntry } from './src/contracts/assets.ts';

const LICENCES = ['CC0-1.0', 'CC-BY-4.0', 'MIT', 'Apache-2.0', 'OFL-1.1', 'ODbL-1.0', 'CDLA-Permissive-2.0', 'project-original', 'private-reference'];
const NEEDS_CREDIT = ['CC-BY-4.0', 'ODbL-1.0', 'CDLA-Permissive-2.0'];
const manifests = (dir: string): string[] => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? manifests(join(dir, e.name)) : e.name === 'manifest.json' ? [join(dir, e.name)] : []);

/** Merges every manifest.json below public/assets into one list and refuses incomplete or, for the public build, uncleared entries. */
export function readAssets(root: string, publicBuild: boolean): AssetEntry[] {
  const all: AssetEntry[] = [], problems: string[] = [], ids = new Set<string>();
  for (const file of manifests(join(root, 'public/assets'))) {
    const where = relative(root, file), raw: unknown = JSON.parse(readFileSync(file, 'utf8')), list = (Array.isArray(raw) ? raw : (raw as { assets?: unknown }).assets) as AssetEntry[] | undefined;
    if (!Array.isArray(list)) { problems.push(`${where}: expected a list of assets`); continue; }
    for (const a of list) {
      const at = `${where}: ${a.id}`;
      if (!a.id || ids.has(a.id)) problems.push(`${at}: missing or repeated id`);
      ids.add(a.id);
      if (!LICENCES.includes(a.licence)) problems.push(`${at}: unknown licence ${a.licence}`);
      if (!a.author) problems.push(`${at}: no author`);
      if (!a.sourceUrl && a.licence !== 'project-original') problems.push(`${at}: no sourceUrl`);
      if (NEEDS_CREDIT.includes(a.licence) && !a.attribution) problems.push(`${at}: ${a.licence} needs an attribution`);
      if (publicBuild && a.licence === 'private-reference') problems.push(`${at}: not cleared for a public build`);
      const path = join(root, 'public', a.url);
      if (!existsSync(path)) problems.push(`${at}: file ${a.url} is missing`);
      else if (statSync(path).size !== a.bytes || createHash('sha256').update(readFileSync(path)).digest('hex') !== a.sha256) problems.push(`${at}: size or sha256 differs from the file`);
      for (const l of a.lods ?? []) if (!existsSync(join(root, 'public', l.url))) problems.push(`${at}: file ${l.url} is missing`);
      all.push(a);
    }
  }
  if (publicBuild) {
    const worldPath = join(root, 'public/data/world.json');
    if (existsSync(worldPath)) {
      const world = JSON.parse(readFileSync(worldPath, 'utf8')) as { buildings?: { source?: string }[] };
      const uncleared = (world.buildings ?? []).filter((b) => b.source === 'vworld' || b.source === 'survey').length;
      if (uncleared > 0) problems.push(`public/data/world.json: ${uncleared} vworld/survey building(s) not cleared for a public build (rebuild with --without-vworld)`);
    }
  }
  if (problems.length) throw new Error(`Asset manifests have ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  return all;
}
/** The host tells browsers to keep files below assets/ for a year. The hash in the address makes them fetch a file again once it has changed. */
export function addressed(list: readonly AssetEntry[], root: string): AssetEntry[] {
  const hash = (url: string): string => createHash('sha256').update(readFileSync(join(root, 'public', url))).digest('hex'), at = (url: string, sha: string): string => `${url}?v=${sha.slice(0, 10)}`;
  return list.map((a) => ({ ...a, url: at(a.url, a.sha256), ...(a.lods ? { lods: a.lods.map((l) => ({ ...l, url: at(l.url, hash(l.url)) })) } : {}) }));
}
const ID = 'virtual:assets';
const assets = (publicBuild: boolean): Plugin => {
  let root = process.cwd();
  return {
    name: 'anam-assets',
    // The dev server lists public files once, right after this hook, so the decoder must be there by then.
    configResolved(c) { root = c.root; cpSync(join(root, 'node_modules/three/examples/jsm/libs/basis'), join(root, 'public/libs/basis'), { recursive: true }); },
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) { return id === `\0${ID}` ? `export default ${JSON.stringify(addressed(readAssets(root, publicBuild), root))}` : null; },
  };
};
const files = (dir: string, end: RegExp): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name), end) : end.test(e.name) ? [join(dir, e.name)] : []);
/** Smaller files are not worth unpacking. */
const WORTH = 4096;
/**
 * The host sends models and other binary files as they are. In the finished build they are gzipped inside, under their old name, and
 * src/app/assets.ts unpacks them while they arrive. Files that hardly shrink stay plain. The files in public/ are never touched.
 */
const zipped = (): Plugin => {
  let out = '';
  return {
    name: 'anam-zipped', apply: 'build',
    configResolved(c) { out = join(c.root, c.build.outDir); },
    async closeBundle() {
      const dir = join(out, 'assets'); if (!existsSync(dir)) return; let before = 0, after = 0;
      await Promise.all(files(dir, /\.(glb|bin)$/).map(async (f) => { const raw = readFileSync(f); if (raw.length < WORTH || raw[0] === 0x1f && raw[1] === 0x8b) return; const small = await promisify(gzip)(raw, { level: 9 }); before += raw.length; after += Math.min(raw.length, small.length); if (small.length < raw.length * 0.95) writeFileSync(f, small); }));
      if (before) console.log(`models and binary files ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB`);
    },
  };
};
/**
 * The physics engine carries its WebAssembly as four million letters inside the script, which the page has to read, decode and compile in one go.
 * The same bytes lie beside it in the package. As a file of its own the browser compiles them while they arrive. Tests in Node use the package as it is.
 */
const rapierFile = (): Plugin => ({
  name: 'anam-rapier', apply: 'build',
  transform(code, id) {
    if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return null;
    const m = /module_or_path:\w+\.toByteArray\("([A-Za-z0-9+/=]+)"\)\.buffer/.exec(code), wasm = readFileSync(join(dirname(id.split('?')[0]!), 'rapier_wasm3d_bg.wasm'));
    if (!m || !Buffer.from(m[1]!, 'base64').equals(wasm)) throw new Error('rapier3d-compat is packed in another way than expected, look at rapierFile in vite.config.ts');
    const ref = this.emitFile({ type: 'asset', name: 'rapier.wasm', source: wasm });
    return { code: code.slice(0, m.index) + `module_or_path:new URL(import.meta.ROLLUP_FILE_URL_${ref})` + code.slice(m.index + m[0].length), map: null };
  },
});
/**
 * Files the program is cut into. They load side by side, and a change in one building does not make a player load the rest again.
 * Every folder below src/places is found by itself, so a new landmark needs no line here.
 */
const PARTS = [
  { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 30 },
  { name: 'rapier', test: /node_modules[\\/]@dimforge[\\/]/, priority: 30 },
  { name: 'shops', test: /assets-src[\\/]city[\\/]shops[\\/]/, priority: 20 },
  { debugName: 'places', name: (id: string): string | null => { const m = /src[\\/]places[\\/]([^\\/]+)[\\/]/.exec(id); return m ? 'place-' + m[1]!.replaceAll('_', '-') : null; }, priority: 15 },
  { debugName: 'parts of the game', name: (id: string): string | null => /src[\\/](city|actors|gameplay|ui|audio|physics|sim)[\\/]/.exec(id)?.[1] ?? null, priority: 10 },
];
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [assets(mode === 'public'), rapierFile(), zipped()],
  server: { host: '127.0.0.1', port: 5187, strictPort: true, watch: { ignored: ['**/target/**', '**/assets-src/**', '**/devlog/**'] } },
  build: { target: 'esnext', chunkSizeWarningLimit: 1600, rolldownOptions: { output: { codeSplitting: { groups: PARTS } } } },
  worker: { format: 'es' as const },
}));
