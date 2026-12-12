import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CITY_WITH_BASE, decodeBlockout, landBounds, MIAMI_LANDS, MIAMI_RANGE, MIAMI_RANGE_SLACK, miamiDistance, miamiToWorld, type MiamiBlockout } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { bakeMap, bakeMiami, drawMiamiBlockout, MIAMI_MAP_PX, type BakedMap } from './map-bake';
import { MapUi } from './map-ui';
import { provideCoast } from './miami/coast';

/** A canvas that only counts what's drawn on it: enough for the bakes, with no DOM. */
function fakeCanvas(): { width: number; height: number; strokes: number; fills: number; getContext: () => unknown } {
  const c = { width: 0, height: 0, strokes: 0, fills: 0, getContext: () => ctx };
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'measureText') return () => ({ width: 10 });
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

describe("real Miami's map image (docs/MIAMI-ISLAND.md section 8, MI3)", () => {
  const miami = landBounds([...MIAMI_LANDS]);

  it('is never drawn on the city map or its islands\' images (they would stretch over 10 km)', () => {
    const baked = bakeMap(CITY_WITH_BASE, 2);
    for (const b of [baked, ...baked.tiles]) expect(overlaps(box(b), miami)).toBe(false);
  });

  it('gets one image of its own, phone-sized, over every Miami land', () => {
    const t = bakeMiami(CITY_WITH_BASE)!;
    expect(t.canvas.width).toBeLessThanOrEqual(MIAMI_MAP_PX);
    expect(t.canvas.height).toBeLessThanOrEqual(MIAMI_MAP_PX);
    expect(Math.max(t.canvas.width, t.canvas.height)).toBe(MIAMI_MAP_PX);
    const b = box(t);
    expect(b.west <= miami.west && b.east >= miami.east && b.north <= miami.north && b.south >= miami.south).toBe(true);
    // One fill per land: Miami's lands and no other.
    expect((t.canvas as unknown as { fills: number }).fills).toBe(MIAMI_LANDS.length);
  });

  it('is left out of a layout without Miami', () => {
    expect(bakeMiami({ lands: CITY_WITH_BASE.lands.filter((l) => !l.zone) })).toBeNull();
  });

  it('draws the main and side streets from the lazy blockout, not its walks or lanes', () => {
    const t = bakeMiami(CITY_WITH_BASE)!;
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
  });
});

describe("Miami's map canvas lifetime (#1513)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ocean = { ...miamiToWorld(80, -335), speed: 0, driving: false, yaw: 0 };
  const city = { ...ocean, x: 0, z: 0 };
  const coast = landBounds([...MIAMI_LANDS]);
  const limit = MIAMI_RANGE + MIAMI_RANGE_SLACK;

  /** Count canvases the real map allocates after its initial city bake. */
  function openWorld() {
    const crossings = provideCoast();
    const canvases: ReturnType<typeof fakeCanvas>[] = [];
    const buttons: { textContent: string; onclick: () => void }[] = [];
    const el = (tag?: string) => {
      const element = {
        style: { setProperty() {}, removeProperty() {} }, classList: { toggle() {} }, dataset: {},
        append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {},
        textContent: '', onclick() {}, clientWidth: 860, clientHeight: 540,
      };
      if (tag === 'button') buttons.push(element);
      if (tag !== 'canvas') return element;
      const canvas = Object.assign(fakeCanvas(), element);
      canvases.push(canvas);
      return canvas;
    };
    vi.stubGlobal('document', { createElement: el, head: el(), body: el(), documentElement: el() });
    vi.stubGlobal('window', el());
    vi.stubGlobal('innerWidth', 860);
    vi.stubGlobal('innerHeight', 540);
    const ui = new MapUi(CITY_WITH_BASE);
    const initial = canvases.splice(0).filter((c) => c.width && c.height);
    const tick = (f: typeof ocean) => ui.update(f, 0.1);
    return { ui, tick, initial, canvases, crossings, browse: () => buttons.find((b) => b.textContent === 'Miami')!.onclick() };
  }

  it('keeps the image through the slack, then frees only it and repaints streets and crossings on return', async () => {
    const { ui, tick, initial, canvases, crossings } = openWorld();
    tick(city);
    expect(canvases).toHaveLength(0);
    ui.addMiamiBlockout(decodeBlockout(MIAMI_BLOCKOUT_DATA));
    tick(ocean);
    const first = canvases[0]!;
    const streets = first.strokes;
    expect(streets).toBeGreaterThan(MIAMI_LANDS.length);
    await vi.dynamicImportSettled();
    expect(first.strokes).toBe(streets + 2 * crossings.length);
    const edge = { ...ocean, x: coast.west, z: coast.south + limit - 1 };
    expect(miamiDistance(edge.x, edge.z)).toBeCloseTo(limit - 1);
    tick(edge);
    expect(first.width).toBe(MIAMI_MAP_PX);
    tick({ ...edge, z: edge.z + 2 });
    expect([first.width, first.height]).toEqual([0, 0]);
    expect(initial.every((c) => c.width > 0 && c.height > 0)).toBe(true);
    tick(ocean);
    tick(ocean);
    expect(canvases).toHaveLength(2);
    expect(canvases[1]!.strokes).toBe(first.strokes);
    expect(canvases[1]!.fills).toBe(first.fills);
    ui.dispose();
    expect([...initial, ...canvases].every((c) => !c.width)).toBe(true);
  });

  it('does not rebake between minimap frames where a fast driver can still see the corner of the image', async () => {
    const { ui, tick, canvases } = openWorld();
    const edge = { ...ocean, x: coast.east + 200, z: coast.south + 200, speed: 40, driving: true };
    expect(miamiDistance(edge.x, edge.z)).toBeGreaterThan(limit);
    ui.update(edge, 0.5);
    ui.update(edge, 0.01);
    tick(edge);
    expect(canvases).toHaveLength(1);
    expect(canvases[0]!.width).toBe(MIAMI_MAP_PX);
    ui.dispose();
    await vi.dynamicImportSettled();
    expect(canvases[0]!.width).toBe(0);
    expect(canvases[0]!.strokes).toBe(MIAMI_LANDS.length);
  });

  it('keeps a remote full-map view alive and survives leaving before its crossings arrive', async () => {
    const { ui, tick, canvases, crossings, browse } = openWorld();
    tick(city);
    ui.toggle(true);
    browse();
    tick(city);
    tick(city);
    expect(canvases).toHaveLength(1);
    const first = canvases[0]!;
    expect(first.width).toBe(MIAMI_MAP_PX);
    ui.toggle(false);
    tick(city);
    expect(first.width).toBe(0);
    await vi.dynamicImportSettled();
    expect(first.strokes).toBe(MIAMI_LANDS.length);
    tick(ocean);
    await vi.dynamicImportSettled();
    expect(canvases[1]!.strokes).toBe(first.strokes + 2 * crossings.length);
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
    expect(graph.has(resolve(shared, 'world/miami/lands.ts'))).toBe(true);
    expect([...graph].filter((f) => f.includes('miami-blockout') || f.endsWith('blockout-data.ts') || f.includes('miami-coast') || f.endsWith('coast-data.ts'))).toEqual([]);
    expect(graph.has(resolve(here, 'miami/coast.ts'))).toBe(false);
    expect(graph.has(resolve(here, 'miami/miami-view.ts'))).toBe(false);
  });
});
