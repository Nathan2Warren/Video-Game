/* global console, window, requestAnimationFrame */
/** #1234. Capture the dev gallery via the same controls a reviewer uses, including the labels. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { URL } from 'node:url';

export async function captureKit({ args, chromium, list }) {
  const out = args.out ?? '/mnt/project-files/miami-island/MI5/deco-kit';
  mkdirSync(out, { recursive: true });
  const [width, height] = (args.size ?? '1280x720').split('x').map(Number);
  const browser = await chromium.launch();
  try {
    for (const quality of list(args.quality, 'low,medium')) {
      for (const time of list(args.time, '14,22')) {
        const page = await browser.newPage({ viewport: { width, height } });
        page.setDefaultTimeout(300_000);
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('websocket', (s) => {
          if (new URL(s.url()).pathname === '/ws') errors.push('Gallery joined a game');
        });
        const url = new URL(args.url ?? 'http://localhost:5173/');
        url.search = `?decokit&webgl&quality=${quality}&time=${time}`;
        await page.goto(url.href);
        await page.waitForFunction(() => window.__game?.lightKeyChanges !== undefined);
        assert.equal(await page.getByLabel('Quality').inputValue(), quality);
        assert.equal((await page.locator('#hour').textContent()).split(' ')[0], time);
        const groups = page.getByLabel('Group', { exact: true });
        const ids = new Set();
        for (const key of await groups.locator('option').evaluateAll((items) => items.map((item) => item.value))) {
          await groups.selectOption(key);
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const labels = await page.locator('#deco-demo footer span').allTextContents();
          assert.equal(labels.length, 3);
          labels.forEach((label) => ids.add(label));
          const file = join(out, `${key}-${quality}-${time}.png`);
          await page.screenshot({ path: file });
          assert.equal(await page.evaluate(() => window.__game.lightKeyChanges), 0);
          console.log(file, labels.join(', '));
        }
        assert.deepEqual(ids, new Set([...Array.from({ length: 15 }, (_, i) => 'DECO-K' + (i + 1)), 'DECO-N5']));
        assert.deepEqual(errors, []);
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
