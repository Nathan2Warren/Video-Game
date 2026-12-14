import { spawn, type ChildProcess } from 'node:child_process';
import { TICK_HZ } from '../packages/shared/src/constants';
import type { ZombieStateMessage } from '../packages/shared/src/net/zombie-codec';
import { SUPPLY_BOOST, SUPPLY_SCRAP } from '../packages/shared/src/zombies/supply-sites';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own, started with police and pedestrians on. Zombie Survival is a room mode: the player joins a zombie
// room, which is the same living city as free roam (pedestrians, police) with an outbreak on top, and must still move
// freely once the wave comes (the report this spec began with: a player frozen once wave 1 began).
const PORT = 8803;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so its page stops rendering under the next spec.
let context: BrowserContext | undefined;

async function startCity() {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), MARINE: '0', PEDS: '16', POLICE: '1' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
}

test.afterAll(async () => {
  await context?.close();
  server?.kill('SIGTERM');
});

interface GameDebug {
  camera: { x: number; y: number; z: number };
  view: number[] | null;
  pedsWarm: boolean;
  drawnPeople(): number[];
  frameBudget: number | null;
  compileInFlight: number;
  snapshots: number;
  room: string;
  playerId: number;
  zombies: { state: ZombieStateMessage | null; city?: ZombieStateMessage['city']; warningTick?: number; radio?: string; banks: number[] };
  weather: { rain: number; streaks: number; cloud: number; reducedFlash: boolean };
  dropConnection(): void;
  self: { x: number; z: number } | null;
  health: number;
  wanted: { stars: number } | null;
  peds: { id: number; look: number; health: number }[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const hud = (page: Page) => page.evaluate(() => document.querySelector('.zb')?.textContent ?? '');
const setYaw = (page: Page, yaw: number) => page.evaluate((y) => (window as unknown as { __game: GameDebug }).__game.setYaw(y), yaw);

test('a player who joins a Zombie Survival room finds the city going on, police fighting the outbreak, and can still move once the wave comes', async ({ browser }) => {
  test.setTimeout(180_000);
  await startCity();
  context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play=zombies&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // No marker to walk to: everyone in the room is in the game, so the countdown starts on arrival.
  await expect.poll(() => hud(page), { timeout: 15_000 }).toMatch(/Zombies in/);
  await expect.poll(() => hud(page), { timeout: 20_000 }).toMatch(/Wave 1/);
  expect(await game(page, (g) => g.wanted?.stars ?? 0), 'nobody is wanted just for being in the outbreak').toBe(0);
  // The city goes on: pedestrians (looks under 128) walk the streets as in free roam.
  expect(await game(page, (g) => g.peds.filter((p) => p.look < 128 && p.health > 0).length), 'pedestrians in a zombie room').toBeGreaterThan(0);
  expect(await game(page, (g) => g.health), 'still alive when the wave starts').toBeGreaterThan(0);
  // Officers on outbreak duty (looks 128 to 191 on the pedestrian snapshot) are out on the street, fighting the infected.
  await expect.poll(() => game(page, (g) => g.peds.filter((p) => p.look >= 128 && p.look < 192 && p.health > 0).length), { timeout: 10_000 }).toBeGreaterThanOrEqual(3);

  // Mid-wave they walk off north: the move is predicted and the server agrees.
  const before = (await game(page, (g) => g.self))!;
  await setYaw(page, Math.PI);
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(async () => (await game(page, (g) => g.self))!.z - before.z, { timeout: 10_000, intervals: [100] }).toBeGreaterThan(4);
  await game(page, (g) => g.press('KeyW', false));
  expect(errors).toEqual([]);
});

test('a supply case pays once and both players see the scout interrupt and finish a 30-second upgrade', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  // On the pavement seven metres north of the case, facing the front door.
  const world = await startGameServer({ host: '127.0.0.1', port: 0, spawn: { x: 18.5, z: -209.5, yaw: Math.PI } });
  const errors: string[] = [];
  const outbreak = () => [...world.rooms.slots.values()].find((slot) => slot.mode === 'zombies')?.room;
  const join = async (first = false) => {
    // A second browser gives the observer its own SwiftShader queue. Its
    // frames must not stall the scout's real half-second hold renewals.
    // The fixture closes the extra browser. Both HUDs and clocks stay live.
    const owner = first ? browser : await browser.browserType().launch();
    const page = await (await owner.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 0.5 })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`);
    if (first) {
      // Only defer the first wave in this isolated room. Movement, snapshots and the upgrade run at normal speed.
      await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
      const waves = outbreak()!.zombies.waves;
      waves.nextAt += 240 * TICK_HZ;
      waves.revision++;
    }
    await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
    await expect.poll(() => game(page, (g) => g.zombies.state?.joined)).toBe(true);
    return page;
  };
  try {
    const scout = await join(true);
    const room = outbreak()!;
    const player = await game(scout, (g) => g.playerId);
    const before = await game(scout, (g) => g.zombies.state!);
    expect(before.squad.searched).toBe(0);
    await expect(scout.locator('.zb-guide')).toContainText('Low Tide');
    await setYaw(scout, Math.PI);
    await game(scout, (g) => g.press('KeyW', true));
    // Stop on the case in the browser, without waiting for a server round trip to release the movement key.
    await scout.waitForFunction(() => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      if (!g.self || g.self.z < -203) return false;
      g.press('KeyW', false);
      return true;
    }, undefined, { timeout: 20_000 });
    await expect.poll(() => game(scout, (g) => g.zombies.state?.squad.searched), { intervals: [100] }).toBe(1);
    // Keep the input loop and both HUDs running. As in the soak, look up
    // from the same spot while the two SwiftShader clients share the GPU.
    const lookUp = (page: Page) => game(page, (g) => {
      const { x, y, z } = g.camera;
      g.view = [x, y, z, x + 0.01, y + 100, z];
    });
    await lookUp(scout);
    const teammate = await join();
    await lookUp(teammate);
    const team = [scout, teammate];
    expect(await game(teammate, (g) => g.room)).toBe(await game(scout, (g) => g.room));
    expect(await game(teammate, (g) => g.playerId)).not.toBe(player);
    const squad = (page: Page) => game(page, (g) => g.zombies.state!.squad);
    for (const page of team) {
      const state = await game(page, (g) => g.zombies.state!);
      expect(state.squad).toMatchObject({ runId: before.squad.runId, searched: 1, upgraded: 0, channel: null });
      expect(state.scrap).toBe(before.scrap + SUPPLY_SCRAP);
      await expect(page.locator('.zb-guide')).toBeVisible();
      await expect(page.locator('.zb-guide strong')).not.toHaveText(`+${SUPPLY_BOOST}% damage`);
    }

    // Background shader builds at join can block a whole 1.5 s heartbeat
    // window. Both clients must finish warming before we press the key.
    await Promise.all(team.map((page) => expect.poll(() => game(page, (g) =>
      g.pedsWarm && g.compileInFlight === 0)).toBe(true)));

    const start = async () => {
      await expect(scout.locator('.zb-upgrade')).toBeVisible();
      await expect(teammate.locator('.zb-upgrade')).toBeHidden();
      const pressedAt = room.tick;
      await game(scout, (g) => g.press('KeyE', true));
      // Keep the exact snapshot the assertion matched. A later network
      // update can have interrupted that channel by the time a second read runs.
      let matched!: ZombieStateMessage['squad'];
      await expect.poll(async () => {
        matched = await squad(scout);
        return matched;
      }).toMatchObject({ upgraded: 0, channel: { player, site: 0 } });
      const channel = matched.channel!;
      expect(channel.endsAt).toBeGreaterThanOrEqual(pressedAt + 30 * TICK_HZ);
      expect(channel.endsAt).toBeLessThanOrEqual(room.tick + 30 * TICK_HZ);
      await expect.poll(() => squad(teammate)).toMatchObject({ upgraded: 0, channel });
      for (const page of team) await expect(page.locator('.zb-channel')).toBeVisible();
      await expect(scout.locator('.zb-channel')).toContainText('Upgrading · Low Tide');
      await expect(teammate.locator('.zb-channel')).toContainText('Cover · Low Tide');
      expect(room.zombies.squad.channel, 'the same hold is still live on the server').toEqual(channel);
      return channel.endsAt;
    };
    const interrupted = await start();
    await game(scout, (g) => g.press('KeyE', false));
    for (const page of team) {
      await expect.poll(() => squad(page)).toMatchObject({ channel: null, upgraded: 0 });
      await expect(page.locator('.zb-channel')).toBeHidden();
    }
    expect(room.tick).toBeLessThan(interrupted);

    const finish = await start();
    expect(finish).toBeGreaterThan(interrupted);
    const snapshots = await Promise.all(team.map((page) => game(page, (g) => g.snapshots)));
    // The two software renderers still compete for the same CPU. Pace the
    // observer to the renewal cadence during the hold. The scout's input loop,
    // server clock and both sockets run normally. Check live progress on B too.
    const timer = await game(teammate, (g) => window.setInterval(() => { g.frameBudget = 1; }, 500));
    try {
      await Promise.all([
        expect.poll(async () => (await squad(scout)).upgraded, { timeout: 60_000 }).toBe(1),
        expect.poll(() => teammate.locator('.zb-channel progress').evaluate((el: HTMLProgressElement) =>
          el.value >= el.max / 4 && el.value < el.max && !el.closest('[hidden]'))).toBe(true),
      ]);
    } finally {
      await teammate.evaluate((id) => {
        window.clearInterval(id);
        (window as unknown as { __game: GameDebug }).__game.frameBudget = null;
      }, timer);
    }
    expect(room.tick).toBeGreaterThanOrEqual(finish);
    await game(scout, (g) => g.press('KeyE', false));
    for (const [i, page] of team.entries()) {
      await expect.poll(() => squad(page)).toMatchObject({ searched: 1, upgraded: 1, channel: null });
      expect(await game(page, (g) => g.snapshots)).toBeGreaterThan(snapshots[i]!);
      expect(await game(page, (g) => g.zombies.state!.scrap)).toBe(before.scrap + SUPPLY_SCRAP);
      await expect(page.locator('.zb-guide strong')).toHaveText(`+${SUPPLY_BOOST}% damage`);
      await expect(page.locator('.zb-channel')).toBeHidden();
    }
    expect(errors).toEqual([]);
  } finally {
    await world.close();
  }
});

test('Harbor Key shares live stages but gives a late join and a resumed socket silent baselines', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0, largerHordes: true });
  const outbreak = () => [...world.rooms.slots.values()].find((s) => s.mode === 'zombies')?.room;
  const join = async (first: boolean) => {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 0.5, hasTouch: !first });
    if (!first) await page.addInitScript(() => {
      localStorage.setItem('reduced-flash', 'true');
      localStorage.setItem('audio.fx', JSON.stringify({ level: 100, muted: true }));
    });
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`);
    if (first) {
      await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
      outbreak()!.zombies.waves.nextAt += 300 * TICK_HZ;
    }
    await expect.poll(() => game(page, (g) => g?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    return page;
  };
  const read = (page: Page) => game(page, (g) => g.zombies.city);
  try {
    const first = await join(true);
    const room = outbreak()!;
    const { waves } = room.zombies;
    // Fast-forward only the isolated server's fights. Both sockets use real state messages.
    const start = (wave: number) => {
      Object.assign(waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
      room.step();
      waves.nextAt += 300 * TICK_HZ;
      for (const z of room.zombies.zombies.values()) if (z.health > 0) room.zombies.damage(z.id, z.health, room.tick);
    };
    const resolveTo = (count: number) => {
      for (let n = waves.resolved; n < count; n++) waves.resolveScheduled();
      room.step();
    };
    start(1);
    await expect.poll(() => read(first)).toEqual({ ...waves.city, baseline: false });
    start(2);
    resolveTo(18);
    const evacuation = waves.city!;
    expect(evacuation.stage).toBe('evacuation');
    await expect.poll(() => read(first)).toEqual({ ...evacuation, baseline: false });
    const second = await join(false);
    await expect.poll(() => read(second)).toEqual({ ...evacuation, baseline: true });
    expect(await game(second, (g) => g.weather.reducedFlash)).toBe(true);
    expect(await game(second, (g) => g.zombies.radio)).toBe('');
    expect(waves.quota).toBe(36);
    const player = await game(first, (g) => g.playerId);
    await game(first, (g) => g.dropConnection());
    await expect.poll(() => read(first)).toEqual({ ...evacuation, baseline: true });
    expect(await game(first, (g) => g.playerId)).toBe(player);
    expect(await game(first, (g) => g.zombies.radio)).toBe('');

    const both = (expected: unknown) => Promise.all([first, second].map((page) => expect.poll(() => read(page)).toEqual(expected)));
    start(4);
    await both({ ...waves.city, baseline: false });
    start(5);
    resolveTo(Math.ceil(0.4 * waves.quota));
    for (const page of [first, second]) {
      await expect.poll(() => game(page, (g) => g.zombies.warningTick)).toBe(waves.blackoutWarningTick);
      expect((await read(page))?.stage).toBe('rolling-blackouts');
    }
    resolveTo(Math.ceil(waves.quota / 2));
    await both({ ...waves.city, baseline: false });
    start(7);
    await both({ ...waves.city, baseline: false });
    for (const page of [first, second]) {
      await expect.poll(() => game(page, (g) => g.weather.rain)).toBeGreaterThan(0);
    }
    start(8);
    resolveTo(Math.ceil(waves.quota / 2));
    await both({ ...waves.city, baseline: false });
    expect(waves.city?.stage).toBe('isolation');

    // Fill the scheduled street and model eight simultaneous conversions. Keep the
    // bodies down long enough to compare the actual IDs on both rendering clients.
    room.zombies.allies.clear();
    Object.assign(waves, { phase: 'breather', wave: 11, nextAt: room.tick });
    for (let batch = 0; batch < 12; batch++) {
      waves.nextAt = room.tick;
      room.step();
      for (const z of room.zombies.zombies.values()) if (z.health > 0) z.downUntil = room.tick + 120 * TICK_HZ;
    }
    const alive = () => [...room.zombies.zombies.values()].filter((z) => z.health > 0);
    expect(alive()).toHaveLength(42);
    const body = alive().find((z) => z.strain === 'ordinary')!;
    for (let i = 0; i < 8; i++) {
      const id = 0xe100 + i;
      room.zombies.zombies.set(id, { ...body, id, scheduled: false, x: body.x + i });
    }
    room.step();
    const expected = alive().map((z) => z.id).sort((a, b) => a - b);
    expect(expected).toHaveLength(50);
    for (const page of [first, second]) {
      await expect.poll(() => game(page, (g) => g.peds.filter((p) => p.health > 0 && p.look >= 192)
        .map((p) => p.id).sort((a, b) => a - b))).toEqual(expected);
      await expect.poll(() => game(page, (g) => {
        const drawn = new Set(g.drawnPeople());
        return g.peds.filter((p) => p.health > 0 && p.look >= 192 && drawn.has(p.id)).length;
      })).toBe(50);
    }
    for (const id of room.players.keys()) room.combat.hurt(id, 999, room.tick);
    await expect.poll(() => waves.phase).toBe('over');
    await both({ ...waves.city, baseline: false });
    await expect.poll(() => waves.phase).toBe('countdown');
    await both(undefined);
    for (const page of [first, second]) {
      await expect.poll(() => game(page, (g) => [
        g.weather.rain, g.weather.streaks, g.weather.cloud, g.zombies.radio, g.zombies.banks,
      ])).toEqual([0, 0, 0, '', [1, 1, 1, 1]]);
    }
    start(1);
    await both({ ...waves.city, baseline: false });
    expect(waves.city!.runId).toBe(evacuation.runId + 1);
    expect(waves.city!.rainStart).toBe(0);
  } finally {
    await world.close();
  }
});
