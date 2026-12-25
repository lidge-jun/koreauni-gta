/** What studio.mjs draws. st calls the studio, shot takes a picture. */
export const SHOTS = {
  worker: async ({ st }) => { console.log('worker', JSON.stringify(await st('worker'))); },
  tree: async ({ st, shot }) => {
    await st('stage', { trees: [[2.4, -14, { name: 'treeB', seed: 0.1 }], [2.4, -22, { name: 'treeA', seed: 0.2 }], [2.4, -30, { name: 'treeC', seed: 0.5 }]] }); await st('drive', 'sedan', 2.3, -4, 14); await st('look', -4.5, 2.2, -5.5, 2, 2.9, -14); await st('run', 0.05); await shot('0');
    await st('run', 0.62); await shot('1'); await st('run', 0.2); await shot('2'); await st('run', 1.2); await shot('3'); await st('run', 5); await shot('4');
  },
  lamp: async ({ st, shot }) => {
    await st('stage', { night: 1, props: [['lampPost', 2.6, -14, { yaw: Math.PI / 2 }], ['lampPost', 2.6, -30, { yaw: Math.PI / 2 }]] }); await st('drive', 'sedan', 2.4, -4, 15); await st('look', -7, 3.4, -4, 1.5, 3, -15); await st('run', 0.05); await shot('0'); await st('run', 0.62); await shot('1'); await st('run', 0.45); await shot('2'); await st('run', 1.4); await shot('3');
  },
  hydrant: async ({ st, shot }) => { await st('stage', { props: [['hydrant', 2.6, -14, { yaw: Math.PI / 2 }], ['roadSign', 2.8, -20, { seed: 0.1 }], ['roadSign', 2.8, -26, { seed: 0.4 }]] }); await st('look', -4, 2.2, -8, 2, 1.8, -15); await st('run', 0.05); await shot('0'); await st('drive', 'sedan', 2.4, -4, 13); await st('run', 0.75); await shot('1'); await st('run', 2.5); await shot('2'); },
  clutter: async ({ st, shot }) => { await st('stage', { props: [['aBoard', 2.6, -10, { yaw: 1.2, seed: 0.1 }], ['aBoard', 3.4, -12.5, { yaw: 1.5, seed: 0.9 }], ['table', 3.1, -14.5], ['chair', 2.4, -14.6, { yaw: -1.5, seed: 0.1 }], ['chair', 3.9, -14.4, { yaw: 1.5, seed: 0.3 }], ['trashBin', 2.5, -17], ['cone', 2.1, -8.4], ['cone', 2.2, -19], ['roadSign', 3.6, -9, { yaw: Math.PI, seed: 0.6 }]] }); await st('look', -1.6, 1.9, -7, 3, 0.7, -12.5); await st('run', 0.05); await shot('0'); await st('drive', 'hatchback', 2.7, -2, 13); await st('run', 0.95); await shot('1'); await st('run', 1.8); await shot('2'); },
  merged: async ({ st, shot }) => { await st('stage', { props: [['campusLamp', 2.6, -14, { yaw: Math.PI / 2 }], ['bollard', 2.4, -18], ['bollard', 2.4, -19.4], ['litterBin', 2.9, -22, { yaw: Math.PI / 2 }], ['campusLamp', 3.6, -28, { yaw: Math.PI / 2 }]] }); await st('look', -6, 2.8, -9, 2, 1.8, -17); await st('run', 0.05); await shot('0'); await st('drive', 'sedan', 2.4, -4, 16); await st('run', 1.25); await shot('1'); await st('run', 1.6); await shot('2'); },
  rain: async ({ st, shot }) => { await st('stage', { wet: 1, trees: [[3.4, -18, { seed: 0.1 }]] }); await st('look', -4, 1.8, -16, 0, 0.7, -9); await st('drive', 'sedan', 0, 8, 19); await st('run', 0.9); await shot('0'); },
  swirl: async ({ st, shot }) => { await st('stage', { trees: [-6, -14, -22, -30].flatMap((z, i) => [[3.4, z, { seed: 0.1, name: i % 2 ? 'treeA' : 'treeB' }], [-3.4, z - 3, { seed: 0.4 }]]) }); await st('look', -1.5, 2, 2, 0, 1, -16); await st('drive', 'sedan', 0, 3, 19); await st('run', 1.15); await shot('0'); await st('run', 0.5); await shot('1'); },
};
