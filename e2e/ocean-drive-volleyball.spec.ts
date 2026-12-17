import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type Page } from './fixtures';
import { BEACH_VOLLEYBALL, courtPoint } from '../packages/shared/src/world/miami/lummus-courts';

const serverUrl = 'http://127.0.0.1:8898';
let server: ChildProcess;
const start = courtPoint(BEACH_VOLLEYBALL, 1.2, 8.1);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: '8898', PEDS: '0', TRAFFIC: '0', POLICE: '0', DAY_MINUTES: '0', DAY_START_HOUR: '14',
      SPAWN: [start.x, start.z, BEACH_VOLLEYBALL.yaw].join(',') }, stdio: 'inherit',
  });
  await expect.poll(async () => (await fetch(serverUrl + '/healthz').catch(() => null))?.ok, { timeout: 175_000 }).toBe(true);
});
test.afterAll(() => { server?.kill('SIGTERM'); });

interface Game {
  playerId: number;
  volley: { court: number; players: number[]; athletes: number[]; server: number; flight?: { kind: string; serial: number; slot: number } } | null;
  volleyPrompt: string | null;
  volleyDetail: string | null;
  volleyBall: { x: number; y: number; z: number } | null;
  press(code: string, down: boolean): void;
}
const read = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game?: Game }).__game;
  return { id: g?.playerId, court: g?.volley?.court, players: g?.volley?.players, athletes: g?.volley?.athletes,
    prompt: g?.volleyPrompt, detail: g?.volleyDetail, ball: g?.volleyBall };
});
async function press(page: Page, code: string, ms: number) {
  for (const down of [true, false]) {
    await page.evaluate(({ code, down }) => (window as unknown as { __game: Game }).__game.press(code, down), { code, down });
    if (down) await page.waitForTimeout(ms);
  }
}

test('two players join a Lummus rally, see the same serve over the Miami sand and leave', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const pages = await Promise.all([0, 1].map(async () => (await browser.newContext({ viewport: { width: 720, height: 405 } })).newPage()));
  const [a, b] = pages as [Page, Page];
  const errors: string[] = [];
  await Promise.all(pages.map(async page => {
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:5173/?play&quality=low&server=' + encodeURIComponent(serverUrl));
    await expect.poll(async () => (await read(page)).prompt, { timeout: 175_000 }).toContain('volleyball').catch(async error => {
      console.error(await read(page), errors);
      await page.screenshot({ path: info.outputPath('arrival.png') });
      throw error;
    });
    expect((await read(page)).court).toBe(8);
    await page.evaluate(() => {
      const w = window as unknown as { __game: Game; seen: number[] };
      w.seen = [];
      function observe() {
        if (!w.__game) return;
        const s = w.__game.volley;
        if (s?.flight?.kind === 'serve' && s.players[s.flight.slot] && w.__game.volleyBall && w.__game.volleyBall.z < -8000) w.seen.push(s.flight.serial);
        requestAnimationFrame(observe);
      }
      observe();
    });
  }));
  await press(a, 'KeyE', 150);
  await expect.poll(async () => (await read(a)).detail, { timeout: 20_000 }).toContain('Your serve');
  await press(b, 'KeyE', 150);
  await expect.poll(async () => (await read(a)).players?.filter(Boolean).length, { timeout: 20_000 }).toBe(2);
  await expect.poll(async () => (await read(b)).athletes?.filter(Boolean).length).toBe(2);
  await press(a, 'Mouse0', 700);
  const served = (page: Page) => page.evaluate(() => (window as unknown as { seen: number[] }).seen[0]);
  await expect.poll(() => served(a), { timeout: 20_000 }).toBeDefined();
  await expect.poll(() => served(b), { timeout: 20_000 }).toBe(await served(a));
  await a.screenshot({ path: info.outputPath('lummus.png') });
  await press(b, 'KeyE', 150);
  await expect.poll(async () => (await read(a)).players?.filter(Boolean).length, { timeout: 20_000 }).toBe(1);
  expect(errors).toEqual([]);
});
