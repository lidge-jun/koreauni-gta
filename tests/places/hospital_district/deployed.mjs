/**
 * The public repository holds code only. This plugin lends the running game the asset list and the files of the published build,
 * so that pictures can be taken from a plain checkout. Files land in a cache outside the repository.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const SITE = 'https://koreauni-gta.pages.dev/', CACHE = join(homedir(), '.cache/koreauni-gta/scratch/d1/site/'), root = new URL('../../../', import.meta.url).pathname;
const get = async (path) => { const r = await fetch(SITE + path); if (!r.ok) throw new Error(path + ' returned ' + r.status); return Buffer.from(await r.arrayBuffer()); };
/** Reads the list out of the main script: the first literal that holds entries with a lane. */
async function published() {
  const html = (await get('')).toString(), script = /src="\.?\/?([^"]+\.js)"/.exec(html)[1], code = (await get(script)).toString(), hit = code.search(/\[\{id:.[^,]{1,80},lane:/); if (hit < 0) throw new Error('the published build has no asset list');
  let depth = 0, quote = '', i = hit; for (; i < code.length; i++) { const c = code[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; } if (c === '"' || c === "'" || c === '\x60') quote = c; else if (c === '[' || c === '{') depth++; else if ((c === ']' || c === '}') && --depth === 0) break; }
  return new Function('return ' + code.slice(hit, i + 1))();
}
export async function deployed() {
  const list = (await published()).filter((a) => a.lane !== 'hospital_district' && !a.id.startsWith('hospital_district.')), own = JSON.parse(readFileSync(root + 'public/assets/landmarks/hospital_district/manifest.json', 'utf8')).assets.map((a) => ({ ...a, url: a.url + '?v=' + createHash('sha256').update(readFileSync(root + 'public/' + a.url)).digest('hex').slice(0, 10) })), all = JSON.stringify([...list, ...own]);
  return {
    name: 'hospital-district-deployed-assets', enforce: 'pre', resolveId: (id) => (id === 'virtual:assets' ? '\0deployed-assets' : null), load: (id) => (id === '\0deployed-assets' ? 'export default ' + all : null),
    configureServer(s) {
      s.middlewares.use((q, r, next) => {
        const path = decodeURIComponent((q.url ?? '').split('?')[0]).replace(/^\//, ''); if (!path.startsWith('assets/') || existsSync(root + 'public/' + path)) { next(); return; }
        const at = CACHE + path; (async () => { if (!existsSync(at)) { const b = await get(path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, b); } const b = readFileSync(at); r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); })().catch((e) => { r.statusCode = 502; r.end(String(e)); });
      });
    },
  };
}
