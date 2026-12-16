/* global console, window */
/** #1266. Use overlapping, north-up game frames: a single shot spanning Collins would put most of
 * the hotels beyond Low's far plane. The callouts use the live camera's projection, not a map. */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MIAMI_STREET_ORDER } from '../../packages/shared/src/world/miami/street-order.ts';
import { miamiToWorld } from '../../packages/shared/src/world/miami/frame.ts';

const routes = [
  { street: 'Ocean Drive', place: 'ocean-drive-night', cuts: [6, 8, 10, 12, 14, 15] },
  { street: 'Collins Avenue', place: 'delano', cuts: [8, 10, 12, 14, 15, 16, 17, null] },
];

export function orderStrips(root, buildings) {
  const read = file => JSON.parse(readFileSync(join(root, 'assets/miami', file), 'utf8')).items;
  const landmarks = new Map(read('landmarks.json').map(row => [row.key, row]));
  const streets = read('streets.json');
  return routes.map(({ street, place, cuts }) => {
    const road = streets.filter(s => s.name === street).flatMap(s => s.points);
    const nodes = new Set(road.map(String));
    const ends = cuts.map(n => {
      // The packet ends between 18th and 19th. Include the entire mapped avenue up to its last point.
      if (n === null) return road.reduce((a, b) => a[1] < b[1] ? a : b);
      const p = streets.filter(s => s.name === n + 'th Street').flatMap(s => s.points).find(p => nodes.has(String(p)));
      if (!p) throw new Error('Missing intersection at ' + street + ' and ' + n + 'th');
      return p;
    });
    const heroes = MIAMI_STREET_ORDER[street].map(({ key, buildingId, address, side }, i) => {
      const landmark = landmarks.get(key);
      const b = buildings.items.find(b => b.id === buildingId);
      if (!landmark?.gameName || landmark.buildingId !== buildingId || !b) throw new Error('Missing order data for ' + key);
      // owner is the packet's interior point, including for buildings with open courts.
      const [x, z] = b.owner;
      const p = miamiToWorld(x, z);
      return { name: landmark.gameName, number: i + 1, address, side, z, roof: [p.x, b.roofM, p.z] };
    });
    const panels = ends.slice(1).map(([x1, z1], i) => {
      const [x0, z0] = ends[i];
      const labels = heroes.filter(h => h.z <= z0 && h.z > z1);
      const { x, z } = miamiToWorld((x0 + x1) / 2, (z0 + z1) / 2);
      // Fit the block and every labelled roof with breathing room. The game camera is 60 degrees vertically.
      const span = Math.max(200, z0 - z1 + 36);
      const altitude = span / (2 * Math.tan(Math.PI / 6)) + Math.max(0, ...labels.map(h => h.roof[1]));
      const range = cuts[i] + 'th – ' + (cuts[i + 1] ? cuts[i + 1] + 'th' : 'map edge toward 19th');
      return { range, view: [x, altitude, z, x, 0, z - 0.01], labels };
    });
    if (panels.flatMap(p => p.labels).length !== heroes.length) throw new Error('Landmarks outside the strip on ' + street);
    return { street, place, panels: panels.reverse() };
  });
}

// White name plates stay in the margins. Preserve order on each side even at the closely spaced
// Congrats and Palais. The panels repeat some context, but each hotel gets exactly one label.
export function callouts(labels, points, width, height) {
  const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" font-family="Arial,sans-serif">';
  for (const side of ['west', 'east']) {
    const west = side === 'west';
    const rows = labels.map((h, i) => ({ ...h, ...points[i] })).filter(h => h.side === side).sort((a, b) => a.y - b.y);
    const edge = west ? 265 : width - 265;
    let next = 34;
    for (const [i, row] of rows.entries()) {
      const { x, y, number, name, address } = row;
      if (!(x > 277 && x < width - 277 && y > 8 && y < height - 8)) throw new Error('Off-frame order label: ' + name);
      const top = Math.min(Math.max(y, next), height - 34 - 55 * (rows.length - i - 1));
      if (top < next) throw new Error('No room for ' + name + '. Use a taller --size.');
      next = top + 55;
      const line = `M ${edge} ${top} H ${edge + (west ? 16 : -16)} L ${x} ${y}`;
      svg += `<path d="${line}" stroke="#0a2430" stroke-width="4" fill="none"/>
        <path d="${line}" stroke="#ffd582" stroke-width="2" fill="none"/>
        <circle cx="${x}" cy="${y}" r="5" fill="#ffd582" stroke="#0a2430" stroke-width="2"/>
        <g transform="translate(${west ? 12 : edge},${top})">
          <rect y="-23" width="253" height="46" rx="5" fill="#fffcf4"/>
          <circle cx="23" r="16" fill="#0a5865"/>
          <text x="23" y="5" text-anchor="middle" font-size="15" fill="#fff">${number}</text>
          <text x="46" y="-2" font-size="15" font-weight="bold" fill="#0a2430">${escape(name)}</text>
          <text x="46" y="14" font-size="12" fill="#465762">${escape(address)}</text>
        </g>`;
    }
  }
  return svg + '</svg>';
}

export async function captureOrder({ args, root, buildings, chromium, list }) {
  const out = args.out ?? '/mnt/project-files/miami-island/mi6/order';
  const [width, height] = (args.size ?? '1280x720').split('x').map(Number);
  const strips = orderStrips(root, buildings);
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const quality of list(args.quality, 'low,medium')) for (const time of list(args.time, '14,22')) {
      for (const { street, place, panels } of strips) {
        const page = await browser.newPage({ viewport: { width, height } });
        page.setDefaultTimeout(300_000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(`${args.url ?? 'http://localhost:5173/'}?at=${place}&quality=${quality}&time=${time}&webgl`);
        await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2);
        await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
        let html = '<!doctype html><style>body{margin:0;background:#0a2430;color:#fffcf4;font:16px Arial,sans-serif}header{display:flex;justify-content:space-between;padding:14px 18px}section{position:relative}img{display:block}svg{position:absolute;inset:0}</style>';
        for (const { range, view, labels } of panels) {
          await page.evaluate(v => { window.__game.view = v; }, view);
          await page.waitForTimeout(Number(args.settle ?? 2500));
          await page.waitForFunction(([x, y, z]) => {
            const g = window.__game;
            const c = g.camera;
            return Math.hypot(c.x - x, c.y - y, c.z - z) < 0.01 && g.buildMiami();
          }, view);
          const { points, tier, hour, problems, heroes, lights, info } = await page.evaluate(async labels => {
            const g = window.__game;
            await g.buildView();
            return { points: labels.map(h => g.screenOf(...h.roof)), tier: g.tier, hour: g.hour, problems: g.miami.heroProblems,
              heroes: g.miami.heroes, lights: g.lightKeyChanges, info: g.renderInfo() };
          }, labels);
          if (tier !== quality || hour !== Number(time) || heroes < 34 || lights || problems.length || errors.length) {
            throw new Error(JSON.stringify({ street, range, tier, hour, heroes, lights, problems, errors }));
          }
          const image = await page.screenshot({ scale: 'css' });
          html += `<header><b>${street} &nbsp; / &nbsp; ${range}</b><span>${quality} &nbsp; ${time}:00 &nbsp; · &nbsp; ↑ North</span></header>
            <section><img src="data:image/png;base64,${image.toString('base64')}">${callouts(labels, points, width, height)}</section>`;
          console.log(street, range, quality, time, info.drawCalls ?? info.calls, 'draws,', info.triangles, 'triangles');
        }
        await page.close();
        const strip = await browser.newPage({ viewport: { width, height } });
        await strip.setContent(html);
        await strip.evaluate(() => Promise.all(Array.from(window.document.images, image => image.decode())));
        const path = join(out, `${street.toLowerCase().replace(' ', '-')}-${quality}-${time}.png`);
        await strip.screenshot({ path, fullPage: true, timeout: 300_000 });
        await strip.close();
        console.log(path);
      }
    }
  } finally {
    await browser.close();
  }
}
