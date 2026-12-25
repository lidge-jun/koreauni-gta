/// <reference types="vite/client" />
declare module 'virtual:assets' {
  const assets: readonly import('./contracts/assets.ts').AssetEntry[];
  export default assets;
}
