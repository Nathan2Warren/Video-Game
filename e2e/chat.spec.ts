import { expect, test } from './fixtures';

test('Y and U send text to a teammate and Escape cancels without triggering gameplay', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const server = await startGameServer({ host: '127.0.0.1', port: 0, traffic: 0, peds: 0 });
  try {
    const join = async () => {
      const page = await browser.newPage({ viewport: { width: 800, height: 500 }, deviceScaleFactor: 0.5 });
      await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&notouch&quality=low&server=${encodeURIComponent(server.url)}`);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0),
        { timeout: 90_000 }).toBeGreaterThan(2);
      return page;
    };
    const a = await join(), b = await join();
    const box = a.locator('.player-chat input');
    await a.keyboard.press('KeyY');
    await expect(box).toBeFocused();
    await a.keyboard.type('cancel');
    await a.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await a.keyboard.press('KeyY');
    await a.keyboard.type('wasd uy <img>');
    await a.keyboard.press('Enter');
    const log = b.locator('.player-chat-log');
    await expect(log).toContainText('[All]');
    await expect(log).toContainText('wasd uy <img>');
    await expect(log.locator('img')).toHaveCount(0);
    await expect(log).not.toContainText('cancel');
    await b.keyboard.press('KeyU');
    await b.keyboard.type('meet here');
    await b.keyboard.press('Enter');
    await expect(a.locator('.player-chat-log')).toContainText(/\[Team\].*meet here/);
  } finally {
    await server.close();
  }
});
