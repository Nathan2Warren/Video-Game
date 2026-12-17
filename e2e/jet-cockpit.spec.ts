import { spawn } from 'node:child_process';
import { expect, test } from './fixtures';

interface Pilot {
  snapshots: number;
  miamiStart: { shown: boolean };
  press(code: string, down: boolean): void;
  lastOwnShot: { to: [number, number, number] } | null;
  screenOf(x: number, y: number, z: number): { x: number; y: number } | null;
  gunRoundsActive(): number;
  cockpit: {
    pull: number;
    roll: number;
    throttle: number;
    visor: number;
    left: [number, number, number];
    right: [number, number, number];
  } | null;
}

test('the jet pilot grips both controls through a pull, a throttle change and a camera switch', async ({ page, baseURL }) => {
  test.setTimeout(210_000);
  const url = 'http://127.0.0.1:8933';
  const server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: '8933', TRAFFIC: '0', PEDS: '0', POLICE: '0', DOGS: '0', MARINE: '0', SPAWN: '-230.8,-85.5,0' },
    stdio: 'ignore',
  });
  const game = <T>(fn: (g: Pilot) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
  const now = () => game(g => g.cockpit);
  const wait = { timeout: 15_000 };
  const toggle = () => page.locator('[data-setting="first-person"]').evaluate((el: HTMLElement) => el.click());
  try {
    await expect.poll(async () => (await fetch(url + '/healthz').catch(() => null))?.ok, { timeout: 60_000 }).toBe(true);
    await page.addInitScript(() => localStorage.setItem('first-person', 'on'));
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play&quality=low&server=${encodeURIComponent(url)}`);
    await expect.poll(() => game(g => g?.snapshots > 2 && g.miamiStart.shown), { timeout: 100_000 }).toBe(true);
    await game(g => g.press('KeyE', true));
    await expect.poll(now, wait).not.toBeNull();
    await game(g => g.press('KeyE', false));
    const idle = (await now())!;

    // On the runway the pilot looks slightly down. Shots should cluster at the nose sight, above the missile cross.
    const ring = page.locator('.hud-gun.jet');
    await expect(ring).toBeVisible(wait);
    await game(g => g.press('Mouse0', true));
    await expect.poll(() => game(g => g.gunRoundsActive()), wait).toBeGreaterThan(0);
    await game(g => g.press('Mouse0', false));
    const to = await game(g => g.screenOf(...g.lastOwnShot!.to));
    const bounds = (await ring.boundingBox())!;
    expect(Math.hypot(bounds.x + bounds.width / 2 - to!.x, bounds.y + bounds.height / 2 - to!.y)).toBeLessThan(8);
    await expect.poll(() => game(g => g.gunRoundsActive()), wait).toBe(0);

    await game(g => { g.press('KeyD', true); g.press('Space', true); });
    await expect.poll(() => game(g => g.cockpit!.pull), wait).toBeGreaterThan(0.24);
    const pulling = (await now())!;
    expect(pulling.roll).toBeLessThan(-0.2);
    expect(pulling.right[0]).toBeGreaterThan(idle.right[0] + 0.02);
    expect(pulling.right[2]).toBeGreaterThan(idle.right[2] + 0.02);
    expect(pulling.left[2]).toBeCloseTo(idle.left[2]);

    await game(g => { g.press('KeyD', false); g.press('Space', false); g.press('KeyW', true); });
    await expect.poll(() => game(g => g.cockpit!.throttle), wait).toBeLessThan(idle.throttle - 0.13);
    await game(g => { g.press('KeyW', false); g.press('KeyB', true); });
    await expect.poll(() => game(g => g.cockpit!.visor), wait).toBe(1);
    const powered = (await now())!;
    expect(powered.left[2]).toBeLessThan(idle.left[2] - 0.1);
    expect(powered.right[2]).toBeCloseTo(idle.right[2]);
    await toggle();
    await expect.poll(now, wait).toBeNull();
    await expect(page.locator('.jet-visor')).toBeHidden();
    await toggle();
    await expect.poll(() => game(g => g.cockpit?.visor), wait).toBe(0);
    await expect(page.locator('.jet-visor')).toBeVisible();
  } finally {
    server.kill('SIGTERM');
  }
});
