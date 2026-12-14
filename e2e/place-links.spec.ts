import { expect as baseExpect, test } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

interface GameDebug {
  snapshots: number;
  self: { x: number; y: number; z: number } | null;
}

// ?at=sawgrass quick-joins free roam on the shared server and the server starts the fresh character on the Ranger
// Station's shell mound (shared world/places.ts), up on its top, not at the mainland spawn.
test('a place link (?at=sawgrass) starts the player on the ranger station mound', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('http://127.0.0.1:5173/?at=sawgrass&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  const self = await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.self);
  expect(self).not.toBeNull();
  expect(Math.hypot(self!.x - 1810, self!.z + 1070)).toBeLessThan(12);
  expect(self!.y).toBeGreaterThan(2);
});

// ?at=list (client place-list.ts) lists every place link, real Miami's under their own heading: the hand-placed spots,
// then the listed landmarks, venues, marinas, parks and islands, whose chunk loads with the panel (#1515).
test('?at=list lists the Miami places under their own heading, as links', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('http://127.0.0.1:5173/?at=list&quality=low');
  const panel = page.locator('#place-list');
  await expect.poll(() => panel.getAttribute('data-miami'), { timeout: 60_000 }).not.toBeNull();
  expect(Number(await panel.getAttribute('data-miami'))).toBeGreaterThan(150);
  for (const id of ['brooklyner', 'freedom-tower', 'miami-ferry', 'crane-sites', 'flamingo-park']) await expect(page.locator('#place-list-miami a').filter({ hasText: new RegExp(`^${id}$`) })).toHaveCount(1);
  await expect(page.locator('#place-list > ul').first().locator('a').filter({ hasText: /^sawgrass$/ })).toHaveCount(1);
});
