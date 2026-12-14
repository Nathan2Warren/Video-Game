/* global process, window, console, setTimeout */
/**
 * Screenshots of Miami's tower podiums (MI8, #1422) in the real game: the five reference podiums at eye level, a
 * Brickell Avenue street view and the four headings from its spawn, by day and night, on Low and Medium.
 *
 * Start the game first (`pnpm assets` once, then `pnpm dev`: server :8787, client :5173), then:
 *
 *   node tools/miami/podium-shots.mjs
 *   node tools/miami/podium-shots.mjs --shot four-seasons-porte-cochere,panorama --quality low --time 14
 *   node tools/miami/podium-shots.mjs --camera -6076,1.7,1798,-6045,6,1804 --name mine
 *   node tools/miami/podium-shots.mjs --url http://127.0.0.1:5183/ --server http://127.0.0.1:8797
 *
 * Options (comma lists make one shot per combination):
 *   --shot <list>       names from SHOTS below (default: all)
 *   --camera x,y,z,tx,ty,tz   an explicit camera instead (name it with --name), x and z packet-local metres
 *   --quality <list>    low, medium (default: low,medium)
 *   --time <list>       hour of day (default: 14,22)
 *   --out <dir>         default /mnt/project-files/miami-island/mi8/podiums/
 *   --url <url>         the client (default http://localhost:5173/)
 *   --server <origin>   another game server (the client's ?server= flag)
 *   --size WxH          default 1280x720
 *   --settle <ms>       wait after moving the camera (default 2500)
 *
 * Each (quality, time) pair is one page load; the shots reuse it. Files: <out>/<shot>-<quality>-<time>.png. Prints the
 * frame's draw calls and triangles for each shot, and the podiums' own (meshes named miami-podiums:*).
 */
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : acc), []),
);
const list = (v, d) => (v ?? d).split(',').filter(Boolean);

// Cameras are packet-local (from Ocean Drive and 5th, as the data): the game places them at MIAMI_ORIGIN (frame.ts).
const frameTs = readFileSync(join(root, 'packages/shared/src/world/miami/frame.ts'), 'utf8');
const originMatch = /export const MIAMI_ORIGIN = \{ x: (-?[\d.]+), z: (-?[\d.]+) \}/.exec(frameTs);
if (!originMatch) throw new Error('MIAMI_ORIGIN not found in frame.ts');
const [originX, originZ] = [Number(originMatch[1]), Number(originMatch[2])];

/** [x, y, z, tx, ty, tz], packet-local: eye level on the pavement across the street unless the name says otherwise. */
const SHOTS = {
  // #1422 AC3's five reference podiums.
  'bcc-retail-ribbon': [-6093, 1.7, 957, -6096, 9, 934],
  // From over SE 6th Street, looking down the Climate Ribbon's two arms (the first camera, from the south-west, had a
  // tower's massing over half the frame).
  'bcc-climate-ribbon-air': [-6260, 120, 820, -6150, 30, 870],
  panorama: [-5806, 1.7, 1290, -5822, 16, 1336],
  'panorama-garage-side': [-5870, 1.7, 1402, -5842, 18, 1361],
  // The place link's own spot (?at=four-seasons): Brickell Avenue's east sidewalk.
  'four-seasons-porte-cochere': [-6059.2, 1.7, 1794.5, -6045, 4.4, 1806],
  'four-seasons-pool-podium': [-5956, 1.7, 1874, -5946, 13, 1842],
  'four-seasons-pool-deck-air': [-5905, 52, 1905, -5975, 26, 1805],
  'icon-brickell': [-5741, 1.7, 628, -5738, 12, 666],
  'icon-brickell-pool-deck-air': [-5600, 70, 600, -5690, 42, 700],
  // The avenue: the place link's own view (?at=brickell-ave), and a look up it.
  'brickell-ave': null,
  'brickell-ave-north': [-5990, 1.7, 1500, -6010, 22, 1300],
};
// The spawn's neighbours: from ?at=brickell-ave's spot, the four headings perf/slice.spec.ts measures (MIAMI_VIEWS).
{
  const [x, z, lx, lz] = [-5905, 990, -5892, 800];
  const yaw = Math.atan2(lx - x, lz - z);
  for (const [k, turn] of ['ahead', 'left', 'behind', 'right'].entries()) {
    const a = yaw + (k * Math.PI) / 2;
    SHOTS[`brickell-ave-spawn-${turn}`] = [x, 3, z, x + Math.sin(a) * 25, 2, z + Math.cos(a) * 25];
  }
}

const shots = args.camera
  ? args.camera.split(';').map((c, i) => ({ name: (args.name ?? 'camera').split(',')[i] ?? `camera${i + 1}`, view: c.split(',').map(Number) }))
  : list(args.shot, Object.keys(SHOTS).join(',')).map((name) => {
      if (!(name in SHOTS)) throw new Error(`unknown shot ${name} (${Object.keys(SHOTS).join(', ')})`);
      return { name, view: SHOTS[name] };
    });
const world = (v) => (v ? [v[0] + originX, v[1], v[2] + originZ, v[3] + originX, v[4], v[5] + originZ] : null);

const out = args.out ?? '/mnt/project-files/miami-island/mi8/podiums/';
mkdirSync(out, { recursive: true });
const [w, h] = (args.size ?? '1280x720').split('x').map(Number);
const url = args.url ?? 'http://localhost:5173/';
const settle = Number(args.settle ?? 2500);
const server = args.server ? `&server=${encodeURIComponent(args.server)}` : '';

const browser = await chromium.launch();
const t0 = Date.now();
try {
  for (const quality of list(args.quality, 'low,medium')) {
    for (const time of list(args.time, '14,22')) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      page.on('pageerror', (e) => console.warn('page error:', e.message));
      page.on('console', (m) => { if (/podium/i.test(m.text())) console.warn('page:', m.text()); });
      const t = Date.now();
      try {
        await page.goto(`${url}?at=brickell-ave&quality=${quality}&time=${time}&webgl${server}`);
        await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300_000 });
        await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
        // The Miami chunk loads near Miami; then build it whole (normally a few ms a frame) and wait for the podiums.
        await page.waitForFunction(() => window.__game.buildMiami(), null, { timeout: 300_000, polling: 1000 });
        await page.waitForFunction(() => { const p = window.__game.miami.podiums; return p && p.pending === 0 && p.podiums > 0; }, null, { timeout: 300_000, polling: 1000 });
        console.log(`${quality} ${time}h: game ready with podiums in ${((Date.now() - t) / 1000).toFixed(0)} s`);
        for (const s of shots) {
          const view = world(s.view);
          await page.evaluate((v) => { window.__game.view = v; }, view);
          await page.waitForTimeout(settle);
          // What the camera's move brought in range: built now rather than over the next frames.
          await page.evaluate(() => window.__game.buildMiami());
          await page.waitForTimeout(500);
          await page.evaluate(() => window.__game.buildView());
          await page.waitForTimeout(500);
          const info = await page.evaluate(() => window.__game.renderInfo());
          const podiums = await page.evaluate(() => {
            let draws = 0;
            let tris = 0;
            window.__game.scene.traverse((o) => {
              if (o.isMesh && o.name.startsWith('miami-podiums:') && o.layers.mask !== 0) {
                draws++;
                tris += o.geometry.index.count / 3;
              }
            });
            return { draws, tris, counts: { ...window.__game.miami.podiums, near: undefined } };
          });
          const file = join(out, `${s.name}-${quality}-${time}.png`);
          await page.screenshot({ path: file, timeout: 300_000 });
          // What the podiums cost this frame: the same view with their meshes hidden (the massing draws the same either way).
          const show = (on) => page.evaluate((v) => { window.__game.scene.traverse((o) => { if (o.name === 'miami-podiums') o.visible = v; }); }, on);
          await show(false);
          await page.waitForTimeout(1200);
          const bare = await page.evaluate(() => window.__game.renderInfo());
          await show(true);
          const [draws, tris] = [info.drawCalls ?? info.calls, info.triangles];
          console.log(`${file}  frame: ${draws} draws, ${tris} tris (podiums: ${draws - (bare.drawCalls ?? bare.calls)} draws, ${tris - bare.triangles} tris of them); podium meshes built: ${podiums.draws}, ${podiums.tris} tris (${JSON.stringify(podiums.counts)})`);
        }
        const lightKeys = await page.evaluate(() => window.__game.lightKeyChanges);
        console.log(`${quality} ${time}h: light set changes ${lightKeys}${lightKeys ? ' (should stay 0: night is emissive, never a light)' : ''}`);
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
// The project folder is a network mount: check what was written is really there.
await new Promise((r) => setTimeout(r, 2000));
if (!statSync(out).isDirectory()) console.warn('output folder missing:', out);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
