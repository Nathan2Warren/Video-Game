import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DISTRICT_TABLES, MIAMI_DISTRICT_CHUNKS, WHOLE_TABLE, districtMapId, districtTableId, type MiamiDistrictChunk, type MiamiTableId } from '../../../../packages/shared/src/world/miami/tables';
import { MUSEUM_PARK_BUILDING } from '../../../../packages/shared/src/world/miami/museum-park';
import { MIAMI_PLACE_COLUMNS, MIAMI_PLACE_FLOORS, MIAMI_STOREFRONTS } from '../../../../packages/shared/src/world/miami/places';
import { MIAMI_LAMP_COLUMNS, MIAMI_LAMP_SOURCES } from '../../../../packages/shared/src/world/miami/lamps-table';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from '../../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TREE_COLUMNS, MIAMI_TREE_SOLID } from '../../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from '../../../../packages/shared/src/world/miami/street-trees';
import { MIAMI_FURNITURE_COLUMNS, MIAMI_FURNITURE_SOURCES, MIAMI_FURNITURE_VARIANTS } from '../../../../packages/shared/src/world/miami/furniture-table';
import { MIAMI_FURNITURE_KINDS } from '../../../../packages/shared/src/world/miami/street-furniture';
import { tileAt, tileKey } from '../../../../packages/shared/src/world/miami/grid';
import { groundOriginTile } from '../../../../packages/shared/src/world/miami/ground-pack';
import { MIAMI_ORIGIN } from '../../../../packages/shared/src/world/miami/frame';
import { CROSSING_COLUMNS } from '../../../../packages/shared/src/world/miami/crossing-profiles';
import { TOWER_TABLE_SCHEMA, towerTileJson } from '../../../../packages/shared/src/world/miami/tower-table';
import { PODIUM_LEVEL_M, podiumRoofOf, type TowerEntry } from '../../../../packages/shared/src/world/miami/tower-record';
import { KIT_ERAS, KIT_ID_FORMS, KIT_RULES, KIT_TILES_COLUMN, KIT_STOREFRONTS, KIT_TYPES, KIT_VARIANTS, kitIdKey, kitPartPrisms, MIAMI_KIT_COLUMNS, MIAMI_KIT_OUTLINE_COLUMNS } from '../../../../packages/shared/src/world/miami/kit';
import { decodeBlockout } from '../../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../../packages/shared/src/world/miami/blockout-data';
import { MIAMI_MAP_TABLE } from './map';
import { encodeColumns, sourcesSha256, type TableIn } from './container';

/**
 * Miami's data tables (#1551; docs/miami/ARCHITECTURE.md section 2 "Data tables", the how-to in tools/miami/README.md):
 * one entry a table. `pnpm assets` builds each into `dist-assets/miami/<name>.<hash>.bin` (the MIAT container,
 * shared/world/miami/tables.ts) with the manifest id `miami/<name>`; the server and the client's Miami chunk read it by
 * that id only, lazily.
 *
 * To add a table: list its id in MIAMI_TABLE_IDS (tables.ts), add an entry here (its source files under the repo, a
 * schema version, and `build`, which reads the sources and returns the container's contents), add a round-trip case to
 * tables.test.ts, and add its sources to tools/miami/src/data-hash.ts EXTRA_SHIPPED_DATA (a test checks). Ship only
 * what the game reads: research-only fields (notes, photo lists, source URLs, provenance) stay in assets/miami/ and
 * docs/, so `build` names the fields it keeps (`shipped`), never the ones it drops. Coordinates go in packet-local
 * metres, tiles in packet-local tile indices, so a whole-tile move of MIAMI_ORIGIN changes no table.
 *
 * Users to come (each registers here when its runtime wiring lands): the DEM ground (#1338, here), bathymetry (#1344,
 * here), street furniture (#1340), waterfront/seawalls and the port (#1341), places and civic
 * landmarks (#1342), islands (#1336), nightlife (#1334), the road graph (#1450).
 */
export interface MiamiTableSpec {
  readonly id: MiamiTableId;
  /** Repo-relative source files: the cache key and the header's source SHA-256. */
  readonly sources: readonly string[];
  /** Bump when the encoding of this table changes (readers check it). */
  readonly schemaVersion: number;
  /** Meta fields kept from the source's index or header (everything else stays offline). */
  readonly shipped: readonly string[];
  build(repo: string): TableIn;
}

const read = (repo: string, f: string): Buffer => readFileSync(join(repo, f));
const json = (repo: string, f: string): Record<string, unknown> => JSON.parse(read(repo, f).toString('utf8')) as Record<string, unknown>;
function pick(o: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!(k in o)) throw new Error(`Miami table source lacks the shipped field ${k}`);
    out[k] = o[k];
  }
  return out;
}

interface PlacesSource {
  meta: Record<string, unknown>;
  places: { buildingId: string | null; x: number; z: number; storefront: string; floor: string; gameName: string; tile: [number, number] }[];
}

interface GroundIndex {
  meta: Record<string, unknown> & { bytes: number; samplesPerSide: number };
  tiles: { tx: number; tz: number; offset: number; bytes: number; leaves: string }[];
}

interface KitSource {
  items: [string, number, number, number, number][];
  parts: [string, number, number, number, number][];
  extras: Record<string, { tint?: string; accent?: string; storefront?: string }>;
}
interface KitBuildings {
  items: { id: string; owner: [number, number]; outline: [number, number][] }[];
  parts: { id: string; buildingId: string | null; outline: [number, number][]; roofM: number; minHeightM?: number | null; levels?: number | null }[];
  meta?: { levelM?: number };
}

/** A packet-local point's packet-local 256 m tile (the world tile less the one holding MIAMI_ORIGIN, as every table). */
function localTile(x: number, z: number): [number, number] {
  const o = groundOriginTile();
  const t = tileAt(x + MIAMI_ORIGIN.x, z + MIAMI_ORIGIN.z);
  return [t.tx - o.tx, t.tz - o.tz];
}

/** A kit record's `building` and `prism` columns: a drawn part's building (1 + its index in the tile) and prism, else 0, 0. */
function partColumns(p: { building: string; prism: number } | undefined, inTile: ReadonlyMap<string, number>): { building: number; prism: number } {
  if (!p) return { building: 0, prism: 0 };
  const k = inTile.get(p.building);
  if (k === undefined) throw new Error(`miami/kit: part's building ${p.building} is not in the table`);
  return { building: k + 1, prism: p.prism };
}
const colour = (c: string | undefined): number => (c ? 0x1000000 | parseInt(c.slice(1), 16) : 0);

const INDEX = 'assets/miami/tiles/index.json';

/** The generator assigns all buildings and detail to whole world tiles.
 * Convert them to the packet-local tile keys used by MIAT once, at build time. */
function ownership(repo: string): Map<number, MiamiDistrictChunk> {
  const { districts } = json(repo, INDEX) as unknown as { districts: { chunk: string; viewTiles: [number, number][] }[] };
  const origin = groundOriginTile();
  const out = new Map<number, MiamiDistrictChunk>();
  for (const d of districts) {
    const id = MIAMI_DISTRICT_CHUNKS.find((k) => d.chunk === `miami-${k}`);
    if (!id) throw new Error(`Unknown Miami district ${d.chunk}`);
    for (const [tx, tz] of d.viewTiles) {
      const key = tileKey(tx - origin.tx, tz - origin.tz);
      if (out.has(key)) throw new Error(`Duplicate Miami view tile ${key}`);
      out.set(key, id);
    }
  }
  return out;
}

function districtFilter(repo: string, id: MiamiTableId): (t: readonly number[]) => boolean {
  const district = MIAMI_DISTRICT_CHUNKS.find((d) => id.startsWith(`miami/${d}-`));
  if (!district) return () => true;
  const owners = ownership(repo);
  return ([x, z]) => {
    const owner = owners.get(tileKey(x!, z!));
    if (!owner) throw new Error(`Unassigned Miami tile ${x},${z}. Regenerate blockout.py.`);
    return owner === district;
  };
}

const base: readonly MiamiTableSpec[] = [
  {
    id: 'miami/roads',
    sources: ['assets/miami/road-graph.json', 'assets/miami/road-graph.bin'],
    schemaVersion: 2,
    shipped: ['lengths'],
    build(repo) {
      const index = read(repo, this.sources[0]!);
      const bytes = read(repo, this.sources[1]!);
      const { meta } = JSON.parse(index.toString()) as { meta: { records: number; lengths: number[]; sha256: string } };
      if (sourcesSha256([bytes]) !== meta.sha256) throw new Error('Stale Miami road graph');
      return {
        schemaVersion: this.schemaVersion, records: meta.records, sourceSha256: sourcesSha256([index, bytes]),
        meta: { lengths: meta.lengths },
        sections: [{ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: 0, bytes, deflate: true }],
      };
    },
  },
  {
    id: 'miami/districts',
    sources: [INDEX],
    schemaVersion: 1,
    shipped: ['chunks'],
    build(repo) {
      const tiles = ownership(repo);
      const rows = Uint32Array.from([...tiles].flatMap(([key, name]) => [key, MIAMI_DISTRICT_CHUNKS.indexOf(name)]));
      return {
        schemaVersion: this.schemaVersion, records: tiles.size, sourceSha256: sourcesSha256([read(repo, INDEX)]),
        meta: { chunks: MIAMI_DISTRICT_CHUNKS },
        sections: [{ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: 0, bytes: new Uint8Array(rows.buffer) }],
      };
    },
  },
  {
    // Physical profiles (#1339), distinct from the eased, drivable MI4 geometry.
    // Consumers need two polylines per structure. Keep research fields out of the game.
    id: 'miami/crossings',
    sources: ['assets/miami/crossings.json'],
    schemaVersion: 1,
    shipped: ['columns', 'ids'],
    build(repo) {
      const { crossings } = json(repo, this.sources[0]!) as unknown as {
        crossings: { id: string; axis: number[][]; deck: { s: number; deckTopNavd88: number }[] }[];
      };
      const rows = crossings.map((r) => ({ axis: r.axis, profile: r.deck.map((p) => [p.s, p.deckTopNavd88]) }));
      return {
        schemaVersion: this.schemaVersion,
        records: rows.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: CROSSING_COLUMNS, ids: crossings.map((r) => r.id) },
        sections: encodeColumns(rows, CROSSING_COLUMNS, (r, c) => (r as Record<string, unknown>)[c.name]).sections,
      };
    },
  },
  {
    // The NOAA 2021 4 m bare-earth DEMs (#1338, tools/miami/py/ground.py), simplified to a quadtree of planar triangle
    // pairs: two sections a 256 m tile, packet-local tile indices. Column 0 is the generator's raw-deflate blob of 65 x 65
    // zigzag-varint residuals (decodeGroundTile), column 1 the tile's quadtree bits, raw (decodeGroundLeaves).
    id: 'miami/ground',
    sources: ['assets/miami/ground/ground.json', 'assets/miami/ground/ground.bin'],
    schemaVersion: 2,
    shipped: ['tileM', 'stepM', 'samplesPerSide', 'scale'],
    build(repo) {
      const index = json(repo, this.sources[0]!) as unknown as GroundIndex;
      const bin = read(repo, this.sources[1]!);
      if (bin.byteLength !== index.meta.bytes) throw new Error(`ground.bin is ${bin.byteLength} bytes, ground.json says ${index.meta.bytes}`);
      return {
        schemaVersion: this.schemaVersion,
        records: index.tiles.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: pick(index.meta, this.shipped),
        sections: index.tiles.flatMap((t) => [
          { tx: t.tx, tz: t.tz, column: 0, bytes: bin.subarray(t.offset, t.offset + t.bytes), deflated: true },
          { tx: t.tx, tz: t.tz, column: 1, bytes: Uint8Array.from(Buffer.from(t.leaves, 'hex')) },
        ]),
      };
    },
  },
  {
    // The bay's bed (#1344, Codex 7c via tools/miami/py/codex_water.py): one 10 m grid of int16 centimetres NAVD88
    // (nodata = land), row 0 the northern edge, deflated here. Packet-local origin only (the world one stays offline).
    id: 'miami/bathymetry',
    sources: ['assets/miami/water/bathymetry.json', 'assets/miami/water/bathymetry.bin'],
    schemaVersion: 1,
    shipped: ['cellM', 'cols', 'rows', 'nodata', 'originLocal', 'format'],
    build(repo) {
      const index = json(repo, this.sources[0]!) as Record<string, unknown> & { cols: number; rows: number };
      const bin = read(repo, this.sources[1]!);
      if (bin.byteLength !== index.cols * index.rows * 2) throw new Error(`bathymetry.bin is ${bin.byteLength} bytes, not ${index.cols} x ${index.rows} int16`);
      return {
        schemaVersion: this.schemaVersion,
        records: index.cols * index.rows,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: pick(index, this.shipped),
        sections: [{ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: 0, bytes: new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), deflate: true }],
      };
    },
  },
  {
    // Miami's businesses (#1342, tools/miami/py/places.py): one table, records grouped by packet-local tile (the owner
    // tile of each place's footprint, its `tile` column) and listed per tile in the meta, so a reader can hand out one
    // tile at a time. One table rather than sections per tile: 11k small records split 393 ways cost more in section
    // entries and lost deflate context than the whole table weighs. Ships the footprint, position, storefront type,
    // floor and parody name; the Overture category, confidence and place id stay in assets/miami/places.json.
    id: 'miami/places',
    sources: ['assets/miami/places.json'],
    schemaVersion: 1,
    shipped: ['release', 'columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as PlacesSource;
      const owns = districtFilter(repo, this.id);
      const order = src.places.map((p, i) => ({ p, i })).filter(({ p }) => owns(p.tile)).sort((a, b) => a.p.tile[0] - b.p.tile[0] || a.p.tile[1] - b.p.tile[1] || a.i - b.i).map(({ p }) => p);
      const tiles: [number, number, number][] = [];
      for (const p of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === p.tile[0] && last[1] === p.tile[1]) last[2]++;
        else tiles.push([p.tile[0], p.tile[1], 1]);
      }
      const enums = { storefront: [...MIAMI_STOREFRONTS], floor: [...MIAMI_PLACE_FLOORS] };
      const get = (r: unknown, c: { name: string }): unknown => {
        const p = r as PlacesSource['places'][number];
        return c.name === 'footprint' ? (p.buildingId ?? '') : c.name === 'name' ? p.gameName : p[c.name as 'x' | 'z' | 'storefront' | 'floor'];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { ...pick(src.meta, ['release']), columns: MIAMI_PLACE_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_PLACE_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's street lights (#1440, tools/miami/src/street-lights.ts: the shared miamiLampPoses run offline): one table,
    // records grouped by packet-local tile (listed in the meta, like miami/places) so a reader takes the tiles near it.
    // Ships position, yaw, type, tint, a string's span and whether the lamp is a mapped one.
    id: 'miami/lamps',
    sources: ['assets/miami/street-lights.json'],
    schemaVersion: 1,
    shipped: ['columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { lamps: [number, number, number, number, number, number, number][] };
      // Packet-local tiles: the world tile minus the one holding MIAMI_ORIGIN (every Miami table, ARCHITECTURE.md section 2).
      const o = groundOriginTile();
      const tileOf = (r: readonly number[]): [number, number] => {
        const t = tileAt(r[0]! + MIAMI_ORIGIN.x, r[1]! + MIAMI_ORIGIN.z);
        return [t.tx - o.tx, t.tz - o.tz];
      };
      const owns = districtFilter(repo, this.id);
      const order = src.lamps.map((r, i) => ({ r, i, t: tileOf(r) })).filter(({ t }) => owns(t)).sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.i - b.i);
      const tiles: [number, number, number][] = [];
      for (const { t } of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else tiles.push([t[0], t[1], 1]);
      }
      const enums = { type: [...MIAMI_LAMP_TYPES], tint: [...MIAMI_LAMP_TINTS], source: [...MIAMI_LAMP_SOURCES] };
      const at = { x: 0, z: 1, yaw: 2, span: 5 } as const;
      const get = (o: unknown, c: { name: string }): unknown => {
        const r = (o as { r: number[] }).r;
        if (c.name === 'type') return MIAMI_LAMP_TYPES[r[3]!];
        if (c.name === 'tint') return MIAMI_LAMP_TINTS[r[4]!];
        if (c.name === 'source') return MIAMI_LAMP_SOURCES[r[6]!];
        return r[at[c.name as keyof typeof at]];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_LAMP_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_LAMP_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's street trees and palms (#1445, tools/miami/src/street-trees.ts: the shared miamiTreePoses run offline): one
    // table, records grouped by packet-local tile (listed in the meta, as miami/lamps). Ships position, turn, species,
    // height, lean, where it came from and whether its trunk is solid.
    id: 'miami/trees',
    sources: ['assets/miami/street-trees.json'],
    schemaVersion: 1,
    shipped: ['columns', 'enums', 'tiles', 'wells'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { trees: number[][]; wells: number[] };
      const wells = new Set(src.wells);
      const o = groundOriginTile();
      const tileOf = (r: readonly number[]): [number, number] => {
        const t = tileAt(r[0]! + MIAMI_ORIGIN.x, r[1]! + MIAMI_ORIGIN.z);
        return [t.tx - o.tx, t.tz - o.tz];
      };
      const owns = districtFilter(repo, this.id);
      const order = src.trees.map((r, i) => ({ r, i, t: tileOf(r) })).filter(({ t }) => owns(t)).sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.i - b.i);
      const tiles: [number, number, number][] = [];
      for (const { t } of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else tiles.push([t[0], t[1], 1]);
      }
      const enums = { species: [...MIAMI_TREE_SPECIES], source: [...MIAMI_TREE_SOURCES], solid: [...MIAMI_TREE_SOLID] };
      const at = { x: 0, z: 1, yaw: 2, height: 4, lean: 5, leanYaw: 6 } as const;
      const get = (o: unknown, c: { name: string }): unknown => {
        const r = (o as { r: number[] }).r;
        if (c.name === 'species') return MIAMI_TREE_SPECIES[r[3]!];
        if (c.name === 'source') return MIAMI_TREE_SOURCES[r[7]!];
        if (c.name === 'solid') return MIAMI_TREE_SOLID[r[8]!];
        return r[at[c.name as keyof typeof at]];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_TREE_COLUMNS, enums, tiles, wells: order.flatMap(({ i }, j) => wells.has(i) ? [j] : []) },
        sections: encodeColumns(order, MIAMI_TREE_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's small street furniture (#1442, tools/miami/src/street-furniture.ts: the shared miamiFurniturePoses run
    // offline): one table, records grouped by packet-local tile (listed in the meta, like miami/places) so a reader can
    // take the tiles near it. Ships position, yaw, kind, colour variant and whether the item is a mapped stop's.
    id: 'miami/furniture',
    sources: ['assets/miami/street-furniture-poses.json'],
    schemaVersion: 1,
    shipped: ['columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { items: [number, number, number, number, number, number][] };
      // Packet-local tiles: the world tile minus the one holding MIAMI_ORIGIN (every Miami table, ARCHITECTURE.md section 2).
      const o = groundOriginTile();
      const tileOf = (r: readonly number[]): [number, number] => {
        const t = tileAt(r[0]! + MIAMI_ORIGIN.x, r[1]! + MIAMI_ORIGIN.z);
        return [t.tx - o.tx, t.tz - o.tz];
      };
      const owns = districtFilter(repo, this.id);
      const order = src.items.map((r, i) => ({ r, i, t: tileOf(r) })).filter(({ t }) => owns(t)).sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.i - b.i);
      const tiles: [number, number, number][] = [];
      for (const { t } of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else tiles.push([t[0], t[1], 1]);
      }
      const enums = { kind: [...MIAMI_FURNITURE_KINDS], variant: [...MIAMI_FURNITURE_VARIANTS], source: [...MIAMI_FURNITURE_SOURCES] };
      const at = { x: 0, z: 1, yaw: 2 } as const;
      const get = (o: unknown, c: { name: string }): unknown => {
        const r = (o as { r: number[] }).r;
        if (c.name === 'kind') return MIAMI_FURNITURE_KINDS[r[3]!];
        if (c.name === 'variant') return MIAMI_FURNITURE_VARIANTS[r[4]!];
        if (c.name === 'source') return MIAMI_FURNITURE_SOURCES[r[5]!];
        return r[at[c.name as keyof typeof at]];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_FURNITURE_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_FURNITURE_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's towers for the tower kit (MI8 #1422 and #1385, tools/miami/src/towers.ts): one section a packet-local
    // tile holding that tile's TowerEntry list as JSON, deflated (the records are nested: tower-table.ts). The meta
    // lists the tiles and every sign text, so the kit paints its sign atlas once a district. Only the per-district
    // tables are fetched (a player in South Beach never reads Brickell's towers); the whole table is the split's source.
    id: 'miami/towers',
    sources: ['assets/miami/tower-table.json'],
    schemaVersion: TOWER_TABLE_SCHEMA,
    shipped: ['tiles', 'texts'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { towers: (TowerEntry & { tile: [number, number] })[] };
      const owns = districtFilter(repo, this.id);
      const order = src.towers.map((t, i) => ({ t, i })).filter(({ t }) => owns(t.tile)).sort((a, b) => a.t.tile[0] - b.t.tile[0] || a.t.tile[1] - b.t.tile[1] || a.i - b.i).map(({ t }) => t);
      const groups: { tile: [number, number]; entries: TowerEntry[] }[] = [];
      const texts = new Set<string>();
      for (const { tile, ...entry } of order) {
        const last = groups[groups.length - 1];
        if (last && last.tile[0] === tile[0] && last.tile[1] === tile[1]) last.entries.push(entry);
        else groups.push({ tile, entries: [entry] });
        for (const s of entry.podium.signs) texts.add(s.text);
        for (const c of entry.podium.canopies) if (c.text) texts.add(c.text);
      }
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { tiles: groups.map((g) => [g.tile[0], g.tile[1], g.entries.length]), texts: [...texts].sort() },
        sections: groups.map((g) => ({ tx: g.tile[0], tz: g.tile[1], column: 0, bytes: new TextEncoder().encode(towerTileJson(g.entries)), deflate: true })),
      };
    },
  },
  {
    // Every footprint's kit type, era, variant and rule (#1348, tools/miami/src/kit-classify.ts -> assets/miami/kit.json;
    // reader shared/world/miami/kit.ts MiamiKitTable): buildings and their parts, grouped by packet-local tile (a part in
    // its building's tile) and listed per tile in a deflated tile-list section. Keyed by building id: an id is a form
    // (`sb-w`, `bk-r`...) and its OSM number stored as the step from the tile's previous record (they sort by number),
    // so ten thousand ids pack to a few bytes each; LiDAR traces and other ids go whole in the string column. The
    // override colours and storefront ride along (0 / '' where unset). The kit modules (#1349 to #1354) and the
    // `?kitmap` overlay read it.
    id: 'miami/kit',
    sources: ['assets/miami/kit.json', 'assets/miami/buildings.json', 'tools/miami/py/podium-roofs.json'],
    schemaVersion: 3,
    shipped: ['columns', 'enums'],
    build(repo) {
      const kit = json(repo, this.sources[0]!) as unknown as KitSource;
      const b = json(repo, this.sources[1]!) as unknown as KitBuildings & { items: { roofM: number }[] };
      // Which blockout prism each part is (shared kitPartPrisms mirrors blockout.py), for the blockout's buildings only.
      // blockout.py lowers one roof to a construction stage (1428 Brickell, no parts); tables.test.ts checks every
      // building's prism count against the decoded blockout, so a new case fails there.
      // blockout.py first builds a contaminated podium part to its own roof (#1422 podium_roof, mirrored by
      // podiumRoofOf), which can change the base and so which parts get a prism: apply it the same way.
      const blockout = new Set(decodeBlockout(MIAMI_BLOCKOUT_DATA).ids);
      const measured = Object.fromEntries(
        Object.entries((json(repo, this.sources[2]!) as unknown as { parts: Record<string, { roofM?: number }> }).parts).flatMap(([id, r]) => (r.roofM === undefined ? [] : [[id, r.roofM]])),
      ) as Record<string, number>;
      const levelM = Number(b.meta?.levelM ?? PODIUM_LEVEL_M);
      const partsOf = new Map<string, KitBuildings['parts']>();
      for (const raw of b.parts) {
        if (!raw.buildingId || !blockout.has(raw.buildingId)) continue;
        const fixed = podiumRoofOf(raw, levelM, measured);
        const p = fixed === null ? raw : { ...raw, roofM: fixed };
        partsOf.set(raw.buildingId, [...(partsOf.get(raw.buildingId) ?? []), p]);
      }
      const partPrism = new Map<string, { building: string; prism: number }>();
      for (const x of b.items) {
        const ps = partsOf.get(x.id);
        // A building with bespoke prisms (the Pérez Art Museum's, museum-park.json) has no part prisms: all its kit.
        if (ps && x.id !== MUSEUM_PARK_BUILDING) for (const [id, prism] of kitPartPrisms(x.roofM, ps)) partPrism.set(id, { building: x.id, prism });
      }
      const tileOf = new Map(b.items.map((x) => [x.id, localTile(x.owner[0], x.owner[1])]));
      // A part in its building's tile; the few parts with no building in its own first vertex's.
      for (const p of b.parts) tileOf.set(p.id, (p.buildingId && tileOf.get(p.buildingId)) || localTile(p.outline[0]![0], p.outline[0]![1]));
      const rows = [...kit.items, ...kit.parts].map((r) => {
        const t = tileOf.get(r[0]);
        if (!t) throw new Error(`miami/kit: ${r[0]} is in kit.json but not in buildings.json (re-run the classifier)`);
        return { r, t, key: kitIdKey(r[0]) };
      });
      rows.sort((a, c) => a.t[0] - c.t[0] || a.t[1] - c.t[1] || a.key.num - c.key.num || (a.r[0] < c.r[0] ? -1 : a.r[0] > c.r[0] ? 1 : 0));
      const tiles: [number, number, number][] = [];
      // Each record's index within its tile (for a part's `building` column).
      const inTile = new Map<string, number>();
      {
        let tile = '';
        let k = 0;
        for (const { r, t } of rows) {
          const tk = `${t[0]},${t[1]}`;
          if (tk !== tile) { tile = tk; k = 0; }
          inTile.set(r[0], k++);
        }
      }
      let prev = 0;
      const records = rows.map(({ r, t, key }) => {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else {
          tiles.push([t[0], t[1], 1]);
          prev = 0;
        }
        const step = key.num - prev;
        prev = key.num;
        const x = kit.extras[r[0]] ?? {};
        return {
          form: key.form, step, other: key.other,
          type: KIT_TYPES[r[1]], era: KIT_ERAS[r[2]], variant: KIT_VARIANTS[r[3]], rule: KIT_RULES[r[4]],
          tint: colour(x.tint), accent: colour(x.accent), storefront: x.storefront ?? '',
          ...partColumns(partPrism.get(r[0]), inTile),
        };
      });
      const enums = { form: [...KIT_ID_FORMS], type: [...KIT_TYPES], era: [...KIT_ERAS], variant: [...KIT_VARIANTS], rule: [...KIT_RULES], storefront: [...KIT_STOREFRONTS] };
      return {
        schemaVersion: this.schemaVersion,
        records: records.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_KIT_COLUMNS, enums },
        sections: [
          ...encodeColumns(records, MIAMI_KIT_COLUMNS, (o, c) => (o as Record<string, unknown>)[c.name], enums).sections,
          { tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: KIT_TILES_COLUMN, bytes: new Uint8Array(Int16Array.from(tiles.flat()).buffer), deflate: true },
        ],
      };
    },
  },
  {
    // The `?kitmap` overlay's outlines (#1348, a dev flag: nothing else loads this table): packet-local outlines of the
    // footprints the blockout doesn't draw (the bay's islands, PortMiami, the LiDAR traces), so the overlay can colour
    // every footprint; the blockout's own buildings come from the blockout the map already holds.
    id: 'miami/kit-outlines',
    sources: ['assets/miami/buildings.json', 'packages/shared/src/world/miami/blockout-data.ts'],
    schemaVersion: 1,
    shipped: ['columns'],
    build(repo) {
      const b = json(repo, this.sources[0]!) as unknown as KitBuildings;
      const inBlockout = new Set(decodeBlockout(MIAMI_BLOCKOUT_DATA).ids);
      const rows = b.items.filter((x) => !inBlockout.has(x.id));
      return {
        schemaVersion: this.schemaVersion,
        records: rows.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_KIT_OUTLINE_COLUMNS },
        sections: encodeColumns(rows, MIAMI_KIT_OUTLINE_COLUMNS, (o, c) => (c.name === 'id' ? (o as { id: string }).id : (o as { outline: unknown }).outline)).sections,
      };
    },
  },
  MIAMI_MAP_TABLE,
];

/** The server keeps its complete tables. Each view fetches the same encoding for just its owned tiles. */
export const MIAMI_TABLES: readonly MiamiTableSpec[] = [
  ...base,
  ...MIAMI_DISTRICT_CHUNKS.map((d) => ({
    ...MIAMI_MAP_TABLE, id: districtMapId(d), sources: [...MIAMI_MAP_TABLE.sources, INDEX],
  })),
  ...MIAMI_DISTRICT_CHUNKS.flatMap((d) => DISTRICT_TABLES.map((kind) => {
    const whole = base.find((s) => s.id === `miami/${kind}`)!;
    return { ...whole, id: districtTableId(d, kind), sources: [...whole.sources, INDEX] };
  })),
];
