import { expect, test } from './fixtures';

test('room standings show both guests, retain Tab for equipment and track departure', async ({ browser }) => {
  test.setTimeout(150_000);
  const a = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const b = await browser.newPage({ hasTouch: true, viewport: { width: 740, height: 390 } });
  for (const page of [a, b]) {
    await page.goto('http://127.0.0.1:5173/?play&quality=low');
    await expect(page.locator('.rb span')).toContainText('/', { timeout: 60_000 });
  }
  const board = a.locator('.room-standings');
  const mobile = b.locator('.room-standings');
  await b.locator('.rb button').first().tap();
  await b.locator('[data-setting="standings"]').tap();
  await expect(mobile.locator('tbody tr')).toHaveCount(2);
  await expect(mobile.getByRole('button', { name: 'Compact' })).toHaveCount(0);
  await expect(mobile.locator('thead th')).toHaveCount(8);
  await a.keyboard.down('F2');
  await expect(board.locator('tbody tr')).toHaveCount(2);
  await expect(board.locator('tr.self')).toHaveCount(1);
  await expect(board.locator('thead th')).toHaveCount(8);
  expect(await board.locator('tbody th').allTextContents()).toEqual(await mobile.locator('tbody th').allTextContents());
  for (const view of [board, mobile]) {
    await expect(view.getByRole('columnheader', { name: 'Ping (ms)' })).toBeVisible();
    await expect(view.locator('tbody .ping')).toHaveText([/^\d+$/, /^\d+$/], { timeout: 15_000 });
  }
  await a.keyboard.up('F2');
  await expect(board).toBeHidden();
  await a.keyboard.down('Shift');
  await a.keyboard.down('F2');
  await expect(board.locator('thead th')).toHaveCount(8);
  await a.keyboard.press('Escape');
  await expect(board).toBeHidden();
  await expect(a.locator('.sm')).toBeHidden();
  await a.keyboard.up('F2');
  await a.keyboard.up('Shift');
  await a.keyboard.down('Tab');
  await expect(board).toBeHidden();
  await a.keyboard.up('Tab');
  await b.close();
  await a.keyboard.down('F2');
  await expect(board.locator('tbody tr')).toHaveCount(1);
  await a.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(board).toBeHidden();
  await a.keyboard.up('F2');
});
