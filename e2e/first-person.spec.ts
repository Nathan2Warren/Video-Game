import { spawn } from 'node:child_process';
import { expect, test } from './fixtures';

interface GameDebug {
  snapshots: number;
  framesDrawn: number;
  fixedDt: number | null;
  arms: { localTick: number; nextLocalShot: number };
  self: { x: number; z: number };
  camera: { x: number; z: number };
  lastOwnShot: { tick: number; to: [number, number, number] } | null;
  setYaw(yaw: number): void;
  setPitch(pitch: number): void;
  press(code: string, down: boolean): void;
  screenOf(x: number, y: number, z: number): { x: number; y: number } | null;
}

test('first person projects the server-reported wall contact at the center of the canvas', async ({ page }) => {
  test.setTimeout(180_000);
  // Casa Luma's flat north wall faces the street at z = -429 (breakable-walls.spec.ts).
  const url = 'http://127.0.0.1:8831';
  const server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: '8831', TRAFFIC: '0', PEDS: '0', POLICE: '0', DOGS: '0', MARINE: '0', SPAWN: '-45,-437,3.14159' },
    stdio: 'ignore',
  });
  const game = <T>(fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
  try {
    await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok, { timeout: 60_000 }).toBe(true);
    await page.addInitScript(() => localStorage.setItem('first-person', 'on'));
    await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
    await expect.poll(() => game((g) => g?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
    const frame = await game((g) => {
      g.setYaw(Math.PI);
      g.setPitch(-0.09);
      return g.framesDrawn;
    });
    await expect.poll(() => game((g) => g.framesDrawn), { timeout: 20_000 }).toBeGreaterThan(frame + 1);
    expect(await game((g) => Math.hypot(g.camera.x - g.self.x, g.camera.z - g.self.z))).toBeLessThan(0.35);

    const tick = await game((g) => g.lastOwnShot?.tick ?? -1);
    // Send exactly one input, even when the renderer is several ticks behind on CI.
    await game((g) => {
      g.fixedDt = 1 / 30;
      const before = g.arms.nextLocalShot;
      g.press('Mouse0', true);
      const release = () => {
        if (g.arms.nextLocalShot === before) return requestAnimationFrame(release);
        g.press('Mouse0', false);
        g.fixedDt = null;
      };
      requestAnimationFrame(release);
    });
    try {
      await expect.poll(() => game((g) => g.lastOwnShot?.tick ?? -1), { timeout: 20_000 }).toBeGreaterThan(tick);
    } finally {
      await game((g) => g.press('Mouse0', false));
    }
    // Project that first impact from the original view once the kick has settled.
    await expect.poll(() => game((g) => g.arms.localTick - g.arms.nextLocalShot), { timeout: 20_000 }).toBeGreaterThan(15);
    const { z, offset } = await game((g) => {
      const at = g.lastOwnShot!.to;
      const p = g.screenOf(...at);
      const r = document.querySelector('body > canvas')!.getBoundingClientRect();
      return { z: at[2], offset: p ? Math.hypot(p.x - r.left - r.width / 2, p.y - r.top - r.height / 2) : Infinity };
    });
    expect(z).toBeCloseTo(-429, 1);
    expect(offset).toBeLessThan(2);
  } finally {
    server.kill('SIGTERM');
  }
});
