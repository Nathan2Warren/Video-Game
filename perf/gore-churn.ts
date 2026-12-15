import { strict as assert } from 'node:assert';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { startGameServer } from '../packages/server/src/game-server';
import { cohort, strike } from './gore-scene';

interface Debug {
  room: string;
  playerId: number;
  snapshots: number;
  pedsWarm: boolean;
  cells: unknown[];
  view: number[];
  setStreamRadius(radius: number): void;
  renderInfo(): Record<string, number>;
  wounds: number;
  damagePreview: null | {
    lives: number; groups: number; wounds: number; pending: number; falling: number; sources: number;
    sound: { actors: number; voices: number; peak: number }; spills: { assemblies: number; loose: number };
  };
}

type Client = typeof window & { __game: Debug };

async function churn() {
  const world = await startGameServer({ host: '127.0.0.1', port: 0, spawn: { x: 6.5, z: 36, yaw: 0 }, dayStartHour: 14, dayLength: 0 });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors: string[] = [];
  page.on('pageerror', err => { errors.push(err.message); console.error(err.message); });
  const cdp = await page.context().newCDPSession(page);
  const baseline = process.env.BASELINE === '1';
  const home = process.env.GORE_HOST ?? 'http://127.0.0.1:5173';
  const ready = () => page.waitForFunction(() => {
    const g = (window as typeof window & { __game?: Debug }).__game;
    return g && g.snapshots > 8 && g.pedsWarm;
  }, undefined, { timeout: 120000 });
  const sample = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    return { heap: heap.usedSize, backing: heap.backingStorageSize, ...await page.evaluate(() => {
      const g = (window as Client).__game;
      const { geometries, textures, texturesSize, programs, renderTargets } = g.renderInfo();
      return { room: g.room, cells: g.cells.length, geometries, textures, texturesSize, programs, renderTargets };
    }) };
  };
  try {
    const preview = baseline ? '' : '&damagePreview=1';
    await page.goto(home + '/?play&look=0&quality=medium&gore=extreme' + preview + '&server=' + encodeURIComponent(world.url));
    await ready();
    const start = performance.now();
    let first = 0;
    const elapsed = () => (performance.now() - start) / 1000;
    for (let lap = 0; lap < 12; lap++) {
      await page.keyboard.press('Shift');
      const actors = cohort(8);
      const { id, room } = await page.evaluate(() => {
        const g = (window as Client).__game;
        g.view = [6.5, 1.7, 34, 6.5, 1, 30];
        return { id: g.playerId, room: g.room };
      });
      const live = world.rooms.slots.get(room)!.room;
      live.snapshotPeds = () => actors;
      const until = (lap + 1) * 150;
      let cycles = 0;
      while (elapsed() < until - 10) {
        await wait(2000);
        for (let i = 0; i < 3; i++) {
          for (const actor of actors) strike(live, actor, id, -0.026);
          await wait(250);
        }
        for (const actor of actors) actor.health = 0;
        await wait(3300);
        const { state, wounds } = await page.evaluate(() => {
          const g = (window as Client).__game;
          return { state: g.damagePreview, wounds: g.wounds };
        });
        assert(wounds > 0);
        if (baseline) assert.equal(state, null);
        else assert(state?.groups && state.wounds);
        if (!cycles) console.log('Lap', lap + 1, room, state?.groups, wounds, state?.sound, state?.spills);
        for (const actor of actors) actor.health = 100;
        await wait(900);
        await page.evaluate(() => (window as Client).__game.setStreamRadius(-1));
        await page.waitForFunction(() => (window as Client).__game.cells.length === 0);
        await page.evaluate(() => (window as Client).__game.setStreamRadius(2));
        await page.waitForFunction(() => (window as Client).__game.cells.length > 0);
        cycles++;
      }
      await wait(Math.max(0, until - elapsed()) * 1000);
      const sampleNow = await sample();
      console.log(JSON.stringify({ lap: lap + 1, elapsed: elapsed(), cycles, ...sampleNow }));
      if (lap === 1) first = sampleNow.heap;
      if (lap === 11) {
        console.log('Heap change (%)', (sampleNow.heap / first - 1) * 100);
        assert(sampleNow.heap <= first * 1.05);
        break;
      }
      const next = room === 'bay-1' ? 'bay-2' : 'bay-1';
      assert.equal(typeof world.rooms.named(next), 'object');
      const old = await page.evaluateHandle(() => (window as Client).__game);
      await page.locator('.rb button[aria-label="Settings"]').dispatchEvent('click');
      await page.locator('.sm-leave').click();
      await page.locator('.home-play').waitFor();
      const { retired, wounds } = await old.evaluate(g => ({ retired: g.damagePreview, wounds: g.wounds }));
      await old.dispose();
      assert.equal(wounds, 0);
      if (baseline) assert.equal(retired, null);
      else {
        assert(retired);
        assert.equal(retired.lives + retired.groups + retired.wounds + retired.pending + retired.falling + retired.sources +
          retired.sound.actors + retired.sound.voices + retired.spills.assemblies + retired.spills.loose, 0);
      }
      await page.locator('.home-row[data-room="' + next + '"]').getByRole('button', { name: 'Join', exact: true }).click();
      await ready();
      assert.equal(await page.evaluate(() => (window as Client).__game.room), next);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await world.close();
  }
}
void churn();
