import { TICK_HZ } from '../packages/shared/src/constants';
import { expect, test, type Page } from './fixtures';

interface VoiceTest {
  attempts: number;
  mic?: MediaStreamTrack;
  remote: HTMLMediaElement[];
  blocked: boolean;
}

type SurvivalWindow = Window & {
  __game?: { playerId: number; zombies: { state?: { joined: boolean } } };
  __audio: { state: string; muted: boolean };
};

const voice = (page: Page) => page.locator('[data-setting="team-voice"]');
const state = (page: Page) => page.evaluate(() => {
  const v = (window as unknown as { voiceTest: VoiceTest }).voiceTest;
  return {
    volume: v.remote.find(audio => audio.srcObject)?.volume,
    attempts: v.attempts, mic: v.mic?.readyState, sending: v.mic?.enabled,
    playing: v.remote.filter((audio) => audio.srcObject && !audio.muted && !audio.paused).length,
  };
});

async function fakeMic(page: Page) {
  // Exercise real peer negotiation and playback without requesting any device or sending sound to a speaker.
  await page.addInitScript(() => {
    const v: VoiceTest = { attempts: 0, remote: [], blocked: false };
    Object.assign(window, { voiceTest: v });
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      v.attempts++;
      if (!constraints?.audio || constraints.video || v.blocked) throw new DOMException('Blocked', 'NotAllowedError');
      const ctx = new AudioContext();
      const { stream } = ctx.createMediaStreamDestination();
      v.mic = stream.getAudioTracks()[0]!;
      return stream;
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.srcObject instanceof MediaStream) v.remote.push(this);
      return play.call(this);
    };
  });
}

test('Esc opts in to room voice, holding Tab lets you mute only the selected player and leaving releases both ends', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  // Both games share one software renderer on CI. Keep the desktop layout
  // and both peer connections live while reducing the pixels drawn per frame.
  const display = { deviceScaleFactor: 0.5 };
  const a = await browser.newPage(display);
  const b = await browser.newPage(display);
  for (const page of [a, b]) {
    await fakeMic(page);
    await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play&quality=low`);
    await expect(page.locator('.rb span')).toContainText('/', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await expect(voice(page)).toHaveAttribute('aria-checked', 'false');
    expect((await state(page)).attempts).toBe(0);
  }
  const volume = a.locator('#voice-volume');
  await volume.fill('35');
  expect((await state(a)).attempts).toBe(0);
  await a.evaluate(() => { (window as unknown as { voiceTest: VoiceTest }).voiceTest.blocked = true; });
  await voice(a).click();
  await expect(voice(a)).toContainText('Microphone blocked', { timeout: 15_000 });
  await a.evaluate(() => { (window as unknown as { voiceTest: VoiceTest }).voiceTest.blocked = false; });
  for (const page of [a, b]) {
    await voice(page).click();
    await expect(page.locator('[data-setting="mute-mic"]')).toBeVisible({ timeout: 15_000 });
    await page.locator('.sm-resume').click();
  }
  for (const page of [a, b]) await expect.poll(() => state(page), { timeout: 20_000 }).toMatchObject({ mic: 'live', playing: 1 });
  expect((await state(a)).attempts).toBe(2); // denied, then granted
  expect((await state(b)).attempts).toBe(1);
  expect((await state(a)).volume).toBeCloseTo(0.35);
  expect((await state(b)).volume).toBe(1);
  await a.keyboard.press('Escape');
  await volume.fill('60');
  expect((await state(a)).volume).toBeCloseTo(0.6);
  const muteVoice = a.locator('[data-setting="voice-volume"] button');
  await muteVoice.click();
  expect(await state(a)).toMatchObject({ playing: 0, sending: true });
  await muteVoice.click();
  expect((await state(a)).volume).toBeCloseTo(0.6);
  await a.locator('.sm-resume').click();
  await a.keyboard.down('Tab');
  const mute = a.locator('[data-mute-player]');
  await mute.click();
  expect(await state(a)).toMatchObject({ playing: 0, sending: true });
  expect(await state(b)).toMatchObject({ playing: 1, sending: true });
  await mute.click();
  expect((await state(a)).playing).toBe(1);
  await a.keyboard.up('Tab');
  await a.keyboard.press('Escape');
  await a.locator('[data-setting="mute-mic"]').click();
  expect(await state(a)).toMatchObject({ playing: 1, sending: false });
  await voice(a).click();
  expect(await state(a)).toMatchObject({ mic: 'ended', playing: 0 });
  await expect.poll(() => state(b)).toMatchObject({ mic: 'live', playing: 0 });
  await b.keyboard.press('Escape');
  await b.locator('.sm-leave').click();
  await expect.poll(() => state(b)).toMatchObject({ mic: 'ended' });
});

test('a fallen survivor keeps room voice, mic mute and nearby infected audio while watching a teammate', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { startGameServer } = await import('../packages/server/src/game-server');
  const world = await startGameServer({ host: '127.0.0.1', port: 0, peds: 0, traffic: 0, spawn: { x: 30, z: -216, yaw: 0 } });
  const outbreak = () => [...world.rooms.slots.values()].find(slot => slot.mode === 'zombies')?.room;
  try {
    const a = await browser.newPage({ deviceScaleFactor: 0.5 });
    const b = await browser.newPage({ deviceScaleFactor: 0.5 });
    for (const page of [a, b]) {
      await fakeMic(page);
      await page.goto(`${baseURL ?? 'http://127.0.0.1:5173'}/?play=zombies&quality=low&server=${encodeURIComponent(world.url)}`);
      if (page === a) {
        await expect.poll(() => outbreak()?.zombies.waves.phase, { timeout: 90_000 }).toBe('countdown');
        outbreak()!.zombies.waves.nextAt += 240 * TICK_HZ;
      }
      await expect.poll(() => page.evaluate(() => (window as SurvivalWindow).__game?.zombies.state?.joined), { timeout: 90_000 }).toBe(true);
      await page.keyboard.press('Escape');
      await voice(page).click();
      await expect(page.locator('[data-setting="mute-mic"]')).toBeVisible({ timeout: 15_000 });
      if (page === b) await page.locator('[data-setting="mute-mic"]').click();
      await page.locator('.sm-resume').click();
    }
    for (const page of [a, b]) await expect.poll(() => state(page), { timeout: 20_000 }).toMatchObject({ mic: 'live', playing: 1 });
    const room = outbreak()!;
    const victim = await b.evaluate(() => (window as SurvivalWindow).__game!.playerId);
    room.combat.hurt(victim, 999, room.tick);
    await expect(b.getByRole('button', { name: /^Watching / })).toBeVisible({ timeout: 20_000 });
    expect(room.zombies.awaitingNextRun(victim)).toBe(true);
    expect(await state(b)).toMatchObject({ attempts: 1, mic: 'live', sending: false, playing: 1 });
    expect(await state(a)).toMatchObject({ attempts: 1, mic: 'live', sending: true, playing: 1 });
    expect(await b.evaluate(() => (window as SurvivalWindow).__audio)).toMatchObject({ state: 'running', muted: false });

    // Wave 14 opens with a sleeper. Its breath and directional caption share a distance check.
    const { waves, zombies, allies } = room.zombies;
    Object.assign(waves, { phase: 'breather', wave: 13, nextAt: room.tick });
    room.step();
    waves.nextAt += 120 * TICK_HZ;
    allies.clear();
    const sleeper = [...zombies.values()].find(z => z.strain === 'sleeper')!;
    for (const z of zombies.values()) if (z !== sleeper) z.downUntil = room.tick + 120 * TICK_HZ;
    Object.assign(sleeper, { x: 37, y: 0, z: -216 });
    await expect(b.locator('.harbor-radio')).toContainText('Uneven breath', { timeout: 10_000 });
  } finally {
    await world.close();
  }
});
