/* global process, window, console, requestAnimationFrame */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { miamiToWorld } from '../../packages/shared/src/world/miami/frame.ts';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const views = {
  'front': [-238.2, 3.85, -1755.05, -235.4, 11.55, -1777.7],
  'pennsylvania': [-252, 3.65, -1756, -231, 9.5, -1778],
  'aerial': [-219, 39, -1732, -222, 9, -1794],
  'canopy': [-226, 2.45, -1760, -235, 5.2, -1777],
};
const phone = 'front';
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
      const info = await page.evaluate(async target => {
        const g = window.__game;
        let draws = 0, triangles = 0, added = 0, active = 0;
        const nodes = [];
        g.scene.traverse(o => {
          if (!o.isMesh || !(o.name.startsWith('lincoln-site-') || o.name.startsWith('miami-heroes:'))) return;
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          const p = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
          if (Math.hypot(p.x - target.x, p.z - target.z) > 75) return;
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
      }, miamiToWorld(-222, -1796));
      console.log(key, JSON.stringify(info));
      report[key] = info;
      if (info.tier !== quality || !info.draws || !info.triangles || info.lightKeyChanges || (quality === 'low' && (info.added > 4 || info.draws >= 270 || info.triangles >= 800000))) errors.push(key);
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
      await page.goto('http://127.0.0.1:5173/?at=4278,2360,0&webgl&quality=' + quality + '&time=' + hour, { timeout: 300000 });
      await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300000 });
      await capture(quality + '-' + hour + '-theatre-link', null);
    }
    await page.close();
  }
} finally {
  writeFileSync(join(out, 'measurements.json'), JSON.stringify({ report, errors }, null, 2));
  await browser.close();
}
if (errors.length) throw new Error(JSON.stringify(errors));
