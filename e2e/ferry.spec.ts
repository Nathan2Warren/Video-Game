import { expect, test, type Page } from './fixtures';
import { startGameServer } from '../packages/server/src/game-server';
import { FERRY_DOCKS, type FerryDock } from '../packages/shared/src/world/ferries';

type Point = { x: number; y: number; z: number };
type Client = {
  playerId: number; self: Point & { mode?: number }; snapshots: number;
  setYaw(yaw: number): void;
  press(code: string, down: boolean): void;
  miamiStart: { shown: boolean }; pedsWarm: boolean; compileInFlight: number;
  miami: { holdGaveUp: boolean; colliders: number };
  shownRemotes: number[];
  remotes: (Point & { id: number })[];
  ferry: { prompt: string | null; holding: boolean; arrived: boolean };
  corrections: { tick: number; dx: number; dz: number }[];
  bufferTicks: { latest: number }; holdFrames: boolean;
  sample?: { start: number; low: number; high: number; tick: number; worst: number; done: boolean; frames: number };
};
const read = <T>(page: Page, fn: (g: Client) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

// Follow the same input path as walking on foot. Stop inside the painted circle
// before pressing Use. The second leg still waits out the full server cooldown.
async function walkToBoard(page: Page, spot: FerryDock['boarding'][number]) {
  await page.evaluate(async ({ x, z }) => {
    const g = (window as unknown as { __game: Client }).__game;
    const until = performance.now() + 15000;
    try {
      while (Math.hypot(g.self.x - x, g.self.z - z) > 1.3) {
        const p = g.self;
        if (p.mode || performance.now() > until) throw new Error('Walk to boarding circle failed: ' + JSON.stringify({ p, x, z }));
        // Stay on the narrow walk until the platform widens, then turn towards the selected board.
        const dx = p.x - x;
        g.setYaw(Math.atan2(dx, Math.abs(dx) > 1.7 ? 0 : p.z - z));
        g.press('AltLeft', true);
        g.press('KeyW', true);
        await new Promise(requestAnimationFrame);
      }
    } finally {
      g.press('KeyW', false);
      g.press('AltLeft', false);
    }
  }, spot);
}

for (const mainland of FERRY_DOCKS.filter((d) => !d.zone)) {
  for (const miami of FERRY_DOCKS.filter((d) => d.zone)) {
    const phone = mainland.id === 'isla' && miami.id === 'miami-beach-marina';
    test(`${mainland.id} to ${miami.id} and back${phone ? ' by touch' : ''}`, async ({ browser, baseURL }) => {
      test.setTimeout(330000);
      const server = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0, police: false });
      const rider = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 640, height: 360 } });
      const errors: string[] = [];
      const join = async (page: Page, dock: FerryDock) => {
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto((baseURL ?? 'http://127.0.0.1:5173') + '/?play&look=0&quality=low&at=' + dock.place + '&server=' + encodeURIComponent(server.url), { waitUntil: 'domcontentloaded' });
        // Snapshots start behind the loading screen. Both the rider and the
        // observer need a playable view before we time input to the first pose.
        await expect.poll(() => read(page, (g) => !!g?.self && g.snapshots > 2 &&
          g.miamiStart.shown && g.pedsWarm && g.compileInFlight === 0), { timeout: 90000 }).toBe(true);
        const p = await read(page, (g) => g.self);
        expect(Math.hypot(p.x - dock.arrival.x, p.z - dock.arrival.z)).toBeLessThan(0.3);
        expect(Math.abs(p.y)).toBeLessThan(0.3);
        expect(p.mode ?? 0).toBe(0);
        return p;
      };
      try {
        await join(rider, mainland);
        const id = await read(rider, (g) => g.playerId);
        // Give the witness its own renderer. Otherwise its first view of the
        // rider queues behind the rider loading Miami on the same software GPU.
        // The fixture closes the browser, even if a crossing fails.
        const observer = await browser.browserType().launch();
        const leg = async (from: FerryDock, to: FerryDock) => {
          const spot = from.boarding.find((s) => s.to === to.id)!;
          const witness = await observer.newPage({ viewport: { width: 480, height: 270 } });
          const waiting = await join(witness, to);
          await walkToBoard(rider, spot);
          await expect.poll(() => read(rider, (g) => g.ferry.prompt), { timeout: 90000 }).toBe((phone ? 'Tap ENTER: ' : 'Press E: ') + spot.label);
          if (phone) {
            await expect(rider.locator('.tc-rotate')).toBeHidden();
            await expect(rider.locator('.tc-use')).toHaveText('ENTER');
            await expect(rider.locator('.tc-use')).toBeInViewport({ ratio: 1 });
            const label = rider.locator('.pl-prompt.tc-ferry');
            await expect(label).toBeInViewport({ ratio: 1 });
            await expect(label).toHaveText('Tap ENTER: ' + spot.label);
            const rect = (await label.boundingBox())!;
            for (const selector of ['.tc-scope', '.tc-use']) {
              const control = (await rider.locator(selector).boundingBox())!;
              expect(rect.y + rect.height).toBeLessThan(control.y);
            }
          }
          await rider.evaluate(() => {
            const g = (window as unknown as { __game: Client }).__game;
            const sample = () => {
              // The previous leg may also be marked arrived. Reset at this departure.
              if (g.ferry.holding) {
                const s: NonNullable<Client['sample']> = { start: 0, low: Infinity, high: -Infinity, tick: 0, worst: 0, done: false, frames: 0 };
                g.sample = s;
                const watch = () => {
                  if (g.ferry.arrived) {
                    if (!s.start && !g.ferry.holding) {
                      s.start = performance.now();
                      s.tick = g.bufferTicks.latest;
                    }
                    s.low = Math.min(s.low, g.self.y);
                    s.high = Math.max(s.high, g.self.y);
                    s.frames++;
                    if (s.start) for (const c of g.corrections) {
                      if (c.tick >= s.tick) s.worst = Math.max(s.worst, Math.hypot(c.dx, c.dz));
                    }
                    if (s.start && performance.now() - s.start >= 5400) {
                      s.done = true;
                      return;
                    }
                  }
                  requestAnimationFrame(watch);
                };
                requestAnimationFrame(watch);
              } else requestAnimationFrame(sample);
            };
            Reflect.deleteProperty(g, 'sample');
            requestAnimationFrame(sample);
          });
          // Time from the actual keyboard/touch event to the first remote pose drawn on B.
          await rider.evaluate((touch) => {
            document.addEventListener(touch ? 'pointerdown' : 'keydown', () => performance.mark('board'), { capture: true, once: true });
          }, phone);
          const seen = witness.waitForFunction(({ id, x, z }) => {
            const g = (window as unknown as { __game: Client }).__game;
            return g.shownRemotes.includes(id) && g.remotes.some((r) => r.id === id && Math.hypot(r.x - x, r.z - z) <= 10) && performance.timeOrigin + performance.now();
          }, { id, ...to.arrival }, { timeout: 15000 });
          if (phone) await rider.locator('.tc-use').tap();
          else await rider.keyboard.press('e');
          const first = await (await seen).jsonValue();
          const start = await rider.evaluate(() => performance.timeOrigin + performance.getEntriesByName('board').at(-1)!.startTime);
          expect(Number(first) - start).toBeGreaterThan(0);
          expect(Number(first) - start).toBeLessThanOrEqual(3000);
          expect(await read(witness, (g) => g.ferry.arrived || g.ferry.holding)).toBe(false);
          const landed = server.room.state(id)!;
          expect(Math.hypot(landed.x - waiting.x, landed.z - waiting.z)).toBeGreaterThanOrEqual(1);
          expect(landed.mode ?? 0).toBe(0);
          expect(Math.abs(landed.y)).toBeLessThan(0.3);
          await witness.close();
          await expect.poll(() => read(rider, (g) => g.sample?.done), { timeout: 60000 }).toBe(true);
          const { self, sample, corrections, playerId } = await read(rider, (g) => ({ self: g.self, sample: g.sample!, corrections: g.corrections, playerId: g.playerId }));
          expect(playerId).toBe(id);
          if (phone) await expect(rider.locator('.tc-rotate')).toBeHidden();
          expect(Math.hypot(self.x - to.arrival.x, self.z - to.arrival.z)).toBeLessThanOrEqual(3);
          expect(self.mode ?? 0).toBe(0);
          if (to.zone) {
            expect(await read(rider, (g) => !g.miami.holdGaveUp && g.miami.colliders > 0)).toBe(true);
            if (server.miamiTables) expect(server.miamiTables.groundField.tiles.size).toBeGreaterThan(0);
          }
          expect(sample.frames).toBeGreaterThan(1);
          expect(sample.worst).toBeLessThanOrEqual(0.5);
          expect(Math.max(Math.abs(sample.low), Math.abs(sample.high), sample.high - sample.low)).toBeLessThan(0.3);
          for (const c of corrections.filter((c) => c.tick >= sample.tick)) expect(Math.hypot(c.dx, c.dz)).toBeLessThanOrEqual(0.5);
        };
        await leg(mainland, miami);
        await leg(miami, mainland);
        expect(errors).toEqual([]);
      } finally {
        await server.close();
      }
    });
  }
}
