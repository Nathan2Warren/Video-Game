import { spawn, type ChildProcess } from 'node:child_process';
import { TICK_HZ } from '../packages/shared/src/constants';
import { Weapon } from '../packages/shared/src/combat';
import type { ZombieStateMessage } from '../packages/shared/src/net/zombie-codec';
import { dropSite, DROP_SCRAP } from '../packages/shared/src/zombies/drops';
import { MERCHANT_SITES } from '../packages/shared/src/zombies/merchant';
import { ZombieNotice } from '../packages/shared/src/zombies/shop';
import { SUPPLY_BOOST, SUPPLY_SCRAP } from '../packages/shared/src/zombies/supply-sites';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own, started with police and pedestrians on. Zombie Survival is a room mode: the player joins a zombie
// room, which is the same living city as free roam (pedestrians, police) with an outbreak on top, and must still move
// freely once the wave comes (the report this spec began with: a player frozen once wave 1 began).
const PORT = 8803;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

async function startCity() {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), MARINE: '0', PEDS: '16', POLICE: '1' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
}

// The fixture closes the pages. Stop the city too before running the two-client test.
test.afterEach(() => {
  server?.kill('SIGTERM');
  server = undefined;
});

interface GameDebug {
  weapon: number;
  ammo: number;
  camera: { x: number; y: number; z: number };
  view: number[] | null;
  holdFrames: boolean;
  pedsWarm: boolean;
  drawnPeople(): number[];
  frameBudget: number | null;
  compileInFlight: number;
  merchantVisible: boolean;
  snapshots: number;
  room: string;
  playerId: number;
  zombies: { watching: number; backup: number; notice: string; barricades: import('../packages/shared/src/zombies/barricades').Barricade[]; state: ZombieStateMessage | null; city?: ZombieStateMessage['city']; warningTick?: number; radio?: string; banks: number[] };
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

test('a player who joins a Zombie Survival room finds the city going on, police fighting the outbreak, and can still move once the wave comes', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  await startCity();
  const context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // No marker to walk to: everyone in the room is in the game, so the countdown starts on arrival.
  await expect.poll(() => hud(page), { timeout: 15_000 }).toMatch(/Zombies in/);
  await expect(page.locator('.zb-ready')).toContainText('Start wave');
  await page.keyboard.press('F8');
  await expect.poll(() => hud(page), { timeout: 20_000 }).toMatch(/Wave 1/);
  await expect(page.locator('.zb-ready')).toBeHidden();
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
    // Wait out the initial shader build before timing movement on a software renderer.
    await expect.poll(() => game(scout, (g) => g.pedsWarm && g.compileInFlight === 0), { timeout: 60_000 }).toBe(true);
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

    const snapshots = await Promise.all(team.map((page) => game(page, (g) => g.snapshots)));
    // Leave CPU for the scout's half-second renewals from the first frame of the
    // second hold. The observer draws once a second, but receives every snapshot.
    const timer = await game(teammate, (g) => {
      g.frameBudget = 0;
      return window.setInterval(() => { g.frameBudget = 1; }, 1000);
    });
    try {
      const finish = await start();
      expect(finish).toBeGreaterThan(interrupted);
      // Hold the scout's renderer beyond the 1.5 s expiry. The live connection and held key must
      // keep the original deadline, without a new press or any direct calls into the server.
      await game(scout, (g) => { g.holdFrames = true; });
      try {
        const until = room.tick + 2 * TICK_HZ;
        await expect.poll(() => room.tick).toBeGreaterThanOrEqual(until);
        expect(await game(scout, (g) => g.snapshots)).toBeGreaterThan(snapshots[0]!);
        expect(room.zombies.squad.channel?.endsAt).toBe(finish);
      } finally {
        await game(scout, (g) => { g.holdFrames = false; });
      }
      await Promise.all([
        expect.poll(async () => (await squad(scout)).upgraded, { timeout: 60_000 }).toBe(1),
        expect.poll(() => teammate.locator('.zb-channel progress').evaluate((el: HTMLProgressElement) =>
          el.value >= el.max / 4 && el.value < el.max && !el.closest('[hidden]'))).toBe(true),
      ]);
      expect(room.tick).toBeGreaterThanOrEqual(finish);
    } finally {
      await teammate.evaluate((id) => {
        window.clearInterval(id);
        (window as unknown as { __game: GameDebug }).__game.frameBudget = null;
      }, timer);
    }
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

test('a slow second street cannot consume the first countdown or take damage before its own playable frame', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0 });
  const url = `${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`;
  try {
    const first = await browser.newPage({ deviceScaleFactor: 0.5, viewport: { width: 800, height: 450 } });
    await first.goto(url);
    await expect.poll(() => game(first, g => g?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    expect(await first.locator('.load:not(.done)').count()).toBe(0);
    const room = [...world.rooms.slots.values()].find(s => s.mode === 'zombies')!.room;
    const w = room.zombies.waves;
    expect(w.phase).toBe('countdown');
    expect(w.nextAt - room.tick).toBeGreaterThan(4 * TICK_HZ);
    const second = await browser.newPage({ deviceScaleFactor: 0.5, viewport: { width: 640, height: 360 }, hasTouch: true });
    // Delay just this client's first playable draw. Snapshot and network traffic continue.
    await second.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      let slow = true;
      window.addEventListener('street-ready', () => { slow = false; });
      window.requestAnimationFrame = cb => frame(function next(t) {
        const g = (window as unknown as { __game?: GameDebug }).__game;
        if (slow && g?.snapshots) frame(next);
        else cb(t);
      });
    });
    await second.goto(url);
    await expect.poll(() => game(second, g => g?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
    const id = await game(second, g => g.playerId);
    await first.locator('.zb-ready').click();
    await expect.poll(() => w.phase).toBe('wave');
    expect(room.state(id)).toBeUndefined();
    expect(room.zombies.isPlaying(id)).toBe(false);
    expect(w.quota).toBe(48);
    for (const z of room.zombies.zombies.values()) z.downUntil = room.tick + 120 * TICK_HZ;
    w.nextAt += 120 * TICK_HZ;
    await second.evaluate(() => window.dispatchEvent(new Event('street-ready')));
    await expect.poll(() => game(second, g => g.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    expect(await second.locator('.load:not(.done)').count()).toBe(0);
    expect(await game(second, g => g.health)).toBe(100);
    expect(w.quota).toBe(48);
    expect(room.snapshotPlayers()).toHaveLength(2);
  } finally {
    await world.close();
  }
});

// A completed shader compile can still leave several frames queued on the
// GPU. Check the active page can sustain the normal half-second renewals.
const steadyFrames = (page: Page) => expect.poll(() => page.evaluate(async () => {
  let last = performance.now();
  for (let i = 0; i < 5; i++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const now = performance.now();
    if (now - last >= 500) return false;
    last = now;
  }
  return true;
})).toBe(true);

test('Last Crossing requires opt-in and two live confirmations, then a split squad stays together', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0 });
  const slot = () => world.rooms.slots.get('last-crossing-1');
  const errors: string[] = [];
  const join = async (touch: boolean) => {
    const page = await browser.newPage({ deviceScaleFactor: 0.5, viewport: { width: 800, height: 500 }, hasTouch: touch });
    page.on('pageerror', e => errors.push(e.message));
    const link = touch ? 'room=last-crossing-1&touch' : 'play=crossing&notouch';
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?${link}&quality=low&server=${encodeURIComponent(world.url)}`);
    await expect(page.getByRole('dialog')).toContainText('Room results only');
    expect(slot()?.room.players.size ?? 0).toBe(touch ? 1 : 0);
    await page.getByRole('button', { name: 'Join Last Crossing' }).click();
    await expect.poll(() => game(page, g => g?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    if (!touch) slot()!.room.zombies.waves.nextAt += 300 * TICK_HZ;
    return page;
  };
  try {
    const desk = await join(false), phone = await join(true);
    const room = slot()!.room, z = room.zombies, w = z.waves;
    const a = await game(desk, g => g.playerId), b = await game(phone, g => g.playerId);
    const read = (page: Page) => game(page, g => g.zombies.state);
    const put = (id: number, x: number, depth: number) => room.sim.setPlayer(id, {
      ...room.state(id)!, x, y: 0, z: depth, vehicle: 0, vx: 0, vz: 0,
    });
    // Stage the wave start. Accelerate the release cadence and defeat actual scheduled arrivals.
    const fifth = () => {
      Object.assign(w, { phase: 'breather', wave: 4, nextAt: room.tick });
      room.step();
      z.allies.clear();
      w.nextAt = room.tick + 120 * TICK_HZ;
      for (const enemy of z.zombies.values()) enemy.downUntil = w.nextAt;
    };
    const clear = () => {
      for (let i = 0; i < 120 && w.phase === 'wave'; i++) {
        for (const enemy of z.zombies.values()) if (enemy.health > 0) z.damage(enemy.id, 9999, room.tick);
        w.nextAt = room.tick;
        room.step();
      }
      expect(w.resolved).toBe(w.quota);
      expect(w.phase).toBe('breather');
    };
    // A vote renews every third of a second and expires after one second.
    // The observer still receives the room state over its socket, but yields
    // the software renderer to the player holding the control.
    const confirm = async (actor: Page, observer: Page, input: () => Promise<void>) => {
      await game(observer, g => { g.frameBudget = 0; });
      try {
        await actor.bringToFront();
        await steadyFrames(actor);
        await input();
      } finally {
        await game(observer, g => { g.frameBudget = null; });
      }
    };
    const vote = (action: string) => confirm(desk, phone, async () => {
      await expect(desk.locator('.lc-route button')).toContainText(action);
      await desk.keyboard.down('F8');
      try {
        await expect.poll(async () => {
          const c = (await read(phone))?.crossing;
          return action === 'Delay' ? c?.delayed : c?.members.find(m => m.id === a)?.vote;
        }).toBe(true);
      } finally { await desk.keyboard.up('F8'); }
    });
    put(a, 7, -156);
    put(b, 3, -50);
    fifth();
    await vote('Delay');
    expect(z.squad.scrap).toBe(20);
    put(a, 0, -50);
    clear();
    expect(w.nextAt - room.tick).toBe(20 * TICK_HZ);
    await vote('Leave together');
    await game(desk, g => g.dropConnection());
    await expect.poll(async () => (await read(phone))?.crossing?.members.find(m => m.id === a)?.vote).toBe(false);
    await expect.poll(async () => (await read(desk))?.crossing?.members.find(m => m.id === a)).toMatchObject({ away: false, vote: false });
    expect(await game(desk, g => g.playerId)).toBe(a);
    await vote('Leave together');
    await confirm(phone, desk, async () => {
      const touch = phone.locator('.lc-route button');
      await expect(touch).toContainText('Leave together');
      const rect = (await touch.boundingBox())!;
      const cdp = await phone.context().newCDPSession(phone);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] });
      try {
        for (const page of [desk, phone]) await expect.poll(() => read(page)).toMatchObject({
          phase: 'over', points: 125, crossing: { route: 'evacuated' },
        });
      } finally { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    });
    expect(await (await fetch(world.url + '/api/zombies/leaderboard')).json()).toEqual({ runs: [] });
    w.nextAt = room.tick;
    await expect.poll(() => w.phase).toBe('countdown');
    put(a, 0, -50);
    put(b, 7, -156);
    fifth();
    clear();
    expect(w.nextAt - room.tick).toBe(10 * TICK_HZ);
    await vote('Leave together');
    w.nextAt = room.tick;
    for (const page of [desk, phone]) await expect.poll(() => read(page)).toMatchObject({
      phase: 'wave', wave: 6, joined: true, crossing: { route: 'gone', delayed: false, members: [] },
    });
    await setYaw(desk, Math.PI);
    await game(desk, g => g.press('KeyW', true));
    await expect.poll(() => room.state(a)!.z).toBeGreaterThan(-48);
    await game(desk, g => g.press('KeyW', false));
    expect(errors).toEqual([]);
  } finally { await world.close(); }
});

test('moving out of range keeps the last four through a late join, reconnect and one real clear', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0, spawn: { x: 30, z: -216, yaw: 0 } });
  const outbreak = () => [...world.rooms.slots.values()].find(s => s.mode === 'zombies')?.room;
  const join = async (first: boolean) => {
    const page = await browser.newPage({ viewport: { width: 720, height: 405 }, hasTouch: !first });
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`);
    if (first) {
      await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
      outbreak()!.zombies.waves.nextAt += 300 * TICK_HZ;
    }
    await expect.poll(() => game(page, g => g?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    return page;
  };
  try {
    const first = await join(true);
    const room = outbreak()!, z = room.zombies, w = z.waves;
    const id = await game(first, g => g.playerId);
    const live = () => [...z.zombies.values()].filter(a => a.health > 0);
    for (let i = 0; i < 12; i++) {
      w.nextAt = room.tick;
      room.step();
      z.allies.clear();
      if (i < 11) for (const a of live()) z.damage(a.id, a.health, room.tick);
    }
    const last = live();
    expect(last).toHaveLength(4);
    for (const [i, a] of last.entries()) Object.assign(a, { x: 25 + i, z: -247, y: 0, downUntil: 0 });
    const counters = { phase: 'wave', wave: 1, left: 4, kills: 44, points: 0, scrap: 560 };
    expect(z.stateFor(id)).toMatchObject(counters);
    // Stage the long drive on one tick to isolate the distance rule from traffic and combat.
    room.sim.setPlayer(id, { ...room.state(id)!, x: 0, z: 2, y: 0, vehicle: 0, vx: 0, vz: 0 });
    room.step();
    expect(w).toMatchObject({ resolved: 44, quota: 48 });
    expect(z.stateFor(id)).toMatchObject(counters);
    await expect.poll(() => live().length).toBe(4);
    for (const a of last) {
      expect(z.zombies.get(a.id)).toBe(a);
      expect(Math.hypot(a.x, a.z - 2)).toBeLessThanOrEqual(70);
      a.downUntil = room.tick + 300 * TICK_HZ;
    }
    const read = (p: Page) => game(p, g => g.zombies.state);
    await expect.poll(() => read(first)).toMatchObject(counters);
    const second = await join(false);
    await expect.poll(() => read(second)).toMatchObject(counters);
    await game(first, g => g.dropConnection());
    await expect.poll(() => game(first, g => g.zombies.city?.baseline)).toBe(true);
    expect(await game(first, g => g.playerId)).toBe(id);
    expect(await read(first)).toMatchObject(counters);
    for (const a of last) {
      expect(z.damage(a.id, a.health, room.tick)).toBe(true);
      expect(z.damage(a.id, 999, room.tick)).toBe(false);
    }
    room.step();
    for (const page of [first, second]) {
      await expect.poll(() => read(page)).toMatchObject({ phase: 'breather', left: 0, kills: 48, points: 25, scrap: 660 });
    }
    expect(w.resolved).toBe(48);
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
    // Close the first fight with a real transition. The warning must precede
    // the Blood Moon, and the live round must survive a new socket mid-fight.
    waves.toSpawn = 0;
    room.step();
    waves.nextAt += 300 * TICK_HZ;
    await expect.poll(() => hud(first)).toContain('Next · Blood Moon');
    start(2);
    resolveTo(36);
    const evacuation = waves.city!;
    expect(evacuation.stage).toBe('evacuation');
    await expect.poll(() => read(first)).toEqual({ ...evacuation, baseline: false });
    const second = await join(false);
    await expect.poll(() => read(second)).toEqual({ ...evacuation, baseline: true });
    expect(await game(second, (g) => g.weather.reducedFlash)).toBe(true);
    expect(await game(second, (g) => g.zombies.radio)).toBe('');
    expect(waves.quota).toBe(72);
    const player = await game(first, (g) => g.playerId);
    await game(first, (g) => g.dropConnection());
    await expect.poll(() => read(first)).toEqual({ ...evacuation, baseline: true });
    expect(await game(first, (g) => g.playerId)).toBe(player);
    expect(await game(first, (g) => g.zombies.radio)).toBe('');
    for (const page of [first, second]) {
      await expect.poll(() => hud(page)).toContain('Blood Moon · Faster infected · 2× points');
    }
    waves.toSpawn = 0;
    room.step();
    waves.nextAt += 300 * TICK_HZ;
    for (const page of [first, second]) {
      await expect.poll(() => hud(page)).toContain('Blood Moon ended');
    }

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

    // Fill the scheduled street and model sixteen simultaneous conversions. Keep the
    // bodies down long enough to compare the actual IDs on both rendering clients.
    room.zombies.allies.clear();
    Object.assign(waves, { phase: 'breather', wave: 11, nextAt: room.tick });
    for (let batch = 0; batch < 12; batch++) {
      waves.nextAt = room.tick;
      room.step();
      for (const z of room.zombies.zombies.values()) if (z.health > 0) z.downUntil = room.tick + 120 * TICK_HZ;
    }
    const alive = () => [...room.zombies.zombies.values()].filter((z) => z.health > 0);
    expect(alive()).toHaveLength(84);
    const body = alive().find((z) => z.strain === 'ordinary')!;
    for (let i = 0; i < 16; i++) {
      const id = 0xe100 + i;
      room.zombies.zombies.set(id, { ...body, id, scheduled: false, x: body.x + i % 4, z: body.z + Math.floor(i / 4) });
    }
    room.step();
    const expected = alive().map((z) => z.id).sort((a, b) => a - b);
    expect(expected).toHaveLength(100);
    for (const page of [first, second]) {
      await expect.poll(() => game(page, (g) => g.peds.filter((p) => p.health > 0 && p.look >= 192)
        .map((p) => p.id).sort((a, b) => a - b))).toEqual(expected);
      await expect.poll(() => game(page, (g) => {
        const drawn = new Set(g.drawnPeople());
        return g.peds.filter((p) => p.health > 0 && p.look >= 192 && drawn.has(p.id)).length;
      })).toBe(100);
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

async function survivorPair(browser: import('@playwright/test').Browser, baseURL: string | undefined, capture: string | undefined, steady = false, zombieStartPoints = 0) {
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, peds: 0, traffic: 0, zombieStartPoints, spawn: { x: 30, z: -216, yaw: 0 } });
  const outbreak = () => [...world.rooms.slots.values()].find(slot => slot.mode === 'zombies')?.room;
  const errors: string[] = [];
  const guest = capture ? browser : await browser.browserType().launch();
  const close = async () => {
    if (guest !== browser) await guest.close();
    await world.close();
  };
  async function join(touch: boolean) {
    const owner = touch ? guest : browser;
    const viewport = capture ? { width: 960, height: 540 } : { width: 640, height: 400 };
    const quality = capture && !touch && (process.env.HARBOR_FORT_CAPTURE || process.env.HARBOR_DROP_CAPTURE) ? 'medium' : 'low';
    const page = await owner.newPage({ viewport, deviceScaleFactor: capture ? 1 : 0.5, hasTouch: touch });
    if (touch && steady) await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && m.text().includes('[frame] caught') && errors.length < 5) errors.push(m.text());
    });
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=${quality}&${touch ? 'touch' : 'notouch'}&server=${encodeURIComponent(world.url)}`);
    if (!touch) {
      await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
      outbreak()!.zombies.waves.nextAt += 240 * TICK_HZ;
    }
    await expect.poll(() => game(page, g => g?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
    if (!capture) await game(page, g => {
      // Keep both input loops and HUDs live on software renderers, as in the supply test.
      const { x, y, z } = g.camera;
      g.view = [x, y, z, x + 0.01, y + 100, z];
    });
    return page;
  }
  try {
    const helper = await join(false);
    const patient = await join(true);
    const peers = [helper, patient];
    await Promise.all(peers.map(page => expect.poll(() => game(page, g => g.pedsWarm && !g.compileInFlight), { timeout: 90_000 }).toBe(true)));
    const room = outbreak()!;
    return { helper, patient, peers, errors, room, close };
  } catch (error) {
    await close();
    throw error;
  }
}

test('the traveling merchant shares stock and requires a confirmed squad spend on touch and keyboard', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_MERCHANT_CAPTURE;
  const { room, helper: desk, patient: phone, peers, errors, close } = await survivorPair(browser, baseURL, capture, true, 1500);
  try {
    const { waves, zombies, allies, squad } = room.zombies;
    Object.assign(waves, { phase: 'breather', wave: 4, nextAt: room.tick });
    room.step();
    waves.nextAt += 210 * TICK_HZ;
    allies.clear();
    for (const z of zombies.values()) Object.assign(z, { x: 29, z: -248, downUntil: room.tick + 240 * TICK_HZ });
    const merchant = room.zombies.stateFor(await game(desk, g => g.playerId)).merchant!;
    const site = MERCHANT_SITES[merchant.site]!;
    for (const page of peers) await expect(page.locator('.zm-beacon')).toContainText('2 waves left');
    await desk.keyboard.press('m');
    await desk.getByRole('button', { name: /Merchant · 2 waves left/ }).click();
    await desk.keyboard.press('Escape');
    for (const [index, page] of peers.entries()) {
      const id = await game(page, g => g.playerId);
      const x = site.x + Math.sign(site.avenue - site.x) * 2.4;
      room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z: site.z + index * 2, vx: 0, vz: 0 });
      await expect(page.locator('.zm-beacon')).toBeEnabled();
    }
    if (capture) {
      await expect.poll(() => game(desk, g => g.merchantVisible)).toBe(true);
      await desk.evaluate(pose => { (window as unknown as { __game: GameDebug }).__game.view = pose; },
        [site.x + 6, 3, site.z + 8, site.x, 1.6, site.z]);
      await steadyFrames(desk);
      await desk.screenshot({ path: capture + '/van.jpg', quality: 92 });
    }
    // Even beside the van, B reaches the squad shop and F3 reaches the merchant.
    await desk.keyboard.press('b');
    await expect(desk.getByRole('dialog', { name: 'Squad shop' })).toBeVisible();
    await desk.keyboard.press('b');
    await desk.keyboard.press('F3');
    await phone.locator('.zm-beacon').tap();
    const shop = (page: Page) => page.getByRole('dialog', { name: 'Armored merchant' });
    for (const page of peers) await expect(shop(page)).toContainText('Your points');
    if (capture) await desk.screenshot({ path: capture + '/stock.jpg', quality: 92 });
    const balance = squad.scrap;
    await shop(desk).getByRole('button', { name: /Sword.*Your points/ }).click();
    await expect.poll(() => game(desk, g => g.zombies.state?.points)).toBe(650);
    await expect(shop(phone).getByRole('button', { name: /Sword.*Sold out/ })).toBeDisabled();
    expect(await game(phone, g => g.zombies.state?.points)).toBe(1500);
    await shop(desk).getByRole('button', { name: /Guard 1/ }).click();
    await shop(phone).getByRole('button', { name: /Guard 1/ }).tap();
    for (const page of peers) await expect(shop(page)).toContainText('Spend 40 shared scrap');
    expect(squad.scrap).toBe(balance);
    await shop(phone).getByRole('button', { name: 'Spend squad scrap' }).tap();
    for (const page of peers) {
      await expect(shop(page).getByRole('button', { name: /Sold out.*Squad scrap/ })).toBeDisabled();
      await expect.poll(() => game(page, g => g.zombies.state?.squad.guard)).toBe(1);
    }
    expect(squad.scrap).toBe(balance - 40);
    zombies.clear();
    waves.toSpawn = 0;
    room.step();
    waves.nextAt += 30 * TICK_HZ;
    for (const page of peers) await expect(page.locator('.zm-beacon')).toContainText('1 wave left');
    waves.nextAt = room.tick;
    room.step();
    zombies.clear();
    waves.toSpawn = 0;
    room.step();
    for (const page of peers) {
      await expect(shop(page)).toBeHidden();
      await expect(page.locator('.zm-beacon')).toBeHidden();
    }
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('both survivors see the perk before pickup and G passes the exact rare magazine to a teammate', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_RARE_CAPTURE;
  const { helper: desk, patient: phone, peers, errors, room, close } = await survivorPair(browser, baseURL, capture);
  try {
    const a = await game(desk, g => g.playerId);
    const b = await game(phone, g => g.playerId);
    const put = (id: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x: 30, y: 0, z, vx: 0, vz: 0, yaw: 0 });
    const carried = (page: Page) => game(page, g => g.zombies.state?.reserve.filter(r => r.rare));
    put(a, -216);
    put(b, -225);
    await setYaw(desk, 0);
    room.pickups.reward(Weapon.Smg, { x: 30, y: 0, z: -219 }, room.tick);
    for (const page of peers) {
      await expect(page.locator('.zs-rare')).toContainText('Electric SMG');
      await expect(page.locator('.zs-rare')).toContainText('Arcs to 2');
      expect(await carried(page)).toEqual([]);
    }
    if (capture) {
      const snapshots = await game(desk, g => g.snapshots);
      await expect.poll(() => game(desk, g => g.snapshots)).toBeGreaterThan(snapshots + 15);
      await desk.screenshot({ path: capture + '/rare.png' });
    }
    put(a, -219);
    await expect.poll(() => carried(desk)).toMatchObject([{ weapon: Weapon.Smg, rare: true }]);
    const arms = room.combat.arms.get(a)!;
    arms.ammo[Weapon.Smg] = 7;
    arms.reserve![Weapon.Smg] = 11;
    room.combat.draw(a, Weapon.Smg, room.tick);
    await expect.poll(() => game(desk, g => [g.weapon, g.ammo])).toEqual([Weapon.Smg, 7]);
    await expect(desk.locator('.hud-ammo b')).toHaveText('ELECTRIC SMG');
    await desk.keyboard.press('KeyG');
    await expect.poll(() => carried(desk)).toEqual([]);
    await expect(phone.locator('.zs-rare')).toContainText('Electric SMG');
    put(b, -222);
    await expect.poll(() => carried(phone)).toEqual([{ weapon: Weapon.Smg, rare: true, rounds: 11 }]);
    room.combat.draw(b, Weapon.Smg, room.tick);
    await expect.poll(() => game(phone, g => [g.weapon, g.ammo])).toEqual([Weapon.Smg, 7]);
    await expect(phone.locator('.hud-ammo b')).toHaveText('ELECTRIC SMG');
    await expect(phone.locator('.zs-rare')).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('a touch survivor and keyboard teammate share a drag and an interrupted revive after a bite', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_RESCUE_CAPTURE;
  const { helper, patient, peers, errors, room, close } = await survivorPair(browser, baseURL, capture);
  try {
    const { waves, zombies, allies } = room.zombies;
    const victim = await game(patient, g => g.playerId);
    const rescuer = await game(helper, g => g.playerId);
    const put = (id: number, x: number, z: number, yaw = 0) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, yaw });
    put(victim, 30, -216);
    put(rescuer, 30.6, -214.85);
    await setYaw(helper, 0);
    await setYaw(patient, Math.PI);
    waves.nextAt = room.tick;
    room.step();
    waves.nextAt += 120 * TICK_HZ;
    allies.clear();
    const [attacker] = zombies.values();
    for (const z of zombies.values()) z.downUntil = room.tick + 120 * TICK_HZ;
    room.state(victim)!.health = 1;
    Object.assign(attacker!, { x: 29.15, z: -216, y: 0, downUntil: 0, biteAt: room.tick + 1, biteTarget: victim });
    room.step();
    attacker!.downUntil = room.tick + 120 * TICK_HZ;
    const care = (page: Page) => game(page, g => g.zombies.state?.care);
    const deadline = room.zombies.care.patients.get(victim)!.bleedAt;
    for (const page of peers) await expect.poll(() => care(page)).toMatchObject({
      patients: [{ id: victim, bleedAt: deadline }],
    });
    const prompt = helper.locator('.care-buttons button').first();
    await expect(prompt).toContainText('Revive');
    await expect(patient.locator('.care-hud')).toContainText('Crawl to cover');
    const touch = patient.locator('.care-buttons button').first();
    await expect(touch).toContainText('Ping');
    await expect.poll(() => game(patient, g => [g.zombies.watching, g.weapon])).toEqual([0, Weapon.Sidearm]);
    await expect(patient.getByRole('button', { name: /^Watching / })).toBeHidden();
    const ammo = await game(patient, g => g.ammo);
    await game(patient, g => { g.press('KeyW', true); g.press('Mouse0', true); });
    await expect.poll(() => room.state(victim)!.z, { intervals: [50] }).toBeGreaterThan(-215.92);
    await game(patient, g => { g.press('KeyW', false); g.press('Mouse0', false); });
    await expect.poll(() => game(patient, g => g.ammo)).toBeLessThan(ammo);
    await expect.poll(() => game(patient, g => g.self?.z)).toBeGreaterThan(-215.92);
    if (capture) {
      await patient.screenshot({ path: capture + '/downed-touch.png' });
      await helper.screenshot({ path: capture + '/downed-helper.png' });
    }
    const session = await patient.context().newCDPSession(patient);
    const ping = (await touch.boundingBox())!;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ping.x + ping.width / 2, y: ping.y + ping.height / 2 }] });
    await expect.poll(async () => (await care(helper))?.patients[0]?.pingUntil).toBeGreaterThan(0);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await helper.keyboard.press('F7');
    await expect(prompt).toContainText('Drag');
    await game(helper, g => g.press('KeyE', true));
    await expect.poll(async () => (await care(patient))?.holds[0]?.action).toBe('drag');
    const beforeDrag = room.state(victim)!.z;
    await game(helper, g => g.press('KeyS', true));
    await expect.poll(() => room.state(victim)!.z, { intervals: [100] }).toBeGreaterThan(beforeDrag + 0.25);
    await game(helper, g => { g.press('KeyS', false); g.press('KeyE', false); });
    for (const page of peers) await expect.poll(async () => (await care(page))?.holds).toEqual([]);
    // Releasing movement leaves a short braking interval. Reviving requires a complete stop.
    await expect.poll(() => Math.hypot(room.state(rescuer)!.vx, room.state(rescuer)!.vz)).toBeLessThan(0.01);
    await expect(prompt).toContainText('Revive');
    const start = async () => {
      await game(helper, g => g.press('KeyE', true));
      for (const page of peers) await expect.poll(async () => (await care(page))?.holds[0]?.action, { intervals: [100] }).toBe('revive');
    };
    await start();
    room.combat.hurt(rescuer, 1, room.tick);
    await expect.poll(async () => (await care(helper))?.holds).toEqual([]);
    await game(helper, g => g.press('KeyE', false));
    await expect(prompt).toContainText('Hold');
    await start();
    const endsAt = (await care(helper))!.holds[0]!.endsAt;
    expect(endsAt).toBeLessThan(deadline);
    waves.toSpawn = 0;
    for (const z of zombies.values()) room.zombies.damage(z.id, 999, room.tick);
    for (const page of peers) await expect.poll(() => game(page, g => g.zombies.state)).toMatchObject({
      phase: 'breather', care: { holds: [{ endsAt, target: victim }] },
    });
    if (capture) {
      await setYaw(helper, -0.62);
      await expect.poll(() => room.tick, { intervals: [80] }).toBeGreaterThanOrEqual(endsAt - 2 * TICK_HZ);
      await helper.screenshot({ path: capture + '/rescue.jpg', quality: 89 });
    }
    for (const page of peers) {
      await expect.poll(() => game(page, g => {
        const s = g.zombies.state;
        return s?.joined && !s.care?.patients.length && !s.care?.holds.length;
      })).toBe(true);
      await expect(page.locator('.care-infection')).toHaveCount(0);
      await expect(page.locator('.care-hud')).not.toContainText(/INFECTED|antidote/i);
      await expect(page.locator('.care-buttons')).toBeHidden();
    }
    await game(helper, g => g.press('KeyE', false));
    await expect.poll(() => game(patient, g => g.zombies.watching)).toBe(0);
    if (capture) await patient.screenshot({ path: capture + '/revived-touch.jpg', quality: 89 });
    expect(room.state(victim)!.health).toBe(35);
    expect(room.tallyOf(victim).deaths).toBe(0);
    expect(room.zombies.stateFor(rescuer).left).toBe(0);
    for (const page of peers) expect(await game(page, g => Object.values(g.camera).every(Number.isFinite))).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

async function survivorActions(room: Awaited<ReturnType<typeof survivorPair>>['room'], desk: Page, phone: Page, a: number, b: number) {
  const prompt = (page: Page) => page.locator('.care-buttons button').first();
  const ready = steadyFrames;
  const cdp = await phone.context().newCDPSession(phone);
  const use = async (page: Page, text: string, done: () => boolean) => {
    const touch = page === phone;
    const id = touch ? b : a;
    const observer = touch ? desk : phone;
    // Keep both sockets live while the acting browser renders on the shared CPU.
    await game(observer, g => { g.frameBudget = 0; });
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        await ready(page);
        await expect(prompt(page)).toContainText(text);
        const before = room.zombies.stateFor(id);
        const player = room.players.get(id)!;
        let ack = player.ack, last = room.tick, longestGap = 0;
        if (touch) {
          const rect = (await prompt(phone).boundingBox())!;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] });
        } else await game(desk, g => g.press('KeyE', true));
        try {
          await expect.poll(() => {
            if (player.ack !== ack) { ack = player.ack; last = room.tick; }
            longestGap = Math.max(longestGap, room.tick - last);
            return done() || room.zombies.stateFor(id).noticeSeq !== before.noticeSeq;
          }, { intervals: [50] }).toBe(true);
          // Keep holding through the client's acknowledgement. Releasing on
          // the server tick alone can skip the active drag frame entirely.
          if (done()) {
            if (text === 'Drag') await expect(prompt(page)).toContainText('Release to stop');
            return;
          }
        } finally {
          if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          else await game(desk, g => g.press('KeyE', false));
        }
        // A renderer stalled through two renewal periods can legitimately
        // lose a hold. Prove cancellation was free before one fresh press.
        const after = room.zombies.stateFor(id);
        expect(after.notice, text).toBe(ZombieNotice.Interrupted);
        expect(after.scrap).toBe(before.scrap);
        expect(after.care?.holds ?? []).toEqual([]);
        expect(longestGap, text + ' interrupted without an input stall').toBeGreaterThanOrEqual(TICK_HZ);
        await ready(page);
        if (text === 'Reinforce body' && (await prompt(desk).textContent())?.includes('Fit window guards')) {
          await desk.keyboard.press('F7');
        }
      }
      throw new Error(text + ' interrupted twice');
    } finally {
      await game(observer, g => { g.frameBudget = null; });
    }
  };
  return { use, ready, prompt };
}

test('a moving car beside the beach crate cannot steal a rescue press on keyboard or touch', async ({ browser, baseURL }) => {
  const { createVehicle } = await import('../packages/shared/src/vehicle');
  const { room, helper: desk, patient: phone, errors, close } = await survivorPair(browser, baseURL, undefined);
  try {
    const a = await game(desk, g => g.playerId), b = await game(phone, g => g.playerId);
    const { use, prompt, ready } = await survivorActions(room, desk, phone, a, b);
    const { waves, zombies, allies, squad, care } = room.zombies;
    const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
    waves.nextAt = room.tick;
    room.step();
    waves.nextAt += 180 * TICK_HZ;
    allies.clear();
    for (const z of zombies.values()) z.downUntil = room.tick + 180 * TICK_HZ;
    const attacker = [...zombies.values()][0]!;
    const scrap = squad.scrap;
    for (const [helper, victim, page] of [[a, b, desk], [b, a, phone]] as const) {
      await ready(page);
      put(helper, 35.7, -220.65);
      put(victim, 36.85, -220.65);
      room.state(victim)!.health = 1;
      Object.assign(attacker, { x: 36.85, z: -221.5, y: 0, downUntil: 0, biteAt: room.tick + 1, biteTarget: victim });
      room.step();
      attacker.downUntil = room.tick + 180 * TICK_HZ;
      expect(care.pending(victim)).toBe(true);
      put(victim, 36.85, -222.7);
      room.sim.setVehicle(createVehicle(1555, 33.77, -220.65, 0));
      await expect(prompt(page)).toContainText('Move closer');
      await expect.poll(() => room.zombies.stateFor(helper).fort?.offer?.id, { timeout: 5000 }).toBe(1555);
      if (page === desk) {
        await game(page, g => g.press('KeyE', true));
        await expect(prompt(page)).toContainText('Release to retry');
        put(victim, 36.85, -220.65);
        await expect(prompt(page)).toContainText('Release to retry');
        await game(page, g => g.press('KeyE', false));
      } else put(victim, 36.85, -220.65);
      await expect(prompt(page)).toContainText('Revive');
      expect(room.zombies.stateFor(helper).care?.holds).toEqual([]);
      if (page === desk) await page.keyboard.press('F7');
      else await page.locator('.care-buttons button').last().tap();
      await expect(prompt(page)).toContainText('Drag');
      const held = () => room.zombies.stateFor(helper).care?.holds[0]?.action;
      await use(page, 'Drag', () => held() === 'drag');
      await expect.poll(held).toBeUndefined();
      await expect(prompt(page)).toContainText('Revive');
      const car = createVehicle(1555, 33.77, -220.65, 0);
      car.speed = 1.5;
      room.sim.setVehicle(car);
      await use(page, 'Revive', () => !care.pending(victim));
      expect(room.sim.vehicles.get(car.id)!.z).not.toBe(-220.65);
      expect(room.state(victim)!.health).toBeGreaterThanOrEqual(35);
      expect(room.state(helper)!.vehicle).toBe(0);
      expect(squad.scrap).toBe(scrap);
      for (const peer of [desk, phone]) await expect.poll(async () => game(peer, g => g.zombies.state?.joined && !g.zombies.state.care?.patients.length)).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally { await close(); }
});

test('fortifications synchronize keyboard builds, touch toggles, window damage, backup power and car fittings', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { createVehicle } = await import('../packages/shared/src/vehicle');
  const capture = process.env.HARBOR_FORT_CAPTURE;
  const { room, helper: desk, patient: phone, peers, errors, close } = await survivorPair(browser, baseURL, capture);
  try {
    const { waves, zombies, allies, squad, barricades } = room.zombies;
    const a = await game(desk, g => g.playerId);
    const b = await game(phone, g => g.playerId);
    const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
    // Park on the same block before the fight. Streaming a second district or
    // loading the first car mid-hold can stall SwiftShader for several seconds.
    room.sim.setVehicle(createVehicle(1555, 30, -249, 0));
    put(a, 22.85, -247.75);
    put(b, 20.85, -247.75);
    await setYaw(desk, Math.PI / 2);
    await setYaw(phone, -Math.PI / 2);
    waves.nextAt = room.tick;
    room.step();
    waves.nextAt += 220 * TICK_HZ;
    squad.scrap = 500;
    waves.revision++;
    allies.clear();
    for (const z of zombies.values()) z.downUntil = room.tick + 240 * TICK_HZ;
    const { use, ready, prompt } = await survivorActions(room, desk, phone, a, b);
    const panels = (page: Page) => game(page, g => g.zombies.barricades);
    await use(desk, 'Reinforce door', () => barricades.panels.length === 1);
    for (const p of peers) await expect.poll(() => panels(p)).toMatchObject([{ socket: 4, hp: 150 }]);
    await expect(prompt(phone)).toContainText('Open door');
    await prompt(phone).tap();
    await expect.poll(() => panels(desk)).toMatchObject([{ open: true }]);
    await use(desk, 'Close door', () => !barricades.panels[0]!.open);
    await expect(prompt(phone)).toContainText('Open door');
    put(a, 22.85, -251.5);
    await use(desk, 'Board window', () => barricades.panels.length === 2);
    await expect.poll(() => panels(phone)).toMatchObject([{}, { socket: 5, hp: 90 }]);
    // The caption is deliberately short. Let the observer present frames
    // again before the strike, without extending the in-game warning.
    await ready(phone);
    const attacker = { x: 22.6, y: 0, z: -251.5, yaw: 0, biteAt: 0, nextBite: 0 };
    expect(barricades.attack(attacker, 21, -251.5, room.tick, 1)).toBe(true);
    await expect.poll(() => game(phone, g => g.zombies.radio), { intervals: [80] }).toContain('Scraping');
    await expect.poll(() => panels(desk)).toMatchObject([{}, { hit: true, hp: 75 }]);
    await use(desk, 'Repair', () => barricades.panels[1]!.hp === 90);
    await expect.poll(() => panels(phone)).toMatchObject([{}, { hit: true, hp: 90 }]);
    put(b, 19.95, -255.55);
    await use(phone, 'Through wave 2', () => room.zombies.fort.power[1] === 2);
    await expect.poll(() => game(desk, g => g.zombies.backup)).toBe(2);
    for (const p of peers) await expect.poll(() => game(p, g => g.zombies.state)).toMatchObject({ scrap: 285, fort: { power: [0, 2, 0] } });
    put(a, 28, -249);
    await setYaw(desk, -Math.PI / 2);
    await expect(prompt(desk)).toContainText('60 scrap');
    await desk.keyboard.press('F7');
    await use(desk, 'Reinforce body', () => room.zombies.fort.cars.fitted.has(1555));
    await use(desk, 'Fit window guards', () => room.zombies.fort.cars.fitted.get(1555)?.guard === 60);
    for (const p of peers) await expect.poll(() => game(p, g => g.zombies.state)).toMatchObject({
      scrap: 125, fort: { cars: [{ id: 1555, guard: 60 }] },
    });
    if (capture) {
      put(a, 26, -244);
      await game(desk, g => { g.view = [25.6, 1.85, -252, 30, 0.8, -249]; });
      await expect.poll(() => game(desk, g => g.camera.x)).toBeCloseTo(25.6, 1);
      await expect.poll(() => game(desk, g => g.zombies.notice)).toBe('');
      await desk.screenshot({ path: capture + '/fort-car.jpg', quality: 90 });
      await game(desk, g => { g.view = null; });
    }

    // Start a blackout fight with the paid waves exhausted. Refuelling lights only the shop.
    Object.assign(waves, { phase: 'breather', wave: 5, nextAt: room.tick });
    room.step();
    waves.nextAt += 200 * TICK_HZ;
    for (const z of zombies.values()) z.downUntil = room.tick + 200 * TICK_HZ;
    put(b, 20.85, -247.75);
    put(a, 19.95, -255.55);
    // Finish the district fade and warm the storm shaders before starting a
    // timed hold. Slow software renderers can miss a renewal during that switch.
    for (const p of peers) {
      await expect.poll(() => game(p, g => [g.zombies.backup, ...g.zombies.banks, g.compileInFlight])).toEqual([0, 0, 0, 0, 0, 0]);
    }
    await expect(prompt(desk)).toContainText('Through wave 7');
    await use(desk, 'Refuel', () => room.zombies.fort.power[1] === 7);
    for (const p of peers) {
      await expect.poll(() => game(p, g => [g.zombies.backup, ...g.zombies.banks])).toEqual([2, 0, 0, 0, 0]);
      await expect.poll(() => game(p, g => g.zombies.state?.fort?.power)).toEqual([0, 7, 0]);
    }
    await game(phone, g => g.dropConnection());
    await expect.poll(() => game(phone, g => g.zombies.city?.baseline)).toBe(true);
    await expect.poll(() => panels(phone)).toMatchObject([{}, { hit: true, hp: 90 }]);
    expect(await game(phone, g => g.zombies.radio)).not.toContain('Scraping');
    expect(await game(phone, g => g.zombies.backup)).toBe(2);
    if (capture) {
      put(a, 24, -241);
      await game(desk, g => { g.view = [26.6, 1.7, -245.4, 21.7, 1.55, -249.5]; });
      await expect.poll(() => game(desk, g => g.camera.x)).toBeCloseTo(26.6, 1);
      await desk.screenshot({ path: capture + '/safehouse.jpg', quality: 90 });
      await game(desk, g => { g.view = [18, 1.65, -249.5, 21.85, 1.3, -249.7]; });
      await expect.poll(() => game(desk, g => g.camera.x)).toBeCloseTo(18, 1);
      await desk.screenshot({ path: capture + '/safehouse-inside.jpg', quality: 90 });
    }
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('Harbor Key shares supply flights, keyboard and touch claims, and a blackout delivery', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_DROP_CAPTURE;
  const { room, helper: desk, patient: phone, peers, errors, close } = await survivorPair(browser, baseURL, capture, true);
  try {
    const { waves, zombies, allies, drops, squad } = room.zombies;
    const a = await game(desk, g => g.playerId);
    const b = await game(phone, g => g.playerId);
    const { use, ready } = await survivorActions(room, desk, phone, a, b);
    const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
    const view = (page: Page, pose: number[]) => page.evaluate(v => { (window as unknown as { __game: GameDebug }).__game.view = v; }, pose);
    const sync = async (expected: Partial<ZombieStateMessage>) => {
      await Promise.all(peers.map(p => expect.poll(() => game(p, g => g.zombies.state)).toMatchObject(expected)));
    };
    for (const wave of [3, 6]) {
      put(a, 30, -216); put(b, 31, -216);
      Object.assign(waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
      room.step();
      waves.nextAt += 220 * TICK_HZ;
      allies.clear();
      for (const z of zombies.values()) Object.assign(z, { x: 29, z: -248, downUntil: room.tick + 240 * TICK_HZ });
      const incoming = { ...drops.state! };
      const site = dropSite(incoming.site)!;
      expect(incoming.landed).toBe(false);
      await sync({ wave, phase: 'wave', drop: incoming });
      for (const p of peers) await expect(p.locator('.care-hud')).toContainText('ETA');
      if (wave === 6) {
        for (const p of peers) await expect.poll(() => game(p, g => g.zombies.city?.stage)).toBe('grid-failure');
        expect(await game(phone, g => g.weather.reducedFlash)).toBe(true);
      }
      if (capture && wave === 3) {
        await view(desk, [site.x + 18, 5.4, site.z + 14, site.x + 7, 11.2, site.z - 5]);
        await expect.poll(() => incoming.landsAt - room.tick, { intervals: [100] }).toBeLessThan(3 * TICK_HZ);
        await desk.screenshot({ path: capture + '/flight.jpg', quality: 92 });
      }
      await expect.poll(() => drops.state?.landed).toBe(true);
      await sync({ drop: { ...incoming, landed: true } });
      for (const p of peers) await expect(p.locator('.care-hud')).toContainText('Beacon');
      if (wave === 3) {
        // A live warning must follow the entire wave panel as its details wrap.
        for (const page of [desk, phone]) {
          const toggle = page.locator('.zb-toggle');
          for (const expanded of [false, true, false]) {
            if (await toggle.getAttribute('aria-expanded') !== String(expanded)) {
              if (page === phone) await toggle.tap();
              else await page.keyboard.press('F6');
            }
            await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
            const panel = await page.locator('.zb').boundingBox();
            const warning = await page.locator('.care-hud').boundingBox();
            expect(warning!.y).toBeGreaterThan(panel!.y + panel!.height);
            expect(warning!.y + warning!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
            if (expanded && capture) await page.screenshot({ path: capture + (page === phone ? '/beacon-touch.jpg' : '/beacon-f6.jpg'), quality: 90 });
          }
        }
      }
      put(a, site.x + 1.25, site.z);
      put(b, site.x, site.z + 1.25);
      const before = squad.scrap;
      const actor = wave === 3 ? desk : phone;
      await expect(actor.locator('.care-buttons button').first()).toContainText('Open');
      if (capture) {
        await view(actor, [site.x + 2.4, 1.25, site.z - 2.3, site.x, 0.74, site.z]);
        await expect.poll(() => game(actor, g => g.camera.x)).toBeCloseTo(site.x + 2.4, 1);
        await actor.screenshot({ path: capture + (wave === 3 ? '/drop.jpg' : '/drop-blackout.jpg'), quality: 92 });
      }
      await ready(actor);
      await use(actor, 'Open', () => squad.scrap === before + DROP_SCRAP);
      await sync({ scrap: before + DROP_SCRAP });
      for (const p of peers) {
        await expect(p.locator('.care-buttons button').first()).toBeHidden();
      }
      // Neither the helicopter nor the alarm may hold up the break.
      zombies.clear();
      waves.toSpawn = 0;
      await sync({ phase: 'breather' });
      for (const p of peers) expect(await game(p, g => g.zombies.state?.drop)).toBeUndefined();
      expect(errors).toEqual([]);
    }
  } finally {
    await close();
  }
});

test('walking onto a power-up shares one deadline with a touch teammate', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_POWER_CAPTURE;
  const { room, helper, patient, peers, errors, close } = await survivorPair(browser, baseURL, capture);
  try {
    const { powers, waves, zombies, allies } = room.zombies;
    const runner = await game(helper, g => g.playerId);
    const teammate = await game(patient, g => g.playerId);
    room.sim.setPlayer(runner, { ...room.state(runner)!, x: 30, y: 0, z: -216, yaw: 0 });
    room.sim.setPlayer(teammate, { ...room.state(teammate)!, x: 35, y: 0, z: -216 });
    await setYaw(helper, 0);
    waves.nextAt = room.tick;
    room.step();
    waves.nextAt += 120 * TICK_HZ;
    allies.clear();
    for (const z of zombies.values()) z.downUntil = room.tick + 120 * TICK_HZ;
    powers.place('double', { x: 30.85, y: 0, z: -220 }, room.tick);
    await Promise.all(peers.map(page => expect.poll(() => game(page, g =>
      g.zombies.state?.powers?.pickups[0]?.kind)).toBe('double')));
    const hint = helper.locator('.power-near');
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('Double Points');
    if (capture) {
      const initial = await hint.textContent();
      await expect.poll(() => hint.textContent()).not.toBe(initial);
      await helper.screenshot({ path: capture + '/pickup.jpg', quality: 90 });
      await patient.screenshot({ path: capture + '/pickup-side.jpg', quality: 90 });
    }
    await game(helper, g => g.press('KeyW', true));
    await expect.poll(() => powers.state()?.last?.kind).toBe('double');
    await game(helper, g => g.press('KeyW', false));
    const until = powers.state()!.effects[0]!.until;
    await Promise.all(peers.map(async page => {
      const timer = page.locator('.power-effects span:visible');
      await expect(timer).toHaveText(/Double Points\d+s/);
      expect(await game(page, g => g.zombies.state?.powers)).toMatchObject({
        pickups: [], effects: [{ kind: 'double', until }],
      });
    }));
    for (const page of peers) {
      const notice = page.locator('.power-notice');
      await expect(notice).toContainText('Double Points');
      await expect(notice).toContainText('Squad');
      await expect(notice).toContainText('2× points for hits, kills and wave clears');
    }
    if (capture) await patient.screenshot({ path: capture + '/squad.jpg', quality: 90 });
    // An instant pickup gets its own explanation while the original countdown continues.
    powers.place('max', room.state(teammate)!, room.tick);
    for (const page of peers) {
      const notice = page.locator('.power-notice');
      await expect(notice).toContainText('Max Ammo');
      await expect(notice).toContainText('Squad · Instant');
      await expect(notice).toContainText('including reserves');
      await expect(page.locator('.power-tray')).toContainText('Double Points');
    }
    if (capture) await helper.screenshot({ path: capture + '/instant.jpg', quality: 90 });
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('keyboard and touch survivors can ready up together and withdraw before the final vote', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { room, helper, patient, peers, errors, close } = await survivorPair(browser, baseURL, undefined);
  try {
    const button = (p: Page) => p.locator('.zb-ready');
    for (const p of peers) await expect(button(p)).toContainText('Ready up · 0/2');
    await expect(button(patient)).not.toContainText('F8');
    await patient.tap('.zb-ready');
    await expect(button(patient)).toContainText('Undo ready · 1/2');
    await expect(button(helper)).toContainText('Ready up · 1/2');
    await patient.tap('.zb-ready');
    await expect(button(helper)).toContainText('Ready up · 0/2');
    await helper.keyboard.press('F8');
    await expect(button(patient)).toContainText('Ready up · 1/2');
    expect(room.zombies.waves.phase).toBe('countdown');
    await patient.tap('.zb-ready');
    for (const p of peers) {
      await expect(button(p)).toBeHidden();
      await expect.poll(() => game(p, g => g.zombies.state?.phase)).toBe('wave');
    }
    expect(room.zombies.waves.quota).toBe(60);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test('squad shop previews place once without firing and a touch teammate can pack field equipment for free redeployment', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const capture = process.env.HARBOR_GEAR_CAPTURE;
  const { room, helper: desk, patient: phone, peers, errors, close } = await survivorPair(browser, baseURL, capture);
  try {
    const { waves, zombies, allies, squad, fort } = room.zombies;
    const a = await game(desk, g => g.playerId);
    const b = await game(phone, g => g.playerId);
    const { ready, use, prompt } = await survivorActions(room, desk, phone, a, b);
    const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });
    const team = (page: Page) => game(page, g => ({ gear: g.zombies.state?.fort?.gear, scrap: g.zombies.state?.scrap }));
    const shop = desk.getByRole('dialog', { name: 'Squad shop' });
    const menu = async (group: RegExp) => {
      await ready(desk);
      await desk.keyboard.press('b');
      await shop.getByRole('button', { name: group }).click();
    };
    const aim = async (yaw: number) => {
      const { width, height } = desk.viewportSize()!;
      // Move off the shop button before setting the heading. Under pointer lock this move also turns the camera.
      await desk.mouse.move(width / 2, height / 2);
      await setYaw(desk, yaw);
    };
    put(a, 30, -216);
    put(b, 35, -216);
    await setYaw(desk, 0);
    waves.nextAt = room.tick;
    room.step();
    waves.nextAt += 210 * TICK_HZ;
    squad.scrap = 200;
    waves.revision++;
    allies.clear();
    for (const z of zombies.values()) z.downUntil = room.tick + 220 * TICK_HZ;
    await expect.poll(() => team(desk)).toMatchObject({ scrap: 200 });
    const arms = room.combat.arms.get(a)!;
    const ammo = arms.ammo[Weapon.Sidearm];
    expect(arms.weapon).toBe(Weapon.Sidearm);
    await desk.keyboard.down('Tab');
    await expect(desk.locator('.room-standings')).toBeVisible();
    await expect(shop).toBeHidden();
    await desk.keyboard.up('Tab');
    await expect(desk.locator('.room-standings')).toBeHidden();
    await menu(/^Equipment/);
    const buy = shop.getByRole('button', { name: /^Spotlight · 25 scrap/ });
    await expect(buy).toBeEnabled();
    if (capture) await desk.screenshot({ path: capture + '/equipment-shop.jpg', quality: 90 });
    await buy.click();
    await expect(prompt(desk)).toContainText('Place Spotlight');
    expect(fort.gear.items).toHaveLength(0);
    expect(squad.scrap).toBe(200);
    await aim(0);
    await desk.mouse.down();
    await desk.mouse.up();
    // Looking away during installation must not redirect the kit.
    await setYaw(desk, Math.PI);
    await expect.poll(() => fort.gear.items.length).toBe(1);
    expect(fort.gear.items[0]!.z).toBeCloseTo(-217.8, 1);
    await setYaw(desk, 0);
    expect(arms.ammo[Weapon.Sidearm]).toBe(ammo);
    for (const page of peers) await expect.poll(() => team(page)).toMatchObject({
      scrap: 175, gear: [{ kind: 'spotlight', packed: false, owner: a }],
    });
    const { x, z, id } = fort.gear.items[0]!;
    put(b, x + 1, z);
    const cycle = phone.locator('.care-buttons button').last();
    await expect(cycle).toContainText('Pack Spotlight');
    await cycle.tap();
    await use(phone, 'Pack Spotlight', () => fort.gear.items[0]!.packed);
    for (const page of peers) await expect.poll(() => team(page)).toMatchObject({
      scrap: 175, gear: [{ kind: 'spotlight', packed: true }],
    });
    expect(fort.gear.items[0]!.id).not.toBe(id);
    put(a, 33, -209);
    await expect.poll(() => game(desk, g => g.self?.x)).toBeCloseTo(33, 1);
    await menu(/^Equipment/);
    await shop.getByRole('button', { name: /^Deploy free · Spotlight/ }).click();
    await use(desk, 'Deploy Spotlight', () => !fort.gear.items[0]!.packed);
    for (const page of peers) await expect.poll(() => team(page)).toMatchObject({
      scrap: 175, gear: [{ kind: 'spotlight', packed: false, x: expect.closeTo(33, 1) }],
    });
    expect(squad.purchases).toBe(1);

    // Use the same pair for the quick-build shortcut and the shop. Neither selection spends scrap.
    await test.step('cancel a quick build, then turn before placing a barricade from the shop', async () => {
      put(a, 30, -216);
      put(b, 35, -216);
      await expect.poll(() => game(desk, g => g.self?.x)).toBeCloseTo(30, 1);
      await setYaw(desk, 0);
      await desk.keyboard.press('F4');
      await expect(prompt(desk)).toContainText('Place Wooden barricade');
      await desk.keyboard.press('Escape');
      await expect(prompt(desk).filter({ hasText: 'Place Wooden barricade' })).toBeHidden();
      await expect(desk.locator('.sm')).toBeHidden();
      await menu(/^Supplies/);
      await expect(shop.getByRole('button', { name: /^Guard ·/ })).toBeVisible();
      await desk.keyboard.press('ArrowRight');
      await expect(shop.getByRole('button', { name: /^Structures/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(buy).toBeHidden();
      if (capture) await desk.screenshot({ path: capture + '/structures-shop.jpg', quality: 90 });
      await shop.getByRole('button', { name: /^Wooden barricade/ }).click();
      await expect(prompt(desk)).toContainText('Place Wooden barricade');
      await aim(-Math.PI / 2);
      await expect.poll(() => arms.aim).toBeCloseTo(-Math.PI / 2, 2);
      expect(room.zombies.barricades.panels).toHaveLength(0);
      expect(squad.scrap).toBe(175);
      if (capture) {
        // Frame the player beside the panel so the preview and the built model can be compared.
        await game(desk, g => { g.view = [27.5, 2.8, -212.8, 31.6, 1.1, -216]; });
        await ready(desk);
        await desk.screenshot({ path: capture + '/barricade-preview.jpg', quality: 90 });
      }
      await desk.mouse.down();
      await desk.mouse.up();
      for (const page of peers) {
        await expect.poll(() => game(page, g => g.zombies.barricades)).toMatchObject([
          { x: expect.closeTo(32.25, 1), z: expect.closeTo(-216, 1), yaw: expect.closeTo(-Math.PI / 2, 2) },
        ]);
        await expect.poll(() => game(page, g => g.zombies.state?.scrap)).toBe(135);
      }
      expect(squad.purchases).toBe(2);
      expect(arms.ammo[Weapon.Sidearm]).toBe(ammo);
      if (capture) {
        await ready(desk);
        await expect.poll(() => game(desk, g => g.compileInFlight)).toBe(0);
        await desk.screenshot({ path: capture + '/barricade-placed.jpg', quality: 90 });
      }
    });
    await test.step('tap Build to preview and tap Place to confirm on touch', async () => {
      await setYaw(phone, 0);
      await phone.locator('.zb-toggle').tap();
      await phone.locator('.sq-bar').getByRole('button', { name: /^Build/ }).tap();
      await expect(prompt(phone)).toContainText('Place Wooden barricade');
      expect(squad.scrap).toBe(135);
      if (capture) await phone.screenshot({ path: capture + '/barricade-touch.jpg', quality: 90 });
      await prompt(phone).tap();
      for (const page of peers) {
        await expect.poll(() => game(page, g => g.zombies.barricades.length)).toBe(2);
        await expect.poll(() => game(page, g => g.zombies.state?.scrap)).toBe(95);
      }
      expect(squad.purchases).toBe(3);
    });
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});
