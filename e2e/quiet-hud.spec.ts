import { expect, test } from './fixtures';

test('Esc respects overlays, releases held input and keeps the Quiet HUD preference', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low&webgl');
  const ready = async () => {
    await page.waitForFunction(() => ((window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0) > 2, undefined, { timeout: 60_000 });
    await expect(page.locator('.rb span')).toContainText('Bay 1');
  };
  await ready();
  await expect(page.locator('.rb span')).toBeHidden();
  const settings = page.locator('.sm');
  await page.keyboard.press('m');
  await expect(page.locator('.mp.on')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mp.on')).toHaveCount(0);
  await expect(settings).toBeHidden();
  await page.keyboard.down('Tab');
  await expect(page.locator('.ws.open')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.up('Tab');
  await expect(page.locator('.ws.open')).toHaveCount(0);
  await expect(settings).toBeHidden();
  // focus.spec.ts covers a browser that consumes Escape to unlock the canvas.
  await page.keyboard.press('Escape');
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await page.keyboard.down('w');
  await page.keyboard.press('Escape');
  await expect(settings).toBeVisible();
  const quiet = page.locator('[data-setting="quiet-hud"]');
  await expect(quiet).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(page.locator('.rb span')).toBeHidden();
  await expect(page.locator('.hud-health')).toBeVisible();
  await expect(page.locator('.hud-slots')).toBeHidden();
  await expect(page.locator('.mm-hint')).toBeHidden();
  await expect(page.locator('.rb-help')).toBeHidden();
  const position = () => page.evaluate(() => {
    const me = (window as unknown as { __game: { self: { x: number; z: number } } }).__game.self;
    return [me.x, me.z];
  });
  // W is still physically held, but the game must have released it.
  await page.waitForTimeout(700);
  const before = await position();
  await page.waitForTimeout(500);
  const after = await position();
  expect(Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!)).toBeLessThan(0.15);
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  await quiet.click();
  await page.locator('.sm-resume').click();
  await expect(page.locator('.rb span')).toBeVisible();
  await page.reload();
  await ready();
  await page.locator('.rb button').first().click();
  await expect(quiet).toHaveAttribute('aria-checked', 'false');
  await page.locator('.sm-resume').click();
  await expect(page.locator('.rb span')).toBeVisible();
  expect(errors).toEqual([]);
});
