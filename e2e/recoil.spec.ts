import { expect, test } from './fixtures';

interface GameDebug {
  snapshots: number;
  camera: { x: number; y: number; z: number };
  self: { x: number; z: number } | null;
  weapon: number;
  ammo: number;
  lastOwnShot: { from: [number, number, number]; to: [number, number, number] } | null;
  setYaw(yaw: number): void;
  setPitch(pitch: number): void;
  press(code: string, down: boolean): void;
  screenOf(x: number, y: number, z: number): { x: number; y: number } | null;
}

test('a first-person carbine burst lifts and turns the view, then settles under a fixed crosshair', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('first-person', 'on'));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await page.waitForFunction(() => {
    const g = (window as unknown as { __game?: GameDebug }).__game;
    return g && g.snapshots > 2 && g.self && g.ammo > 0 && Math.hypot(g.camera.x - g.self.x, g.camera.z - g.self.z) < 0.35;
  }, undefined, { timeout: 80_000 });
  const weapon = await page.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug }).__game;
    g.setYaw(0);
    g.setPitch(Math.atan(0.5)); // Look over the street so the burst passes above players sharing this server.
    return g.weapon;
  });
  expect(weapon).toBe(0);

  // The initial point projects lower as the camera climbs. Sample the rendered view on
  // animation frames and the server's ammo count so even slow renderers catch the burst.
  const waitForView = (startAmmo: number | null) => page.waitForFunction((ammo) => {
    const g = (window as unknown as { __game: GameDebug }).__game;
    const c = g.camera;
    const p = g.screenOf(c.x, c.y + 25, c.z - 50);
    if (!p) return false;
    const dx = p.x - innerWidth / 2, dy = p.y - innerHeight / 2;
    if (ammo === null) return Math.hypot(dx, dy) < 1;
    if (g.ammo > ammo - 4 || dy <= 1 || Math.abs(dx) <= 1 || !g.lastOwnShot) return false;
    // Check the server's actual event as well as the view. A cosmetic camera shake would
    // still leave every event on the initial northward line with a slope of 0.5.
    const { from, to } = g.lastOwnShot;
    const horizontal = Math.hypot(to[0] - from[0], to[2] - from[2]);
    return Math.abs(to[0] - from[0]) > horizontal * 0.001 && to[1] - from[1] > horizontal * 0.51;
  }, startAmmo, { timeout: 20_000 });
  await waitForView(null);
  const ammo = await page.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug }).__game;
    g.press('Mouse0', true);
    return g.ammo;
  });
  try {
    await waitForView(ammo);
    const crosshair = page.locator('.hud-cross');
    await expect(crosshair).toBeVisible();
    const offset = await crosshair.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return Math.hypot(r.x + r.width / 2 - innerWidth / 2, r.y + r.height / 2 - innerHeight / 2);
    });
    expect(offset).toBeLessThanOrEqual(1);
  } finally {
    await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('Mouse0', false));
  }
  await waitForView(null);
});
