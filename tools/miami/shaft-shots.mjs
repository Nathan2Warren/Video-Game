/* global process, window, console, setTimeout */
/**
 * Screenshots and frame costs of Miami's tower shafts (MI8, #1385) in the real game: six towers of different skins at
 * street level and from the bay, Brickell Avenue each way, the skyline from the water, and the perf gate's four
 * headings at `?at=brickell-ave` and `?at=bay-skyline`, by day and night, on Low and Medium.
 *
 * Start the game first (`pnpm assets` once; a server and a client, e.g. `PORT=8797 npx tsx src/main.ts` in
 * packages/server and `npx vite --port 5183 --strictPort` in packages/client), then:
 *
 *   node tools/miami/shaft-shots.mjs --url http://127.0.0.1:5183/ --server http://127.0.0.1:8797
 *   node tools/miami/shaft-shots.mjs --at tower-kit      # the 13-type row and its close views
 *   node tools/miami/shaft-shots.mjs --shot brickell-ave-north,bay-wide --quality low --time 14
 *   node tools/miami/shaft-shots.mjs --camera -6076,1.7,1798,-6045,60,1804 --name mine
 *   node tools/miami/shaft-shots.mjs --measure            # the gate's headings only, numbers and no pictures
 *
 * Options (comma lists make one shot per combination):
 *   --shot <list>       names from SHOTS below (default: all)
 *   --camera x,y,z,tx,ty,tz   an explicit camera instead (name it with --name), x and z packet-local metres
 *   --quality <list>    low, medium (default: low,medium)
 *   --time <list>       hour of day (default: 14,22)
 *   --out <dir>         default /mnt/project-files/miami-island/mi8/shaft-skins/
 *   --url <url>         the client (default http://localhost:5173/)
 *   --server <origin>   another game server (the client's ?server= flag)
 *   --size WxH          default 1280x720
 *   --settle <ms>       wait after moving the camera (default 2500)
 *   --measure           the perf gate's headings only (perf/slice.spec.ts MIAMI_VIEWS' way), at 21.5 h, no screenshots
 *   --at <place>        the place the page starts at (brickell-ave, brickell-key for --measure)
 *
 * Each (quality, time) pair is one page load; the shots reuse it. Files: <out>/<shot>-<quality>-<time>.png. Prints the
 * frame's draw calls and triangles for each shot, and the shafts' own share (the same view with their meshes hidden;
 * note the massing then shows nothing where a shaft was, so the share is what the shafts add to the frame).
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

/** The four headings perf/slice.spec.ts measures from a place: [x, z] and where it looks, packet-local. */
function headings(name, x, z, lx, lz, y = 3) {
  const yaw = Math.atan2(lx - x, lz - z);
  return Object.fromEntries(['ahead', 'left', 'behind', 'right'].map((turn, k) => {
    const a = yaw + (k * Math.PI) / 2;
    return [`${name}-${turn}`, [x, y, z, x + Math.sin(a) * 25, y - 1, z + Math.cos(a) * 25]];
  }));
}
// Stand clear of the avatar at the spawn. The row is only present with --at tower-kit.
function rowView(u, y, v, targetU, targetY) {
  const at = (a, b, height) => [-5086 + (12 * a + 5 * b) / 13, height, 1767 + (12 * b - 5 * a) / 13];
  return [...at(u, v, y), ...at(targetU, 0, targetY)];
}
const ROW = {
  'tower-kit': null,
  'tower-kit-row': rowView(0, 7, -676, 0, 106),
  'tower-kit-detail': rowView(0, 28, -283, 0, 87),
  'tower-kit-podiums': rowView(-4, 6, -103, -14, 21),
  'tower-kit-ribbon': rowView(252, 4, -87, 252, 37),
  'tower-kit-fins': rowView(-224, 5, -85, -252, 36),
};
const ROW_GATE = headings('gate-tower-kit', -5346, 1143, -5086, 1767, 7);
const GATE = { ...headings('gate-brickell-ave', -5905, 990, -5892, 800), ...headings('gate-bay-skyline', -5346, 1143, -5830, 1230) };

/** [x, y, z, tx, ty, tz], packet-local. Street shots stand on a pavement at eye level and look up the tower. */
const SHOTS = {
  ...ROW,
  ...ROW_GATE,
  // Six towers of different skins, each from the street (eye level on open ground about 55 m off) and from the water.
  // Curtain wall: 830 Brickell (an office, unitised glass), from South Miami Avenue and across Brickell from the bay.
  'curtain-830-brickell-street': [-5985, 1.7, 943, -6067, 95, 991],
  'curtain-830-brickell-bay': [-5520, 10, 1180, -6067, 120, 991],
  // Balcony bands on a slim tower: Panorama from Brickell Bay Drive and from the bay.
  'balcony-panorama-street': [-5793, 1.7, 1352, -5858, 105, 1315],
  'balcony-panorama-bay': [-5560, 6, 1420, -5858, 120, 1315],
  // Balcony bands: Icon Brickell's north tower from Brickell Avenue's side and from the river mouth.
  'balcony-icon-brickell-street': [-5777, 1.7, 657, -5682, 80, 657],
  'balcony-icon-brickell-bay': [-5480, 8, 560, -5700, 90, 720],
  // Brickell Key's condominiums: Asia from the key's street, One Tequesta Point beside it, and the key from the bay.
  'balcony-asia-street': [-5418, 1.7, 558, -5396, 55, 640],
  'balcony-one-tequesta-street': [-5267, 1.7, 706, -5310, 40, 632],
  'brickell-key-bay': [-5050, 8, 520, -5380, 55, 630],
  // Punched windows: Villa Regina, a condominium on the bay south of the Four Seasons, from its street side and the water.
  'punched-villa-regina-street': [-6235, 1.7, 2050, -6163, 45, 2082],
  'punched-villa-regina-bay': [-5900, 6, 2190, -6163, 45, 2082],
  // Fins: One Miami at the river's mouth, from the riverwalk side and from the water.
  'fins-one-miami-street': [-5502, 2.5, 447, -5445, 85, 390],
  'fins-one-miami-bay': [-5200, 8, 440, -5445, 75, 390],
  // A hotel behind a curtain wall: the Four Seasons from Brickell Avenue's side and from the bay.
  'hotel-four-seasons-street': [-6091, 1.7, 1818, -6017, 100, 1775],
  'hotel-four-seasons-bay': [-5600, 6, 1900, -6017, 110, 1775],
  // More: EAST's fins at Brickell City Centre (street and air), and a punched office on Brickell Avenue.
  'fins-east-street': [-6014, 1.7, 947, -6063, 70, 924],
  'fins-east-air': [-5940, 90, 935, -6063, 95, 924],
  'punched-sabadell-street': [-5755, 1.7, 1451, -5829, 55, 1408],
  // The avenue each way from its middle, and the place link's own view.
  'brickell-ave': null,
  'brickell-ave-north': [-5990, 1.7, 1500, -5975, 40, 1300],
  'brickell-ave-south': [-5925, 4, 1060, -5985, 45, 1400],
  // The skyline from the water: Brickell from the bay off Brickell Key, and wide from further out.
  'bay-skyline': [-5346, 7, 1143, -5830, 70, 1230],
  'bay-wide': [-5250, 12, 1500, -5900, 70, 1150],
  'bay-wide-air': [-5200, 160, 1650, -5950, 60, 1100],
  ...GATE,
};

const measure = args.measure === 'true';
// Keep the player out of the four 3 m camera headings over the Brickell and bay spawns.
const at = args.at ?? (measure ? 'brickell-key' : 'brickell-ave');
const defaults = at === 'tower-kit'
  ? Object.keys(measure ? ROW_GATE : ROW)
  : measure ? Object.keys(GATE) : Object.keys(SHOTS).filter(k => !(k in GATE || k in ROW || k in ROW_GATE));
const shots = args.camera
  ? args.camera.split(';').map((c, i) => ({ name: (args.name ?? 'camera').split(',')[i] ?? `camera${i + 1}`, view: c.split(',').map(Number) }))
  : list(args.shot, defaults.join(',')).map((name) => {
      if (!(name in SHOTS)) throw new Error(`unknown shot ${name} (${Object.keys(SHOTS).join(', ')})`);
      if ((name in ROW || name in ROW_GATE) && at !== 'tower-kit') throw new Error('Use --at tower-kit to load the demo row');
      return { name, view: SHOTS[name] };
    });
const world = (v) => (v ? [v[0] + originX, v[1], v[2] + originZ, v[3] + originX, v[4], v[5] + originZ] : null);

const out = args.out ?? '/mnt/project-files/miami-island/mi8/shaft-skins/';
if (!measure) mkdirSync(out, { recursive: true });
const [w, h] = (args.size ?? '1280x720').split('x').map(Number);
const url = args.url ?? 'http://localhost:5173/';
const settle = Number(args.settle ?? 2500);
const server = args.server ? `&server=${encodeURIComponent(args.server)}` : '';

const browser = await chromium.launch();
const t0 = Date.now();
try {
  for (const quality of list(args.quality, 'low,medium')) {
    for (const time of list(args.time, measure ? '21.5' : '14,22')) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      page.on('pageerror', (e) => console.warn('page error:', e.message));
      page.on('console', (m) => { if (/podium|shaft|tower/i.test(m.text())) console.warn('page:', m.text()); });
      const t = Date.now();
      try {
        await page.goto(`${url}?at=${at}&quality=${quality}&time=${time}&webgl${server}`);
        await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300_000 });
        await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
        if (measure) await page.evaluate(() => { window.__game.hideTraffic = true; });
        // The Miami chunk loads near Miami; then build it whole (normally a few ms a frame): true once the towers are in too.
        await page.waitForFunction(() => window.__game.buildMiami(), null, { timeout: 300_000, polling: 1000 });
        await page.waitForFunction(() => { const p = window.__game.miami.podiums; return p && p.pending === 0 && p.podiums > 0; }, null, { timeout: 300_000, polling: 1000 });
        if (at === 'tower-kit') await page.waitForFunction(() => !!window.__game.scene.getObjectByName('miami-tower-demo:skin'));
        console.log(`${quality} ${time}h: game ready with towers in ${((Date.now() - t) / 1000).toFixed(0)} s`);
        for (const s of shots) {
          const view = world(s.view);
          await page.evaluate((v) => { window.__game.view = v; }, view);
          await page.waitForTimeout(settle);
          // What the camera's move brought in range: built now rather than over the next frames.
          await page.waitForFunction(() => window.__game.buildMiami(), null, { timeout: 300_000, polling: 500 });
          await page.waitForTimeout(500);
          await page.evaluate(() => window.__game.buildView());
          await page.waitForTimeout(measure ? 1500 : 500);
          const info = await page.evaluate(() => window.__game.renderInfo());
          const built = await page.evaluate(() => {
            const sum = { shafts: [0, 0], podiums: [0, 0] };
            window.__game.scene.traverse((o) => {
              if (!o.isMesh || o.layers.mask === 0) return;
              const k = o.name.startsWith('miami-shafts:') ? 'shafts' : o.name.startsWith('miami-podiums:') ? 'podiums' : null;
              if (!k) return;
              sum[k][0]++;
              sum[k][1] += o.geometry.index.count / 3;
            });
            return sum;
          });
          const file = join(out, `${s.name}-${quality}-${time}.png`);
          if (!measure) await page.screenshot({ path: file, timeout: 300_000 });
          if (at === 'tower-kit') {
            // The review row owns its meshes separately from the streamed city groups.
            const draws = info.drawCalls ?? info.calls;
            console.log(`${file}  frame: ${draws} draws, ${info.triangles} tris, ${info.texturesSize / 1e6} MB textures`);
            if (quality === 'low' && (draws >= 270 || info.triangles >= 800000)) throw new Error('Tower demo over Low budget');
            if (quality === 'medium' && info.texturesSize > 600000000) throw new Error('Tower demo over Medium texture budget');
            continue;
          }
          // What the kit costs this frame: the same view with its meshes hidden.
          const show = (name, on) => page.evaluate(([n, v]) => { window.__game.scene.traverse((o) => { if (o.name === n) o.visible = v; }); }, [name, on]);
          const frame = async () => {
            await page.waitForTimeout(1200);
            const i = await page.evaluate(() => window.__game.renderInfo());
            return [i.drawCalls ?? i.calls, i.triangles];
          };
          await show('miami-shafts', false);
          const noShafts = await frame();
          await show('miami-podiums', false);
          const noKit = await frame();
          await show('miami-shafts', true);
          await show('miami-podiums', true);
          const [draws, tris] = [info.drawCalls ?? info.calls, info.triangles];
          console.log(`${measure ? s.name + ' ' + quality : file}  frame: ${draws} draws, ${tris} tris | shafts ${draws - noShafts[0]} draws ${tris - noShafts[1]} tris | podiums ${noShafts[0] - noKit[0]} draws ${noShafts[1] - noKit[1]} tris | built: shafts ${built.shafts[0]} meshes ${built.shafts[1]} tris, podiums ${built.podiums[0]} meshes ${built.podiums[1]} tris`);
        }
        const lightKeys = await page.evaluate(() => window.__game.lightKeyChanges);
        if (lightKeys !== 0) throw new Error(`Light set changed ${lightKeys} times`);
        console.log(`${quality} ${time}h: light set changes ${lightKeys}`);
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
if (!measure) {
  // The project folder is a network mount: check what was written is really there.
  await new Promise((r) => setTimeout(r, 2000));
  if (!statSync(out).isDirectory()) console.warn('output folder missing:', out);
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
