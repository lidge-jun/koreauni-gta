// Lets review and performance runs use src/render before src/app/main.ts imports it. Remove once the parent has wired it in.
import { fileURLToPath } from 'node:url';
const entry = fileURLToPath(new URL('../module.ts', import.meta.url));
export const wireRender = () => ({
  name: 'wire-render', enforce: 'pre',
  resolveId(id, from) { if (!from?.split('?')[0].endsWith('/src/app/main.ts')) return null; return id === './renderer.ts' ? entry : id === './basic_materials.ts' ? '\0render-materials' : null; },
  load(id) { return id === '\0render-materials' ? 'export { createMaterials as createBasicMaterials } from ' + JSON.stringify(entry) + ';' : null; },
});
