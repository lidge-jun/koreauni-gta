/** Helpers of the medice scenarios. Positions are metres in a building's own frame, heights count from its ground. */
export function tools({ game, shot, page }, site) {
  const at = (x, y, z) => page.evaluate(async ([id, x, y, z]) => {
    const { getSiteFrame } = await import('/src/places/medice/module.ts'), f = getSiteFrame(id);
    return { x: f.ox + x * f.cos + z * f.sin, y: f.y + y, z: f.oz - x * f.sin + z * f.cos };
  }, [site, x, y, z]);
  const pos = async () => (await game('state')).player.position;
  return {
    at, pos,
    async cam(name, a, b, fov = 60) { const p = await at(...a), t = await at(...b); await game('freeCamera', { x: p.x, y: p.y, z: p.z, tx: t.x, ty: t.y, tz: t.z, fov }); await shot(name); await game('freeCamera', null); },
    /** Turns towards a point and holds the walking key until it is reached. */
    async go(x, z, seconds = 12, sprint = false) {
      const t = await at(x, 0, z);
      for (let i = 0; i < seconds * 6; i++) {
        const p = await pos(), d = Math.hypot(t.x - p.x, t.z - p.z); if (d < 0.45) return true;
        await game('look', Math.atan2(-(t.x - p.x), -(t.z - p.z)), -0.1); if (sprint) await game('press', 'sprint', 1); await game('press', 'moveForward', d < 1.2 ? 4 : 10);
      }
      return false;
    },
    /** Starts from a saved game after the opening, so that no mission moves the player. */
    async begin(clockMinutes) {
      const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10000, credits: 20, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
      await game('start', { seed: 1234, clockMinutes, weather: 'clear', save }); await game('step', 8);
    },
    night: (clockMinutes = 1260) => page.evaluate((m) => window.__game.start({ clockMinutes: m, weather: 'clear' }), clockMinutes),
  };
}
