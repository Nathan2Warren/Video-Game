import { strict as assert } from 'node:assert';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, type Browser } from '@playwright/test';
import { startGameServer } from '../packages/server/src/game-server';
import { zombieLook } from '../packages/shared/src';
import { cohort, strike } from './gore-scene';

interface Game {
  snapshots: number;
  backend: string;
  playerId: number;
  pedsWarm: boolean;
  pedsDrawn: number;
  peds: unknown[];
  goreChoice: { tier: string };
  drawAll(): Promise<void>;
  view: number[];
  gore: Record<string, number>;
  wounds: number;
  dismember: { chunks: number; limbs: number; bleeders: number };
  damagePreview?: {
    groups: number; falling: number; skippedDrops: number; pending: number; cutsPending: number;
    sound: { peak: number };
    sites: { key: string; detailed: boolean; organs?: { points: number; releases: number; state: string } }[];
    transfer?: { marks: number; queries: number; skipped: number };
    spills: { assemblies: number; loose: number; queries: number };
  };
  renderInfo(): { drawCalls: number; triangles: number; texturesSize: number };
}
type Client = typeof window & { __game: Game };

async function measure(browser: Browser, tier: string, preview: boolean, run: number) {
  const world = await startGameServer({
    host: '127.0.0.1', port: 0, dayStartHour: 14, dayLength: 0, spawn: { x: 6.5, z: 36, yaw: 0 },
    carAt: { x: 1, z: 30, yaw: 0, driver: 1 }, traffic: 8, truckFirstSeconds: 86400,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  try {
    const room = world.room;
    const cast = cohort(32);
    const pair = cohort(2);
    pair[0]!.x = 6;
    pair[1]!.x = 7;
    const vehicles = room.snapshotVehicles();
    const traffic = vehicles.find(v => v.x === 1 && v.z === 30)!;
    assert(traffic);
    // Replay one crossing with the same driver every six seconds. Keep the other eight road cars.
    const cars = room.snapshotVehicles.bind(room);
    let start = Infinity;
    const bursts = [10, 20, 25, 35, 45, 55].flatMap(t => [1.5, 1.75, 2, 3.75, 4, 4.25].map(s => t + s));
    let nextBurst = 0;
    let self = 0;
    let count = 0;
    let at = -1;
    const take = room.combat.takeShots.bind(room.combat);
    room.combat.takeShots = () => {
      at = (performance.now() - start) / 1000;
      if (at >= 10) {
        const crowd = at >= 25;
        const phase = (at - (crowd ? 25 : 10)) % 10;
        const group = crowd ? cast : pair;
        for (let i = 0; i < group.length; i++) {
          const a = group[i]!;
          if (crowd && i < 4) a.look = at < 26 ? 16 : zombieLook(16);
          if (i >= 12) {
            a.running = true;
            a.z = 30 - Math.floor(i / 6) * 1.28 + 0.8 * Math.sin(i + at * 1.6);
          }
          a.health = phase >= 6 && phase < 9 && i < 6 ? 0 : 100;
        }
        if (at >= (bursts[nextBurst] ?? Infinity)) {
          nextBurst++;
          for (const a of group) {
            strike(room, a, self, -0.026);
            count++;
          }
        }
      }
      return take();
    };
    room.snapshotPeds = () => at < 10 ? [] : at < 25 ? pair : cast;
    room.snapshotVehicles = () => {
      const list = cars();
      // A different driver's hair or accessories can add a draw even at idle.
      // Preserve occupancy on the ambient cars and keep the crossing driver seated.
      for (const v of list) if (v.occupant) v.occupant = 1;
      const car = list.find(v => v.id === traffic.id)!;
      car.occupant = 1;
      if (at >= 25) {
        car.z = 48 - 6 * ((at - 25) % 6);
        car.speed = 6;
      }
      return list;
    };
    const host = process.env.GORE_HOST ?? 'http://127.0.0.1:5173';
    // Fresh contexts otherwise choose random guest outfits and upload different textures.
    await page.goto(host + '/?play&look=0&time=14&gore=extreme&quality=' + tier + (preview ? '&damagePreview=1' : '') + '&server=' + encodeURIComponent(world.url));
    await page.waitForFunction(() => {
      const g = (window as Client).__game;
      return g?.snapshots > 30 && g.pedsWarm;
    }, undefined, { timeout: 120000 });
    await page.keyboard.press('Shift');
    self = await page.evaluate(() => {
      const g = (window as Client).__game;
      g.view = [6.5, 2.05, 34.5, 6.5, 1, 30];
      return g.playerId;
    });
    // Upload the same loaded cells on both paths, including meshes just outside
    // the camera. Otherwise the first turn can move the texture peak by 11 MiB.
    const selected = await page.evaluate(async () => {
      const g = (window as Client).__game;
      await g.drawAll();
      return g.goreChoice.tier;
    });
    assert.equal(selected, tier);
    await wait(10000);
    start = performance.now();
    const { backend, samples, peaks } = await page.evaluate(async () => {
      const g = (window as Client).__game;
      const startTime = await new Promise<number>(resolve => requestAnimationFrame(resolve));
      let last = startTime;
      const samples = [[], [], []] as number[][];
      const peaks: Record<string, number>[] = [{}, {}, {}];
      while (last - startTime < 60000) {
        const now = await new Promise<number>(resolve => requestAnimationFrame(resolve));
        const t = (now - startTime) / 1000;
        const i = t < 10 ? 0 : t < 25 ? 1 : 2;
        const ms = now - last;
        last = now;
        samples[i]!.push(ms);
        g.view[0] = 6.5 + Math.sin(t * 0.5) * 0.48;
        const info = g.renderInfo();
        const d = g.damagePreview;
        const sites = d?.sites ?? [];
        const detail = sites.filter(s => s.detailed);
        const counts = {
          draws: info.drawCalls, triangles: info.triangles, textureBytes: info.texturesSize,
          firstSecondMs: (t < 1 || (t >= 10 && t < 11) || (t >= 25 && t < 26)) ? ms : 0,
          firstInjuryMs: (t >= 11.5 && t < 12.5) || (t >= 26.5 && t < 27.5) ? ms : 0,
          actors: g.peds.length, pedsDrawn: g.pedsDrawn, wounds: g.wounds, ...g.gore, ...g.dismember,
          bodies: new Set(detail.map(s => s.key)).size, patches: detail.length,
          eligible: sites.filter(s => s.organs && s.organs.state !== 'exposed').length,
          points: sites.reduce((n, s) => n + (s.organs?.points ?? 0), 0),
          releases: Math.max(0, ...sites.map(s => s.organs?.releases ?? 0)),
          assemblies: d?.spills.assemblies ?? 0, loose: d?.spills.loose ?? 0, voices: d?.sound.peak ?? 0,
          queries: d?.transfer?.queries ?? d?.spills.queries ?? 0, transfer: d?.transfer?.marks ?? 0,
          skippedQueries: d?.transfer?.skipped ?? 0, pending: d?.pending ?? 0, cutsPending: d?.cutsPending ?? 0,
          falling: d?.falling ?? 0, skippedDrops: d?.skippedDrops ?? 0, groups: d?.groups ?? 0,
          combined: g.gore.splats! + (d?.transfer?.marks ?? 0),
        };
        for (const [key, value] of Object.entries(counts)) peaks[i]![key] = Math.max(peaks[i]![key] ?? 0, Math.round(value * 100) / 100);
      }
      return { backend: g.backend, samples, peaks };
    });
    const stats = (times: number[]) => {
      times.sort((a, b) => a - b);
      const get = (q: number) => +times[Math.ceil(times.length * q) - 1]!.toFixed(2);
      return { frames: times.length, median: get(0.5), p95: get(0.95), max: get(1) };
    };
    const results = { backend, all: stats(samples.flat()),
      scenes: samples.map((times, i) => ({ name: ['idle', 'pair', 'horde'][i], ...stats(times), ...peaks[i] })) };
    console.log(JSON.stringify({ tier, preview, run, count, ...results, errors }));
    assert.deepEqual(errors, []);
    assert.equal(count, 792, 'Incomplete sequence');
    assert.equal(peaks[2]!.hits, count, 'Incomplete client intake');
    assert.equal(peaks[2]!.actors, 32);
    if (preview) {
      const limits = {
        low:    [24, 4, 24, 0, 0, 0, 0, 0, 0, 1],
        medium: [64, 16, 96, 3, 6, 2, 1, 32, 12, 3],
        high:   [128, 40, 256, 6, 12, 4, 3, 80, 24, 5],
      }[tier]!;
      const metrics = ['wounds', 'pools', 'combined', 'bodies', 'patches', 'assemblies', 'loose', 'transfer', 'queries', 'voices'];
      for (const scene of peaks) {
        for (const [i, key] of metrics.entries()) assert(scene[key]! <= limits[i]!, tier + ' exceeded ' + key);
        assert(scene.releases! <= 1 && scene.falling! <= 64);
      }
      assert(peaks[2]!.eligible! > limits[5]!, 'Increase pressure on the assembly cap');
      assert.equal(peaks[2]!.assemblies, limits[5]);
    }
  } finally {
    await page.close();
    await world.close();
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    console.log('Chrome', browser.version());
    for (const tier of (process.env.TIERS ?? 'low,medium,high').split(',')) {
      for (let run = 1; run <= Number(process.env.RUNS ?? 3); run++) {
        for (const preview of run === 2 ? [true, false] : [false, true]) await measure(browser, tier, preview, run);
      }
    }
  } finally {
    await browser.close();
  }
}
void main();
