/* global process, window, document, Image, requestAnimationFrame */
// Cloud headless check for #1533. Start the game, then node tools/miami/lummus-shots.mjs [out] [url].
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { miamiToWorld } from '../../packages/shared/src/world/miami/frame.ts';

const out = process.argv[2] ?? '/mnt/project-files/miami-island/mi7/lummus-park';
const url = process.argv[3] ?? 'http://localhost:5173/';
const views = {
  courtSide: [137.93, 2.93, -302.79, 132.12, 2.56, -305.30],
  courts: [174, 28, -256, 119, 2, -339],
  coralWall: [92, 3.15, -287, 97, 2.34, -273],
  eighthMat: [107, 3.21, -351, 154, 2, -344],
  weights: [136.32, 3.26, -467.88, 146, 2.95, -469.54],
  freeWeights: [154.93, 3.25, -456.43, 150.64, 2.97, -464.84],
  gym: [119.24, 3.36, -454.66, 143.1, 3, -454.2],
  rings: [138, 3.04, -447, 144.85, 3.3, -446.70],
  twelfthMat: [211, 3.3, -882.4, 256, 2, -885.7],
  pavilion: [117.7, 3.08, -497.1, 130, 3.1, -503.1],
  entryNine: [104, 3.37, -492, 111, 2.82, -489.8],
  seventh: [56, 3.6, -229, 105, 3.1, -218],
  tenth: [128, 3.5, -601, 190, 3.2, -596],
  thirteenth: [200, 3.3, -1026, 237, 3.5, -1021],
  historic: [148, 3.35, -543, 96, 7.5, -525],
  beachwalk: [174, 3.26, -578.5, 106, 6.35, -546],
  dune: [290, 3.6, -870, 307, 2.6, -857],
  restroom: [258.22, 3.3, -1157.73, 243, 3.7, -1160],
  crossing: [222.02, 3.1, -1332.23, 238.44, 2.3, -1327.63],
  aerial: [361, 123, -408, 135, 3, -566],
};

// Count a column once, even if several trunks and crowns overlap. Compare both visible frames
// to the hidden one so that moving water or an animated object cannot easily mimic a palm.
async function compare(frames) {
  const [a, b, c] = await Promise.all(frames.map(async src => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height);
  }));
  const diff = (p, q, i) => Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2]));
  let covered = 0;
  for (let x = 0; x < a.width; x++) {
    // The 1100 × 620 view includes the crowns and trunks down to the dune line.
    for (let y = 0; y < 420; y++) {
      const i = 4 * (x + y * a.width);
      if (diff(a, b, i) < 24 || diff(c, b, i) < 24 || diff(a, c, i) > 16) continue;
      covered++;
      break;
    }
  }
  return covered / a.width;
}

async function setPalms(hidden) {
  let instances = 0;
  window.__game.scene.traverse(o => {
    if (!o.isInstancedMesh || !o.name.startsWith('miami-palm')) return;
    if (hidden) {
      instances += o.count;
      o.userData.beforeScreenTest = o.layers.mask;
      o.layers.mask = 0;
    } else if (o.userData.beforeScreenTest !== undefined) {
      o.layers.mask = o.userData.beforeScreenTest;
      delete o.userData.beforeScreenTest;
    }
  });
  for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  return instances;
}

mkdirSync(out, { recursive: true });
const report = {};
const errors = [];
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  for (const quality of ['low', 'medium']) for (const time of [14, 22]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(300000);
    await page.goto(url + '?at=lummus-park&webgl&quality=' + quality + '&time=' + time);
    await page.waitForFunction(() => window.__game?.snapshots > 2 && window.__game.buildMiami());
    await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
    for (const [name, [x, y, z, u, h, v]] of Object.entries(views)) {
      const key = [quality, time, name].join('-');
      const a = miamiToWorld(x, z), b = miamiToWorld(u, v);
      await page.evaluate(view => { window.__game.view = view; }, [a.x, y, a.z, b.x, h, b.z]);
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.__game.buildView());
      if (['weights', 'freeWeights', 'gym', 'rings'].includes(name)) {
        // A cold load needs the equipment GLB, the sand tile and several frames of assembly.
        await page.waitForFunction(() => window.__game.scene.getObjectByName('lummus-weights')?.parent?.visible);
        await page.evaluate(async () => {
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        });
      }
      await page.waitForTimeout(500);
      const stats = await page.evaluate(() => {
        const g = window.__game, info = g.renderInfo();
        return { tier: g.tier, draws: info.drawCalls, triangles: info.triangles, changes: g.lightKeyChanges };
      });
      report[key] = stats;
      const before = await page.screenshot({ path: join(out, key + '.png') });
      if (stats.tier !== quality || !stats.draws || !stats.triangles || stats.changes !== 0) errors.push(key + ' rendering');
      if (quality === 'low' && (stats.draws >= 270 || stats.triangles >= 800000)) errors.push(key + ' Low budget');
      if (time !== 14 || !['seventh', 'tenth', 'thirteenth'].includes(name)) continue;
      let absent;
      try {
        if (!await page.evaluate(setPalms, true)) throw new Error(key + ' has no palms');
        absent = await page.screenshot();
      } finally {
        await page.evaluate(setPalms, false);
      }
      const frames = [before, absent, await page.screenshot()];
      stats.palmCoverage = await page.evaluate(compare, frames.map(f => f.toString('base64')));
      if (stats.palmCoverage < 0.6) errors.push(key + ' palm coverage');
    }
    await page.close();
  }
} finally {
  await browser.close();
  writeFileSync(join(out, 'measurements.json'), JSON.stringify({ report, errors }, null, 2));
}
if (errors.length) throw new Error(errors.join(', '));
