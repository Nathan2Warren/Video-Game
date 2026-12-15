/* global process, window, console, requestAnimationFrame */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { miamiToWorld } from '../../packages/shared/src/world/miami/frame.ts';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const views = {
  'alton-lenox': [-900, 2.65, -1744, -855, 2.35, -1746],
  'lenox-michigan': [-811, 2.55, -1739, -780, 2.8, -1743],
  'michigan-jefferson': [-683, 2.8, -1742, -642, 2.35, -1749],
  'jefferson-meridian': [-578, 2.7, -1746, -538, 2.4, -1754],
  'colonie-front': [-802.65, 3.4, -1749.8, -799.45, 5.95, -1733],
  'mall': [-451, 3.2, -1745, -525, 2.35, -1755],
};
const phone = 'colonie-front';
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const report = {};
const errors = [];
try {
  for (const quality of ['low', 'medium']) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
    page.setDefaultTimeout(240000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (/shader error|failed to load.*district|validation error/i.test(m.text())) errors.push(m.text().slice(0, 300)); });
    const capture = async (key, local) => {
      if (local) {
        const [x, y, z, u, h, v] = local;
        const a = miamiToWorld(x, z), b = miamiToWorld(u, v);
        await page.evaluate(view => { window.__game.view = view; }, [a.x, y, a.z, b.x, h, b.z]);
      }
      await page.waitForFunction(() => window.__game.buildMiami());
      await page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r));
        await window.__game.buildView();
      });
      const info = await page.evaluate(async () => {
        const g = window.__game;
        let draws = 0, triangles = 0, added = 0, active = 0;
        const nodes = [];
        g.scene.traverse(o => {
          if (!o.isMesh || !o.name.startsWith('lincoln-')) return;
          const old = o.onBeforeRender;
          nodes.push([o, old]);
          o.onBeforeRender = function (...args) { active++; old.apply(this, args); };
        });
        for (let i = 0; i < 5; i++) {
          active = 0;
          await new Promise(r => requestAnimationFrame(r));
          const info = g.renderInfo();
          draws = Math.max(draws, info.drawCalls);
          triangles = Math.max(triangles, info.triangles);
          added = Math.max(added, active);
        }
        for (const [mesh, prev] of nodes) mesh.onBeforeRender = prev;
        return { draws, triangles, added, lightKeyChanges: g.lightKeyChanges, tier: g.tier, snapshots: g.snapshots };
      });
      console.log(key, JSON.stringify(info));
      report[key] = info;
      if (info.tier !== quality || !info.draws || !info.triangles || info.lightKeyChanges || (quality === 'low' && (info.draws >= 270 || info.triangles >= 800000))) errors.push(key);
      await page.screenshot({ path: join(out, key + '.jpg'), quality: 86, timeout: 240000 });
    };
    for (const hour of [14, 22]) {
      const prefix = quality + '-' + hour + '-';
      await page.goto('http://127.0.0.1:5173/?at=lincoln-road&webgl&quality=' + quality + '&time=' + hour, { timeout: 300000 });
      await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300000 });
      await capture(prefix + 'arrival', null);
      await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
      for (const [name, view] of Object.entries(views)) await capture(prefix + name, view);
      if (quality === 'low' && hour === 14) {
        await page.setViewportSize({ width: 390, height: 844 });
        await capture('phone', views[phone]);
        await page.setViewportSize({ width: 1100, height: 620 });
      }
    }
    for (const hour of [14, 22]) {
      await page.goto('http://127.0.0.1:5173/?at=3600,2356,-1.57&webgl&quality=' + quality + '&time=' + hour, { timeout: 300000 });
      await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300000 });
      await capture(quality + '-' + hour + '-west-link', null);
    }
    await page.close();
  }
} finally {
  writeFileSync(join(out, 'measurements.json'), JSON.stringify({ report, errors }, null, 2));
  await browser.close();
}
if (errors.length) throw new Error(JSON.stringify(errors));
