import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import type { ZoneMeshHost } from '@game/shared/miami-blockout-physics';
import type { ZonePostHost } from '@game/shared/miami-lamp-physics';
import { CITY_WITH_BASE, liveGroundField, miamiGroundY, seabedY, WATER_LEVEL, withMiamiGround, miamiToWorld, tileAt, tileKey, tileOf, MIAMI_TILE } from '@game/shared';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { districtTableId, DISTRICT_TABLES, groundOriginTile, MIAMI_DISTRICT_CHUNKS, readMiamiTable, type MiamiTableEntry, type MiamiTableId } from '@game/shared/miami-tables';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { provideCoast } from './coast';
import { DistrictStream, wantedDistricts } from './district-stream';
import { viewIndex } from './district-index';
import { MiamiMapTiles } from './map-tiles';
import { MIAMI_SPOTS } from '../../../shared/src/world/miami/map-points';
import { PROFILES } from '../quality';
import { MiamiTablesClient, type MiamiTableLookup } from './miami-tables';

const repo = resolve(import.meta.dirname, '../../../..');
const bytes = new Map(MIAMI_TABLES.map((s) => [s.id, writeMiamiTable(s.build(repo))]));
const lookup: MiamiTableLookup = (id: MiamiTableId) => {
  const b = bytes.get(id);
  if (!b) return null;
  const f = readMiamiTable(b);
  const entry: MiamiTableEntry = { file: `miami/${id}.bin`, bytes: b.length, records: f.records, schemaVersion: f.schemaVersion, sourceSha256: f.sourceSha256 };
  return { url: `/game-assets/${entry.file}#${id}`, entry };
};

function client() {
  const urls: string[] = [];
  const c = new MiamiTablesClient(
    lookup,
    async (url) => {
      urls.push(url);
      const id = url.split('#')[1] as MiamiTableId;
      return { ok: true, arrayBuffer: async () => bytes.get(id)!.slice().buffer };
    },
    async (b) => new Uint8Array(inflateRawSync(b)),
  );
  return { c, urls };
}

describe("Miami's data tables on the client (#1551)", () => {
  it('fetches a table by manifest id once, from game-assets/', async () => {
    const { c, urls } = client();
    const [a, b] = await Promise.all([c.load('miami/ground'), c.load('miami/ground')]);
    expect(a).toBe(b);
    expect(urls).toEqual(['/game-assets/miami/miami/ground.bin#miami/ground']);
    expect(c.counts.fetched).toEqual(['miami/ground']);
  });

  it('decodes every ground tile into the session\'s live field, and empties it (waiting again) on dispose (#1338)', async () => {
    const field = liveGroundField();
    const urls: string[] = [];
    const c = new MiamiTablesClient(lookup, async (url) => {
      urls.push(url);
      return { ok: true, arrayBuffer: async () => bytes.get(url.split('#')[1] as MiamiTableId)!.slice().buffer };
    }, async (b) => new Uint8Array(inflateRawSync(b)), field);
    const at = miamiToWorld(80, -335);
    const t = tileKey(tileAt(at.x, at.z).tx, tileAt(at.x, at.z).tz);
    // Before the table: every tile waits, and the ground is the datum.
    expect(field.pending(t)).toBe(true);
    expect(miamiGroundY(at.x, at.z, field)).toBe(0);
    // Use the same lands before and after loading. An open-water cell has no nearby Miami land of its own.
    const { lands } = withMiamiGround(CITY_WITH_BASE, field);
    const shoal = miamiToWorld(-1905, 1295);
    const bed = () => seabedY(lands, shoal.x, shoal.z);
    const estimate = bed();
    expect(WATER_LEVEL - estimate).toBeGreaterThan(2);
    const all = c.groundEverywhere();
    expect(c.groundDone).toBe(false);
    await all;
    expect(c.groundDone).toBe(true);
    expect(bed()).toBe(field.bathymetry!.bedY(shoal.x, shoal.z));
    expect(WATER_LEVEL - bed()).toBeCloseTo(0.138, 3);
    expect(seabedY(CITY_WITH_BASE.lands, shoal.x, shoal.z)).toBe(estimate);
    const store = (await c.groundStore())!;
    expect(c.groundField?.tiles).toBe(field.tiles);
    expect(field.tiles.size).toBe([...store.keys()].length);
    expect(field.tiles.size).toBeGreaterThan(400);
    expect(field.pending(t)).toBe(false);
    // The same ground as the shipped table (and so as the server's: server miami-tables.test.ts), at 1,000 random points.
    const shipped = shippedGround(resolve(repo, 'assets/miami/ground'));
    const keys = [...shipped.tiles.keys()];
    expect(field.tiles.size).toBe(keys.length);
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 1000; i++) {
      const { tx, tz } = tileOf(keys[Math.floor(rnd() * keys.length)]!);
      const [x, z] = [(tx + rnd()) * MIAMI_TILE, (tz + rnd()) * MIAMI_TILE];
      expect(miamiGroundY(x, z, field)).toBe(miamiGroundY(x, z, shipped));
    }
    // Ocean Drive at 8th: a metre and more over the datum, cut on the field's own triangles.
    expect(miamiGroundY(at.x, at.z, field)).toBeGreaterThan(1);
    let pieces = 0;
    field.cut([[at.x, at.z], [at.x + 9, at.z], [at.x, at.z + 9]], () => pieces++);
    expect(pieces).toBeGreaterThan(0);
    c.dispose();
    expect(c.groundField).toBeNull();
    expect(field.tiles.size).toBe(0);
    expect(field.pending(t)).toBe(true);
    expect(c.counts).toEqual({ fetched: [], groundTiles: 0 });
    expect(await c.groundStore()).toBeNull();
    expect(field.bathymetry).toBeNull();
    expect(bed()).toBe(estimate);
    expect(urls.map((url) => url.split('#')[1]).sort()).toEqual(['miami/bathymetry', 'miami/ground']);
  });

  it('does not reinstall a late bed into a new view on the same field', async () => {
    const field = liveGroundField();
    const id = 'miami/bathymetry';
    const next = { bedY: () => null };
    const c = new MiamiTablesClient(lookup, async (url) => ({
      ok: true, arrayBuffer: async () => bytes.get(url.split('#')[1] as MiamiTableId)!.slice().buffer,
    }), async (data) => {
      const decoded = new Uint8Array(inflateRawSync(data));
      if (decoded.length === lookup(id)!.entry.records * 2) {
        c.dispose();
        field.bathymetry = next;
      }
      return decoded;
    }, field);
    await c.groundEverywhere();
    expect(field.bathymetry).toBe(next);
  });

  it('starts no work from a late request after the view closes', async () => {
    const { c, urls } = client();
    c.dispose();
    await c.groundEverywhere();
    await expect(c.load('miami/lamps')).rejects.toThrow(/dropped/);
    expect(await c.groundStore()).toBeNull();
    expect(urls).toEqual([]);
  });

  it('cancels a pending fetch and skips its body even if the response still arrives', async () => {
    let signal: AbortSignal | undefined;
    let reads = 0;
    const c = new MiamiTablesClient(lookup, async (_url, options) => {
      signal = options.signal;
      return { ok: true, arrayBuffer: async () => { reads++; return new ArrayBuffer(0); } };
    });
    const p = c.load('miami/bathymetry');
    c.dispose();
    await expect(p).rejects.toThrow(/dropped/);
    expect(signal?.aborted).toBe(true);
    expect(reads).toBe(0);
    expect(c.counts.fetched).toEqual([]);
  });

  it('skips decoding a body that finishes after the view closes', async () => {
    const c = new MiamiTablesClient(lookup, async () => ({
      ok: true,
      arrayBuffer: async () => {
        c.dispose();
        return new ArrayBuffer(0); // Would fail to parse if the late response were still decoded.
      },
    }));
    await expect(c.load('miami/trees')).rejects.toThrow(/dropped/);
    expect(c.counts.fetched).toEqual([]);
  });

  it('retries an advertised district after a failed fetch and a decode failure before reporting readiness', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.useFakeTimers();
    const id = 'miami/south-beach-trees';
    let reads = 0, decodes = 0;
    const tables = new MiamiTablesClient(lookup, async () => ({
      ok: ++reads > 1, arrayBuffer: async () => bytes.get(id)!.slice().buffer,
    }));
    try {
      let ready = false;
      const rows = tables.districtData(id, async (file) => {
        if (++decodes === 1) throw new Error('bad response');
        return file.records;
      }).then((n) => { ready = true; return n; });
      await vi.advanceTimersByTimeAsync(1499);
      expect(ready).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await rows).toBeGreaterThan(0);
      expect(reads).toBe(3);
      expect(tables.fetched).toEqual([id]);
    } finally {
      tables.dispose();
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  it('reads nothing from a build without the table', async () => {
    const c = new MiamiTablesClient(() => null, () => Promise.reject(new Error('no fetch')));
    await expect(c.load('miami/ground')).rejects.toThrow(/manifest/);
    expect(await c.groundStore()).toBeNull();
    expect(await c.districtData('miami/districts', viewIndex)).toBeUndefined();
  });
});

describe('Miami district ownership (#1361)', () => {
  it('loads only the local minimap before the full map and drops both on exit', async () => {
    const fetched: MiamiTableId[] = [];
    const cache = new MiamiMapTiles([], null, lookup);
    vi.stubGlobal('fetch', async (url: string) => {
      const id = url.split('#')[1] as MiamiTableId;
      fetched.push(id);
      return { ok: true, arrayBuffer: async () => bytes.get(id)!.slice().buffer };
    });
    // Network selection is independent of the idle canvas paint.
    vi.stubGlobal('requestIdleCallback', () => 1);
    vi.stubGlobal('cancelIdleCallback', () => {});
    try {
      for (const [spot, name] of [[MIAMI_SPOTS.oceanDrive, 'south-beach'], [MIAMI_SPOTS.brickell, 'brickell-downtown']] as const) {
        const view = { west: spot.x - 100, east: spot.x + 100, north: spot.z - 100, south: spot.z + 100 };
        const id = 'miami/' + name + '-map';
        await vi.waitFor(() => {
          cache.images(view, 1, 'district');
          expect(cache.stats.source).toBe(id);
        }, { timeout: 5000 });
        cache.images(view, 1, 'district-or-full');
        expect(fetched).toEqual(['miami/districts', id]);
        cache.clear();
        expect(cache.stats.source).toBeNull();
        fetched.length = 0;
      }
      const { x, z } = MIAMI_SPOTS.oceanDrive;
      const area = { west: x - 200, east: x + 200, north: z - 200, south: z + 200 };
      cache.images(area, 1, 'district');
      cache.images(area, 1);
      await vi.waitFor(() => expect(cache.stats.source).toBe('miami/map'), { timeout: 5000 });
      cache.images(area, 1, 'district');
      expect(fetched).toEqual(['miami/districts', 'miami/map']);
    } finally {
      cache.clear();
      vi.unstubAllGlobals();
    }
  });

  it('defers the full map when the minimap has no district index until fallback is allowed', async () => {
    const cache = new MiamiMapTiles([], null, (id) => id === 'miami/districts' ? null : lookup(id));
    const { x, z } = MIAMI_SPOTS.oceanDrive;
    const view = { west: x - 100, east: x + 100, north: z - 100, south: z + 100 };
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => bytes.get('miami/map')!.slice().buffer }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('requestIdleCallback', () => 1);
    vi.stubGlobal('cancelIdleCallback', () => {});
    try {
      cache.images(view, 1, 'district');
      expect(fetch).not.toHaveBeenCalled();
      cache.images(view, 1, 'district-or-full');
      await vi.waitFor(() => expect(cache.stats.source).toBe('miami/map'), { timeout: 5000 });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      cache.clear();
      vi.unstubAllGlobals();
    }
  });

  it('keeps each table record in exactly one chunk with its original tile and field count', async () => {
    const index = await viewIndex(readMiamiTable(bytes.get('miami/districts')!));
    const { tx, tz } = groundOriginTile();
    for (const kind of DISTRICT_TABLES) {
      const full = readMiamiTable(bytes.get(`miami/${kind}`)!);
      const wanted = new Map((full.meta.tiles as number[][]).map(([x, z, n]) => [tileKey(x! + tx, z! + tz), n]));
      let records = 0;
      for (const name of MIAMI_DISTRICT_CHUNKS) {
        const part = readMiamiTable(bytes.get(districtTableId(name, kind))!);
        expect(part.meta.columns).toEqual(full.meta.columns);
        expect(part.meta.enums).toEqual(full.meta.enums);
        records += part.records;
        for (const [x, z, n] of part.meta.tiles as number[][]) {
          const key = tileKey(x! + tx, z! + tz);
          expect(index.get(key)).toBe(name);
          expect(wanted.get(key)).toBe(n);
          wanted.delete(key);
        }
      }
      expect(wanted.size).toBe(0);
      expect(records).toBe(full.records);
    }
  });

  it('keeps the predicted player solid after a detached camera leaves, releasing the last reader on departure', async () => {
    const posts = new Set<number>();
    const furniture = new Set<number>();
    const host: ZonePostHost & ZoneMeshHost = {
      zoneMeshCount: () => furniture.size,
      addZoneMesh: (_, mesh) => { furniture.add(mesh.key); return true; },
      removeZoneMesh: (_, key) => furniture.delete(key),
      hasZoneMesh: (_, key) => furniture.has(key),
      zoneOpen: () => true, zoneEpoch: () => 1, zonePostCount: () => posts.size,
      addZonePosts: (_, key) => { posts.add(key); return true; },
      removeZonePosts: (_, key) => posts.delete(key),
    };
    const root = new THREE.Group();
    const kit = new THREE.MeshStandardMaterial();
    const camera = new THREE.PerspectiveCamera();
    const move = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      camera.position.set(p.x, 2, p.z);
      stream.update(camera, () => 0);
    };
    const stream = new DistrictStream({
      root, layout: CITY_WITH_BASE, lookup, assets: null, field: null, lampNear: 0,
      trees: { profile: PROFILES.low, gltf: async () => null },
      kit: { sand: kit, asphalt: kit, grass: kit, sidewalk: kit, concrete: kit },
    }, PROFILES.low.miamiDistrict);
    const fetch = vi.fn(async (url: string) => new Response(bytes.get(url.split('#')[1] as MiamiTableId)!.slice().buffer));
    vi.stubGlobal('fetch', fetch);
    try {
      provideCoast();
      stream.attach(decodeBlockout(MIAMI_BLOCKOUT_DATA), null);
      const player = miamiToWorld(80, -335);
      expect(stream.predict(host, player)).toBe(false);
      move(80, -335);
      await vi.waitFor(() => {
        expect(stream.predict(host, player)).toBe(true);
        expect(stream.counts.loaded).toContain('south-beach');
      }, { timeout: 5000 });
      expect(posts.size).toBeGreaterThan(0);
      expect(furniture.size).toBeGreaterThan(0);
      const solids = new Set(furniture);
      const before = new Set(posts);
      move(-5905, 990);
      expect(root.getObjectByName('miami-south-beach')).toBeUndefined();
      expect(stream.predict(host, player)).toBe(true);
      for (const key of before) expect(posts.has(key)).toBe(true);
      for (const key of solids) expect(furniture.has(key)).toBe(true);
      expect(fetch.mock.calls.filter(([url]) => url.includes('south-beach-'))).toHaveLength(3);
      expect(stream.counts.predictionTables.length).toBe(3);
      stream.predict(host, null);
      expect(stream.counts.predictionTables).toEqual([]);
      const calls = fetch.mock.calls.length;
      expect(stream.predict(host, player)).toBe(false);
      expect(furniture.size).toBe(0);
      expect(fetch.mock.calls.length).toBe(calls + 3);
      expect(posts.size).toBe(0);
    } finally {
      stream.dispose();
      kit.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('loads only the local district on both mainland and beach joins, and finds islands and causeways', async () => {
    const index = await viewIndex(readMiamiTable(bytes.get('miami/districts')!));
    for (const profile of Object.values(PROFILES)) {
      const want = (x: number, z: number) => [...wantedDistricts(index, miamiToWorld(x, z), profile.miamiDistrict, new Set())];
      expect(want(80, -335)).toEqual(['south-beach']);
      expect(want(-5905, 990)).toEqual(['brickell-downtown']);
      expect(want(-1861, -235)).toContain('islands');
      expect(want(-4569, -1319)).toContain('crossings');
    }
  });
});
