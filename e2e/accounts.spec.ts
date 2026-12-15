import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Accounts (O2) through the real home screen and game: sign in, pick a username, play under it, come back signed in,
// and delete the account. A server of its own with dev sign-in (AUTH_DEV_SECRET stands in for Google: the same tickets,
// sessions, usernames and saves, minus Google's button), on a free port, no traffic, pedestrians or police.
let server: ChildProcess | undefined;
let url = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', STARTING_CASH: '750', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production' },
    stdio: 'ignore',
    detached: true,
  });
  await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
});

const snapshots = (page: Page) => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0);
const shots = process.env.ACCOUNT_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

test('signs in, picks a username, plays under it, stays signed in, and deletes the account', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  await page.goto(home);

  // A guest can play at once; the account box offers sign-in (Google's own button in production, a plain one here).
  const panel = page.locator('.acct');
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-dev')).toBeVisible();
  await expect(page.locator('.home-play')).toBeEnabled();
  await shot(page, '1-guest');

  // Signed in without a username: Play waits for one.
  await page.locator('.acct-dev').click();
  await expect(panel).toHaveAttribute('data-state', 'name');
  await expect(page.locator('.home-play')).toBeDisabled();
  await page.locator('.acct-name').fill('Admin');
  await expect(page.locator('.acct-msg')).toHaveText('That name is reserved');
  await page.locator('.acct-name').fill('Bay_Runner');
  await expect(page.locator('.acct-msg')).toHaveText('Bay_Runner is free');
  await shot(page, '2-pick-name');
  await page.locator('.acct-form button').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');
  await expect(page.locator('.acct-username')).toHaveText('Bay_Runner');
  await expect(page.locator('.acct-cash')).toHaveText('$0');
  await expect(page.locator('.home-play')).toBeEnabled();
  await shot(page, '3-signed-in');

  // In the game under that name (the join ticket said who we are).
  await page.locator('.home-play').click();
  await expect.poll(() => snapshots(page), { timeout: 90_000 }).toBeGreaterThan(2);
  await expect(page.locator('.rb span')).toContainText('Bay_Runner');
  // Let the real cast finish compiling before leaving the room. With parallel
  // WebGL compilation a fixed delay can dispose a pipeline still in use.
  await expect.poll(() => page.evaluate(() => {
    const game = (window as unknown as { __game: { pedsWarm: boolean; compileInFlight: number } }).__game;
    return game.pedsWarm && game.compileInFlight === 0;
  }), { timeout: 90_000 }).toBe(true);
  await shot(page, '4-in-game');
  const health = await (await fetch(`${url}/healthz`)).json() as { accounts: number };
  expect(health.accounts).toBe(1);

  // Back to the menu: the starting cash the new account got is saved now. Then a reload: still signed in.
  await page.locator('.rb button[aria-label="Settings"]').click();
  await page.locator('.sm-leave').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');
  await expect(page.locator('.acct-cash')).toHaveText('$750');
  await page.reload();
  await expect(page.locator('.acct-username')).toHaveText('Bay_Runner');
  await expect(page.locator('.acct-cash')).toHaveText('$750');
  await shot(page, '5-saved-cash');

  // Delete: it takes typing the username, then the account is gone and we're a guest again.
  await page.locator('.acct-links button', { hasText: 'Delete account' }).click();
  await page.locator('.acct-confirm').fill('wrong');
  await page.locator('.acct-danger').click();
  await expect(page.locator('.acct-msg')).toContainText('Type your username');
  await page.locator('.acct-confirm').fill('Bay_Runner');
  await shot(page, '6-delete');
  await page.locator('.acct-danger').click();
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-msg')).toContainText('deleted');

  // The privacy policy and terms are linked from the home screen.
  await expect(page.locator('.home-legal a[href="/privacy.html"]')).toBeVisible();
  const privacy = await page.request.get('http://127.0.0.1:5173/privacy.html');
  expect(await privacy.text()).toContain('Delete account');
  expect(errors).toEqual([]);
});

test('only the owner can pick Biscayne, and guests see the owner wearing him', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  const auth = await page.request.post(url + '/api/dev/sign-in', { data: { owner: true } });
  const { token } = await auth.json() as { token: string };
  await page.addInitScript((t) => localStorage.setItem('session-token', t), token);
  await page.goto(home);
  await page.locator('.acct-name').fill('Biscayne');
  await expect(page.locator('.acct-msg')).toHaveText('Biscayne is free');
  await page.locator('.acct-form button').click();
  await expect(page.locator('.acct')).toHaveAttribute('data-state', 'signed');
  await page.locator('.home-look').click();
  await page.locator('.look-tabs [data-sex=male]').click();
  await page.getByRole('option', { name: /biscayne/i }).click();
  await expect(page.locator('.look-wait')).toBeHidden();
  await shot(page, 'biscayne');
  await page.locator('.look-save').click();
  await expect(page.locator('.home-look')).toContainText('Biscayne');
  // Another device with an old code-unlocked outfit must still load the account's choice.
  await page.evaluate(() => {
    localStorage.setItem('owner-code', 'old-code');
    localStorage.setItem('look', '1700000000000000');
  });
  await page.reload();
  await expect(page.locator('.home-look')).toContainText('Biscayne');
  await page.locator('.home-play').click();
  const wearing = (p: Page) => p.evaluate(() => {
    type Game = { playerId: number; bodies(): { id: number; model: string | null }[] };
    const game = (window as unknown as { __game?: Game }).__game;
    return game?.bodies().filter((b) => b.model === 'characters/civilian-40').map((b) => b.id === game.playerId);
  });
  await expect.poll(() => wearing(page), { timeout: 90_000 }).toEqual([true]);
  if (shots) {
    // The model is attached before its first frame has drawn.
    const frames = () => page.evaluate(() => (window as unknown as { __game: { framesDrawn: number } }).__game.framesDrawn);
    const first = await frames();
    await expect.poll(frames).toBeGreaterThan(first + 3);
    await shot(page, 'biscayne-in-game');
  }

  const other = await browser.newContext();
  const guest = await other.newPage();
  // This join starts from the menu, so the ?play fixture cannot pause the
  // first renderer. The owner's socket stays live for the guest's real join.
  const hold = (on: boolean) => page.evaluate(value => {
    (window as unknown as { __game: { holdFrames: boolean } }).__game.holdFrames = value;
  }, on);
  await hold(true);
  try {
    await guest.goto(home + '&owner=code&look=24');
    await expect(guest.locator('.acct')).toHaveAttribute('data-state', 'guest');
    await guest.locator('.home-look').click();
    await guest.locator('.look-tabs [data-sex=male]').click();
    await expect(guest.getByRole('option', { name: /biscayne/i })).toHaveCount(0);
    await guest.locator('.look-cancel').click();
    await guest.locator('.home-play').click();
    await expect.poll(() => wearing(guest), { timeout: 90_000 }).toEqual([false]);
  } finally {
    await hold(false);
  }
  await expect.poll(() => wearing(page)).toEqual([true]);
  await other.close();
});

test('sign out everywhere ends the session on another device too', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  await page.goto(home);
  const panel = page.locator('.acct');
  await page.locator('.acct-dev').click();
  await page.locator('.acct-name').fill('Two_Devices');
  await expect(page.locator('.acct-msg')).toHaveText('Two_Devices is free');
  await page.locator('.acct-form button').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');

  // The same account signed in on a second device: copy its saved session.
  const storage = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))));
  const other = await browser.newContext();
  await other.addInitScript((saved) => { for (const [k, v] of Object.entries(JSON.parse(saved) as Record<string, string>)) localStorage.setItem(k, v); }, storage);
  const second = await other.newPage();
  await second.goto(home);
  await expect(second.locator('.acct-username')).toHaveText('Two_Devices');

  await page.locator('.acct-everywhere').click();
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-msg')).toContainText('every device');
  await shot(page, '7-signed-out-everywhere');

  // The other device's session no longer works.
  await second.reload();
  await expect(second.locator('.acct')).toHaveAttribute('data-state', 'guest');
  await other.close();
});

test('Google sign-in uses a popup and lets a signed-out player retry a blocked click', async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ json: { auth: 'google', googleClientId: 'test-client' } }));
  // Stand in for Google's button. The first click yields no credential, as with a blocked popup.
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `let config;
      window.google = { accounts: { id: {
        initialize(options) { config = options; },
        renderButton(parent, options) {
          const button = document.createElement('button');
          button.textContent = 'Sign in with Google';
          let retry = false;
          button.onclick = () => {
            if (config.ux_mode !== 'popup' || config.use_fedcm_for_button !== false) return;
            options.click_listener();
            if (retry) config.callback({ credential: 'test-credential' });
            retry = true;
          };
          parent.append(button);
        }
      } } };`,
  }));
  await page.route('**/api/auth/google', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ credential: 'test-credential' });
    await route.fulfill({ json: { id: 'test', username: null, role: 'player', renameAt: 0, progress: { cash: 0, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [] } } });
  });
  await page.goto('http://127.0.0.1:5173/?quality=low');
  const button = page.getByRole('button', { name: 'Sign in with Google' });
  await button.click();
  await expect(page.locator('.acct-msg')).toContainText('allow pop-ups');
  await expect(page.locator('.home-play')).toBeEnabled();
  await button.click();
  await expect(page.locator('.acct')).toHaveAttribute('data-state', 'name');
  await expect(page.locator('.acct-msg')).toBeEmpty();
});
