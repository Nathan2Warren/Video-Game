import { tileOf, type MiamiBlockout } from '@game/shared';
import { districtTableId, groundOriginTile, MIAMI_DISTRICT_CHUNKS, type Inflate, type MiamiTableFile } from '@game/shared/miami-tables';
import { readTowerTile, towerTableMeta, type TowerEntry } from '@game/shared/miami-towers';
import { browserInflate, type MiamiTablesClient } from './miami-tables';

/**
 * Where the tower kit gets its towers (MI8, #1385; docs/miami/ARCHITECTURE.md "Towers"): a tile's TowerEntry list, and
 * with it every sign text of the table it came from (the kit paints its sign atlas once a table, not once a tile).
 * A tile with no towers answers with none. An answer may come at once (tests) or later (a table to fetch).
 */
export interface TowerTile {
  entries: readonly TowerEntry[];
  texts?: readonly string[];
}
export interface TowerSource {
  /** The towers of the tile `key` (grid.ts tileKey, world tiles as the blockout has them). */
  tile(key: number): TowerTile | Promise<TowerTile>;
}

const NONE: TowerTile = { entries: [] };

/** Towers given whole (tests, tools): each to its building's tile in the blockout. */
export function staticTowers(d: MiamiBlockout, entries: readonly TowerEntry[]): TowerSource {
  const index = new Map(d.ids.map((id, b) => [id, b]));
  const byTile = new Map<number, TowerEntry[]>();
  for (const e of entries) {
    const b = index.get(e.id);
    if (b === undefined) continue;
    const key = d.buildingTile[b]!;
    (byTile.get(key) ?? byTile.set(key, []).get(key)!).push(e);
  }
  return { tile: (key) => ({ entries: byTile.get(key) ?? [] }) };
}

/**
 * The shipped towers: the `miami/<district>-towers` data tables, each fetched the first time a tile of its district
 * asks (a tile's district is the blockout's own: tileDistrict), then read a tile at a time and kept (the whole city's
 * towers are a few hundred small records, and they go with the Miami view that owns this). A player in South Beach
 * never fetches Brickell's and Downtown's towers. A build with no such table (a checkout without `pnpm assets`) has no
 * towers: the massing draws them.
 */
export class TableTowers implements TowerSource {
  private readonly files = new Map<string, Promise<{ file: MiamiTableFile; tiles: ReadonlySet<string>; texts: readonly string[] } | undefined>>();
  /** Tiles already read: a tile asked again (freed and built again as the camera moves) is answered at once. */
  private readonly read = new Map<number, TowerTile>();
  private readonly origin = groundOriginTile();

  /** Tiles answered with none because their district was not streamed in yet, by district (see `wanted`). */
  private readonly deferred = new Map<string, Set<number>>();

  /**
   * `wanted`: whether a district is streamed in (DistrictStream). A massing tile of another district (the skyline
   * across the bay) gets no towers and fetches nothing until its district is wanted; `takeDeferred` then names the
   * tiles to ask again. Without it every district's table is fetched on demand.
   */
  constructor(
    private readonly d: MiamiBlockout,
    private readonly tables: Pick<MiamiTablesClient, 'districtData'>,
    private readonly inflate: Inflate = browserInflate,
    private readonly wanted?: (district: string) => boolean,
  ) {}

  /** The tiles of `district` answered with none while it was not wanted (each named once). */
  takeDeferred(district: string): number[] {
    const keys = this.deferred.get(district);
    this.deferred.delete(district);
    return keys ? [...keys] : [];
  }

  tile(key: number): TowerTile | Promise<TowerTile> {
    const had = this.read.get(key);
    if (had) return had;
    const slot = this.d.tileDistrict.get(key);
    const chunk = slot === undefined ? undefined : this.d.districts[slot]?.chunk;
    const district = MIAMI_DISTRICT_CHUNKS.find((n) => chunk === `miami-${n}`);
    if (!district) return NONE;
    if (this.wanted && !this.wanted(district)) {
      (this.deferred.get(district) ?? this.deferred.set(district, new Set()).get(district)!).add(key);
      return NONE;
    }
    const id = districtTableId(district, 'towers');
    let table = this.files.get(id);
    if (!table) {
      table = this.tables.districtData(id, async (file) => {
        const meta = towerTableMeta(file);
        return { file, tiles: new Set(meta.tiles.map(([tx, tz]) => `${tx},${tz}`)), texts: meta.texts };
      });
      this.files.set(id, table);
    }
    const t = tileOf(key);
    const [tx, tz] = [t.tx - this.origin.tx, t.tz - this.origin.tz];
    return table.then(async (got) => {
      const tile = !got || !got.tiles.has(`${tx},${tz}`) ? NONE : { entries: await readTowerTile(got.file, tx, tz, this.inflate), texts: got.texts };
      this.read.set(key, tile);
      return tile;
    });
  }
}
