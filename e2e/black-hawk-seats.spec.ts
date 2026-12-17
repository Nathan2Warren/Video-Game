import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type BrowserContext, type Page } from './fixtures';

// Two players spawn beside the flight line's Black Hawk (southern helipad, nose west): the first one in takes the controls,
// the second a door gun; then number keys move them round the seats, and both clients agree on who sits where.
const PORT = 8825;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', POLICE: '0', SPAWN: '-215.5,-153.4,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close();
  server?.kill('SIGTERM');
});

interface Remote { id: number; vehicle: number; seat?: number }
interface SeatRow { key: number; name: string; who: number; you: boolean }
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { vehicle?: number; seat?: number } | null;
  remotes: Remote[];
  driving: number;
  seats: SeatRow[] | null;
  camera: { x: number; y: number; z: number };
  aircraft: { id: number; x: number; y: number; z: number; yaw: number }[];
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('first-person', 'on'));
  await page.goto(`${test.info().project.use.baseURL ?? 'http://127.0.0.1:5173'}/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

async function tap(page: Page, code: string): Promise<void> {
  const press = (down: boolean) => page.evaluate(([c, d]) => (window as unknown as { __game: GameDebug }).__game.press(c, d), [code, down] as [string, boolean]);
  await press(true);
  await page.waitForTimeout(150);
  await press(false);
}

/** Taps E until `done` (never once it's done: a tap while seated gets out). */
async function useUntil(page: Page, done: () => Promise<boolean>, timeout: number): Promise<void> {
  await expect.poll(async () => {
    if (await done()) return true;
    await tap(page, 'KeyE');
    return false;
  }, { timeout, intervals: [2_500] }).toBe(true);
}

/** Who sits in each seat on this client's seat panel (0 empty), by key. */
const panel = (page: Page) => game(page, (g) => g.seats?.map((r) => r.who) ?? null);

test('Black Hawk: first in flies, second takes a door gun, and number keys move them round the seats on both clients', async ({ browser }) => {
  test.setTimeout(240_000);
  const page = async () => {
    const context = await browser.newContext();
    contexts.push(context);
    return context.newPage();
  };
  const a = await page();
  const b = await page();
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
  await join(a);
  await join(b);
  const idA = await game(a, (g) => g.playerId);
  const idB = await game(b, (g) => g.playerId);

  // A gets in first: the pilot's seat.
  await useUntil(a, async () => (await game(a, (g) => g.driving)) !== 0, 60_000);
  const hawk = await game(a, (g) => g.driving);
  expect(await game(a, (g) => g.self?.seat ?? 0)).toBe(0);
  // B gets in second: a door gunner's seat (2 or 3 on the panel).
  await useUntil(b, async () => (await game(b, (g) => g.self?.vehicle ?? 0)) === hawk, 60_000);
  const gunner = (await game(b, (g) => g.self?.seat)) ?? 0;
  expect([1, 2]).toContain(gunner);
  const both = (rows: number[]) => Promise.all([
    expect.poll(() => panel(a), { timeout: 15_000, intervals: [500] }).toEqual(rows),
    expect.poll(() => panel(b), { timeout: 15_000, intervals: [500] }).toEqual(rows),
  ]);
  const seats = (pilot: number, at: Record<number, number>) => Array.from({ length: 8 }, (_, s) => (s === 0 ? pilot : at[s] ?? 0));
  await both(seats(idA, { [gunner]: idB }));

  // With the aircraft level on the pad, project the real camera onto its right and forward axes.
  const eye = (p: Page) => game(p, g => {
    const air = g.aircraft.find(v => v.id === g.self?.vehicle);
    if (!air) return null;
    const dx = g.camera.x - air.x, dz = g.camera.z - air.z;
    const c = Math.cos(air.yaw), s = Math.sin(air.yaw);
    return [dx * c - dz * s, g.camera.y - air.y, -dx * s - dz * c].map(x => Math.round(x * 100));
  });
  const pilot = [55, 193, 490];
  const copilot = [-55, 193, 490];
  const toggle = (p: Page) => p.locator('[data-setting="first-person"]').evaluate((el: HTMLElement) => el.click());
  await expect.poll(() => eye(a)).toEqual(pilot);
  await expect(b.locator('.ac-hint')).not.toHaveClass(/cockpit/);

  // B presses 1: the pilot's seat is taken, nothing happens. Then 4: the co-pilot's chair.
  await tap(b, 'Digit1');
  await b.waitForTimeout(1_500);
  expect(await game(b, (g) => g.self?.seat)).toBe(gunner);
  await tap(b, 'Digit4');
  await both(seats(idA, { 3: idB }));
  await expect.poll(() => eye(b)).toEqual(copilot);
  await toggle(b);
  await expect.poll(async () => (await eye(b))?.[2]).toBeLessThan(0);
  await expect.poll(() => eye(a)).toEqual(pilot);
  await toggle(b);
  await expect.poll(() => eye(b)).toEqual(copilot);

  // A moves back to the right door gun (3), and B climbs forward into the pilot's seat (1).
  await tap(a, 'Digit3');
  await both(seats(0, { 2: idA, 3: idB }));
  await tap(b, 'Digit1');
  await both(seats(idB, { 2: idA }));
  await expect.poll(() => eye(b)).toEqual(pilot);
  await expect(a.locator('.ac-hint')).not.toHaveClass(/cockpit/);
  expect(await game(b, (g) => g.driving)).toBe(hawk);
  expect(await game(b, (g) => g.self?.seat ?? 0)).toBe(0);
  expect(errors).toEqual([]);
});
