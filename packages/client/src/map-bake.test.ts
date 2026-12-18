import { createHash } from 'node:crypto';
import { bayLands } from './water/lands';
import { bakeShoreField } from './water/shore';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CITY_WITH_BASE, landBounds, MERCHANT_SITES, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, MIAMI_RANGE, MIAMI_RANGE_SLACK, miamiDistance, miamiToWorld, type Bounds, type MiamiBlockout } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { bakeMap, disposeBake, type BakedMap } from './map-bake';
import { bakeMiamiTile, drawMiamiBlockout, MIAMI_MAP_PX, MiamiMapTiles, visibleMiamiTiles } from './miami/map-tiles';
import { MapUi } from './map-ui';
import { provideCoast } from './miami/coast';

/** A canvas that counts what's drawn and can track destination rectangles without a DOM. */
function fakeCanvas(onDraw?: (source: unknown, x: number, z: number, w: number, h: number) => void): {
  width: number; height: number; strokes: number; fills: number; rects: number[][]; getContext: () => unknown;
} {
  const c = { width: 0, height: 0, strokes: 0, fills: 0, rects: [] as number[][], getContext: () => ctx };
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'drawImage' && onDraw) return onDraw;
      if (k === 'rect') return (...rect: number[]) => c.rects.push(rect);
      if (k === 'stroke') return () => void c.strokes++;
      if (k === 'fill') return () => void c.fills++;
      return () => undefined;
    },
    set: () => true,
  });
  return c;
}

const had = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  (globalThis as { document?: unknown }).document = { createElement: () => fakeCanvas() };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = had;
});

/** The world box an image covers. */
const box = (b: BakedMap) => ({ west: b.x0, north: b.z0, east: b.x0 + b.canvas.width / b.scale, south: b.z0 + b.canvas.height / b.scale });
const overlaps = (a: ReturnType<typeof box>, b: { west: number; east: number; north: number; south: number }) => a.west < b.east && b.west < a.east && a.north < b.south && b.north < a.south;

function cell(col: number, row: number): Bounds {
  const west = MIAMI_SEA.west + col * 2048;
  const north = MIAMI_SEA.north + row * 2048;
  return { west, north, east: west + 2048, south: north + 2048 };
}

describe("real Miami's map image (docs/MIAMI-ISLAND.md section 8, MI3)", () => {
  const miami = landBounds([...MIAMI_LANDS]);

  it('is never drawn on the city map or its islands\' images (they would stretch over 10 km)', () => {
    const baked = bakeMap(CITY_WITH_BASE, 2);
    for (const b of [baked, ...baked.tiles]) expect(overlaps(box(b), miami)).toBe(false);
  });

  it('keeps the city paint commands, image bytes and shore texture identical with and without Miami', () => {
    provideCoast();
    const without = { ...CITY_WITH_BASE, lands: CITY_WITH_BASE.lands.filter((land) => land.zone !== 'miami') };
    function signature(layout: typeof CITY_WITH_BASE) {
      const hash = createHash('sha256');
      const ctx = new Proxy({}, {
        get(_t, key) {
          if (key === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
          if (key === 'putImageData') return (img: ImageData, x: number, y: number) => hash.update(JSON.stringify([x, y])).update(img.data);
          return (...args: unknown[]) => hash.update(JSON.stringify([key, ...args]));
        },
        set(_t, key, value) {
          hash.update(JSON.stringify([key, value]));
          return true;
        },
      });
      vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
      try {
        const image = bakeMap(layout, 2);
        const shore = bakeShoreField(bayLands(layout.lands, 0.5).lands, 512, 40);
        return {
          bounds: [image, ...image.tiles].map(box),
          paint: hash.digest('hex'),
          field: { ...shore, data: createHash('sha256').update(shore.data).digest('hex') },
        };
      } finally {
        vi.unstubAllGlobals();
      }
    }
    expect(signature(CITY_WITH_BASE)).toEqual(signature(without));
  });

  it('covers every land outline and the channel with aligned 2 m/px tiles (#1513)', () => {
    provideCoast();
    const grid: Bounds[] = [];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        const area = cell(col, row);
        const tiles = visibleMiamiTiles(area);
        if (!overlaps(area, MIAMI_SEA) && !overlaps(area, MIAMI_CHANNEL)) {
          expect(tiles).toHaveLength(0);
          continue;
        }
        expect(tiles).toEqual([area]);
        const tile = bakeMiamiTile(MIAMI_LANDS, tiles[0]!);
        expect(box(tile)).toEqual(area);
        expect([tile.canvas.width, tile.canvas.height, tile.scale]).toEqual([1024, 1024, 0.5]);
        disposeBake(tile);
        grid.push(area);
      }
    }
    expect(grid).toHaveLength(18);
    for (const land of MIAMI_LANDS) {
      expect(land.outline!.every(([x, z]) => grid.some((b) => x >= b.west && x <= b.east && z >= b.north && z <= b.south)), land.name).toBe(true);
      const point = land.outline![0]!;
      const near = visibleMiamiTiles({ west: point[0] - 70, east: point[0] + 70, north: point[1] - 70, south: point[1] + 70 });
      const area = near.find((t) => overlaps(t, land))!;
      const image = bakeMiamiTile([land], area);
      expect((image.canvas as unknown as { fills: number }).fills, land.name).toBe(1);
      disposeBake(image);
    }
  });

  it('fills a rectangular ferry dock without adding a shoreline around its piles (#1508)', () => {
    const area = cell(1, 1);
    const west = area.west + 100, north = area.north + 100;
    const image = bakeMiamiTile([
      { name: 'Shore', kind: 'land', west, north, east: west + 20, south: north + 20,
        outline: [[west, north], [west, north + 20], [west + 20, north]] },
      { name: 'Ferry dock', kind: 'land', piled: true, west: west - 12, north, east: west, south: north + 4.5 },
    ], area);
    expect(image.canvas).toMatchObject({ rects: [[west - 12, north, 12, 4.5]], fills: 2, strokes: 1 });
    disposeBake(image);
  });

  it('draws the main and side streets from the lazy blockout, not its walks or lanes', () => {
    const t = bakeMiamiTile([], { west: 4096, north: 2048, east: 6144, south: 4096 });
    const c = t.canvas as unknown as { strokes: number; fills: number };
    const [strokes, fills] = [c.strokes, c.fills];
    // Four streets: a main road, a side street, a service lane (too narrow) and a paved walk.
    const d: Pick<MiamiBlockout, 'streetKind' | 'streetWidth' | 'streetStart' | 'streetXz' | 'useKind' | 'useRing' | 'useRingStart' | 'useXz'> = {
      streetKind: Uint8Array.from([0, 0, 0, 1]),
      streetWidth: Float32Array.from([13, 7, 4, 3]),
      streetStart: Uint32Array.from([0, 2, 4, 6, 8]),
      streetXz: Float64Array.from([4300, 3000, 4400, 3000, 4300, 3100, 4400, 3100, 4300, 3200, 4400, 3200, 4300, 3300, 4400, 3300]),
      useKind: Uint8Array.from([0]),
      useRing: Uint32Array.from([0, 1]),
      useRingStart: Uint32Array.from([0, 3]),
      useXz: Float64Array.from([4300, 3000, 4400, 3000, 4400, 3100]),
    };
    drawMiamiBlockout(t, d);
    expect(c.strokes - strokes).toBe(2);
    expect(c.fills - fills).toBe(1);
    const next = bakeMiamiTile([], { west: 6144, north: 2048, east: 8192, south: 4096 });
    drawMiamiBlockout(next, d);
    expect(next.canvas).toMatchObject({ strokes: 0, fills: 0 });
    // A long crossing must survive culling even when neither end is on this tile.
    d.streetXz[2] = 9000;
    drawMiamiBlockout(next, d);
    expect(next.canvas).toMatchObject({ strokes: 1 });
    disposeBake(next);
    disposeBake(t);
  });

  it('places the real coastline and 200 road starts on the same 2 m/px lattice', () => {
    provideCoast();
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const coasts = new Set<string>();
    const roads = new Set<string>();
    for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
      const area = cell(col, row);
      let points = coasts;
      let a = 0, d = 0, dx = 0, dz = 0;
      const vertex = (x: number, z: number) => {
        const px = a * x + dx, pz = d * z + dz;
        if (px >= 0 && px <= 1024 && pz >= 0 && pz <= 1024) points.add(key(area.west / 2 + px, area.north / 2 + pz));
      };
      const ctx = {
        setTransform(sx: number, _b: number, _c: number, sz: number, tx: number, tz: number) {
          a = sx; d = sz; dx = tx; dz = tz;
        },
        beginPath() {}, closePath() {}, moveTo: vertex, lineTo: vertex, stroke() {}, fill() {},
      };
      const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
      const tile = bakeMiamiTile(MIAMI_LANDS, area, canvas);
      points = roads;
      drawMiamiBlockout(tile, data);
      disposeBake(tile);
    }
    for (const land of MIAMI_LANDS) {
      expect(land.outline!.every(([x, z]) => coasts.has(key(x / 2, z / 2))), land.name).toBe(true);
    }
    const starts: string[] = [];
    for (let i = 0; i < data.streetKind.length; i++) {
      if (data.streetKind[i] !== 0 || data.streetWidth[i]! < 5) continue;
      const j = 2 * data.streetStart[i]!;
      const x = data.streetXz[j]!, z = data.streetXz[j + 1]!;
      if (x >= MIAMI_SEA.west && x < MIAMI_SEA.east && z >= MIAMI_SEA.north && z < MIAMI_SEA.south) starts.push(key(x / 2, z / 2));
    }
    expect(starts.length).toBeGreaterThanOrEqual(200);
    for (let i = 0; i < 200; i++) expect(roads.has(starts[Math.floor(i * starts.length / 200)]!)).toBe(true);
  });
});

describe("Miami's map canvas lifetime (#1513)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ocean = { ...miamiToWorld(-130, -335), speed: 0, driving: false, yaw: 0 };
  const city = { ...ocean, x: 0, z: 0 };
  const coast = landBounds([...MIAMI_LANDS]);
  const limit = MIAMI_RANGE + MIAMI_RANGE_SLACK;

  function idleQueue() {
    const queued = new Map<number, () => void>();
    let id = 0;
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      queued.set(++id, callback);
      return id;
    });
    vi.stubGlobal('cancelIdleCallback', (k: number) => queued.delete(k));
    const idle = () => {
      expect(queued.size).toBe(1);
      const [k, callback] = queued.entries().next().value!;
      queued.delete(k);
      callback();
      expect(queued.size).toBe(0);
    };
    return { idle, queued };
  }

  it('keeps the map table off the network until a call allows it (#1799)', () => {
    idleQueue();
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    const lookup = vi.fn(() => ({ hash: 'x' }) as never);
    const cache = new MiamiMapTiles(MIAMI_LANDS, null, lookup);
    cache.images(cell(0, 0), 0, false);
    cache.images(cell(0, 0), 0, false);
    expect(lookup).not.toHaveBeenCalled();
    cache.images(cell(0, 0));
    expect(lookup).toHaveBeenCalledWith('miami/map');
  });

  it('evicts the least recently used canvas before allocating a seventh and cancels stale work', () => {
    const { idle, queued } = idleQueue();
    const created: ReturnType<typeof fakeCanvas>[] = [];
    const live = () => created.filter((c) => c.width && c.height);
    vi.stubGlobal('document', { createElement() {
      expect(live().length).toBeLessThan(6);
      const canvas = fakeCanvas();
      created.push(canvas);
      return canvas;
    } });
    const cache = new MiamiMapTiles(MIAMI_LANDS, null);
    for (let i = 0; i < 6; i++) {
      const area = cell(i % 5, Math.floor(i / 5));
      cache.images(area);
      cache.images(area);
      idle();
    }
    expect(live()).toHaveLength(6);
    expect(cache.images(cell(0, 0))[0]!.canvas).toBe(created[0]);
    cache.images(cell(1, 1));
    cache.images(cell(2, 1)); // Pan before the idle callback.
    idle();
    expect(created[1]).toMatchObject({ width: 0, height: 0 });
    expect(created[0]!.width).toBe(1024);
    expect(box(cache.images(cell(2, 1))[0]!)).toEqual(cell(2, 1));
    cache.images(cell(3, 1));
    cache.clear();
    expect(queued.size).toBe(0);
    expect(live()).toHaveLength(0);
  });

  /** Count canvases the real map allocates after its initial city bake. */
  function openWorld(layout = CITY_WITH_BASE) {
    const crossings = provideCoast();
    const canvases: ReturnType<typeof fakeCanvas>[] = [];
    const draws: Bounds[] = [];
    const buttons: { textContent: string; onclick: () => void }[] = [];
    const el = (tag?: string) => {
      const element = {
        style: { setProperty() {}, removeProperty() {} }, classList: { toggle() {} }, dataset: {},
        append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {},
        textContent: '', onclick() {}, clientWidth: 860, clientHeight: 540,
      };
      if (tag === 'button') buttons.push(element);
      if (tag !== 'canvas') return element;
      const canvas = Object.assign(fakeCanvas((source, x, z, w, h) => {
        if (canvases.some((c) => c === source)) draws.push({ west: x, east: x + w, north: z, south: z + h });
      }), element);
      canvases.push(canvas);
      return canvas;
    };
    vi.stubGlobal('document', { createElement: el, head: el(), body: el(), documentElement: el() });
    vi.stubGlobal('window', { ...el(), devicePixelRatio: 1.5 });
    vi.stubGlobal('innerWidth', 860);
    vi.stubGlobal('innerHeight', 540);
    const ui = new MapUi(layout);
    const initial = canvases.splice(0).filter((c) => c.width && c.height);
    const tick = (f: typeof ocean) => ui.update(f, 0.1);
    return { ...idleQueue(), ui, tick, initial, canvases, crossings, draws, buttons, browse: () => buttons.find((b) => b.textContent === 'Miami')!.onclick() };
  }

  it('marks the merchant for the visit and removes only its own route on departure', () => {
    const { ui, tick, buttons } = openWorld();
    const first = { site: 0, visit: 5, sold: 0 };
    ui.setMerchant(first, 2);
    tick(city);
    ui.toggle(true);
    tick(city);
    const chip = buttons.find((b) => b.textContent.includes('Merchant · 2 waves left'))!;
    chip.onclick();
    const pin = ui.waypoint;
    const site = MERCHANT_SITES[0];
    expect(pin).toMatchObject({ x: site.x, z: site.z });
    ui.setMerchant({ ...first, sold: 3 }, 1);
    expect(chip.textContent).toContain('Merchant · 1 wave left');
    expect(ui.waypoint).toBe(pin);
    ui.setMerchant(undefined);
    expect(ui.waypoint).toBeNull();
    ui.setMerchant({ site: 1, visit: 10, sold: 0 }, 2);
    const custom = { name: 'Waypoint', x: 10, z: -200 };
    ui.setWaypoint(custom);
    ui.setMerchant(undefined);
    expect(ui.waypoint).toBe(custom);
    ui.dispose();
  });

  it('removes distant city icons and their touch targets only in the Miami overview', () => {
    const { ui, browse } = openWorld();
    expect(ui['fullMapPois']).toBe(ui.pois);
    browse();
    expect(ui['miamiOverview']).toBe(true);
    expect(ui['fullMapPois'].length).toBeGreaterThan(0);
    expect(ui['fullMapPois'].length).toBeLessThan(ui.pois.length);
    expect(ui['fullMapPois'].every(p => p.z <= MIAMI_CHANNEL.south)).toBe(true);
    ui['view'].scale = 1;
    expect(ui['fullMapPois']).toBe(ui.pois);
    ui.dispose();
  });

  it('does no Miami work in a layout without the zone', async () => {
    const { ui, tick, canvases, queued } = openWorld({ ...CITY_WITH_BASE, lands: CITY_WITH_BASE.lands.filter((l) => !l.zone) });
    tick(ocean);
    await vi.dynamicImportSettled();
    tick(ocean);
    expect(queued.size).toBe(0);
    expect(canvases).toHaveLength(0);
    ui.dispose();
  });

  it('keeps the tiles through the slack, frees only them and restores the layers on return', async () => {
    const { ui, tick, initial, canvases, idle, queued, crossings } = openWorld();
    tick(city);
    expect(canvases).toHaveLength(0);
    tick(ocean);
    await vi.dynamicImportSettled();
    tick(ocean);
    idle();
    const first = canvases[0]!;
    expect(first.strokes).toBeGreaterThan(2 * crossings.length);
    const old = first.strokes;
    ui.addMiamiBlockout(decodeBlockout(MIAMI_BLOCKOUT_DATA));
    tick(ocean);
    idle();
    expect(canvases).toHaveLength(1);
    expect(first.strokes - old).toBeGreaterThan(old);
    const edge = { ...ocean, x: coast.west, z: coast.south + limit - 1 };
    expect(miamiDistance(edge.x, edge.z)).toBeCloseTo(limit - 1);
    tick(edge);
    expect(first.width).toBe(MIAMI_MAP_PX);
    tick({ ...edge, z: edge.z + 2 });
    expect([first.width, first.height]).toEqual([0, 0]);
    expect(initial.every((c) => c.width > 0 && c.height > 0)).toBe(true);
    tick(ocean);
    await vi.dynamicImportSettled();
    tick(ocean);
    idle();
    tick(ocean);
    expect(queued.size).toBe(0);
    expect(canvases).toHaveLength(2);
    expect(canvases[1]!.strokes).toBe(first.strokes - old);
    ui.dispose();
    expect([...initial, ...canvases].every((c) => !c.width)).toBe(true);
  });

  it('keeps a visible corner between minimap frames and cancels a pending tile on disposal', async () => {
    const { ui, tick, canvases, idle, queued } = openWorld();
    const edge = { ...ocean, x: coast.east + 200, z: coast.south + 200, speed: 40, driving: true };
    expect(miamiDistance(edge.x, edge.z)).toBeGreaterThan(limit);
    ui.update(edge, 0.5);
    await vi.dynamicImportSettled();
    tick(edge);
    idle();
    ui.update(edge, 0.01);
    tick(edge);
    expect(canvases).toHaveLength(1);
    expect(canvases[0]!.width).toBe(MIAMI_MAP_PX);
    tick(ocean);
    expect(queued.size).toBe(1);
    ui.dispose();
    expect(queued.size).toBe(0);
    expect(canvases[0]!.width).toBe(0);
  });

  it('fits remote browsing into six overview tiles and releases them on close', async () => {
    const { ui, tick, canvases, browse, idle, queued, draws } = openWorld();
    tick(city);
    ui.toggle(true);
    browse();
    tick(city);
    await vi.dynamicImportSettled();
    for (let i = 0; i < 6; i++) {
      tick(city);
      idle();
      expect(canvases).toHaveLength(i + 1);
    }
    for (let i = 0; i < 10; i++) tick(city);
    expect(queued.size).toBe(0);
    expect(canvases.every((c) => c.width === 1024 && c.height === 1024)).toBe(true);
    const tiles = draws.slice(-6).sort((a, b) => a.north - b.north || a.west - b.west);
    for (let i = 0; i < 6; i++) {
      if (i % 3) expect(tiles[i]!.west).toBeCloseTo(tiles[i - 1]!.east, 8);
      if (i >= 3) expect(tiles[i]!.north).toBeCloseTo(tiles[i - 3]!.south, 8);
    }
    ui.toggle(false);
    tick(city);
    expect(canvases.every((c) => !c.width && !c.height)).toBe(true);
    ui.dispose();
  });

  it('does not revive a map discarded before its lazy chunk arrived', async () => {
    const { ui, tick, canvases, queued } = openWorld();
    tick(ocean);
    tick(city);
    await vi.dynamicImportSettled();
    tick(city);
    expect(queued.size).toBe(0);
    expect(canvases).toHaveLength(0);
    ui.dispose();
  });
});

describe("the client's first download", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const shared = resolve(here, '../../shared/src');

  /** Every module main.ts pulls in by static import (type-only imports and dynamic import() left out, as the bundler does). */
  function staticGraph(entry: string): Set<string> {
    const seen = new Set<string>();
    const todo = [entry];
    const find = (from: string, spec: string): string | null => {
      if (spec === '@game/shared') return resolve(shared, 'index.ts');
      if (spec.startsWith('@game/shared/')) return `package:${spec}`;
      if (!spec.startsWith('.')) return null;
      const base = resolve(dirname(from), spec.replace(/\?.*$/, '').replace(/\.js$/, ''));
      for (const f of [base, `${base}.ts`, resolve(base, 'index.ts')]) if (/\.ts$/.test(f) && existsSync(f)) return f;
      return null;
    };
    while (todo.length) {
      const f = todo.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith('package:')) continue;
      const src = readFileSync(f, 'utf8');
      const re = /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        if (m[1]) continue;
        const to = find(f, m[2]!);
        if (to) todo.push(to);
      }
    }
    return seen;
  }

  it("doesn't import Miami's blockout data or its coast rings (the lazy Miami chunks load them)", () => {
    const graph = staticGraph(resolve(here, 'main.ts'));
    // The walk reached the map and the shared index.
    expect(graph.has(resolve(here, 'map-ui.ts'))).toBe(true);
    expect(graph.has(resolve(here, 'map-labels.ts'))).toBe(false);
    expect(graph.has(resolve(shared, 'world/miami/lands.ts'))).toBe(true);
    expect([...graph].filter((f) => f.includes('miami-blockout') || f.endsWith('blockout-data.ts') || f.includes('miami-coast') || f.endsWith('coast-data.ts'))).toEqual([]);
    expect(graph.has(resolve(here, 'miami/coast.ts'))).toBe(false);
    expect(graph.has(resolve(here, 'miami/map-tiles.ts'))).toBe(false);
    expect(graph.has(resolve(here, 'miami/miami-view.ts'))).toBe(false);
  });
});
