import { readRoadGraph } from '../../../../packages/shared/src/world/miami/road-network';
import { KASAYA_BOWL, KASAYA_CANOPY } from '../../../../packages/shared/src/world/miami/kasaya';
import { WALDORF_ID } from '../../../../packages/shared/src/world/miami/heroes';
import { COURTHOUSE_ID } from '../../../../packages/shared/src/world/miami/courthouse';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { OLYMPIA_MARQUEE, OLYMPIA_OFFICE, OLYMPIA_SOLIDS } from '../../../../packages/shared/src/world/miami/olympia';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { arshtParts, KNIGHT, ZIFF } from '../../../../packages/shared/src/world/miami/arsht';
import { MUSEUM_PARK_BUILDING } from '../../../../packages/shared/src/world/miami/museum-park';
import { columnView, districtMapId, findSection, MIAMI_DISTRICT_CHUNKS, MIAMI_TABLE_IDS, readMiamiTable, readStrings, sectionData, STRINGS_COLUMN, WHOLE_TABLE, type Inflate, type MiamiColumn } from '../../../../packages/shared/src/world/miami/tables';
import { decodeGroundTile } from '../../../../packages/shared/src/world/miami/ground-pack';
import { MiamiGroundStore } from '../../../../packages/shared/src/world/miami/ground-store';
import { MiamiPlaces, MiamiPlacesTable, placesMeta, placesTileKey } from '../../../../packages/shared/src/world/miami/places';
import { MIAMI_TILE, tileAt, tileCentre, tileKey } from '../../../../packages/shared/src/world/miami/grid';
import { readMiamiTrees } from '../../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_TREE_SPECIES } from '../../../../packages/shared/src/world/miami/street-trees';
import { readMiamiLamps } from '../../../../packages/shared/src/world/miami/lamps-table';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from '../../../../packages/shared/src/world/miami/street-lights';
import { miamiGroundY } from '../../../../packages/shared/src/world/miami/ground';
import { MIAMI_ORIGIN, MIAMI_SEA, miamiToWorld, navd88ToGameY } from '../../../../packages/shared/src/world/miami/frame';
import { readMiamiFurniture } from '../../../../packages/shared/src/world/miami/furniture-table';
import { MIAMI_FURNITURE_KINDS } from '../../../../packages/shared/src/world/miami/street-furniture';
import { MIAMI_MAP_ROADS, MIAMI_MAP_USES, readMiamiMap, type MiamiMapLayer } from '../../../../packages/shared/src/world/miami/map-table';
import { EXTRA_SHIPPED_DATA } from '../../../miami/src/data-hash';
import { encodeColumns, sourcesSha256, writeMiamiTable } from './container';
import { MIAMI_TABLES } from './registry';
import { buildMiamiTables } from './build';
import { readCrossingProfiles } from '../../../../packages/shared/src/world/miami/crossing-profiles';
import { readTowerTile, TOWER_TABLE_MAX_BYTES, towerTableMeta } from '../../../../packages/shared/src/world/miami/tower-table';
import type { TowerEntry } from '../../../../packages/shared/src/world/miami/tower-record';
import { KIT_ERAS, KIT_RULES, KIT_TYPES, KIT_VARIANTS, MIAMI_KIT_OUTLINE_COLUMNS, MiamiKitTable } from '../../../../packages/shared/src/world/miami/kit';
import { decodeBlockout, prismRings } from '../../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../../packages/shared/src/world/miami/blockout-data';

const repo = resolve(import.meta.dirname, '../../../..');
const inflate: Inflate = async (b) => new Uint8Array(inflateRawSync(b));
const built = new Map(MIAMI_TABLES.map((s) => [s.id, readMiamiTable(writeMiamiTable(s.build(repo)))]));

describe('Miami tables (#1551)', () => {
  it('round-trips the offline road graph and the eight landmark fields without a runtime bake', async () => {
    const file = built.get('miami/roads')!;
    const g = await readRoadGraph(file, inflate);
    expect(g.laneCount).toBe(file.records);
    expect(g.landmarks.count).toBe(8);
    expect(g.edge(0).id).toMatch(/^e:.*:c:.*>c:/);
    const bytes = readFileSync(join(repo, 'assets/miami/road-graph.bin'));
    expect(bytes.equals(new Uint8Array(g.data.nodes.buffer))).toBe(true);
  });
  it('anchors the packed approach controls to the same ground as physics (the field\'s triangles)', async () => {
    const store = new MiamiGroundStore(built.get('miami/ground')!, inflate);
    const holder = {};
    await store.want(holder, store.keys());
    const field = { ...store.field, cut: () => { throw new Error('no mesh in a height query'); } };
    type Ramp = { outer: [number, number]; groundSource: string; groundNavd88: number };
    const survey = JSON.parse(readFileSync(join(repo, 'assets/miami/crossings.json'), 'utf8')) as {
      crossings: { approachControls: Ramp[]; approaches: Ramp[] }[];
    };
    const packed = (key: 'approachControls' | 'approaches') =>
      survey.crossings.flatMap((c) => c[key]).filter((r) => r.groundSource === 'ground.bin');
    const originals = packed('approachControls');
    const landings = packed('approaches');
    expect(originals).toHaveLength(43);
    expect(landings).toHaveLength(48);
    for (const r of [...originals, ...landings]) {
      const { x, z } = miamiToWorld(...r.outer);
      expect(Math.abs(miamiGroundY(x, z, field) - navd88ToGameY(r.groundNavd88))).toBeLessThan(0.001);
    }
    store.release(holder);
  });

  it('miami/crossings decodes once and preserves every axis and profile within 1 mm', async () => {
    const file = built.get('miami/crossings')!;
    const lookup = await readCrossingProfiles(file, inflate);
    expect(await readCrossingProfiles(file, inflate)).toBe(lookup);
    expect(file.bytes.byteLength).toBeLessThan(150_000);
    const survey = JSON.parse(readFileSync(join(repo, 'assets/miami/crossings.json'), 'utf8')) as {
      crossings: { id: string; axis: [number, number][]; deck: { s: number; deckTopNavd88: number }[] }[];
    };
    expect(file.records).toBe(survey.crossings.length);
    for (const c of survey.crossings) {
      const axis = lookup.crossingAxis(c.id)!;
      expect(axis.length).toBe(c.axis.length * 2);
      c.axis.forEach(([x, z], i) => {
        const p = miamiToWorld(x, z);
        expect(Math.hypot(axis[2 * i]! - p.x, axis[2 * i + 1]! - p.z)).toBeLessThan(0.001);
      });
      for (const p of c.deck) expect(Math.abs(lookup.deckNavd88At(c.id, p.s)! - p.deckTopNavd88), c.id).toBeLessThan(0.001);
    }
  });

  it('registers every id the game may ask for, and only those', () => {
    expect(MIAMI_TABLES.map((s) => s.id).sort()).toEqual([...MIAMI_TABLE_IDS].sort());
  });

  it('keeps each minimap smaller than the full table and preserves all nearby features at district edges', async () => {
    const full = built.get('miami/map')!;
    const data = await readMiamiMap(full, inflate);
    const { districts } = JSON.parse(readFileSync(join(repo, 'assets/miami/tiles/index.json'), 'utf8')) as {
      districts: { chunk: string; viewTiles: [number, number][] }[];
    };
    for (const name of MIAMI_DISTRICT_CHUNKS) {
      const file = built.get(districtMapId(name))!;
      expect(file.bytes.byteLength).toBeLessThan(full.bytes.byteLength);
      const part = await readMiamiMap(file, inflate);
      const tiles = districts.find((d) => d.chunk === 'miami-' + name)!.viewTiles;
      const centres = tiles.map(([x, z]) => tileCentre(tileKey(x, z)));
      for (const key of ['roads', 'buildings', 'islands', 'landuse'] as const) {
        const layer = data[key];
        const features = (source: MiamiMapLayer, i: number) => {
          const a = source.ring[i]!, b = source.ring[i + 1]!;
          return [source.kind[i], source.width[i], source.bridge[i], b - a, ...source.xz.subarray(2 * source.start[a]!, 2 * source.start[b]!)].join(',');
        };
        const present = new Set(Array.from({ length: part[key].count }, (_, i) => features(part[key], i)));
        for (let i = 0; i < layer.count; ++i) {
          const [x0, z0, x1, z1] = layer.bounds.subarray(4 * i, 4 * i + 4);
          const reach = MIAMI_TILE / 2 + 160 * Math.SQRT2;
          if (centres.some(({ x, z }) => x + reach >= x0! && x - reach <= x1! && z + reach >= z0! && z - reach <= z1!)
            && !present.has(features(layer, i))) throw new Error(name + ' missing ' + key + ' ' + i);
        }
      }
    }
  });

  it('miami/map preserves road centres, carriageway widths and bridge casing boundaries (#1513)', async () => {
    const { roads } = await readMiamiMap(built.get('miami/map')!, inflate);
    const { widths } = JSON.parse(readFileSync(join(repo, 'assets/miami/road-graph.json'), 'utf8')) as { widths: Record<string, [number, number, number][]> };
    type Road = { id: string; class: string; widthM: number; bridge?: boolean; bridgeAt?: number[][]; points: [number, number][] };
    const source = JSON.parse(readFileSync(join(repo, 'assets/miami/streets.json'), 'utf8')) as { items: Road[] };
    const asphalt = source.items.filter((s) => !['footway', 'cycleway', 'path', 'steps', 'pedestrian', 'track'].includes(s.class));
    let sampled = 0;
    let worst = 0;
    let i = 0;
    let bridges = 0;
    for (const s of asphalt) {
      // Check every uncut centreline (well over the 200 requested), sampling all vertices in pixel space.
      const bands = widths[s.id] ?? [];
      const cuts = [...new Set([0, 1, ...(s.bridgeAt ?? []).flat(), ...bands.flatMap(([a, b]) => [a, b])])].sort((a,b) => a-b);
      const pieces = cuts.length - 1;
      if (pieces === 1) {
        const start = roads.start[i]!;
        if (roads.start[i + 1]! - start !== s.points.length) throw new Error(`road ${i} lost a vertex`);
        for (let v = 0; v < s.points.length; v++) {
          const p = miamiToWorld(...s.points[v]!);
          const k = (start + v) * 2;
          worst = Math.max(worst, Math.hypot(roads.xz[k]! - p.x, roads.xz[k + 1]! - p.z) / 2);
        }
        sampled++;
      }
      let deck = 0;
      for (let j = 0; j < pieces; j++, i++) {
        const width = bands.find(([a,b]) => a <= cuts[j]! && b >= cuts[j+1]!)?.[2] ?? s.widthM;
        if (MIAMI_MAP_ROADS[roads.kind[i]!] !== s.class || Math.abs(roads.width[i]! - width) > 0.001) throw new Error(`road ${i} class or width`);
        if (j > 0) {
          const k = 2 * roads.start[i]!;
          expect(roads.xz[k]).toBe(roads.xz[k - 2]);
          expect(roads.xz[k + 1]).toBe(roads.xz[k - 1]);
        }
        deck += roads.bridge[i]!;
      }
      if (!!deck !== !!s.bridge) throw new Error(`road ${i} bridge mismatch`);
      bridges += deck;
    }
    expect(sampled).toBeGreaterThanOrEqual(200);
    expect(worst).toBeLessThan(0.001); // 1 mm per metre, well inside the 2 px map tolerance.
    expect(bridges).toBeGreaterThan(0);
    expect(i).toBe(roads.count);
  });

  it('miami/map keeps island footprints, pier types, Virginia Key coast and lagoon holes inside the sea (#1513)', async () => {
    const data = await readMiamiMap(built.get('miami/map')!, inflate);
    const { islands, landuse, buildings } = data;
    type Shape = { island?: string; outline: [number, number][]; holes?: unknown[] };
    const src = JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { items: Shape[] };
    expect(buildings.count).toBe(src.items.length);
    const covered = new Set<string>();
    src.items.forEach((b, i) => {
      if (!b.island) return;
      covered.add(b.island);
      const p = miamiToWorld(...b.outline[0]!);
      const k = i * 4;
      if (p.z >= MIAMI_SEA.north && p.z <= MIAMI_SEA.south) {
        if (p.x < buildings.bounds[k]! - 0.002 || p.z < buildings.bounds[k + 1]! - 0.002 || p.x > buildings.bounds[k + 2]! + 0.002 || p.z > buildings.bounds[k + 3]! + 0.002) {
          throw new Error(`missing ${b.island} footprint ${i}`);
        }
      }
      expect(buildings.ring[i + 1]! - buildings.ring[i]!).toBe(1 + (b.holes?.length ?? 0));
    });
    expect([...covered]).toEqual(expect.arrayContaining(['watson-causeway', 'palm-island', 'hibiscus-island', 'star-island', 'biscayne-island', 'san-marco', 'san-marino', 'di-lido', 'rivo-alto', 'belle-isle', 'brickell-key', 'fisher-island', 'portmiami', 'virginia-key']));
    const uses = [...landuse.kind].map((kind) => MIAMI_MAP_USES[kind]);
    for (const kind of MIAMI_MAP_USES) expect(uses).toContain(kind);
    expect(uses.filter((k) => k === 'pier')).toHaveLength(236);
    expect(uses.filter((k) => k === 'marina')).toHaveLength(9);
    expect(uses.filter((k, i) => k === 'pier' && landuse.width[i]! > 0)).toHaveLength(194);
    for (const layer of Object.values(data) as MiamiMapLayer[]) {
      for (let i = 0; i < layer.xz.length; i += 2) {
        const x = layer.xz[i]!;
        const z = layer.xz[i + 1]!;
        if (!(x >= MIAMI_SEA.west && x <= MIAMI_SEA.east && z >= MIAMI_SEA.north && z <= MIAMI_SEA.south)) throw new Error(`outside Miami at ${x},${z}`);
      }
    }
    // Every clipped CUSP vertex, including the holes, stays identical at source precision.
    const coast = JSON.parse(readFileSync(join(repo, 'assets/miami/shoreline.json'), 'utf8')) as { items: { sourceShpRecord: number; points: [number, number][] }[] };
    const key = (x: number, z: number) => x.toFixed(2) + ',' + z.toFixed(2);
    const vertices = new Set<string>();
    for (let i = 0; i < islands.xz.length; i += 2) vertices.add(key(islands.xz[i]!, islands.xz[i + 1]!));
    for (const c of coast.items.filter((c) => c.sourceShpRecord === 28613)) for (const pt of c.points) {
      const { x, z } = miamiToWorld(...pt);
      expect(vertices.has(key(x, z))).toBe(true);
    }
    expect(islands.count).toBe(3);
    expect(islands.start.length - 1 - islands.count).toBe(2);
  });

  it('miami/ground round-trips: every tile decodes to exactly what the generator wrote', async () => {
    const index = JSON.parse(readFileSync(join(repo, 'assets/miami/ground/ground.json'), 'utf8')) as { meta: { samplesPerSide: number; scale: number }; tiles: { tx: number; tz: number; offset: number; bytes: number; leaves: string }[] };
    const bin = readFileSync(join(repo, 'assets/miami/ground/ground.bin'));
    const file = built.get('miami/ground')!;
    expect(file.records).toBe(index.tiles.length);
    expect(file.meta).toEqual({ tileM: 256, stepM: 4, samplesPerSide: 65, scale: 0.001 });
    for (const t of index.tiles) {
      const s = findSection(file, t.tx, t.tz)!;
      const want = decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), index.meta);
      expect(decodeGroundTile(await sectionData(file, s, inflate), file.meta as never)).toEqual(want);
      // Column 1: the tile's quadtree, byte for byte the index's hex.
      const leaves = findSection(file, t.tx, t.tz, 1)!;
      expect(Buffer.from(await sectionData(file, leaves, inflate)).toString('hex')).toBe(t.leaves);
    }
  });

  it('miami/bathymetry round-trips to the source grid, int16 centimetres exact', async () => {
    const bin = readFileSync(join(repo, 'assets/miami/water/bathymetry.bin'));
    const file = built.get('miami/bathymetry')!;
    const data = await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE)!, inflate);
    expect(Buffer.from(data).equals(bin)).toBe(true);
    expect(file.meta).not.toHaveProperty('sources');
    expect(file.meta).not.toHaveProperty('originWorld');
  });

  it('ships only the registry fields: no notes, sources or provenance in any meta', () => {
    for (const s of MIAMI_TABLES) expect(Object.keys(built.get(s.id)!.meta).sort()).toEqual([...s.shipped].sort());
  });

  it('records the sources SHA-256 in the header', () => {
    for (const s of MIAMI_TABLES) expect(built.get(s.id)!.sourceSha256).toBe(sourcesSha256(s.sources.map((f) => readFileSync(join(repo, f)))));
  });

  it('every table source is in the Miami data hash, so a data change reloads clients (F10)', () => {
    for (const s of MIAMI_TABLES) for (const f of s.sources) expect(EXTRA_SHIPPED_DATA.some((d) => f === d || f.startsWith(`${d}/`)), f).toBe(true);
  });

  it('columnar tables round-trip (floats within 1 mm, heights within 0.5 cm, enums, strings, polylines)', async () => {
    const rows = [
      { x: 1234.5678, h: 12.345, kind: 'seawall', name: 'Venetian', line: [[0, 0], [10.25, -3.5]], n: 0 },
      { x: -8100.001, h: -3.004, kind: 'pier', name: 'Venetian', line: [], n: 0xffffffff },
      { x: 0, h: 0, kind: 'seawall', name: 'Café Ñ', line: [[1, 2], [3, 4], [5, 6]], n: 300 },
    ];
    const columns: MiamiColumn[] = [ { name: 'x', type: 'f32' }, { name: 'h', type: 'cm16' }, { name: 'kind', type: 'u8' }, { name: 'name', type: 'str' }, { name: 'line', type: 'line' }, { name: 'n', type: 'varint' } ];
    const enums = { kind: ['seawall', 'pier'] };
    const { sections, strings } = encodeColumns(rows, columns, (r, c) => (r as Record<string, unknown>)[c.name], enums);
    expect(strings).toEqual(['Venetian', 'Café Ñ']);
    const file = readMiamiTable(writeMiamiTable({ schemaVersion: 3, records: rows.length, sourceSha256: '0'.repeat(64), meta: { columns, enums }, sections }));
    expect(file.schemaVersion).toBe(3);
    const col = async (i: number) => columnView(columns[i]!.type, await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, i)!, inflate), rows.length);
    const x = (await col(0)) as Float32Array;
    const h = (await col(1)) as Int16Array;
    const kind = (await col(2)) as Uint8Array;
    const name = (await col(3)) as Uint32Array;
    const line = (await col(4)) as { offsets: Uint32Array; points: Float32Array };
    const n = (await col(5)) as Uint32Array;
    const table = readStrings(await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN)!, inflate));
    rows.forEach((r, i) => {
      expect(Math.abs(x[i]! - r.x)).toBeLessThan(0.001);
      expect(Math.abs(h[i]! / 100 - r.h)).toBeLessThanOrEqual(0.005);
      expect(enums.kind[kind[i]!]).toBe(r.kind);
      expect(table[name[i]!]).toBe(r.name);
      const pts = [...line.points.subarray(line.offsets[i]! * 2, line.offsets[i + 1]! * 2)];
      expect(pts).toEqual(r.line.flat());
      expect(n[i]).toBe(r.n);
    });
    expect(() => encodeColumns([{ n: -1 }], [{ name: 'n', type: 'varint' }], (r) => (r as { n: number }).n)).toThrow(/u32/);
  });

  it('refuses a value its column can\'t hold', () => {
    expect(() => encodeColumns([{ k: 'x' }], [{ name: 'k', type: 'u8' }], (r) => (r as { k: string }).k, { k: ['y'] })).toThrow(/enum/);
    expect(() => encodeColumns([{ h: 400 }], [{ name: 'h', type: 'cm16' }], (r) => (r as { h: number }).h)).toThrow(/int16/);
    expect(() => readMiamiTable(new Uint8Array(64))).toThrow(/magic/);
  });

  it('builds content-hashed files once and reads them from the cache after', () => {
    const out = mkdtempSync(join(tmpdir(), 'miami-tables-'));
    try {
      const cache = {};
      const logs: string[] = [];
      const first = buildMiamiTables(repo, out, cache, (s) => logs.push(s));
      expect(Object.keys(first).sort()).toEqual([...MIAMI_TABLE_IDS].sort());
      for (const e of Object.values(first)) {
        expect(e.file).toMatch(/^miami\/[a-z-]+\.[0-9a-f]{10}\.bin$/);
        expect(readFileSync(join(out, e.file)).byteLength).toBe(e.bytes);
      }
      expect(logs).toHaveLength(MIAMI_TABLES.length);
      expect(buildMiamiTables(repo, out, cache, (s) => logs.push(s))).toEqual(first);
      expect(logs).toHaveLength(MIAMI_TABLES.length);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('the ground store decodes a tile only while someone wants it, once for every holder', async () => {
    const store = new MiamiGroundStore(built.get('miami/ground')!, inflate);
    const keys = [...store.keys()].slice(0, 3);
    const a = {};
    const b = {};
    await Promise.all([store.want(a, keys), store.want(b, keys.slice(0, 2))]);
    expect(store.size).toBe(3);
    expect(store.decoded).toBe(3);
    expect(store.ready(keys)).toBe(true);
    store.release(a);
    expect(store.size).toBe(2);
    expect([...store.field.tiles.keys()].sort()).toEqual(keys.slice(0, 2).sort());
    store.release(b);
    expect(store.size).toBe(0);
    // Open water: no section, nothing to wait for.
    await store.want(a, [123456789]);
    expect(store.size).toBe(0);
  });

  it('miami/lamps round-trips every lamp into world metres, each in the tile its range says (#1440)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-lights.json'), 'utf8')) as { lamps: number[][] }).lamps;
    const file = built.get('miami/lamps')!;
    expect(file.records).toBe(src.length);
    const r = await readMiamiLamps(file, inflate);
    expect(r.count).toBe(src.length);
    // Every source row is in the table once, by position (the table is reordered by tile).
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const want = new Map(src.map((row) => [key(row[0]! + MIAMI_ORIGIN.x, row[1]! + MIAMI_ORIGIN.z), row]));
    let found = 0;
    for (const [k, [a, b]] of r.tiles) {
      for (let i = a; i < b; i++) {
        const t = tileAt(r.x[i]!, r.z[i]!);
        expect(tileKey(t.tx, t.tz)).toBe(k);
        const row = want.get(key(r.x[i]!, r.z[i]!));
        if (!row) continue;
        found++;
        expect([MIAMI_LAMP_TYPES[r.type[i]!], MIAMI_LAMP_TINTS[r.tint[i]!], r.mapped[i]]).toEqual([MIAMI_LAMP_TYPES[row[3]!], MIAMI_LAMP_TINTS[row[4]!], row[6]]);
        expect(Math.abs(r.yaw[i]! - row[2]!)).toBeLessThan(1e-3);
      }
    }
    expect(found).toBe(src.length);
  });

  it('miami/trees round-trips every tree into world metres, each in the tile its range says (#1445)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-trees.json'), 'utf8')) as { trees: number[][] }).trees;
    const file = built.get('miami/trees')!;
    expect(file.records).toBe(src.length);
    const r = await readMiamiTrees(file, inflate);
    expect(r.count).toBe(src.length);
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const want = new Map(src.map((row) => [key(row[0]! + MIAMI_ORIGIN.x, row[1]! + MIAMI_ORIGIN.z), row]));
    let found = 0;
    for (const [k, [a, b]] of r.tiles) {
      for (let i = a; i < b; i++) {
        const t = tileAt(r.x[i]!, r.z[i]!);
        expect(tileKey(t.tx, t.tz)).toBe(k);
        const row = want.get(key(r.x[i]!, r.z[i]!));
        if (!row) continue;
        found++;
        expect([MIAMI_TREE_SPECIES[r.species[i]!], r.source[i], r.solid[i]]).toEqual([MIAMI_TREE_SPECIES[row[3]!], row[7], row[8]]);
        expect(Math.abs(r.height[i]! - row[4]!)).toBeLessThan(0.006);
        expect(Math.abs(r.yaw[i]! - row[2]!)).toBeLessThan(0.006);
        expect(Math.abs(r.lean[i]! - row[5]!)).toBeLessThan(1e-4);
      }
    }
    expect(found).toBe(src.length);
  });

  it('miami/places round-trips every tile, and the lookup answers by footprint (#1342)', async () => {
    type Src = { buildingId: string | null; x: number; z: number; storefront: string; floor: string; gameName: string; tile: [number, number] };
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/places.json'), 'utf8')) as { places: Src[] }).places;
    const file = built.get('miami/places')!;
    const meta = placesMeta(file);
    expect(file.records).toBe(src.length);
    expect(meta.tiles.reduce((s, t) => s + t[2], 0)).toBe(src.length);
    const table = await MiamiPlacesTable.read(file, inflate);
    expect([...table.tileKeys()].length).toBe(meta.tiles.length);
    const lookup = new MiamiPlaces();
    for (const [tx, tz] of meta.tiles) {
      const got = table.tile(placesTileKey(tx, tz));
      const want = src.filter((p) => p.tile[0] === tx && p.tile[1] === tz);
      expect(got.length).toBe(want.length);
      got.forEach((p, i) => {
        const w = want[i]!;
        expect([p.buildingId, p.storefront, p.floor, p.gameName]).toEqual([w.buildingId, w.storefront, w.floor, w.gameName]);
        expect(Math.abs(p.x - w.x)).toBeLessThan(0.001);
        expect(Math.abs(p.z - w.z)).toBeLessThan(0.001);
      });
      lookup.addTile(placesTileKey(tx, tz), got);
    }
    expect(table.tile(placesTileKey(9999, 9999))).toEqual([]);
    // A packet-local tile index plus the origin's tile is the world tile the footprint's owner point (packet-local in
    // buildings.json, placed through the frame) is in.
    const b = (JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { items: { id: string; owner: [number, number] }[] }).items;
    const owner = new Map(b.map((x) => [x.id, x.owner]));
    for (const p of src.slice(0, 200).filter((q) => q.buildingId)) {
      const [x, z] = owner.get(p.buildingId!)!;
      const o = miamiToWorld(x, z);
      const t = tileAt(o.x, o.z);
      expect(placesTileKey(p.tile[0], p.tile[1])).toBe(tileKey(t.tx, t.tz));
    }
    // Five footprints: Ocean Drive, Washington Avenue, Lincoln Road, Mary Brickell Village and Brickell Avenue.
    const five: [string, string][] = [
      ['sb-w301712972', 'restaurant'], // Ocean Drive at 12th Street: Hotel Vector's tower, a restaurant at street level
      ['sp-w436122991', 'service'], // Washington Avenue south of 5th
      ['sb-w589648563', 'restaurant'], // Lincoln Road mall
      ['bk-w1178752231', 'restaurant'], // Mary Brickell Village
      ['bk-w301824363', 'restaurant'], // Brickell Avenue
    ];
    for (const [id, type] of five) {
      const want = src.filter((p) => p.buildingId === id);
      expect(want.length, id).toBeGreaterThan(2);
      expect(lookup.placesForFootprint(id).map((p) => p.gameName)).toEqual(want.map((p) => p.gameName));
      expect(lookup.groundFloorType(id), id).toBe(type);
    }
    expect(lookup.placesForFootprint('sb-w301712972').find((p) => p.storefront === 'hotel-lobby')?.gameName).toBe('Hotel Vector');
    expect(lookup.groundFloorType('no-such-footprint')).toBeNull();
    // Dropping a tile forgets its footprints.
    const t = src.find((p) => p.buildingId === 'bk-w301824363')!.tile;
    lookup.dropTile(placesTileKey(t[0], t[1]));
    expect(lookup.placesForFootprint('bk-w301824363')).toEqual([]);
    expect(lookup.tileCount).toBe(meta.tiles.length - 1);
  });

  it('miami/furniture round-trips every item, filed by tile and 64 m cell (#1442)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-furniture-poses.json'), 'utf8')) as { items: [number, number, number, number, number, number][] }).items;
    const file = built.get('miami/furniture')!;
    expect(file.records).toBe(src.length);
    const r = await readMiamiFurniture(file, inflate);
    expect(r.count).toBe(src.length);
    // Every source row is in the records (world = local + origin), with its kind, variant and source.
    const key = (x: number, z: number, k: number) => `${Math.round(x * 100)},${Math.round(z * 100)},${k}`;
    const have = new Map<string, number>();
    for (let i = 0; i < r.count; i++) have.set(key(r.x[i]! - MIAMI_ORIGIN.x, r.z[i]! - MIAMI_ORIGIN.z, r.kind[i]!), i);
    for (const row of src) {
      const i = have.get(key(row[0], row[1], row[3]));
      expect(i, JSON.stringify(row)).toBeDefined();
      expect([r.variant[i!], r.mapped[i!]]).toEqual([row[4], row[5]]);
      expect(Math.abs(r.yaw[i!]! - row[2])).toBeLessThan(1e-4);
    }
    expect(MIAMI_FURNITURE_KINDS[r.kind[0]!]).toBeDefined();
    // The tile and cell ranges cover the records once each, and every record lies in its cell.
    let inTiles = 0;
    for (const [a, b] of r.tiles.values()) inTiles += b - a;
    let inCells = 0;
    for (const [k, [a, b]] of r.cells) {
      inCells += b - a;
      for (let i = a; i < b; i++) expect(tileKey(Math.floor(r.x[i]! / 64), Math.floor(r.z[i]! / 64))).toBe(k);
    }
    expect([inTiles, inCells]).toEqual([r.count, r.count]);
    const t = tileAt(r.x[0]!, r.z[0]!);
    expect(r.tiles.get(tileKey(t.tx, t.tz))![0]).toBe(0);
  });
  it('miami/towers round-trips every tower, a tile a section, and splits by district with nothing lost (#1385)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/tower-table.json'), 'utf8')) as { towers: (TowerEntry & { tile: [number, number] })[] }).towers;
    const whole = built.get('miami/towers')!;
    expect(whole.records).toBe(src.length);
    const meta = towerTableMeta(whole);
    expect(meta.tiles.reduce((n, t) => n + t[2], 0)).toBe(src.length);
    // Every tile gives back exactly its towers, as the source has them (less the tile they are filed under).
    const strip = (t: TowerEntry & { tile?: [number, number] }): TowerEntry => {
      const e = { ...t };
      delete e.tile;
      return e;
    };
    for (const [tx, tz, n] of meta.tiles) {
      const got = await readTowerTile(whole, tx, tz, inflate);
      expect(got.length).toBe(n);
      expect(got).toEqual(src.filter((e) => e.tile[0] === tx && e.tile[1] === tz).map(strip));
    }
    expect(await readTowerTile(whole, 30000, 30000, inflate)).toEqual([]);
    // Every sign text is in the meta, so the kit paints its atlas once a table.
    const texts = new Set(src.flatMap((e) => [...e.podium.signs.map((x) => x.text), ...e.podium.canopies.flatMap((c) => (c.text ? [c.text] : []))]));
    expect([...meta.texts]).toEqual([...texts].sort());
    // The per-district tables the game fetches: each tower in exactly one, most in Brickell and Downtown's, and the
    // whole of it small (the ceiling that replaces the generated module's: tower-table.ts).
    const ids = new Set<string>();
    let bytes = 0;
    for (const district of MIAMI_DISTRICT_CHUNKS) {
      const part = built.get(`miami/${district}-towers`)!;
      bytes += part.bytes.byteLength;
      for (const [tx, tz] of towerTableMeta(part).tiles) for (const e of await readTowerTile(part, tx, tz, inflate)) {
        expect(ids.has(e.id), e.id).toBe(false);
        ids.add(e.id);
      }
    }
    expect(ids.size).toBe(src.length);
    expect(built.get('miami/brickell-downtown-towers')!.records).toBeGreaterThan(src.length * 0.8);
    expect(built.get('miami/south-beach-towers')!.records).toBeLessThan(40);
    expect(bytes, `the district tower tables are ${bytes} bytes`).toBeLessThanOrEqual(TOWER_TABLE_MAX_BYTES);
    expect(TOWER_TABLE_MAX_BYTES).toBe(120_000);
  });

  it('miami/kit round-trips every footprint and part by id, filed in its building\'s tile, under 40 KB (#1348)', async () => {
    type Row = [string, number, number, number, number];
    const src = JSON.parse(readFileSync(join(repo, 'assets/miami/kit.json'), 'utf8')) as { items: Row[]; parts: Row[]; extras: Record<string, { tint?: string; accent?: string; storefront?: string }> };
    const b = JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { items: { id: string; owner: [number, number] }[]; parts: { id: string; buildingId: string | null; outline: [number, number][] }[] };
    const file = built.get('miami/kit')!;
    const bytes = writeMiamiTable(MIAMI_TABLES.find((s) => s.id === 'miami/kit')!.build(repo)).byteLength;
    expect(bytes, `miami/kit is ${bytes} bytes`).toBeLessThanOrEqual(40 * 1024);
    const table = await MiamiKitTable.read(file, inflate);
    expect(table.size).toBe(src.items.length + src.parts.length);
    for (const [id, t, e, v, r] of [...src.items, ...src.parts]) {
      const k = table.get(id);
      expect(k, id).toBeDefined();
      expect([k!.type, k!.era, k!.variant ?? '', k!.rule], id).toEqual([KIT_TYPES[t], KIT_ERAS[e], KIT_VARIANTS[v], KIT_RULES[r]]);
      const x = src.extras[id];
      expect(k!.tint, id).toBe(x?.tint ? parseInt(x.tint.slice(1), 16) : null);
      expect(k!.storefront, id).toBe(x?.storefront ?? null);
    }
    expect(table.get('no-such-footprint')).toBeUndefined();
    // Each id is filed in the tile of its building's owner point (a part in its building's).
    const owner = new Map(b.items.map((x) => [x.id, x.owner]));
    const parent = new Map(b.parts.map((p) => [p.id, p.buildingId]));
    for (const p of b.parts) if (!p.buildingId) owner.set(p.id, p.outline[0]!); // a part with no building: its first vertex's tile
    let seen = 0;
    for (const key of table.tileKeys()) {
      for (const id of table.tileIds(key)) {
        const [x, z] = owner.get(id) ?? owner.get(parent.get(id) ?? '')!;
        const o = miamiToWorld(x, z);
        const t = tileAt(o.x, o.z);
        expect(tileKey(t.tx, t.tz), id).toBe(key);
        seen++;
      }
    }
    expect(seen).toBe(table.size);
  });

  it('miami/kit maps every blockout prism to its building part, so a tower part gets its own kit (#1348 review)', async () => {
    const b = JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { parts: { id: string; buildingId: string | null; outline: [number, number][] }[] };
    const table = await MiamiKitTable.read(built.get('miami/kit')!, inflate);
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const partById = new Map(b.parts.map((p) => [p.id, p]));
    const centroid = (pts: readonly (readonly [number, number])[]) => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];
    let mapped = 0;
    let towers = 0;
    for (let k = 0; k < d.ids.length; k++) {
      const id = d.ids[k]!;
      const n = d.buildingPrism[k + 1]! - d.buildingPrism[k]!;
      expect(table.partAt(id, 0), id).toBeUndefined();
      expect(table.prismKit(id, 0), id).toEqual(table.get(id));
      // A building with bespoke prisms (museum-park.json) maps none to a part: every prism is the building's kit.
      if (id === MUSEUM_PARK_BUILDING) {
        for (let p = 0; p < n; p++) expect(table.partAt(id, p), `${id} prism ${p}`).toBeUndefined();
        continue;
      }
      // The booth and cap belong to the marquee, the blade to the office.
      // Each purpose-built prism inherits its own building's kit.
      if (id === OLYMPIA_OFFICE || id === OLYMPIA_MARQUEE) {
        expect(b.parts.filter(p => p.buildingId === id)).toHaveLength(0);
        expect(n).toBe(1 + OLYMPIA_SOLIDS.filter(s => s.owner === id).length);
        for (let p = 1; p < n; p++) {
          expect(table.partAt(id, p)).toBeUndefined();
          expect(table.prismKit(id, p)).toEqual(table.get(id));
        }
        expect(table.partAt(id, n)).toBeUndefined();
        continue;
      }
      // Kasaya's appended solids are designed stairs, decks and the recessed lobby, never OSM parts.
      // Each must resolve to its owning building's kit. kasaya.test.ts checks their geometry.
      // Likewise, Waldorf's squares are designed volumes on the one OSM lot.
      if (id === KASAYA_BOWL || id === KASAYA_CANOPY || id === WALDORF_ID) {
        expect(b.parts.some((p) => p.buildingId === id)).toBe(false);
        expect(n).toBeGreaterThan(1);
        for (let p = 1; p <= n; p++) {
          expect(table.partAt(id, p), id).toBeUndefined();
          expect(table.prismKit(id, p), id).toEqual(table.get(id));
        }
        continue;
      }
      // The Courthouse keeps its two mapped OSM parts, then adds the crown and entrance stairs.
      // The extra Arsht solids follow the existing hall parts and use the building's kit.
      const hall = id === KNIGHT || id === ZIFF;
      // #1221. Ground wings appended to a raised base inherit its kit.
      // Measured parts between that slab and its supports keep their own.
      const first = d.buildingPrism[k]!;
      const soffit = d.prismBottom[first]!;
      let end = id === COURTHOUSE_ID ? 3 : hall ? n - arshtParts(id).length : n;
      if (id === 'dt-w992535952') {
        // The three original part IDs continue to own the roof returns.
        // Their full lower outlines are preserved on the new terraces.
        expect(n).toBe(7);
        end = 4;
        expect([1, 2, 3].map((k) => table.partAt(id, k))).toEqual(['pt-w1105391698', 'pt-w1105391699', 'pt-w1105391700']);
      }
      if (soffit > 0) {
        while (end > 1 && d.prismBottom[first + end - 1] === 0 && d.prismTop[first + end - 1] === soffit) end--;
        // Knight Center opens to the street along one side of each wing.
        const supports = ['dt-w300232868', 'dt-w300232869'].includes(id) ? 1
          : ['dt-w583609776', 'bk-w813418718'].includes(id) ? 3 : 2;
        expect(n - end, id).toBe(supports);
      }
      if (id === COURTHOUSE_ID) expect(n).toBeGreaterThan(end);
      if (hall) expect(end).toBe(id === KNIGHT ? 2 : 1);
      for (let p = end; p < n; p++) {
        expect(table.partAt(id, p), id).toBeUndefined();
        expect(table.prismKit(id, p)).toEqual(table.get(id));
      }
      for (let p = 1; p < end; p++) {
        const part = table.partAt(id, p);
        expect(part, `${id} prism ${p}`).toBeDefined();
        const src = partById.get(part!)!;
        expect(src.buildingId).toBe(id);
        expect(table.prismKit(id, p)).toEqual(table.get(part!));
        // The prism's outline is the part's (blockout rings are world metres, quantised; parts packet-local).
        const full = id === 'dt-w992535952' && p < 3 ? (p === 1 ? 4 : 6) : p;
        const ring = prismRings(d, d.buildingPrism[k]! + full)[0]!;
        const [px, pz] = centroid(src.outline.map(([x, z]) => [x + MIAMI_ORIGIN.x, z + MIAMI_ORIGIN.z] as const));
        const [rx, rz] = centroid(ring);
        expect(Math.hypot(px! - rx!, pz! - rz!), `${id} prism ${p} is ${part}`).toBeLessThan(1.5);
        mapped++;
        if (table.get(part!)!.type === 'glass-tower' && table.get(id)!.type !== 'glass-tower') towers++;
      }
      expect(table.partAt(id, n), id).toBeUndefined();
    }
    expect(mapped).toBeGreaterThan(200);
    expect(towers).toBeGreaterThan(0);
    expect(table.partAt('no-such-footprint', 1)).toBeUndefined();
  });

  it('miami/kit-outlines holds exactly the footprints the blockout lacks, packet-local (#1348, ?kitmap only)', async () => {
    const b = JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { items: { id: string; outline: [number, number][] }[] };
    const file = built.get('miami/kit-outlines')!;
    const n = file.records;
    const ids = columnView('str', await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, 0)!, inflate), n) as Uint32Array;
    const strings = readStrings(await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN)!, inflate));
    const lines = columnView('line', await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, 1)!, inflate), n) as { offsets: Uint32Array; points: Float32Array };
    expect(file.meta).toEqual({ columns: MIAMI_KIT_OUTLINE_COLUMNS });
    const byId = new Map(b.items.map((x) => [x.id, x]));
    expect(n).toBeGreaterThan(1500);
    expect(n).toBeLessThan(b.items.length);
    for (let i = 0; i < n; i++) {
      const src = byId.get(strings[ids[i]!]!)!;
      expect(lines.offsets[i + 1]! - lines.offsets[i]!).toBe(src.outline.length);
      const [x, z] = src.outline[0]!;
      expect(Math.abs(lines.points[lines.offsets[i]! * 2]! - x)).toBeLessThan(0.001);
      expect(Math.abs(lines.points[lines.offsets[i]! * 2 + 1]! - z)).toBeLessThan(0.001);
    }
  });
});
