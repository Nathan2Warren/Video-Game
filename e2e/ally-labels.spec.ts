import { expect, test } from './fixtures';
import { TICK_HZ } from '../packages/shared/src/constants';

interface GameDebug {
  snapshots: number;
  remotes: { x: number; y: number; z: number }[];
  view: number[];
}

test('survivors can opt into nearby names and lose the tag when their teammate leaves', async ({ browser }) => {
  test.setTimeout(210_000);
  const viewport = { width: 480, height: 270 };
  const a = await browser.newPage({ viewport });
  const b = await browser.newPage({ viewport });
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0, police: false });
  try {
    for (const page of [a, b]) {
      await page.goto(`http://127.0.0.1:5173/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`);
      if (page === a) {
        // Keep both players alive while the second browser compiles the scene.
        // Only this room's first wave waits. Rosters, snapshots and leave stay live.
        const outbreak = () => [...world.rooms.slots.values()].find(slot => slot.mode === 'zombies')?.room;
        await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
        const waves = outbreak()!.zombies.waves;
        waves.nextAt += 210 * TICK_HZ;
        waves.revision++;
      }
      await page.waitForFunction(() => ((window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0) > 2, undefined, { timeout: 90_000 });
      await expect(page.locator('.rb span')).toContainText('Zombies');
    }
    // Frame the teammate regardless of which way the local player spawned facing.
    await a.waitForFunction(() => {
      const game = (window as unknown as { __game: GameDebug }).__game;
      const peer = game.remotes[0];
      if (!peer) return false;
      const { x, y, z } = peer;
      game.view = [x, y + 2, z + 5, x, y + 1, z];
      return true;
    }, undefined, { timeout: 15_000 });
    const label = a.locator('.ally-labels span');
    await a.locator('.rb button').first().click();
    const toggle = a.locator('[data-setting="ally-names"]');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(label).toBeHidden();
    await toggle.click();
    await a.locator('.sm-resume').click();
    await expect(label).toBeVisible({ timeout: 10_000 });
    await expect(label).toHaveText(/\S/);
    await b.close();
    await expect(label).toHaveCount(0);
  } finally {
    await world.close();
  }
});
