import { devices, expect, test, type Browser, type Page } from './fixtures';

import { cohort, strike } from '../perf/gore-scene';
import { MessageType, zombieLook } from '../packages/shared/src';

type Actor = { id: number; x: number; z: number; health: number; crawl?: boolean; look?: number };
interface Debug {
  snapshots: number;
  view: number[] | null;
  renderInfo(): { geometries: number; textures: number };
  dropConnection(): void;
  damagePreview: {
    tick: number; groups: number; generation: number; pending: number; wounds: number;
    recent: { tick: number; target: number; big: boolean; index: number; region: number | 'head' }[];
    sound?: { peak: number; actors: number; played: Record<string, number> };
    spills?: { assemblies: number; loose: number };
    sites: { key: string; stage: number; organs?: { state: string; releases: number } }[];
  } | null;
  playerId: number;
  room: string;
  bufferTicks: { latest: number };
  worldAt(tick: number): { players: Actor[]; peds: Actor[] } | null;
  peds: Actor[];
  pedsWarm: boolean;
  compileInFlight: number;
  arms: { nextLocalShot: number } | null;
  holdFrames: boolean;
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
type GameWindow = typeof window & { __game: Debug };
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
  await page.goto(home + '?webgl&damagePreview=1');
  const select = page.getByRole('combobox', { name: 'Gore' });
  await select.tap();
  await select.selectOption('reduced');
  await page.locator('.home-play').tap();
  // Portrait shows the game's rotate prompt over the in-room controls.
  await page.setViewportSize({ width: 844, height: 390 });
  await ready(page);
  expect(await page.evaluate(() => (window as GameWindow).__game.damagePreview)).not.toBeNull();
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

// Isolate each client's graphics process. Compiling two skinned casts in
// the same process can lose a WebGL context during the second player's join.
// The browser fixture closes all launched peers, also on a failed test.
async function peerBrowser(browser: Browser): Promise<Browser> {
  const { launchOptions, headless, channel } = test.info().project.use;
  return browser.browserType().launch({ ...launchOptions, headless, channel });
}

// Both processes still share the runner's CPU. Reserve it for the joining
// client through its first snapshots and cast warm-up. The peer's socket
// continues to receive the live room state.
async function whileJoining(peer: Page | undefined, enter: () => Promise<void>) {
  const hold = (on: boolean) => peer?.evaluate(v => { (window as GameWindow).__game.holdFrames = v; }, on);
  await hold(true);
  try {
    await enter();
  } finally {
    await hold(false);
  }
}

async function join(page: Page, server: string, setting: string, preview = false, peer?: Page) {
  await whileJoining(peer, async () => {
    // The shared ?play fixture releases its hold at snapshot one, which would
    // also release ours before the real character models finish compiling.
    await page.goto(home + '?room=bay-1&quality=low&webgl&server=' + encodeURIComponent(server) + '&gore=' + setting + (preview ? '&damagePreview=1' : ''));
    await ready(page);
    await expect.poll(() => page.evaluate(() => {
      const g = (window as GameWindow).__game;
      return { room: g.room, warm: g.pedsWarm, bystander: g.peds.some((p) => p.x === 8.5 && p.z === 30) };
    }), { timeout: 60_000 }).toEqual({ room: 'bay-1', warm: true, bystander: true });
  });
  expect(await page.evaluate(() => !!(window as GameWindow).__game.damagePreview)).toBe(preview);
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
  const open = async (owner: Browser) => (await owner.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 0.5 })).newPage();
  const a = await open(browser);
  const b = await open(await peerBrowser(browser));
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  try {
    await join(a, world.url, 'off', true);
    await join(b, world.url, 'full', false, a);
    const { id, car, target, health } = await a.evaluate(() => {
      const g = (window as GameWindow).__game;
      const ped = g.peds.find((p) => p.x === 6.5 && p.z === 30)!;
      const car = g.vehicles.find((v) => Math.abs(v.x - 1) < 0.2 && Math.abs(v.z - 30) < 0.2)!;
      return { id: g.playerId, car: car.id, target: ped.id, health: ped.health };
    });
    // Pushes and glass fragments expire independently of the socket barrier.
    // Observe both tabs from before the first input through the final release.
    const observe = (page: Page) => page.evaluateHandle(id => {
      const g = (window as GameWindow).__game;
      const seen = { reaction: g.driverReaction(id), pebbles: g.carGlass.pebbles, timer: 0 };
      seen.timer = window.setInterval(() => {
        seen.reaction ??= g.driverReaction(id);
        seen.pebbles = Math.max(seen.pebbles, g.carGlass.pebbles);
      }, 50);
      return seen;
    }, car);
    const [firstView, secondView] = await Promise.all([observe(a), observe(b)]);
    // Both events below go through the live room. Only the later rejoin uses local fixtures.
    await a.evaluate((car) => {
      const g = (window as GameWindow).__game;
      g.aim(...g.seatHead(car));
      g.press('Mouse0', true);
    }, car);
    const stop = () => a.evaluate(() => (window as GameWindow).__game.press('Mouse0', false));
    await a.waitForFunction((id) => (window as GameWindow).__game.vehicles.some((v) => v.id === id && v.slumped), car, { timeout: 25_000 }).finally(stop);
    const cabin = (page: Page) => page.evaluate(() => {
      const g = (window as GameWindow).__game;
      return { room: g.room, glass: g.carGlass, ground: g.gore };
    });
    const finish = (view: typeof firstView) => view.evaluate(seen => {
      clearInterval(seen.timer);
      return { reaction: seen.reaction, pebbles: seen.pebbles };
    });
    await b.waitForFunction((id) => (window as GameWindow).__game.vehicles.some((v) => v.id === id && v.slumped), car, { timeout: 25_000 });
    // Both sockets can see the slump before the last held input has arrived. Compare glass
    // after both have received the later snapshot, or one may still show a now shattered pane.
    const latestTick = (page: Page) => page.evaluate(() => (window as GameWindow).__game.bufferTicks.latest);
    const afterRelease = Math.max(...await Promise.all([latestTick(a), latestTick(b)])) + 2;
    await Promise.all([a, b].map(page => page.waitForFunction(tick =>
      (window as GameWindow).__game.bufferTicks.latest >= tick, afterRelease)));
    const [off, full, offEvent, fullEvent] = await Promise.all([cabin(a), cabin(b), finish(firstView), finish(secondView)]);
    console.log('Confirmed driver event', { off, full, offEvent, fullEvent });
    expect(off.room).toBe(full.room);
    expect(fullEvent.reaction).not.toBeNull();
    expect(offEvent.reaction).toMatchObject({ x: fullEvent.reaction!.x, z: fullEvent.reaction!.z, headless: false });
    expect(off.glass.blood).toBe(0);
    expect(full.glass.blood).toBeGreaterThan(0);
    // A shattered side window loses its cracks and drops pebbles instead.
    expect(off.glass.marks + offEvent.pebbles).toBeGreaterThan(0);
    expect(full.glass.marks - full.glass.blood + fullEvent.pebbles).toBeGreaterThan(0);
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
    // Receipt of the room event can precede the first rendered wound.
    await expect.poll(async () => (await effects(b)).wounds).toBeGreaterThan(0);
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
    await whileJoining(a, async () => {
      await leave(b);
      await b.locator('.home-play').click();
      await ready(b);
    });
    expect(await effects(b)).toEqual({ hits: 0, wounds: 0, cuts: 0, severed: [] });
    expect((await cabin(b)).glass.blood).toBe(0);
    await join(a, world.url, 'extreme', true, b);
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

test('preview and normal clients receive the same room event once and reset their local effects', async ({ browser }, info) => {
  test.setTimeout(360_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({
    host: '127.0.0.1', port: 0, spawn: { x: 6.5, z: 36, yaw: 0 },
    pedAt: { x: 6.5, z: 30, yaw: Math.PI }, dayStartHour: 14, dayLength: 0,
  });
  world.room.peds.post(8.5, 30, Math.PI, 0);
  const open = async (owner: Browser) => (await owner.newContext({ viewport: { width: 800, height: 450 }, deviceScaleFactor: 0.5 })).newPage();
  const normal = await open(browser);
  const preview = await open(await peerBrowser(browser));
  const errors: string[] = [];
  for (const page of [normal, preview]) page.on('pageerror', (e) => errors.push(e.message));
  try {
    await join(normal, world.url, 'full');
    await join(preview, world.url, 'full', true, normal);
    const counts = (page: Page) => page.evaluate(() => (window as GameWindow).__game.damagePreview);
    expect(await counts(normal)).toBeNull();
    const before = await counts(preview);
    expect(before).toMatchObject({ groups: 0, pending: 0, wounds: 0, cutsPending: 0 });
    const target = await normal.evaluate(() => (window as GameWindow).__game.peds.find((p) => p.x === 6.5 && p.z === 30)!.id);
    await normal.evaluate(() => {
      const g = (window as GameWindow).__game;
      g.aim(6.5, 1.2, 30);
      const before = g.arms!.nextLocalShot;
      g.press('Mouse0', true);
      // End the tap on the first local action. Waiting for the network echo
      // can add an unrelated post-death mark during a slow frame.
      const release = () => {
        if (g.arms && g.arms.nextLocalShot === before) requestAnimationFrame(release);
        else g.press('Mouse0', false);
      };
      requestAnimationFrame(release);
    });
    const read = (page: Page) => page.evaluate((id) => {
      const g = (window as GameWindow).__game;
      return { hits: g.hits.filter((h) => h.target === id), wounds: g.woundsOn('n' + id).length, ground: g.gore?.hits,
        tick: g.bufferTicks.latest, counts: g.damagePreview };
    }, target);
    await expect.poll(async () => (await read(normal)).hits.length, { timeout: 25_000 }).toBeGreaterThan(0)
      .finally(() => normal.evaluate(() => (window as GameWindow).__game.press('Mouse0', false)));
    await expect.poll(async () => (await read(preview)).wounds, { timeout: 10_000 }).toBeGreaterThan(0);
    await normal.evaluate(() => (window as GameWindow).__game.view = [6.35, 2.4, 32.5, 6.5, 0.55, 30]);
    await preview.evaluate(() => (window as GameWindow).__game.view = [6.35, 2.4, 32.5, 6.5, 0.55, 30]);
    // Let the released input and any in-flight events reach both sockets. Read hits, sites
    // and counters in the same frame on each client, including in the evidence log.
    const settled = (await read(normal)).tick + 12;
    for (const page of [normal, preview]) {
      await expect.poll(async () => (await read(page)).tick, { timeout: 15_000 }).toBeGreaterThanOrEqual(settled);
    }
    const [baseline, state] = await Promise.all([read(normal), read(preview)]);
    expect(state.hits).toEqual(baseline.hits);
    // A second hit in the same fitted spot advances its stage without allocating a second wound.
    const after = state.counts!;
    const sites = after.sites.filter(site => site.key === 'n' + target);
    expect(sites).toHaveLength(state.wounds);
    expect(sites.reduce((sum, site) => sum + site.stage, 0)).toBe(state.hits.length);
    expect(after.groups).toBe(state.hits.length);
    expect(after.pending).toBe(0);
    console.log('Same room', { normal: baseline, preview: state, first: state.hits[0], stages: sites.map(s => s.stage) });
    await Promise.all([normal, preview].map(async (page) => {
      await page.evaluate(async () => {
        for (let n = 0; n < 12; n++) await new Promise(requestAnimationFrame);
      });
      await page.screenshot({ path: info.outputPath(page === normal ? 'normal.jpg' : 'preview.jpg'), quality: 90 });
    }));
    await normal.context().close();
    await preview.evaluate(() => (window as GameWindow).__game.dropConnection());
    await expect.poll(async () => (await counts(preview))?.generation, { timeout: 30_000 }).toBeGreaterThan(before!.generation);
    await expect.poll(async () => (await counts(preview))?.tick).toBeGreaterThan(0);
    expect(await counts(preview)).toMatchObject({ groups: 0, pending: 0, wounds: 0, cutsPending: 0, falling: 0 });
    for (let pass = 0; pass < 3; pass++) {
      // Complete the model and shader work before sampling each world and
      // disposing it. A pending WebGL link can outlive its program on Mesa.
      await expect.poll(() => preview.evaluate(() => {
        const g = (window as GameWindow).__game;
        return { warm: g.pedsWarm, compiling: g.compileInFlight };
      }), { timeout: 60_000 }).toEqual({ warm: true, compiling: 0 });
      const sample = await preview.evaluate(() => {
        const g = (window as GameWindow).__game;
        const { geometries, textures } = g.renderInfo();
        g.goreHit(6.5, 1.2, 30, 0, -1);
        return { geometries, textures, counts: g.damagePreview, hits: g.gore?.hits };
      });
      expect(sample.hits).toBeGreaterThan(0);
      const old = await preview.evaluateHandle(() => (window as GameWindow).__game);
      await leave(preview);
      // A surviving market listener retains its send callback and the entire previous world.
      await expect(preview.locator('.mk')).toHaveCount(0);
      const retired = await old.evaluate((g) => g.damagePreview);
      await old.dispose();
      console.log('Room cycle', { pass, sample, retired });
      expect(retired).toMatchObject({ lives: 0, pending: 0, groups: 0, contacts: 0, wounds: 0, sources: 0, falling: 0, cutsPending: 0 });
      if (pass === 2) break;
      await preview.locator('.home-play').click();
      await ready(preview);
      expect(await counts(preview)).toMatchObject({ groups: 0, pending: 0, wounds: 0, cutsPending: 0 });
      expect(await preview.evaluate(() => (window as GameWindow).__game.gore?.hits)).toBe(0);
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([normal.context().close(), preview.context().close()]);
    await world.close();
  }
});

// Script the same short sequence for both sockets. The live input test above also exercises
// the server's own targeting, collision, glass and HUD paths without any scripted snapshots.
for (const other of ['off', 'extreme']) test('Full and ' + other + ' agree through a conversion, crawl, fall and respawn', async ({ browser, request }) => {
  // A cold software renderer can spend more than three minutes compiling
  // the first Medium frame. The two clients join in sequence.
  const timeout = 480_000;
  test.setTimeout(timeout);
  // The browser CI job can run with source models and no built audio manifest.
  const recordings = await request.get(home + 'game-assets/manifest.json').then(r => r.json()).then(data => !!data.audio).catch(() => false);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({
    // The room is scripted before either browser joins. A cold start can outlast
    // the default idle limit and leave the clients in a new room without the cast.
    roomIdleMs: timeout,
    host: '127.0.0.1', port: 0, spawn: { x: 6.5, z: 36, yaw: 0 },
    carAt: { x: 1, z: 30, yaw: 0, driver: 1 }, dayStartHour: 14, dayLength: 0,
  });
  const clients: Page[] = [];
  try {
    const room = world.rooms.named('zombies-1');
    if (typeof room !== 'object') throw Error('No test room');
    const actors = cohort(4);
    const [turn, walker, mire, victim] = actors;
    mire!.crawl = true;
    // Keep AI out of the fixture. The room still publishes the real codec and role feed.
    room.room.snapshotPeds = () => actors;
    // Ambient NPCs can occupy the first event in a snapshot and exhaust
    // the audio budget. Only the two players belong to this recording.
    const takeShots = room.room.combat.takeShots.bind(room.room.combat);
    room.room.combat.takeShots = () => takeShots().filter(shot => room.room.players.has(shot.shooter));
    room.room.zombies.flushInfected = (ids, send) => {
      for (const id of ids) send(id, { type: MessageType.InfectedState, infected: [
        { id: mire!.id, strain: 'mire', action: 'idle', until: 0, victim: 0, aim: 0 },
      ], zones: [], marks: [] });
    };
    const errors: string[] = [];
    const open = async (setting: string, peer?: Page) => {
      const owner = peer ? await peerBrowser(browser) : browser;
      const page = await (await owner.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 0.5 })).newPage();
      clients.push(page);
      page.on('pageerror', error => errors.push(error.message));
      await whileJoining(peer, async () => {
        await page.goto(home + '?room=zombies-1&quality=medium&webgl&damagePreview=1&gore=' + setting + '&server=' + encodeURIComponent(world.url));
        // Wait for the live socket and cast in the same document. Poll on
        // a timer while shader compilation is stalling animation frames.
        await page.waitForFunction(() => {
          const g = (window as GameWindow).__game;
          return g?.snapshots > 5 && g.pedsWarm && g.room === 'zombies-1' && g.peds.some(p => p.id === 31003);
        }, undefined, { polling: 250, timeout: 240_000 });
        expect(world.rooms.slots.get('zombies-1') === room, 'the client joined the scripted room').toBe(true);
        await page.keyboard.press('Shift');
        await page.evaluate(() => {
          const g = (window as GameWindow).__game;
          g.view = [6.5, 1.7, 34, 6.5, 1, 30];
          const marker = document.querySelector('.hud-hit')!;
          const watch = new MutationObserver(() => {
            if (marker.classList.contains('on')) {
              marker.setAttribute('data-flashed', 'yes');
              watch.disconnect();
            }
          });
          watch.observe(marker, { attributes: true, attributeFilter: ['class'] });
        });
      });
      return page;
    };
    const a = await open('full');
    const b = await open(other, a);
    if (other === 'extreme') await b.keyboard.press('n');
    if (recordings) await a.waitForFunction(() => {
      const audio = (window as typeof window & { __audio: { loaded: string[]; state: string } }).__audio;
      return audio.state === 'running' && audio.loaded.includes('drown-scream');
    }, undefined, { timeout: 60000 });
    const pair = [a, b];
    const ids = await Promise.all(pair.map(p => p.evaluate(() => (window as GameWindow).__game.playerId)));
    const read = (p: Page) => p.evaluate(() => {
      const g = (window as GameWindow).__game;
      return { state: g.damagePreview!, hits: g.hits, injuries: g.severed('n31001'), mire: g.severed('n31002'),
        glass: g.carGlass.blood, gore: g.gore };
    });
    const sync = async () => {
      const targetTick = room.room.tick + 9;
      await Promise.all(pair.map(p => p.waitForFunction(tick =>
        (window as GameWindow).__game.bufferTicks.latest >= tick, targetTick, { timeout: 30000 })));
      const tick = Math.min(...await Promise.all(pair.map(p => p.evaluate(() => (window as GameWindow).__game.bufferTicks.latest))));
      const states = await Promise.all(pair.map(p => p.evaluate(t => {
        const world = (window as GameWindow).__game.worldAt(t)!;
        return { tick: t, players: world.players.map(v => [v.id, v.x, v.z, v.health]),
          actors: world.peds.map(v => [v.id, v.x, v.z, v.health, v.look, !!v.crawl]) };
      }, tick)));
      expect(states[0]!.players).toHaveLength(2);
      expect(states[0]!.actors).toHaveLength(4);
      expect(states[0]).toEqual(states[1]);
      return states[0]!;
    };
    const initial = await sync();
    const { car, head } = await a.evaluate(() => {
      const g = (window as GameWindow).__game;
      const car = g.vehicles.find(v => Math.abs(v.x - 1) < 0.2 && Math.abs(v.z - 30) < 0.2)!.id;
      return { car, head: g.seatHead(car) };
    });
    room.room.combat.addShot({ shooter: ids[0]!, target: 0, seated: true, car, head: true,
      from: [head[0] + 6, head[1], head[2]], to: head });
    await sync();
    for (const p of pair) expect(await p.evaluate(id => (window as GameWindow).__game.driverReaction(id), car)).not.toBeNull();
    expect((await read(a)).glass).toBeGreaterThan(0);
    if (other === 'off') expect((await read(b)).glass).toBe(0);
    turn!.look = zombieLook(16);
    await a.evaluate(() => (window as GameWindow).__game.press('KeyW', true));
    const moved = await sync();
    await a.evaluate(() => (window as GameWindow).__game.press('KeyW', false));
    expect(moved.players).not.toEqual(initial.players);
    expect(moved.actors[0]![4]).toBe(turn!.look);
    for (const shooter of ids) {
      for (let i = 0; i < 4; i++) strike(room.room, victim!, shooter, -0.026);
      await sync();
    }
    for (const p of pair) await expect(p.locator('.hud-hit')).toHaveAttribute('data-flashed', 'yes', { timeout: 15000 });
    const graphic = other === 'off' ? [a] : pair;
    for (const p of graphic) {
      await expect.poll(async () => (await read(p)).state.sites.some(s => s.organs?.state === 'attached'), { timeout: 20000 }).toBe(true);
    }
    walker!.health = 12;
    walker!.crawl = true;
    victim!.health = 0;
    const fallen = await sync();
    expect(fallen.actors[1]!.slice(3)).toEqual([12, walker!.look, true]);
    expect(fallen.actors[2]!.slice(3)).toEqual([100, mire!.look, true]);
    expect(fallen.actors[3]![3]).toBe(0);
    for (const p of graphic) await expect.poll(async () => (await read(p)).injuries.sort(), { timeout: 20000 }).toEqual(['Lcalf', 'Rcalf']);
    if (other === 'extreme') await expect.poll(async () => (await read(b)).state.spills?.loose, { timeout: 30000 }).toBe(1);
    const [full, peer] = await Promise.all([read(a), read(b)]);
    // Compare every raw hit on the scripted actor in both recordings.
    const recorded = full.hits.filter(h => h.target === victim!.id);
    expect(recorded).toHaveLength(8);
    expect(recorded.map(hit => hit.shooter)).toEqual(ids.flatMap(id => Array(4).fill(id)));
    expect(recorded).toEqual(peer.hits.filter(h => h.target === victim!.id));
    expect(full.state.recent).toEqual(peer.state.recent);
    expect(full.state.recent).toHaveLength(2);
    for (const [i, group] of full.state.recent.entries()) {
      expect(group).toMatchObject({ target: victim!.id, tick: recorded[i * 4]!.tick, index: 0, big: true, region: 0 });
    }
    expect(full.state.spills?.loose).toBe(0);
    if (recordings) expect(full.state.sound!.peak).toBeGreaterThan(0);
    else expect(full.state.sound!.peak).toBe(0);
    if (other === 'extreme') expect(peer.state.sound!.peak).toBe(0);
    expect(full.state.sound!.peak).toBeLessThanOrEqual(3);
    for (const observation of [full, peer]) expect(observation.mire).toEqual([]);
    if (other === 'off') {
      expect(peer.gore).toBeNull();
      expect(peer.injuries).toEqual([]);
      expect(peer.state.sound).toBeUndefined();
      expect(peer.state.spills).toBeUndefined();
      expect(peer.state.wounds).toBe(0);
    }
    console.log('Matched', other, initial.tick, moved.tick, fallen.tick, full.state.recent, full.state.sound, peer.state.spills);
    victim!.health = 100;
    await sync();
    for (const p of pair) expect((await read(p)).state.sites).toEqual([]);
    await b.evaluate(() => (window as GameWindow).__game.dropConnection());
    await expect.poll(async () => (await read(b)).state.generation, { timeout: 30000 }).toBeGreaterThan(peer.state.generation);
    await sync();
    expect((await read(b)).state).toMatchObject({ groups: 0, recent: [], pending: 0, wounds: 0 });
    expect(errors).toEqual([]);
  } finally {
    for (const page of clients) await page.context().close();
    await world.close();
  }
});

test('the clothed pair keeps one fitted wound through motion, wash and detail re-entry', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const route = home + 'damage-review.html?damagePreview=1&webgl&gore=';
  for (const setting of ['off', 'reduced']) {
    await page.goto(route + setting);
    await expect(page.locator('#human')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#wash')).toBeDisabled();
    await expect(page.locator('#decay')).toBeHidden();
    await page.locator('#pause').click();
    await page.locator('#hit').click();
    await expect(page.locator('#distance')).toContainText('0 ms');
    await page.locator('#step').click();
    await expect(page.locator('#distance')).toContainText('17 ms');
    const state = await page.evaluate(() => (window as typeof window & { __woundReview: {
      sites: unknown[]; actors: { age: number }[];
    } }).__woundReview);
    expect(state.sites).toEqual([]);
    expect(state.actors.map(a => a.age)).toEqual([1 / 60, 1 / 60]);
  }
  await page.goto(route + 'full');
  type Review = { sites: { key: string; id: number; stage: number; fitted: boolean; detailed: boolean; stain: number; angle?: number; detail?: string }[] };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview.sites);
  await expect(page.locator('#human')).toBeVisible({ timeout: 30_000 });
  await expect.poll(read).toMatchObject([
    { key: 'n1', stage: 3, fitted: true, detailed: true },
    { key: 'n2', stage: 3, fitted: true, detailed: true },
  ]);
  await page.locator('#baseline').click();
  await expect(page.locator('#distance')).toContainText('Original');
  await page.locator('#preview').click();
  await expect.poll(async () => (await read())[1]?.detail).toBe('ribs');
  expect((await read()).every(s => s.angle === undefined)).toBe(true);
  await page.locator('#reset').click();
  await page.locator('#target').selectOption('human');
  await page.locator('#hit').click();
  const [first] = await read();
  expect(first).toMatchObject({ key: 'n1', stage: 1, fitted: true, detailed: false });
  await page.locator('#walk').click();
  for (const stage of [2, 3, 3]) {
    await page.locator('#hit').click();
    await expect.poll(read).toMatchObject([{ key: 'n1', id: first!.id, stage, detailed: true }]);
  }
  await expect(page.locator('#infected span')).toHaveText('Clean');
  await page.locator('#wash').click();
  await expect.poll(read, { timeout: 20_000 }).toMatchObject([{ stain: 0, stage: 3 }]);
  for (const detailed of [false, true]) {
    await page.locator('#range').click();
    await expect.poll(read).toMatchObject([{ key: 'n1', id: first!.id, stain: 0, stage: 3, fitted: true, detailed }]);
  }
  await page.locator('#reset').click();
  expect(await read()).toEqual([]);
  expect(errors).toEqual([]);
});

test('the human protects the hit while the infected follows through, then both hand off to physics', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(home + 'damage-review.html?damagePreview=1&webgl&gore=full&demo');
  type Review = {
    actors: { age?: number; head: number[]; dead: boolean }[];
    bodies: { simulating: boolean; y: number }[];
    sites: { id: number; fitted: boolean; detailed: boolean }[];
  };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview);
  await expect(page.locator('#pause')).toHaveText('Resume', { timeout: 45_000 });
  const pose = await read();
  expect(pose.actors[0]!.age).toBeCloseTo(0.29, 1);
  expect(pose.actors[0]!.age).toBe(pose.actors[1]!.age);
  await page.locator('#baseline').click();
  const baseline = await read();
  for (const [i, actor] of pose.actors.entries()) {
    const original = baseline.actors[i]!;
    expect(actor.age).toBe(original.age);
    expect(Math.hypot(...actor.head.map((x, j) => x - original.head[j]!))).toBeGreaterThan(0.01);
  }
  await page.locator('#preview').click();
  await expect.poll(read).toMatchObject({ actors: pose.actors, sites: pose.sites });
  await page.locator('#light').click();
  await page.locator('#play').click();
  await page.locator('#run').click();
  await expect.poll(async () => (await read()).bodies.length, { timeout: 15_000 }).toBe(2);
  const falling = await read();
  expect(falling.actors.every(a => a.dead && a.age === undefined)).toBe(true);
  expect(falling.sites).toHaveLength(2);
  expect(falling.sites.every(s => s.fitted && s.detailed)).toBe(true);
  await expect.poll(async () => (await read()).bodies.every(b => !b.simulating), { timeout: 50_000 }).toBe(true);
  const rest = await read();
  expect(rest.sites.map(s => s.id)).toEqual(falling.sites.map(s => s.id));
  expect(rest.bodies.every(b => b.y < 0.6 && b.y > 0)).toBe(true);
  await page.locator('#reset').click();
  await expect.poll(async () => (await read()).bodies).toEqual([]);
  expect((await read()).actors.every(a => !a.dead && a.head[1]! > 1.4)).toBe(true);
  expect(errors).toEqual([]);
});

test('infected surface detail follows the chosen region and tiers without adding a second piece', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  type Review = {
    sites: { key: string; id: number; detail?: string; angle?: number; stage: number }[];
    strain: string; decay: string;
  };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview);
  const open = async (extra: string) => {
    await page.goto(home + 'damage-review.html?damagePreview=1&webgl&gore=extreme' + extra);
    await expect(page.locator('#human')).toBeVisible({ timeout: 30_000 });
    await page.locator('#pause').click();
  };
  await open('');
  const initial = await read();
  expect(initial.sites.map(s => s.detail)).toEqual([undefined, 'ribs']);
  for (const choice of ['fresh', 'mottled', 'heavy']) {
    await page.locator('#decay').selectOption(choice);
    expect((await read()).decay).toBe(choice);
    expect((await read()).sites).toEqual(initial.sites);
  }
  for (const [region, detail] of [['face', 'teeth'], ['arm', 'tear'], ['chest', 'ribs']] as const) {
    await page.locator('#region').selectOption(region);
    await expect.poll(async () => (await read()).sites.map(s => s.detail)).toEqual([undefined, detail]);
    const owners = (await read()).sites.filter(s => s.angle !== undefined);
    expect(owners.map(s => s.key)).toEqual(['n2']);
    await page.locator('#range').click();
    await expect.poll(async () => (await read()).sites.some(s => s.angle !== undefined)).toBe(false);
    await page.locator('#range').click();
    await expect.poll(async () => (await read()).sites.filter(s => s.angle !== undefined).map(s => s.id)).toEqual([owners[0]!.id]);
  }
  await open('&body=converted');
  await expect(page.locator('#decay')).toBeDisabled();
  expect(await read()).toMatchObject({ decay: 'fresh', sites: [] });
  await open('&body=mire');
  await page.locator('#walk').click();
  await page.locator('#step').click();
  expect(await read()).toMatchObject({ strain: 'mire', sites: [] });
  await open('&body=brute');
  expect(await read()).toMatchObject({ strain: 'brute', sites: [{ stage: 3 }, { detail: 'ribs' }] });
  await page.locator('#region').selectOption('face');
  await expect.poll(async () => (await read()).sites[1]?.detail).toBe('teeth');
  await open('&quality=low');
  expect((await read()).sites.every(s => !s.detail && s.angle === undefined)).toBe(true);
  expect(errors).toEqual([]);
});

test('abdominal detail follows the wound through a crawl, release, sleep and range changes', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 720, height: 480 });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  type Review = {
    sites: { stage: number; organs?: { state: string; releases: number; asleep: boolean; touching: boolean; points: number } }[];
    spills: { assemblies: number; loose: number; queries: number };
  };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview);
  const open = async (choice: string) => {
    await page.goto(home + 'damage-review.html?damagePreview=1&region=abdomen&webgl&gore=' + choice);
    await expect(page.locator('#human')).toBeVisible({ timeout: 30_000 });
    await page.locator('#pause').click();
  };
  await open('full');
  await expect.poll(read).toMatchObject({ sites: [{ organs: { points: 6 } }, { organs: { points: 6 } }] });
  await page.locator('#reset').click();
  await page.locator('#hit').click();
  expect((await read()).sites.every(s => !s.organs)).toBe(true);
  await page.locator('#hit').click();
  await expect.poll(read).toMatchObject({ sites: [{ organs: { state: 'exposed', points: 0 } }, { organs: { state: 'exposed' } }] });
  await page.locator('#crawl').click();
  await expect.poll(async () => (await read()).sites[1]?.organs?.touching, { timeout: 30_000 }).toBe(true);
  expect((await read()).spills.loose).toBe(0);
  await open('extreme&quality=high');
  await page.locator('#fall').click();
  await expect.poll(async () => (await read()).sites.every(s => s.organs?.asleep && s.organs.releases === 1),
    { timeout: 80_000 }).toBe(true);
  await page.locator('#pause').click();
  const rest = await read();
  expect(rest.spills.queries).toBeLessThanOrEqual(24);
  expect(rest.spills.loose).toBe(2);
  await page.locator('#range').click();
  await expect.poll(read).toMatchObject({ spills: { assemblies: 0, loose: 0 } });
  await page.locator('#range').click();
  await page.locator('#pause').click();
  await expect.poll(async () => (await read()).sites.every(s => s.organs?.touching), { timeout: 30_000 }).toBe(true);
  expect(await read()).toMatchObject({ spills: { assemblies: 2, loose: 0 },
    sites: [{ organs: { releases: 1 } }, { organs: { releases: 1 } }] });
  await page.locator('#reset').click();
  expect(await read()).toMatchObject({ sites: [], spills: { assemblies: 0, loose: 0 } });
  expect(errors).toEqual([]);
});

test('ground transfer follows contact, wheeled travel and the lifetime of the moving pane', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 940, height: 600 });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  type Review = { pools: number; transfer?: { marks: number; soles: number; smears: number; tracks: number; loads: number; queries: number } };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview);
  const route = home + 'damage-review.html?damagePreview=1&region=abdomen&webgl&quality=high&gore=';
  // Contact integrators quite deliberately break paths on a >250 ms stall.
  // Drive the viewer's recorded 30 Hz frames so a slow GPU cannot turn a touch
  // into a teleport. Each step runs the normal rig, contact and render pass.
  await page.goto(route + 'extreme&contact=panel&capture=30');
  const contact = page.locator('#contact');
  await expect(contact).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => {
    const draw = () => {
      (window as typeof window & { __woundReview: { frame(): void } }).__woundReview.frame();
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  });
  await expect.poll(read, { timeout: 30_000 }).toMatchObject({ transfer: { hands: 1, splashes: 1 } });
  await page.locator('#shatter').click();
  await expect.poll(read).toMatchObject({ transfer: { hands: 1, splashes: 0 } });
  await contact.selectOption('tires');
  await expect.poll(async () => (await read()).transfer?.tracks, { timeout: 60_000 }).toBe(64);
  await contact.selectOption('steps');
  await expect.poll(async () => (await read()).transfer?.soles, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.locator('#crawl').click();
  await expect.poll(async () => (await read()).transfer?.smears, { timeout: 40_000 }).toBeGreaterThan(0);
  expect((await read()).transfer!.queries).toBeLessThanOrEqual(24);
  await page.locator('#wash').click();
  await expect.poll(read).toMatchObject({ transfer: { loads: 0 } });
  await page.locator('#reset').click();
  await expect.poll(read).toMatchObject({ pools: 0, transfer: { marks: 0, loads: 0, panels: 0 } });
  await page.goto(route + 'reduced&contact=steps');
  await expect(page.locator('#human')).toBeVisible({ timeout: 40_000 });
  await expect(contact).toBeHidden();
  expect((await read()).transfer).toBeUndefined();
  expect(errors).toEqual([]);
});

test('surface review scrubs independent clocks and restores the character and contact views', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  type Review = {
    paused: boolean;
    surface?: {
      mode: string; seconds: number; pools: number; pickup: boolean; puffs: number;
      coverage?: { joined: number; deposits: { age: number; id: number }[] };
    };
  };
  const read = () => page.evaluate(() => (window as typeof window & { __woundReview: Review }).__woundReview);
  const route = home + 'damage-review.html?damagePreview=1&webgl&quality=high&gore=extreme&surface=overlap&age=90';
  await page.goto(route);
  const surface = page.locator('#surface');
  await expect(surface).toBeVisible({ timeout: 40_000 });
  const sample = async () => (await read()).surface;
  const jump = async (seconds: number) => {
    await page.locator('#stops button').filter({ hasText: new RegExp('^' + seconds + 's$') }).click();
    await expect.poll(read).toMatchObject({ paused: true, surface: { seconds } });
  };
  await expect.poll(async () => (await sample())?.coverage?.joined, { timeout: 15_000 }).toBeGreaterThan(0);
  const ids = (await sample())!.coverage!.deposits.map(s => s.id);
  expect(ids).toHaveLength(4);
  await jump(120);
  expect(await sample()).toMatchObject({ pools: 4, pickup: true });
  await jump(300);
  expect(await sample()).toMatchObject({ pools: 4, pickup: false });
  await jump(420);
  expect((await sample())!.coverage!.deposits.map(s => s.id)).toEqual(ids.slice(2));
  await jump(480);
  expect((await sample())!.pools).toBe(0);
  await jump(30);
  expect(await sample()).toMatchObject({ pools: 2, pickup: true });
  await surface.selectOption('sand');
  await jump(5);
  expect(await sample()).toMatchObject({ pools: 2, pickup: false });
  await surface.selectOption('water');
  await jump(1);
  expect(await sample()).toMatchObject({ pools: 0, pickup: false });
  expect((await sample())!.puffs).toBeGreaterThan(0);
  await jump(8);
  expect((await sample())!.puffs).toBe(0);
  await surface.selectOption('deck');
  await jump(30);
  expect(await sample()).toMatchObject({ pools: 2, pickup: true });
  await page.locator('#contact').selectOption('steps');
  await expect(page.locator('#timeline')).toBeHidden();
  await page.locator('#reset').click();
  await page.locator('#hit').click();
  await expect.poll(read).toMatchObject({ sites: [{ stage: 1 }, { stage: 1 }] });
  await page.goto(home + 'damage-review.html?damagePreview=1&webgl&gore=reduced&surface=sand');
  await expect(page.locator('#human')).toBeVisible({ timeout: 40_000 });
  await expect(surface).toBeHidden();
  expect(await sample()).toBeUndefined();
  expect(errors).toEqual([]);
});
