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
  await resume.tap();
  await expect(list).toBeHidden();
  await context.close();
});
