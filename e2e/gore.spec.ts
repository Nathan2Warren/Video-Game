import { devices, expect, test, type Page } from './fixtures';

type Actor = { id: number; x: number; z: number; health: number };
interface Debug {
  snapshots: number;
  playerId: number;
  room: string;
  bufferTicks: { latest: number };
  worldAt(tick: number): { players: Actor[]; peds: Actor[] } | null;
  peds: Actor[];
  pedsWarm: boolean;
  vehicles: { id: number; x: number; z: number; slumped?: boolean }[];
  hits: { tick: number; target: number; shooter: number; zone: number; head: boolean }[];
  aim(x: number, y: number, z: number): boolean;
  press(code: string, down: boolean): void;
  seatHead(id: number): [number, number, number];
  seatedShot(id: number, from: number[], to: number[]): void;
  driverReaction(id: number): { x: number; z: number; headless: boolean } | null;
  goreChoice: { setting: string; source: string; tier: string };
  gore: { splats: number; runs: number; hits: number; drops: number; pools: number } | null;
  carGlass: { marks: number; blood: number; pebbles: number };
  goreHit(x: number, y: number, z: number, dx: number, dz: number): void;
  goreMark(x: number, y: number, z: number, nx: number, ny: number, nz: number): void;
  goreWound(key: string, from: number[], to: number[]): boolean;
  wounds: number | null;
  woundsOn(key: string): unknown[];
  severed(key: string): string[];
  dismember: { cuts: number } | null;
}
type GameWindow = Window & { __game: Debug };
const home = 'http://127.0.0.1:5173/';
const ready = (page: Page) => page.waitForFunction(() => (window as GameWindow).__game?.snapshots > 5, undefined, { timeout: 90_000 });
const leave = async (page: Page) => {
  await page.locator('.rb button[aria-label="Settings"]').click();
  await page.locator('.sm-leave').click();
  await expect(page.locator('.home-play')).toBeVisible();
};
const choice = (page: Page) => page.evaluate(() => (window as GameWindow).__game.goreChoice);

test('keyboard selection persists and a launch override never overwrites it', async ({ page }) => {
  await page.goto(home + '?gore=invalid');
  const select = page.getByRole('combobox', { name: 'Gore' });
  await expect(select).toHaveValue('full');
  await select.press('e');
  await expect(select).toHaveValue('extreme');
  await expect(page.locator('#home-gore-help')).toContainText('same effects as Full');
  await page.reload();
  await expect(select).toHaveValue('extreme');
  await page.goto(home + '?gore=off');
  await expect(select).toHaveValue('off');
  await expect(select).toBeDisabled();
  await expect(page.locator('#home-gore-help')).toContainText('Locked by this link');
  expect(await page.evaluate(() => localStorage.getItem('gore'))).toBe('extreme');
});

test('touch selection survives blocked storage, Auto resolution, room entry and return', async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto(home + '?webgl');
  const select = page.getByRole('combobox', { name: 'Gore' });
  await select.tap();
  await select.selectOption('reduced');
  await page.locator('.home-play').tap();
  // Portrait shows the game's rotate prompt over the in-room controls.
  await page.setViewportSize({ width: 844, height: 390 });
  await ready(page);
  expect(await choice(page)).toEqual({ setting: 'reduced', source: 'memory', tier: 'low' });
  const effects = await page.evaluate(() => {
    const g = (window as GameWindow).__game;
    const car = g.vehicles.find((v) => v.id === 1)!;
    const [x, y, z] = g.seatHead(car.id);
    g.seatedShot(car.id, [x + 6, y, z], [x, y, z]);
    g.goreMark(1, 1, 0, -1, 0, 0);
    for (let i = 0; i < 20; i++) g.goreHit(6.5, 1.2, 30, 0, -1);
    return { blood: g.carGlass.blood, marks: g.gore, wounds: g.wounds, cuts: g.dismember };
  });
  expect(effects).toMatchObject({ blood: 0, marks: { splats: 8, hits: 20, runs: 0, drops: 0 }, wounds: null, cuts: null });
  await leave(page);
  await expect(select).toHaveValue('reduced');
});

async function join(page: Page, server: string, setting: string) {
  await page.goto(home + '?play&quality=low&webgl&server=' + encodeURIComponent(server) + '&gore=' + setting);
  await ready(page);
  await page.waitForFunction(() => {
    const g = (window as GameWindow).__game;
    return g.pedsWarm && g.peds.some((p) => p.x === 8.5 && p.z === 30);
  }, undefined, { timeout: 60_000 });
  expect(await choice(page)).toMatchObject({ setting, source: 'url' });
}

const stateAt = (page: Page, tick: number, shooter: number, target: number) => page.evaluate(({ tick, shooter, target }) => {
  const w = (window as GameWindow).__game.worldAt(tick);
  const actor = w?.players.find((p) => p.id === shooter);
  const ped = w?.peds.find((p) => p.id === target);
  return actor && ped && { tick, player: [actor.x, actor.z, actor.health], ped: [ped.x, ped.z, ped.health] };
}, { tick, shooter, target });

test('Off and Full see the same driver reaction, confirmed hit and movement. Extreme inherits Full in a fresh world', async ({ browser }) => {
  test.setTimeout(360_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({
    host: '127.0.0.1', port: 0, spawn: { x: 6.5, z: 36, yaw: 0 },
    pedAt: { x: 6.5, z: 30, yaw: Math.PI }, carAt: { x: 1, z: 30, yaw: 0, driver: 1 },
  });
  // A second bystander stays upright for the same wound fixture after the rejoin.
  const bystander = world.room.peds.post(8.5, 30, Math.PI, 0);
  const open = async () => (await browser.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 0.5 })).newPage();
  const a = await open();
  const b = await open();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  try {
    await join(a, world.url, 'off');
    await join(b, world.url, 'full');
    const { id, car, target, health } = await a.evaluate(() => {
      const g = (window as GameWindow).__game;
      const ped = g.peds.find((p) => p.x === 6.5 && p.z === 30)!;
      const car = g.vehicles.find((v) => Math.abs(v.x - 1) < 0.2 && Math.abs(v.z - 30) < 0.2)!;
      return { id: g.playerId, car: car.id, target: ped.id, health: ped.health };
    });
    // Both events below go through the live room. Only the later rejoin uses local fixtures.
    await a.evaluate((car) => {
      const g = (window as GameWindow).__game;
      g.aim(...g.seatHead(car));
      g.press('Mouse0', true);
    }, car);
    const stop = () => a.evaluate(() => (window as GameWindow).__game.press('Mouse0', false));
    await a.waitForFunction((id) => (window as GameWindow).__game.vehicles.some((v) => v.id === id && v.slumped), car, { timeout: 25_000 }).finally(stop);
    const cabin = (page: Page) => page.evaluate((id) => {
      const g = (window as GameWindow).__game;
      return { room: g.room, reaction: g.driverReaction(id), glass: g.carGlass, ground: g.gore };
    }, car);
    await b.waitForFunction((id) => (window as GameWindow).__game.vehicles.some((v) => v.id === id && v.slumped), car, { timeout: 25_000 });
    const [off, full] = await Promise.all([cabin(a), cabin(b)]);
    console.log('Confirmed driver event', { off, full });
    expect(off.room).toBe(full.room);
    expect(full.reaction).not.toBeNull();
    expect(off.reaction).toMatchObject({ x: full.reaction!.x, z: full.reaction!.z, headless: false });
    expect(off.glass.blood).toBe(0);
    expect(full.glass.blood).toBeGreaterThan(0);
    // A shattered side window loses its cracks and drops pebbles instead.
    expect(off.glass.marks + off.glass.pebbles).toBeGreaterThan(0);
    expect(full.glass.marks - full.glass.blood + full.glass.pebbles).toBeGreaterThan(0);
    expect(full.glass.marks - full.glass.blood).toBe(off.glass.marks);
    expect(off.ground).toBeNull();
    expect(full.ground).toMatchObject({ splats: 0, hits: 0 });
    await a.evaluate(() => {
      const g = (window as GameWindow).__game;
      const marker = document.querySelector('.hud-hit')!;
      const watch = new MutationObserver(() => {
        if (marker.classList.contains('on')) {
          marker.setAttribute('data-flashed', 'yes');
          watch.disconnect();
        }
      });
      watch.observe(marker, { attributes: true, attributeFilter: ['class'] });
      g.aim(6.5, 1.2, 30);
      g.press('Mouse0', true);
    });
    const hit = (page: Page) => page.evaluate((id) => (window as GameWindow).__game.hits.find((h) => h.target === id), target);
    await expect.poll(() => hit(a), { timeout: 25_000 }).toBeTruthy().finally(stop);
    const event = (await hit(a))!;
    expect(event.shooter).toBe(id);
    await expect(a.locator('.hud-hit')).toHaveAttribute('data-flashed', 'yes');
    await expect.poll(() => hit(b)).toEqual(event);
    const effects = (page: Page) => page.evaluate((key) => {
      const g = (window as GameWindow).__game;
      return { hits: g.gore?.hits ?? 0, wounds: g.woundsOn(key).length, cuts: g.dismember?.cuts ?? null, severed: g.severed(key) };
    }, 'n' + target);
    expect(await effects(a)).toEqual({ hits: 0, wounds: 0, cuts: null, severed: [] });
    expect((await effects(b)).wounds).toBeGreaterThan(0);
    const before = await a.evaluate(() => (window as GameWindow).__game.bufferTicks.latest);
    await a.evaluate(() => (window as GameWindow).__game.press('KeyW', true));
    await expect.poll(async () => {
      const t = await a.evaluate(() => (window as GameWindow).__game.bufferTicks.latest);
      return t > before && ((await stateAt(a, t, id, target))?.player[1] ?? Infinity) < 35.5;
    }, { timeout: 15_000 }).toBe(true);
    await a.evaluate(() => (window as GameWindow).__game.press('KeyW', false));
    const latest = (page: Page) => page.evaluate(() => (window as GameWindow).__game.bufferTicks.latest);
    // Sample a tick after both sockets have seen motion. Rendered frames may be several ticks apart.
    const moved = await latest(a);
    await expect.poll(() => latest(b), { timeout: 10_000 }).toBeGreaterThanOrEqual(moved);
    const tick = Math.min(await latest(a), await latest(b));
    const [first, second] = await Promise.all([stateAt(a, tick, id, target), stateAt(b, tick, id, target)]);
    expect(first).toBeDefined();
    expect(first!.ped[2]).toBeLessThan(health);
    expect(first!.player[1]).toBeLessThan(36);
    expect(second).toEqual(first);
    console.log('Shared event and authoritative state', { event, first, second, effects: await effects(b) });
    // The same scene and IDs on a new world must start with no previous attachments or pending cuts.
    await leave(b);
    await b.locator('.home-play').click();
    await ready(b);
    expect(await effects(b)).toEqual({ hits: 0, wounds: 0, cuts: 0, severed: [] });
    expect((await cabin(b)).glass.blood).toBe(0);
    await join(a, world.url, 'extreme');
    expect((await choice(b)).setting).toBe('full');
    for (const page of [a, b]) {
      const state = await page.evaluate((id) => {
        const g = (window as GameWindow).__game;
        const [x, y, z] = g.seatHead(id);
        g.seatedShot(id, [x + 6, y, z], [x, y, z]);
        return { marks: g.carGlass.blood, wounds: g.wounds, cuts: g.dismember?.cuts };
      }, car);
      expect(state.marks).toBeGreaterThan(0);
      expect(state).toMatchObject({ wounds: 0, cuts: 0 });
      await expect.poll(() => page.evaluate((id) => {
        const g = (window as GameWindow).__game;
        const key = 'n' + id;
        if (!g.woundsOn(key).length) g.goreWound(key, [8.5, 1.2, 34], [8.5, 1.2, 30]);
        return g.woundsOn(key).length;
      }, bystander), { timeout: 20_000 }).toBe(1);
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([a.context().close(), b.context().close()]);
    await world.close();
  }
});
