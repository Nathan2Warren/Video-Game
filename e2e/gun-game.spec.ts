import { expect as baseExpect, test } from './fixtures';
import { startGameServer } from '../packages/server/src/game-server';
import { LADDER, stageItem, Weapon } from '../packages/shared/src';

// Leave both rendered clients time to present the server update on the software renderer.
const expect = baseExpect.configure({ timeout: 30_000 });

test('Gun Game shares the ladder, setback, winner and rematch on desktop and touch', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const server = await startGameServer({ port: 0, host: '127.0.0.1' });
  const url = (baseURL ?? 'http://127.0.0.1:5173') + '/?quality=low&server=' + encodeURIComponent(server.url);
  // As in the multiplayer tests, keep both HUDs at their CSS size and render fewer 3D pixels.
  const a = await browser.newPage({ deviceScaleFactor: 0.5, viewport: { width: 960, height: 540 } });
  const b = await browser.newPage({ hasTouch: true, deviceScaleFactor: 0.5, viewport: { width: 844, height: 390 } });
  try {
    await a.goto(url, { waitUntil: 'domcontentloaded' });
    await a.locator('.home-mode[data-mode="gungame"]').click({ timeout: 60_000 });
    await a.locator('.home-play').click();
    await expect(a.locator('.gg')).toHaveAttribute('data-phase', 'waiting', { timeout: 80_000 });
    await b.goto(url + '&room=gun-game-1', { waitUntil: 'domcontentloaded' });
    const pages = [a, b];
    await Promise.all(pages.map((page) => expect(page.locator('.gg')).toHaveAttribute('data-phase', 'live', { timeout: 90_000 })));

    const room = server.rooms.slots.get('gun-game-1')!.room;
    const game = room.arena!;
    const [one, two] = [...game.runners.values()];
    const swap = b.locator('.tc-switch');
    for (const weapon of [Weapon.Knife, Weapon.Sidearm]) {
      await Promise.all([a.keyboard.press('q'), swap.tap({ timeout: 45_000 })]);
      await expect.poll(() => [one!, two!].map((player) => room.combat.arms.get(player.id)?.weapon)).toEqual([weapon, weapon]);
    }

    // Drive the authoritative death path directly so the browser test does not depend on aim or GPU speed.
    const score = async (reverse = false) => {
      const [player, target] = reverse ? [two!, one!] : [one!, two!];
      await expect.poll(() => game.vulnerable(target.id), { timeout: 12_000 }).toBe(true);
      game.attack(player.id, reverse ? Weapon.Knife : stageItem(player.stage));
      expect(room.combat.hurt(target.id, 100, room.tick, player.id, 'body', undefined, game.source(player.id))).toBe(true);
      const before = room.tick;
      await expect.poll(() => room.tick).toBeGreaterThan(before);
    };
    await score();
    await expect(a.locator('.gg strong')).toHaveText('2 / 9');
    await expect(b.locator('.gg footer')).toContainText('Lead 2/9');
    await expect.poll(() => game.vulnerable(two!.id), { timeout: 12_000 }).toBe(true);
    await score(true);
    await expect(a.locator('.gg strong')).toHaveText('1 / 9');
    await expect.poll(() => game.vulnerable(one!.id), { timeout: 12_000 }).toBe(true);
    await a.keyboard.down('Tab');
    await expect(a.locator('.room-standings tbody tr')).toHaveCount(2);
    await expect(a.locator('.room-standings thead')).toContainText('Stage');
    await a.keyboard.up('Tab');
    await expect(a.locator('.room-standings')).toBeHidden();
    for (let i = 0; i < LADDER.length; i++) {
      await score();
      if (i === 5 || i === 6 || i === 7) {
        const label = ['RPG', 'Flamethrower', 'Knife'][i - 5]!;
        await expect(a.locator('.gg-line b')).toHaveText(label);
        await expect(b.locator('.gg footer')).toContainText('Lead ' + (i + 2) + '/9');
        await expect(a.locator('.hud-toast')).not.toContainText('PICKED UP');
      }
    }
    // Results last ten seconds. Watch both clients as soon as the final elimination lands.
    await Promise.all(pages.map(async (page) => {
      await expect(page.locator('.gg-results')).toContainText(one!.name + ' wins');
      await expect(page.locator('.gg')).toHaveAttribute('data-phase', 'live', { timeout: 30_000 });
      await expect(page.locator('.gg strong')).toHaveText('1 / 9');
    }));
  } finally {
    await Promise.all([a.close(), b.close()]);
    await server.close();
  }
});
