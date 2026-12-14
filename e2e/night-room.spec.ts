import { expect, test, type Page } from './fixtures';
import { startGameServer } from '../packages/server/src/game-server';
import { FROZEN_DAY_HOUR } from '../packages/shared/src/world/day-clock';
import { MIAMI_SPAWNS } from '../packages/shared/src/world/miami/spawns';

// The shared e2e process holds the sky at 17:30. Use a real room factory with
// the production daytime default, without changing the other suites' sky.
const rooms = () => startGameServer({
  port: 0, host: '127.0.0.1', maxRooms: 2, dayLength: 0, dayStartHour: FROZEN_DAY_HOUR,
});
const url = (server: string) => 'http://127.0.0.1:5173/?quality=low&server=' + encodeURIComponent(server);

type Game = {
  hour: number; dayClock: { length: number; start: number }; room: string;
  playerId: number; snapshots: number; status: string; lightKeyChanges: number;
  self: { x: number; z: number } | null;
};
const read = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game?: Game }).__game;
  if (!g?.self || g.snapshots < 3 || g.status !== 'connected') return null;
  return { id: g.playerId, room: g.room, hour: g.hour, day: g.dayClock, snapshots: g.snapshots,
    lights: g.lightKeyChanges, x: g.self.x, z: g.self.z };
});

async function clock(page: Page, hour: number, serverHour = hour) {
  await expect.poll(async () => (await read(page))?.hour, { timeout: 90_000 }).toBeCloseTo(hour, 2);
  const player = (await read(page))!;
  expect(player.day).toMatchObject({ length: 0, start: serverHour });
  expect(player.lights).toBe(0);
  return player;
}

test('two Night clients share 22:00 while the Bay stays at 14:00', async ({ browser }) => {
  test.setTimeout(300_000);
  const server = await rooms();
  const pages: Page[] = [];
  try {
    for (const play of ['play=night', 'play=night', 'play']) {
      const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
      pages.push(page);
      await page.goto(url(server.url) + '&' + play, { waitUntil: 'domcontentloaded' });
      await clock(page, play === 'play' ? 14 : 22);
    }
    const a = await clock(pages[0]!, 22);
    const b = await clock(pages[1]!, 22);
    const c = await clock(pages[2]!, 14);
    expect(a.room).toMatch(/^night-\d+$/);
    expect(b.room).toBe(a.room);
    expect(b.id).not.toBe(a.id);
    expect(c.room).toMatch(/^bay-\d+$/);
    const list = await (await pages[0]!.request.get(server.url + '/api/rooms')).json();
    expect(list.rooms).toContainEqual(expect.objectContaining({ id: a.room, mode: 'night', players: 2 }));
    await expect.poll(async () => (await read(pages[0]!))?.snapshots, { timeout: 30_000 }).toBeGreaterThan(a.snapshots);
  } finally {
    await Promise.all(pages.map((p) => p.close()));
    await server.close();
  }
});

test('Night and Start in Miami fit a 390 × 844 phone, including the named room', async ({ browser }) => {
  test.setTimeout(240_000);
  const server = await rooms();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const other = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const choose = async (p: Page) => {
      await p.goto(url(server.url), { waitUntil: 'domcontentloaded' });
      await expect(p.locator('.home-row[data-room="bay-1"]')).toBeVisible({ timeout: 30_000 });
      const card = p.locator('.home-mode[data-mode="night"]');
      await expect(card.locator('b')).toHaveText('Free Roam: Night');
      await expect(card).toBeInViewport({ ratio: 1 });
      for (const button of [card, p.locator('.home-play')]) {
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await card.tap();
      await expect(card).toHaveAttribute('aria-pressed', 'true');
    };
    await choose(page);
    const quick = page.locator('.home-actions .home-miami');
    await expect(quick).toBeInViewport({ ratio: 1 });
    await quick.tap();
    const first = await clock(page, 22);
    expect(first.room).toMatch(/^night-\d+$/);
    const beach = MIAMI_SPAWNS[0];
    expect(Math.hypot(first.x - beach.x, first.z - beach.z)).toBeLessThan(3);
    await choose(other);
    const named = other.locator('.home-row[data-mode="night"]').first();
    await expect(named.locator('.moon')).toHaveText(/^Night \d+$/);
    const start = named.locator('.home-miami');
    await expect(start).toBeInViewport({ ratio: 1 });
    expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await start.tap();
    const next = await clock(other, 22);
    expect(next.room).toBe(first.room);
    expect(Math.hypot(next.x - beach.x, next.z - beach.z)).toBeLessThan(3);
  } finally {
    await Promise.all([page.close(), other.close()]);
    await server.close();
  }
});

test('a Miami place link keeps Night while a local time changes only the draw', async ({ page }) => {
  test.setTimeout(150_000);
  const server = await rooms();
  try {
    await page.goto(url(server.url) + '&play=night&at=miami&time=8', { waitUntil: 'domcontentloaded' });
    const p = await clock(page, 8, 22);
    expect(p.room).toMatch(/^night-\d+$/);
    expect(Math.hypot(p.x - MIAMI_SPAWNS[0].x, p.z - MIAMI_SPAWNS[0].z)).toBeLessThan(3);
  } finally {
    await page.close();
    await server.close();
  }
});
