import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { miamiToWorld } from '../packages/shared/src/world/miami/frame';
import { PLACES } from '../packages/shared/src/world/places';

/** Real joins and network requests in the production client served by perf.config.ts. */
const root = 'http://127.0.0.1:8788';
const review = process.env.MIAMI_REVIEW === '1';
const folder = 'perf-results/miami-districts';
const camera = (x: number, z: number, aimX: number, aimZ: number) => {
  const p = miamiToWorld(x, z);
  const target = miamiToWorld(aimX, aimZ);
  return [p.x, 3, p.z, target.x, 2.5, target.z];
};
const mac = PLACES.find((p) => p.id === 'macarthur')!;
const views = {
  'south-beach': camera(116.8, -635.9, 121.5, -660.5),
  'brickell-downtown': camera(-5896.5, 975.4, -5896.5, 1000.4),
  islands: camera(-1861, -235, -1861, -260),
  crossings: [mac.x!, 7, mac.z!, mac.look!.x, 22, mac.look!.z],
};
type Key = keyof typeof views;
type Counts = { predictionTables: string[]; loaded: string[]; pending: string[]; tables: string[]; children: { id: string; building: boolean; count: number }[] };
type Debug = {
  camera: { x: number; z: number };
  self: { x: number; z: number } | null;
  snapshots: number;
  holdFrames: boolean;
  playerId: number;
  framesDrawn: number;
  frameBudget: number | null;
  status: string;
  lightKeyChanges: number;
  scene: { getObjectByName(name: string): unknown };
  textures(): { label: string; bytes: number }[];
  miami: { lampPosts: number; districts: Counts | null; hold: boolean; holdGaveUp: boolean };
  buildMiami(): boolean;
  buildView(): Promise<void>;
  warmMiamiTextures(): void;
  drawAll(): Promise<void>;
  setTime(h: number): void;
  view: number[];
  renderInfo(): { drawCalls: number; triangles: number; texturesSize: number };
};
const game = <T>(p: Page, fn: (g: Debug) => T) => p.evaluate(`(${fn.toString()})(window.__game)`) as Promise<Awaited<T>>;
const settle = async (page: Page, name: Key, phase: 'spawn' | 'measure' = 'measure') => {
  // Once the camera has started the district import, let its table reads
  // and texture decodes finish without competing with continuous software
  // renders. buildMiami drains the pending geometry as those reads complete.
  await expect.poll(() => page.evaluate((id) => {
    const g = (window as unknown as { __game: Debug }).__game;
    const loaded = g.miami.districts?.loaded ?? [];
    if (loaded.includes(id)) g.frameBudget = 0;
    return loaded;
  }, name), { timeout: 120_000 }).toContain(name);
  await expect.poll(() => game(page, (g) => g.buildMiami() ? true : g.miami.districts), {
    message: 'Finish building ' + name, timeout: 120_000,
  }).toBe(true);
  // Submitting a WebGL frame can return long before SwiftShader presents it.
  // A burst of queued snapshots can then arrive just before the socket closes.
  // Let the browser present, then require updates across two connected polls
  // before submitting more GPU work, so a resume can finish in time.
  const afterDraw = async () => {
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    let previous: number | undefined;
    await expect.poll(async () => {
      const now = await game(page, (g) => g.status === 'connected' ? g.snapshots : undefined);
      const advanced = previous !== undefined && now !== undefined && now > previous;
      previous = now;
      return advanced;
    }, { timeout: 60_000 }).toBe(true);
  };
  // The spawn checks a real join. Forcing every shader there can block the
  // socket past its resume grace. Fully compile every measured camera view,
  // including the first view of the home district, before taking its sample.
  if (phase === 'measure') {
    await game(page, (g) => g.buildView());
    await afterDraw();
  }
  const step = async () => {
    const frame = await game(page, async (g) => {
      const previous = g.framesDrawn;
      g.frameBudget = 1;
      do { await new Promise(requestAnimationFrame); } while (g.frameBudget);
      // Three resets its counters on every animation callback, even a held one.
      const { drawCalls, triangles, texturesSize } = g.renderInfo();
      const sample = { drawCalls, triangles, texturesSize, lights: g.lightKeyChanges, districts: g.miami.districts, x: g.camera.x, z: g.camera.z };
      return { sample, advanced: g.framesDrawn > previous, playerId: g.playerId, status: g.status };
    });
    expect(frame.advanced).toBe(true);
    await afterDraw();
    return frame;
  };
  for (let i = 0; i < 3; i++) await step();
  const frame = await step();
  // WebGPU may still be compiling asynchronous pipelines after four draws.
  // At spawn keep stepping until the loading overlay is gone. Each camera
  // measurement below starts with the player in the actual game.
  if (await page.locator('.load').count()) {
    await expect.poll(async () => {
      if (await page.locator('.load:not(.done)').count()) await step();
      return page.locator('.load').count();
    }, { timeout: 60_000 }).toBe(0);
  }
  return frame;
};

test('miami districts production manifest has five lazy entries and no eager district', () => {
  const manifest = JSON.parse(readFileSync('packages/client/dist/.vite/manifest.json', 'utf8')) as Record<string, {
    file: string; imports?: string[]; dynamicImports?: string[]; isDynamicEntry?: boolean;
  }>;
  const graph = (name: string, seen = new Set<string>()) => {
    if (!seen.has(name)) {
      seen.add(name);
      for (const next of manifest[name]!.imports ?? []) graph(next, seen);
    }
    return seen;
  };
  const entry = graph('index.html');
  const core = 'src/miami/miami-core.ts';
  expect([...entry].filter((name) => /miami|blockout-data|district-|_coast-/.test(name))).toEqual([]);
  expect(manifest[core]?.isDynamicEntry).toBe(true);
  const names = Object.keys(views).map((name) => 'src/miami/miami-' + name + '.ts');
  const common = graph(core);
  for (const name of names) {
    expect(manifest[core]!.dynamicImports).toContain(name);
    expect(manifest[name]?.isDynamicEntry).toBe(true);
    expect(common.has(name)).toBe(false);
    expect(names.filter((other) => graph(name).has(other))).toEqual([name]);
  }
  expect(new Set([core, ...names].map((name) => manifest[name]!.file)).size).toBe(5);
});

for (const tier of ['low', 'medium'] as const) {
  for (const start of ['ocean-drive', 'brickell-ave'] as const) {
    test(`miami districts ${tier} from ${start}`, async ({ page }) => {
      test.setTimeout(720_000);
      if (review) await page.setViewportSize({ width: 832, height: 468 });
      const beach = start === 'ocean-drive';
      const home: Key = beach ? 'south-beach' : 'brickell-downtown';
      const loaded: string[] = [];
      const failures: string[] = [];
      const files: string[] = [];
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // Three reports asynchronous shader failures to the console. A frame
      // can have a plausible draw count while a whole material is missing.
      page.on('console', (m) => {
        if (m.type() === 'error' && /pipeline creation failed/i.test(m.text())) errors.push(m.text());
      });
      page.on('response', (r) => {
        const path = new URL(r.url()).pathname;
        const id = /\/assets\/miami-(core|south-beach|brickell-downtown|crossings|islands)-[^/]+\.js$/.exec(path)?.[1];
        if (id) loaded.push(id);
        if (id || path.startsWith('/game-assets/miami/')) {
          files.push(path);
          if (!r.ok()) failures.push(path);
        }
      });
      await page.goto(root + '/?at=' + start + '&quality=' + tier + '&time=14&stats', { waitUntil: 'domcontentloaded' });
      // Start the first connected() check in the same task as the first
      // usable snapshot count. Two queued software frames can outlast grace.
      await expect.poll(() => game(page, (g) => {
        const snapshots = g?.snapshots ?? 0;
        if (snapshots > 2) g.holdFrames = true;
        return snapshots;
      }), { timeout: 120_000 }).toBeGreaterThan(2);
      const spawn = PLACES.find((p) => p.id === start)!;
      const playerId = await game(page, (g) => g.playerId);
      let last = await game(page, (g) => g.snapshots);
      const connected = async () => {
        // As in multiplayer.spec.ts, let the socket catch up between completed frames.
        // A stream of SwiftShader frames can otherwise starve the snapshot handler.
        await game(page, (g) => { g.holdFrames = true; });
        try {
          await expect.poll(async () => {
            const now = await game(page, (g) => ({ snapshots: g.snapshots, status: g.status, p: g.self }));
            if (now.status !== 'connected' || !now.p || now.snapshots <= last) return now;
            if (Math.hypot(now.p.x - spawn.x!, now.p.z - spawn.z!) >= 12) return now;
            last = now.snapshots;
            return true;
          }, { timeout: 60_000 }).toBe(true);
          expect(await game(page, (g) => g.playerId)).toBe(playerId);
        } finally {
          await game(page, (g) => { g.holdFrames = false; });
        }
      };
      // Confirm the initial join and require another snapshot after the first draw.
      await connected();
      await settle(page, home, 'spawn');
      await connected();
      const entry = await game(page, (g) => ({ self: g.self, status: g.status, ...g.miami }));
      console.log('Miami start after first draw', entry.status, entry.self, entry.hold, entry.holdGaveUp);
      expect(entry.status).toBe('connected');
      expect(entry.self).not.toBeNull();
      expect(Math.hypot(entry.self!.x - spawn.x!, entry.self!.z - spawn.z!)).toBeLessThan(12);
      expect(entry.holdGaveUp).toBe(false);
      expect([...new Set(loaded)].sort()).toEqual(['core', home].sort());
      expect(entry.districts!.loaded).toEqual([home]);
      expect([...entry.districts!.tables].sort()).toEqual(['miami/' + home + '-furniture', 'miami/' + home + '-lamps', 'miami/' + home + '-trees']);
      // The graded shore needs both sides of the join (#1218). On entry
      // the lazy core fetches the bed with the ground (#1344). Require the
      // current files and reject every foreign district. Both the map and
      // the district stream read the directory independently.
      const { miami } = JSON.parse(readFileSync('dist-assets/manifest.json', 'utf8')) as {
        miami: Record<string, { file: string }>;
      };
      const file = (id: string) => '/game-assets/' + miami['miami/' + id]!.file;
      const shared = files.filter((path) => path.endsWith('.bin') && !path.includes('/' + home + '-'));
      const directory = file('districts');
      expect(shared).toContain(directory);
      expect(shared.filter((path) => path !== directory).sort()).toEqual([file('bathymetry'), file('ground')]);
      await expect(page.locator('#frame-stats')).toContainText('MB textures');
      const map = await page.locator('.mm').first().boundingBox();
      if (map) expect((await page.locator('#frame-stats').boundingBox())!.y).toBeGreaterThan(map.y + map.height);
      await expect.poll(() => game(page, (g) => g.miami.lampPosts)).toBeGreaterThan(0);
      const network = files.slice();
      console.log('Miami entry', tier, start, network);
      const captures: unknown[] = [];
      const route: Key[] = beach ? [home, 'islands', 'brickell-downtown'] : [home, 'crossings', 'south-beach'];
      route.push(home);
      const ownership = async () => page.evaluate((id) => {
        const g = (window as unknown as { __game: Debug }).__game;
        const textures = g.textures().filter((t) => t.label.startsWith('miami-owned/' + id + '/'));
        return { present: !!g.scene.getObjectByName('miami-' + id), posts: g.miami.lampPosts,
          labels: textures.map((t) => t.label).sort(), count: textures.length, bytes: textures.reduce((n, t) => n + t.bytes, 0) };
      }, home);
      // The spawn can upload signs and palms that are out of range or have no instances on return.
      // Warm them after normal frame measurements at both ends, then compare the full lists.
      const warm = () => game(page, async (g) => {
        g.warmMiamiTextures();
        await g.drawAll();
      });
      let baseline: Awaited<ReturnType<typeof ownership>> | undefined;
      for (const [i, name] of route.entries()) {
        const view = views[name];
        await page.evaluate((v) => {
          const g = (window as unknown as { __game: Debug }).__game;
          g.view = v;
          g.frameBudget = null;
        }, view);
        await expect.poll(() => game(page, (g) => [g.camera.x, g.camera.z]), { timeout: 90_000 }).toEqual([view[0], view[2]]);
        let frame = await settle(page, name);
        if (i >= 2) await connected();
        if (i === 2) {
          const end = await game(page, (g) => g.miami.districts!);
          expect(end.loaded).not.toContain(home);
          expect(end.pending).not.toContain(home);
          expect(end.children.some((c) => c.id === home)).toBe(false);
          expect(end.tables.some((id) => id.startsWith('miami/' + home + '-'))).toBe(false);
          expect(end.predictionTables.filter((id) => id.startsWith('miami/' + home + '-'))).toHaveLength(3);
          // The camera left, but the networked player is still at the original spawn.
          const away = await ownership();
          expect(away.present).toBe(false);
          expect(away.count).toBe(0);
          expect(away.posts).toBeGreaterThanOrEqual(baseline!.posts);
          console.log('Miami unloaded', home, away);
          continue;
        }
        if (i === 3) {
          await warm();
          await connected();
          const back = await ownership();
          console.log('Miami returned', home, baseline, back);
          expect(back.present).toBe(true);
          expect(back.labels).toEqual(baseline!.labels);
          expect(back.count).toBe(baseline!.count);
          expect(back.bytes).toBe(baseline!.bytes);
          break;
        }
        for (const time of review ? [14, 22] : [14]) {
          if (time === 22) {
            await game(page, (g) => { g.setTime(22); g.frameBudget = null; });
            frame = await settle(page, name);
          }
          await connected();
          expect(frame.status).toBe('connected');
          expect(frame.playerId).toBe(playerId);
          const { sample } = frame;
          expect(sample.drawCalls).toBeGreaterThan(0);
          expect(sample.triangles).toBeGreaterThan(0);
          expect(sample.texturesSize).toBeGreaterThan(0);
          const record = { name, tier, time, ...sample };
          captures.push(record);
          console.log('Miami texture and geometry', JSON.stringify(record));
          if (review) {
            mkdirSync(folder, { recursive: true });
            writeFileSync(folder + '/' + tier + '-' + start + '.json', JSON.stringify({ network, captures }, null, 2));
            await page.screenshot({ path: folder + '/' + name + '-' + tier + '-' + time + '.png', timeout: 90_000 });
          }
          expect(Math.hypot(sample.x - view[0]!, sample.z - view[2]!)).toBeLessThan(1);
          expect(sample.texturesSize / 1e6).toBeLessThanOrEqual(tier === 'low' ? 250 : 600);
          expect(sample.lights).toBe(0);
          if (tier === 'low') {
            expect(sample.triangles).toBeLessThan(800_000);
            expect(sample.drawCalls).toBeLessThan(270);
          }
          if (time === 22) await game(page, (g) => g.setTime(14));
        }
        if (!i) {
          // As in the cell soak, count after drawing every loaded mesh. The
          // initial player view can upload a sign outside the test camera.
          // Measure normal frames and take screenshots before this forced draw.
          await warm();
          baseline = await ownership();
          expect(baseline.present).toBe(true);
          expect(baseline.count).toBeGreaterThan(0);
          expect(baseline.labels).toContain('miami-owned/' + home + '/fixtures');
          if (beach) {
            expect(baseline.labels).toContain('miami-owned/south-beach/letters');
            expect(baseline.labels).toContain('miami-owned/south-beach/lincoln');
          } else expect(baseline.labels).toContain('miami-owned/brickell-downtown/market-lettering');
        }
      }
      expect(failures).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}
