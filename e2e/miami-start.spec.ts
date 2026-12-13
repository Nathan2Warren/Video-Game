import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { test, expect, type Page } from './fixtures';
import { MIAMI_SPAWNS } from '../packages/shared/src/world/miami/spawns';

const home = 'http://127.0.0.1:5173/?quality=low';
const beach = MIAMI_SPAWNS[0];
const quick = '.home-actions .home-miami';
const bay = '.home-row[data-room="bay-1"]';
type Pos = { x: number; y: number; z: number };
type Game = {
  assets: boolean; playerId: number; room: string; status: string; snapshots: number; cash: number;
  self: Pos | null; miamiStart: { confirmed: boolean; shown: boolean; ready: boolean | null; feet: number | null };
  miami: { view: boolean; hold: boolean; holdGaveUp: boolean; colliders: number; buildingTiles: number };
  corrections: { dx: number; dz: number }[];
  press(code: string, down: boolean): void; dropConnection(): void;
  bodies(): { id: number; look: number }[];
};
const game = <T>(page: Page, fn: (g: Game) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<Awaited<T>>;
const distance = (p: Pos, from: Pick<Pos, 'x' | 'z'> = beach) => Math.hypot(p.x - from.x, p.z - from.z);
async function arrived(page: Page) {
  await expect.poll(() => game(page, (g) => g?.snapshots ?? 0), { timeout: 90000 }).toBeGreaterThan(2);
  await expect.poll(() => game(page, (g) => g.miamiStart.ready), { timeout: 30000 }).toBe(true);
  await expect.poll(() => game(page, (g) => g.miamiStart.shown), { timeout: 60000 }).toBe(true);
  expect(await game(page, (g) => g.miamiStart.confirmed)).toBe(true);
  const arrival = await game(page, (g) => ({ pos: g.self!, zone: g.miami, id: g.playerId, room: g.room }));
  expect(distance(arrival.pos)).toBeLessThan(3);
  expect(arrival.zone.holdGaveUp).toBe(false);
  expect(arrival.zone.colliders).toBeGreaterThan(0);
  expect(arrival.zone.buildingTiles).toBeGreaterThan(0);
  return arrival;
}

test('Free Roam starts at the beach, stays grounded and resumes 20 m up the beach', async ({ page }) => {
  test.setTimeout(210000);
  const files: string[] = [];
  // Keep one dependency in flight through the first snapshot. Even a quick coast must not open
  // prediction or reveal water before the building tiles arrive.
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/miami\/blockout-data\.ts(?:\?|$)/, async (route) => {
    await delayed;
    await route.continue();
  });
  page.on('request', (r) => { if (/\/miami\/(miami-view|miami-core|coast|blockout-data)\.ts/.test(r.url())) files.push(r.url()); });
  await page.goto(home);
  await expect(page.locator(bay)).toBeVisible({ timeout: 30000 });
  expect(files).toEqual([]);
  await expect(page.locator(quick)).toHaveText('Start in Miami');
  await page.locator(quick).click();
  // Sample from the first snapshot, including frames before the prediction hold opens.
  await expect.poll(() => game(page, (g) => g?.self !== null && !!g?.snapshots), { timeout: 90000 }).toBe(true);
  try {
    await expect.poll(() => game(page, (g) => g.miami.hold), { timeout: 6000 }).toBe(true);
    expect(await game(page, (g) => g.miamiStart)).toMatchObject({ shown: false, ready: null });
    // Both paths request collision data. Only a build with the game assets can
    // create the furniture view, and it must do that before the hold releases.
    await expect.poll(() => files.some((url) => url.includes('/blockout-data.ts')), { timeout: 6000 }).toBe(true);
    const assets = await game(page, (g) => g.assets);
    await expect.poll(() => game(page, (g) => g.miami.view), { timeout: 6000 }).toBe(assets);
    expect(await game(page, (g) => g.miami.hold)).toBe(true);
    const first = await game(page, (g) => {
      g.dropConnection();
      return g.playerId;
    });
    await expect.poll(() => game(page, (g) => g.status), { intervals: [20, 50] }).toContain('disconnected');
    await expect.poll(() => game(page, (g) => g.status), { timeout: 10000 }).toBe('connected');
    expect(await game(page, (g) => g.playerId)).toBe(first);
    expect(await game(page, (g) => g.miamiStart)).toMatchObject({ shown: false, ready: null });
  } finally {
    release();
  }
  const samples = await game(page, async (g) => {
    const start = performance.now();
    let feetError = 0, correction = 0, grounded = 0;
    const heights: number[] = [];
    do {
      const p = g.self;
      if (!p) throw new Error('Lost local player during arrival');
      heights.push(p.y);
      const floor = g.miamiStart.feet;
      if (floor !== null) {
        feetError = Math.max(feetError, Math.abs(p.y - floor));
        grounded++;
      }
      for (const c of g.corrections) correction = Math.max(correction, Math.hypot(c.dx, c.dz));
      await new Promise(requestAnimationFrame);
    } while (performance.now() - start < 5000);
    return { heights, feetError, correction, grounded };
  });
  const start = await arrived(page);
  expect(start.room).toMatch(/^bay-\d+$/);
  expect(samples.heights.length).toBeGreaterThan(1);
  const feet = await game(page, (g) => g.miamiStart.feet);
  expect(feet).not.toBeNull();
  for (const y of samples.heights) expect(Math.abs(y - feet!)).toBeLessThanOrEqual(0.3);
  expect(samples.feetError).toBeLessThanOrEqual(0.3);
  expect(samples.correction).toBeLessThanOrEqual(0.5);
  expect(files.length).toBeGreaterThan(0);
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(async () => distance(await game(page, (g) => g.self!), start.pos), { timeout: 45000 }).toBeGreaterThanOrEqual(20);
  await game(page, (g) => g.press('KeyW', false));
  await page.waitForTimeout(1200);
  const before = await game(page, (g) => g.self!);
  const dropped = await game(page, async (g) => {
    g.dropConnection();
    for (let i = 0; i < 500 && !g.status.startsWith('disconnected'); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    return g.status;
  });
  expect(dropped).toMatch(/disconnected/);
  await expect.poll(() => game(page, (g) => g.status), { timeout: 30000 }).toBe('connected');
  const at = await game(page, (g) => g.snapshots);
  await expect.poll(() => game(page, (g) => g.snapshots), { timeout: 30000 }).toBeGreaterThan(at + 2);
  expect(await game(page, (g) => g.playerId)).toBe(start.id);
  expect(distance(await game(page, (g) => g.self!), before)).toBeLessThan(1);
});

test('a named Bay row uses its own mode and remembers Miami without redirecting Play', async ({ page }) => {
  test.setTimeout(210000);
  await page.goto(home);
  await page.locator('.home-mode[data-mode="zombies"]').click();
  await expect(page.locator(quick)).toBeHidden();
  await expect(page.locator('.home-row[data-mode="zombies"] .home-miami')).toHaveCount(0);
  await page.locator(bay).getByRole('button', { name: 'Start in Miami', exact: true }).click({ timeout: 30000 });
  expect((await arrived(page)).room).toBe('bay-1');
  await page.locator('.rb button[aria-label="Settings"]').click();
  await page.locator('.sm-leave').click();
  await page.locator('.home-mode[data-mode="free"]').click();
  await expect(page.locator('.home-actions')).toHaveClass(/prefer-miami/);
  await page.locator('.home-play').click();
  await expect.poll(() => game(page, (g) => g?.snapshots ?? 0), { timeout: 90000 }).toBeGreaterThan(2);
  expect(distance(await game(page, (g) => g.self!))).toBeGreaterThan(1000);
  expect(await page.evaluate(() => localStorage.getItem('free-start'))).toBe('usual');
});

test('on a 390 × 844 phone a visible 44 px Miami button starts a guest on the beach', async ({ browser }) => {
  test.setTimeout(150000);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto(home);
  const action = page.locator(quick);
  await expect(action).toBeInViewport({ ratio: 1 });
  const box = (await action.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  expect(await page.locator('.home').evaluate((el) => el.scrollTop)).toBe(0);
  await action.tap();
  const canvas = page.locator('body > canvas').first();
  await canvas.waitFor({ state: 'attached', timeout: 60000 });
  await page.setViewportSize({ width: 844, height: 390 });
  await arrived(page);
  await expect.poll(() => canvas.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([844, 390]);
  await page.close();
});

test('a signed-in Miami start preserves the account wallet and chosen look', async ({ page }) => {
  test.setTimeout(210000);
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const a = probe.address();
      probe.close(() => resolve(a && typeof a === 'object' ? a.port : 0));
    });
  });
  const server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', STARTING_CASH: '750', AUTH_DEV_SECRET: 'test-only-lobby-secret' },
    detached: true, stdio: 'ignore',
  });
  try {
    const url = 'http://127.0.0.1:' + port;
    await expect.poll(async () => (await fetch(url + '/healthz').catch(() => null))?.ok, { timeout: 60000 }).toBe(true);
    await page.goto(home + '&server=' + encodeURIComponent(url));
    await page.locator('.acct-dev').click({ timeout: 30000 });
    await expect(page.locator(quick)).toBeDisabled();
    await page.locator('.acct-name').fill('Beach_Guest');
    await expect(page.locator('.acct-msg')).toHaveText('Beach_Guest is free', { timeout: 30000 });
    await page.locator('.acct-form button').click();
    await expect(page.locator('.acct')).toHaveAttribute('data-state', 'signed', { timeout: 30000 });
    await page.locator('.home-look').click();
    await page.locator('.look-tabs [data-sex=male]').click({ timeout: 30000 });
    await page.locator('.look-grid button').nth(1).click();
    await page.locator('.look-save').click();
    await expect(page.locator('.home-look')).toContainText('Man 2');
    await page.locator(quick).click();
    await arrived(page);
    await expect(page.locator('.rb span')).toContainText('Beach_Guest');
    await expect.poll(() => game(page, (g) => g.bodies().find((b) => b.id === g.playerId)?.look), { timeout: 30000 }).toBe(3);
    expect(await game(page, (g) => g.cash)).toBe(750);
    await page.locator('.rb button[aria-label="Settings"]').click();
    await page.locator('.sm-leave').click();
    await expect(page.locator('.acct-cash')).toHaveText('$750', { timeout: 30000 });
    await expect(page.locator('.home-look')).toContainText('Man 2');
  } finally {
    if (server.pid) try { process.kill(-server.pid, 'SIGKILL'); } catch { /* already stopped */ }
  }
});
