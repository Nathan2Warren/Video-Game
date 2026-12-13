import { expect, test, type Page } from './fixtures';

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

test('Escape opens Settings, keeps keys in the menu and resumes play', async ({ page }) => {
  await join(page);
  const menu = page.getByRole('dialog', { name: 'Settings' });
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.sm-resume')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('switch').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(menu.locator('.sm-resume')).toBeFocused();
  const sound = menu.locator('[data-setting="sound"]');
  await expect(page.locator('.snd:not(.radio)')).toHaveCount(0);
  await page.keyboard.press('KeyN');
  await expect(sound).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('KeyN');
  await expect(sound).toHaveAttribute('aria-checked', 'true');
  const unit = menu.locator('[data-setting="speed-unit"]');
  await unit.click();
  await expect(unit).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(unit).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('F1');
  await expect(menu).toBeHidden();
  await expect(page.locator('.cs')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cs')).toBeHidden();
  await expect(menu).toBeHidden();
});

test('Always first person persists on foot and leaves the third-person zoom intact', async ({ page }) => {
  test.setTimeout(150_000);
  const menu = page.getByRole('dialog', { name: 'Settings' });
  const toggle = menu.getByRole('switch', { name: 'Always first person' });
  const view = () => page.evaluate(() => {
    type Point = { x: number; y: number; z: number };
    const g = (window as unknown as { __game?: { snapshots: number; avatar: Point | null; camera: Point; adsView: number; framesDrawn: number } }).__game;
    if (!g?.avatar || g.snapshots < 3) return null;
    const { camera, avatar } = g;
    const distance = Math.hypot(camera.x - avatar.x, camera.z - avatar.z);
    const atEye = distance < 0.35 && Math.abs(camera.y - avatar.y - 1.55) < 0.25 && g.adsView === 0;
    return { atEye, distance, frame: g.framesDrawn };
  });
  const expectEye = () => expect.poll(async () => (await view())?.atEye, { timeout: 60_000 }).toBe(true);

  await join(page);
  await expect.poll(async () => (await view())?.distance ?? 0, { timeout: 20_000 }).toBeGreaterThan(1.5);
  const before = (await view())!.distance;
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await menu.locator('.sm-resume').click();
  await expectEye();
  await page.reload();
  await expectEye();

  // Let the game consume the wheel event before checking the saved view.
  await page.mouse.move(400, 300);
  const frame = (await view())!.frame;
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await view())?.frame ?? 0, { timeout: 20_000 }).toBeGreaterThan(frame + 1);
  await expectEye();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await menu.locator('.sm-resume').click();
  await expect.poll(async () => (await view())?.distance ?? 0, { timeout: 20_000 }).toBeCloseTo(before, 0);
});

test('a short touchscreen scrolls the settings list while both footer actions stay in reach', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await join(page);
  await page.locator('.rb button[aria-label="Settings"]').tap();
  const list = page.locator('.sm-rows');
  const resume = page.locator('.sm-resume');
  const leave = page.locator('.sm-leave');
  await expect(resume).toBeInViewport({ ratio: 1 });
  await expect(leave).toBeInViewport({ ratio: 1 });
  expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const cdp = await context.newCDPSession(page);
  const point = (y: number) => [{ x: 200, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(215) });
  for (const y of [190, 150, 100]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(y) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(resume).toBeInViewport({ ratio: 1 });
  await expect(leave).toBeInViewport({ ratio: 1 });
  const camera = list.locator('[data-setting="first-person"]');
  await camera.tap();
  await expect(camera).toHaveAttribute('aria-checked', 'true');
  await resume.tap();
  await expect(list).toBeHidden();
  await context.close();
});
