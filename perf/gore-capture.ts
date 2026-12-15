import { chromium, type Browser } from '@playwright/test';
import { setTimeout as wait } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';

const sharp: typeof import('../tools/assets/node_modules/sharp').default = createRequire(new URL('../tools/assets/package.json', import.meta.url))('sharp');
const folder = process.env.GORE_CAPTURE_DIR ?? new URL('../docs/screenshots/gore-release', import.meta.url).pathname;
const home = process.env.GORE_HOST ?? 'http://127.0.0.1:5173';
interface Review {
  frame(): void;
  carReady: boolean;
  elapsed: number;
  backend: string;
  spills: { assemblies: number; loose: number };
  sites: { organs?: { state: string; releases: number; asleep: boolean; points: number } }[];
}
type ReviewWindow = typeof window & { __woundReview: Review };

type Client = typeof window & { __game: {
  view: number[]; snapshots: number; playerId: number; pedsWarm: boolean; pedsDrawn: number; wounds: number;
  hits: { target: number; tick: number }[];
} };

/** Both tabs see the same server events. Save actual presentation intervals, even on a slow machine. */
async function gameplay(browser: Browser) {
  const { startGameServer } = await import('../packages/server/src/game-server');
  const { cohort, strike } = await import('./gore-scene');
  for (const night of [false, true]) for (const range of [4.5, 2]) {
    const world = await startGameServer({
      host: '127.0.0.1', port: 0, spawn: { x: 6.5, z: 36, yaw: 0 }, dayStartHour: night ? 22 : 14, dayLength: 0,
    });
    const pair = cohort(2);
    pair[0]!.x = 6;
    pair[1]!.x = 7;
    world.room.snapshotPeds = () => pair;
    const pages = await Promise.all([false, true].map(() => browser.newPage({ viewport: { width: 800, height: 500 } })));
    try {
      await Promise.all(pages.map(async (page, preview) => {
        await page.goto(home + '/?play&look=0&quality=medium&gore=extreme&server=' + encodeURIComponent(world.url) + (preview ? '&damagePreview=1' : ''));
        await page.waitForFunction(() => {
          const g = (window as Client).__game;
          return g?.snapshots > 20 && g.pedsWarm;
        }, undefined, { timeout: 120000 });
      }));
      const shooter = await pages[0]!.evaluate(() => (window as Client).__game.playerId);
      await Promise.all(pages.map(p => p.evaluate(distance => {
        (window as Client).__game.view = [7.4, 1.57, 30 + Math.sqrt(distance * distance - 0.81), 6.5, 0.86, 30];
      }, range)));
      await Promise.all(pages.map(p => p.waitForFunction(() => (window as Client).__game.pedsDrawn === 2)));
      await wait(3000);
      const streams = await Promise.all(pages.map(async (p, i) => {
        const id = ['game', night ? 'night' : 'day', range === 2 ? 'close' : 'play', i ? 'preview' : 'baseline'].join('-');
        const frames: Buffer[] = [];
        const time: number[] = [];
        const cdp = await p.context().newCDPSession(p);
        cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
          void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
          const stamp = Math.round(metadata.timestamp! * 1000);
          if (stamp - (time.at(-1) ?? 0) < 65) return;
          time.push(stamp);
          frames.push(Buffer.from(data, 'base64'));
        });
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 89, everyNthFrame: 1 });
        return async () => {
          await cdp.send('Page.stopScreencast');
          await cdp.detach();
          const hits = await p.evaluate(() => (window as Client).__game.hits.filter(h => h.target === 31000 || h.target === 31001));
          assert.equal(hits.length, 6);
          const delay = time.map((t, j) => (time[j + 1] ?? t + 400) - t);
          console.log(id, time.length, 'frames', hits.map(h => h.tick));
          assert(frames.length >= 15, 'Insufficient frames for visual review');
          const raw = await Promise.all(frames.map(f => sharp(f).resize(512, 320).removeAlpha().raw().toBuffer()));
          await saveClip(id, raw, delay);
          return hits;
        };
      }));
      await wait(700);
      for (let i = 0; i < 3; i++) {
        for (const a of pair) strike(world.room, a, shooter, -0.026);
        await wait(240);
      }
      for (const a of pair) a.health = 0;
      await wait(3000);
      const [a, b] = await Promise.all(streams.map(stop => stop()));
      assert.deepEqual(a, b);
    } finally {
      await Promise.all(pages.map(p => p.close()));
      await world.close();
    }
  }
}

async function saveClip(id: string, frames: Buffer[], delay: number[]) {
  await sharp(Buffer.concat(frames), { raw: { width: 512, height: 320 * frames.length, channels: 3, pageHeight: 320 } })
    .webp({ quality: 77, delay, loop: 0 }).toFile(folder + '/' + id + '.webp');
}

async function capture() {
  await mkdir(folder, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  if (process.env.LIVE) {
    try { await gameplay(browser); } finally { await browser.close(); }
    return;
  }
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 200)); });
  const open = async (query: string) => {
    await page.goto(home + '/damage-review.html?damagePreview=1&gore=extreme&quality=high&region=abdomen&' + query);
    await page.waitForFunction(() => (window as ReviewWindow).__woundReview && document.querySelector<HTMLElement>('#status')?.hidden, undefined, { timeout: 90000 });
  };
  const step = async (n: number, button = '') => page.evaluate(({ n, button }) => {
    const w = window as ReviewWindow;
    if (button) document.querySelector<HTMLButtonElement>('#' + button)!.click();
    const advance = w.__woundReview.frame;
    for (let i = 0; i < n; i++) advance();
    const { elapsed, backend, spills, sites } = w.__woundReview;
    return { elapsed, backend, spills, organs: sites.map(s => s.organs) };
  }, { n, button });
  const clean = () => page.addStyleTag({ content: 'header,footer,#human,#infected{display:none!important}' });
  const still = (id: string) => page.screenshot({ type: 'jpeg', quality: 89, path: folder + '/' + id + '.jpg' });
  async function film(id: string, fps: number, compare: boolean) {
    const width = 512, height = 320;
    const frames: Buffer[] = [];
    const delay: number[] = [];
    const start = Math.ceil(fps * 0.25 + 1e-6);
    const stride = compare ? fps / 15 : 1;
    const count = compare ? 2.4 * fps : 2 * fps;
    const label = new Map([[0, 'hit'], [0.3 * fps, '300ms'], [fps * 2, '2s'], [fps * 8, '8s']]);
    let current = 0;
    let state = await step(start, 'fall');
    const times = new Set<number>(label.keys());
    for (let i = 0; i <= count; i += stride) times.add(i);
    for (const frame of [...times].sort((a, b) => a - b)) {
      while (frame > current) {
        const n = Math.min(10, frame - current);
        state = await step(n);
        current += n;
      }
      if (frame > count || frame % stride !== 0) {
        if (compare) await still(id + '-' + label.get(frame));
        continue;
      }
      const image = compare && label.has(frame) ? await still(id + '-' + label.get(frame)!) : await page.screenshot({ type: 'jpeg', quality: 89 });
      frames.push(await sharp(image).resize(width, height).removeAlpha().raw().toBuffer());
      delay.push(Math.round((frame + stride) * 1000 / fps) - Math.round(frame * 1000 / fps));
    }
    await saveClip(id, frames, delay);
    console.log(id, JSON.stringify(state));
    if (!compare) {
      assert.equal(state.spills.assemblies, 2);
      assert.equal(state.spills.loose, 2);
      assert.equal(state.organs.length, 2);
      for (const site of state.organs) {
        assert(site?.asleep && site.points === 12 && site.releases === 1);
      }
      // Clear detail after the release, then reconstruct only the connected parts.
      const far = await step(2, 'range');
      assert.equal(far.spills.assemblies, 0);
      assert.equal(far.spills.loose, 0);
      const back = await step(fps, 'range');
      assert.equal(back.spills.assemblies, 2);
      assert.equal(back.spills.loose, 0);
      assert.equal(back.organs.length, 2);
      for (const site of back.organs) assert.equal(site?.releases, 1);
      console.log(id + '-back', JSON.stringify(back));
    }
  }
  try {
    if (!process.env.FIXTURES_ONLY) for (const backend of ['webgpu', 'webgl']) {
      const flag = backend === 'webgl' ? 'webgl&' : '';
      await open(flag + 'capture=60');
      const near = await step(2);
      assert.match(near.backend.toLowerCase(), new RegExp(backend));
      assert.equal(near.spills.assemblies, 2);
      await still(backend + '-near');
      assert.equal((await step(2, 'range')).spills.assemblies, 0);
      await still(backend + '-far');
      assert.equal((await step(2, 'range')).spills.assemblies, 2);
      await still(backend + '-back');
      if (backend === 'webgpu') for (const light of ['day', 'night']) for (const view of ['play', 'close']) {
        for (const mode of ['baseline', 'preview']) {
          await open('capture=60' + (light === 'night' ? '&night' : ''));
          await clean();
          if (view === 'play') await step(0, 'play');
          await step(0, mode);
          await film([light, view, mode].join('-'), 60, true);
        }
      }
      for (const angle of ['side', 'overhead']) for (const fps of [30, 60]) {
        await open(flag + 'angle=' + angle + '&capture=' + fps);
        await clean();
        await film(flag ? backend + '-' + angle + '-' + fps : angle + '-' + fps, fps, false);
      }
    }
    for (const [id, query] of Object.entries({
      light: 'body=2&shirt=light', dark: 'body=2', skin: 'body=2', glass: 'contact=panel',
      car: 'contact=tires', sand: 'surface=sand&age=4', water: 'surface=water&age=0.25', shallow: 'surface=water&shallow&age=0.25',
      deck: 'surface=deck&age=8', overlap: 'surface=overlap&age=90',
    })) {
      await open(query + '&capture=60');
      if (id === 'skin') await page.selectOption('#region', 'face');
      if (id === 'car') {
        await page.waitForFunction(() => (window as ReviewWindow).__woundReview.carReady);
        for (let i = 0; i < 3; i++) {
          await step(45);
          await still('car-' + i);
        }
      }
      await step(id === 'car' ? 15 : id === 'glass' ? 48 : 1);
      await still(id);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
void capture();
