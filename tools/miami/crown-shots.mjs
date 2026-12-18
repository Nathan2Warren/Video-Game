/* global process, window, console, requestAnimationFrame, setTimeout */
/** With Vite and the game running on loopback, run node tools/miami/crown-shots.mjs <output-dir>.
 * CLIENT / SERVER override the two origins. CYCLE=1 checks just Miami Tower, including one complete LED loop.
 * One tab at a time. No changes to quality, clip planes or budgets.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? '/mnt/project-files/miami-island/mi8/crowns-night';
const client = process.env.CLIENT ?? 'http://127.0.0.1:5623';
const server = process.env.SERVER ?? 'http://127.0.0.1:8923';
const frame = readFileSync(new URL('../../packages/shared/src/world/miami/frame.ts', import.meta.url), 'utf8');
const [, ox, oz] = /export const MIAMI_ORIGIN = \{ x: (-?[\d.]+), z: (-?[\d.]+) \}/.exec(frame);
// Stand above the avatar at the spawn, retaining the horizontal reference coordinates.
const bay = [-5346, 7, 1143, -5830, 60, 1230];
const shots = {
  'bay-skyline': {
    bay,
    'bay-overview': [-5230, 85, 1530, -5900, 98, 1100],
    'miami-tower': [-5882, 138, 412, -5983, 126, 296],
    heliport: [-5958, 224, 318, -5980, 184, 296],
  },
  'tower-kit': {
    'row-1500': [-5346, 7, 1143, -5346, 107, 2643],
    'row-close': [-5346, 177, 2115, -5346, 155, 2643],
    'plant': [-4964, 231, 2600, -4998, 190, 2643],
  },
};
const frames = async (page, n) => page.evaluate(async (count) => {
  for (let i = 0; i < count; i++) await new Promise((r) => requestAnimationFrame(r));
}, n);
const cycle = process.env.CYCLE === '1';
// Watch the actual room tick drive the LEDs, without setting the colour or seeking the clock.
async function captureCycle(page, quality) {
  const steps = [];
  // Start at the next change to red so the first frame has a full interval and we see the wrap.
  await page.waitForFunction(() => window.__game.crownLight.even !== 'ff3023', null, { timeout: 90000 });
  for (const [name, hex] of [['red', 'ff3023'], ['blue', '165aff'], ['green', '12d53c'], ['yellow', 'ffdc12'], ['repeat', 'ff3023']]) {
    const state = await page.waitForFunction((expected) => {
      const g = window.__game;
      const light = g.crownLight;
      if (!light?.night || light.even !== expected || light.odd !== expected) return false;
      // Keep this rendered frame on screen until the screenshot has been read. On software GL
      // several frames can pass between finding a colour and Playwright reading the canvas.
      g.holdFrames = true;
      return { light, lightKeys: g.lightKeyChanges, ms: window.performance.now() };
    }, hex, { timeout: 90000 });
    const file = 'led-' + quality + '-' + name + '.png';
    try {
      await page.screenshot({ path: join(out, file), timeout: 120000 });
    } finally {
      await page.evaluate(() => { window.__game.holdFrames = false; });
    }
    const value = await state.jsonValue();
    await state.dispose();
    console.log(file, value.light.even, Math.round(value.ms));
    steps.push({ file, ...value });
  }
  writeFileSync(join(out, 'cycle-' + quality + '.json'), JSON.stringify(steps, null, 2));
  if (steps.some((v) => v.lightKeys)) throw new Error('LED loop changed the light set');
}
const browser = await chromium.launch();
const manifest = join(out, 'captures.json');
const results = process.env.RESUME && existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).results : [];
const failures = [];
mkdirSync(out, { recursive: true });
try {
  for (const quality of (process.env.TIERS ?? 'low,medium').split(',')) {
    for (const at of cycle ? ['bay-skyline'] : (process.env.PLACES ?? 'bay-skyline,tower-kit').split(',')) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page.on('pageerror', (e) => { console.warn(e.message); failures.push(e.message); });
      page.on('console', (m) => {
        if (/shader error|failed to build|WebGL.*INVALID|compilation failed/i.test(m.text())) {
          const error = m.text().slice(0, 400);
          if (!failures.includes(error)) {
            console.warn(error);
            failures.push(error);
          }
        }
      });
      const url = `${client}/?at=${at}${at === 'tower-kit' ? '&crownRow' : ''}&quality=${quality}&time=22&webgl&server=${encodeURIComponent(server)}`;
      console.log(url);
      await page.goto(url, { timeout: 300000 });
      await page.waitForFunction(() => window.__game?.snapshots > 2, null, { timeout: 300000 });
      await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
      for (const hour of [22, 14]) {
        await page.evaluate((h) => window.__game.setTime(h), hour);
        for (const [shot, local] of Object.entries(shots[at])) {
          if (cycle && shot !== 'miami-tower') continue;
          const view = local.map((v, i) => v + [Number(ox), 0, Number(oz)][i % 3]);
          const name = `${shot}-${quality}-${hour}`;
          const previous = results.findIndex((r) => r.name === name);
          if (previous >= 0 && results[previous].view.every((v, i) => v === view[i]) && existsSync(join(out, name + '.png'))) continue;
          console.log('Rendering', name);
          await page.evaluate((v) => { window.__game.view = v; }, view);
          await frames(page, 4);
          await page.waitForFunction((demo) => {
            const g = window.__game;
            return g.buildMiami() && g.miami.podiums?.pending === 0 && g.miami.podiums.shafts.tiles > 0 &&
              (!demo || g.scene.getObjectByName('miami-crown-demo'));
          }, at === 'tower-kit', { timeout: 300000, polling: 500 });
          // Let the normal render pipeline finish, including Medium's post-processing.
          await frames(page, 5);
          await page.waitForFunction(() => {
            const g = window.__game;
            return g.shaderBuilds.pending === 0 && g.renderInfo().drawCalls > 0;
          }, null, { polling: 400, timeout: 300000 });
          const stats = await page.evaluate(async () => {
            const g = window.__game;
            let draws = 0, triangles = 0, bytes = 0;
            for (let i = 0; i < 12; i++) {
              await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
              const info = g.renderInfo();
              draws = Math.max(draws, info.drawCalls ?? info.calls);
              triangles = Math.max(triangles, info.triangles);
              bytes = Math.max(bytes, info.texturesSize);
            }
            return { tier: g.tier, backend: g.backend, draws, triangles, bytes, lightKeys: g.lightKeyChanges,
              light: g.crownLight, hour: g.hour, shafts: g.miami.podiums.shafts };
          });
          await page.screenshot({ path: join(out, name + '.png'), timeout: 120000 });
          console.log(name, JSON.stringify(stats));
          if (previous >= 0) results.splice(previous, 1);
          results.push({ name, url, view, ...stats });
          if (stats.tier !== quality || stats.lightKeys || !stats.draws || stats.hour !== hour || !stats.light ||
              (hour === 14 && stats.light.night > 0.05) ||
              (shot === 'miami-tower' && hour === 22 && (!stats.light.night || stats.light.even === '000000')) ||
              (quality === 'low' && shot === 'bay' && (stats.draws >= 270 || stats.triangles >= 800000)) ||
              (quality === 'medium' && stats.bytes > 600000000)) failures.push(name);
          writeFileSync(manifest, JSON.stringify({ results, failures }, null, 2));
          if (cycle && hour === 22) await captureCycle(page, quality);
        }
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
if (failures.length) throw new Error(failures.join('\n'));
