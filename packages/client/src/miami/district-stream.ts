import { DistrictStreets } from './district-streets';
import { type BridgeState, MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK, MIAMI_LANDS, miamiCentroid, MIAMI_TILE, tileAt, tileKey, type MiamiBlockout } from '@game/shared';
import { MIAMI_DISTRICT_CHUNKS, type MiamiDistrictChunk } from '@game/shared/miami-tables';
import type { ZoneMeshHost } from '@game/shared/miami-blockout-physics';
import type { ZonePostHost } from '@game/shared/miami-lamp-physics';
import type * as THREE from 'three/webgpu';
import type { MiamiTablesClient } from './miami-tables';
import { viewIndex, type ViewIndex } from './district-index';
import { District, type DistrictOptions, type DistrictPlan } from './district';
import { coastCrossings, isBayRoad } from './coast';

type Name = MiamiDistrictChunk;
type Ranges = { reach: number; slack: number };
type Position = { x: number; z: number };
type Importer = () => Promise<{ plan: DistrictPlan }>;

const imports: Record<Name, Importer> = {
  'south-beach': () => import('./miami-south-beach'),
  'brickell-downtown': () => import('./miami-brickell-downtown'),
  islands: () => import('./miami-islands'),
  crossings: () => import('./miami-crossings'),
};

/** A checkout without dist-assets still has the blockout and the road collider axes. */
export function fallbackIndex(data: MiamiBlockout): ViewIndex {
  const owners: ViewIndex = new Map();
  for (const [key, slot] of data.tileDistrict) {
    const name = MIAMI_DISTRICT_CHUNKS.find((n) => data.districts[slot]!.chunk === 'miami-' + n);
    if (name) owners.set(key, name);
  }
  for (const m of coastCrossings().filter(isBayRoad)) {
    for (const [x, z] of m.data.points) {
      const { tx, tz } = tileAt(x, z);
      const key = tileKey(tx, tz);
      if (!owners.has(key)) owners.set(key, 'crossings');
    }
  }
  for (const land of MIAMI_LANDS) {
    if (!/(Island|Belle Isle)$/.test(land.name ?? '')) continue;
    const p = miamiCentroid(land);
    if (!p) continue;
    const { tx, tz } = tileAt(p.x, p.z);
    const key = tileKey(tx, tz);
    if (!owners.has(key)) owners.set(key, 'islands');
  }
  return owners;
}

/** Measure to the nearest tile edge, including empty space inside a tile. No district bounding boxes. */
export function wantedDistricts(owners: ViewIndex, p: Position, ranges: Ranges, current: ReadonlySet<Name>, bayJoins?: ReadonlySet<number>): Set<Name> {
  const wanted = new Set<Name>();
  const limit = ranges.reach + ranges.slack;
  const reach2 = (name: Name) => (current.has(name) ? limit : ranges.reach) ** 2;
  const start = tileAt(p.x - limit, p.z - limit);
  const end = tileAt(p.x + limit, p.z + limit);
  // Include the tile ending exactly on a lower search edge. tileAt on
  // that edge gives its neighbour, but both squares touch the radius.
  for (let tx = start.tx - 1; tx <= end.tx; tx++) {
    const dx = Math.max(0, tx * MIAMI_TILE - p.x, p.x - (tx + 1) * MIAMI_TILE);
    for (let tz = start.tz - 1; tz <= end.tz; tz++) {
      const key = tileKey(tx, tz);
      const name = owners.get(key);
      const joint = bayJoins?.has(key);
      if (!joint && (!name || wanted.has(name))) continue;
      const dz = Math.max(0, tz * MIAMI_TILE - p.z, p.z - (tz + 1) * MIAMI_TILE);
      const d2 = dx * dx + dz * dz;
      if (name && d2 <= reach2(name)) wanted.add(name);
      if (joint && d2 <= reach2('crossings')) wanted.add('crossings');
    }
  }
  return wanted;
}

export class DistrictStream {
  private owners: ViewIndex | null = null;
  private readonly bayJoins = new Set<number>();
  private readonly active = new Map<Name, District>();
  private readonly loading = new Map<Name, Promise<unknown>>();
  private wanted = new Set<Name>();
  private predicting = new Set<Name>();
  private readonly streets = new Map<Name, DistrictStreets>();

  private records(id: Name): DistrictStreets {
    let rows = this.streets.get(id);
    if (!rows) this.streets.set(id, rows = new DistrictStreets(id, this.options.lookup, this.options.ground ?? null, this.options.groundIn, this.options.impacts?.field));
    return rows;
  }

  private release(id: Name): void {
    if (this.predicting.has(id) || this.wanted.has(id)) return;
    this.streets.get(id)?.dispose();
    this.streets.delete(id);
  }
  private last = { x: NaN, z: NaN };
  private disposed = false;
  private night = 0;
  private readonly retry = new Map<Name, number>();

  constructor(private readonly options: DistrictOptions, private readonly ranges: Ranges, private readonly loaders = imports) {}

  attach(data: MiamiBlockout, tables: MiamiTablesClient | null): void {
    // Downtown owns the ground tiles at both I-395 joints, but the MacArthur
    // halves of the decks are drawn by crossings. Request both views there
    // without changing the street tables that prediction loads for the player.
    this.bayJoins.clear();
    for (const m of coastCrossings()) {
      const { points, joins } = m.viaduct;
      if (!isBayRoad(m) || !joins) continue;
      for (const [i, joined] of joins.entries()) {
        if (!joined) continue;
        const p = points[i ? points.length - 1 : 0]!;
        const { tx, tz } = tileAt(p.x, p.z);
        this.bayJoins.add(tileKey(tx, tz));
      }
    }
    const fallback = () => { if (!this.disposed) this.owners = fallbackIndex(data); };
    if (!tables || !this.options.lookup?.('miami/districts')) return fallback();
    void tables.districtData('miami/districts', viewIndex).then((index) => {
      if (!this.disposed && index) this.owners = index;
    });
  }

  private request(id: Name): void {
    const pending = this.loaders[id]().then(({ plan }) => {
      if (this.disposed || this.loading.get(id) !== pending) return;
      if (plan.id !== id) throw new Error('Miami district manifest mismatch');
      const district = new District(plan, { ...this.options, owners: this.owners }, this.records(id));
      this.active.set(id, district);
      district.setNight(this.night);
      this.loading.delete(id);
    }).catch((e: unknown) => {
      if (this.loading.get(id) !== pending) return;
      this.loading.delete(id);
      this.retry.set(id, performance.now() + 3000);
      console.warn('Miami district', id, e);
    });
    this.loading.set(id, pending);
  }

  /** Whether the camera wants `name` streamed in (loading or loaded). */
  wants(name: string): boolean {
    return this.wanted.has(name as Name);
  }

  /** The districts the camera wants now. */
  get wantedNames(): ReadonlySet<Name> {
    return this.wanted;
  }

  update(camera: THREE.PerspectiveCamera, left: () => number): void {
    if (!this.owners || this.disposed) return;
    const p = camera.position;
    if (p.x !== this.last.x || p.z !== this.last.z) {
      this.last.x = p.x;
      this.last.z = p.z;
      const next = wantedDistricts(this.owners, p, this.ranges, this.wanted, this.bayJoins);
      const previous = this.wanted;
      this.wanted = next;
      for (const id of previous) {
        if (next.has(id)) continue;
        this.loading.delete(id);
        this.retry.delete(id);
        this.active.get(id)?.dispose();
        this.active.delete(id);
        this.release(id);
      }
    }
    for (const id of this.wanted) {
      const active = this.active.get(id);
      if (active) active.update(camera, left);
      else if (!this.loading.has(id) && performance.now() >= (this.retry.get(id) ?? 0)) this.request(id);
    }
  }

  warmTextures(renderer: THREE.WebGPURenderer): void {
    for (const d of this.active.values()) {
      d.trees?.warmTextures(renderer);
      d.lincoln?.warmTextures(renderer);
      d.park?.warmTextures(renderer);
      d.marina?.warmTextures(renderer);
      d.rescue?.warmTextures(renderer);
    }
  }

  /** Has the first view's budgeted work finished, including its table and model reads? */
  get ready(): boolean {
    if (!this.owners || !Number.isFinite(this.last.x) || this.active.size !== this.wanted.size) return false;
    for (const district of this.active.values()) if (district.building) return false;
    return true;
  }

  /** Debug capture only. Wait for imports and table reads before draining frame work. */
  buildAll(): boolean {
    if (!this.owners || !Number.isFinite(this.last.x) || this.active.size !== this.wanted.size) return false;
    for (const d of this.active.values()) d.buildAll();
    return this.ready;
  }

  /** The prediction radius follows the player independently of the camera.
   * Only a missing tile touching the immediate 40 m ring should stop movement. */
  predict(host: ZonePostHost & ZoneMeshHost, p: Position | null): boolean {
    if (!this.owners || this.disposed) return false;
    const previous = this.predicting;
    this.predicting = p ? wantedDistricts(this.owners, p, { reach: MIAMI_PREDICT_REACH, slack: MIAMI_TILE_SLACK }, previous) : new Set();
    for (const id of previous) {
      if (this.predicting.has(id)) continue;
      this.streets.get(id)?.stopPredicting();
      this.release(id);
    }
    if (!p) return true;
    let ready = true;
    for (const id of this.predicting) {
      if (!this.records(id).predict(host, p) && wantedDistricts(this.owners, p, { reach: 40, slack: 0 }, previous).has(id)) ready = false;
    }
    return ready;
  }

  updateDraw(state: BridgeState, tick: number, angle: number): void {
    this.active.get('brickell-downtown')?.roads?.updateDraw(state, tick, angle);
  }

  setNight(value: number): void {
    this.night = value;
    for (const d of this.active.values()) d.setNight(value);
  }

  get counts() {
    return {
      loaded: [...this.active.keys()], pending: [...this.loading.keys()],
      tables: [...this.active.values()].flatMap((d) => d.streets.tables.fetched),
      predictionTables: [...this.predicting].flatMap((id) => this.streets.get(id)?.tables.fetched ?? []),
      children: [...this.active].map(([id, d]) => ({ id, count: d.group.children.length, building: d.building })),
    };
  }

  first<K extends 'lamps' | 'trees' | 'stations' | 'marina' | 'furniture' | 'heroes'>(key: K): District[K] | null {
    for (const d of this.active.values()) if (d[key]) return d[key];
    return null;
  }

  dispose(): void {
    this.disposed = true;
    this.loading.clear();
    for (const d of this.active.values()) d.dispose();
    this.active.clear();
    for (const rows of this.streets.values()) rows.dispose();
    this.streets.clear();
    this.predicting.clear();
    this.wanted.clear();
    this.retry.clear();
    this.owners = null;
  }
}
