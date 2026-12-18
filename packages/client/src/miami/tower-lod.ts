import { MIAMI_TILE, tileOf, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import type { TowerEntry } from '@game/shared/miami-towers';
import { withSyncPipelines } from '../async-pipelines';
import { PROFILES } from '../quality';
import type { MiamiFar } from './miami-far';
import type { PodiumContext } from './podium-view';
import type { CrownLight } from './crown-light';
import { bakeTowers } from './tower-massing';
import type { TowerSource, TowerTile } from './tower-source';

type Bake = ReturnType<typeof bakeTowers>;
type Batch = Extract<ReturnType<Bake['next']>, { done: true }>['value'];
interface District {
  entries: Map<number, TowerEntry>;
  tiles: Map<number, TowerTile>;
  job?: Bake;
  batch?: Batch;
  ready: boolean;
}

/** One batch per canonical district, one table per streamed chunk. Only publish a
 * tile to the near/mid kit once the distant material and both maps are ready. */
export class TowerLod implements TowerSource {
  private readonly districts = new Map<string, District>();
  private readonly groups = new Map<string, Map<string, number[]>>();
  private readonly byTile = new Map<number, District>();
  readonly index: ReadonlyMap<string, number>;
  private readonly skyline: { x: number; z: number }[] = [];
  private readonly shown = new Set<number>();
  private readonly cuts = new Set<number>();

  constructor(private readonly d: MiamiBlockout, private readonly field: MiamiGroundField | null,
      private readonly ctx: PodiumContext, private readonly crown: CrownLight,
      private readonly renderer: object, private readonly proxy: Pick<MiamiFar, 'group' | 'replaceTower'>,
      private readonly source: () => TowerSource, private readonly refresh: (key: number) => void) {
    this.index = new Map(d.ids.map((id, b) => [id, b]));
    for (const [key, slot] of d.tileDistrict) {
      const { id, chunk } = d.districts[slot]!;
      const name = chunk.slice('miami-'.length);
      if (id === 'brickell' || id === 'downtown') {
        const { tx, tz } = tileOf(key);
        this.skyline.push({ x: tx * MIAMI_TILE, z: tz * MIAMI_TILE });
      }
      const group = this.groups.get(name) ?? new Map<string, number[]>();
      this.groups.set(name, group);
      (group.get(id) ?? group.set(id, []).get(id)!).push(key);
    }
  }

  /** Watson Island sees the mainland skyline well before it needs any of the street furniture.
   * Extend only the tower table's reach across the bay. Never wake a neighbouring street district. */
  private acrossBay(eye: { x: number; z: number }) {
    const profile = PROFILES[this.ctx.tier];
    const keep = profile.miamiSkyline + (this.districts.has('brickell') ? profile.miamiDistrict.slack : 0);
    return this.skyline.some(({ x, z }) => {
      const dx = Math.max(0, x - eye.x, eye.x - x - MIAMI_TILE);
      const dz = Math.max(0, z - eye.z, eye.z - z - MIAMI_TILE);
      return dx * dx + dz * dz <= keep * keep;
    });
  }

  sync(wanted: ReadonlySet<string>, eye?: { x: number; z: number }): void {
    for (const [chunk, group] of this.groups) {
      if (!wanted.has(chunk) && !(group.has('brickell') && eye && this.acrossBay(eye))) {
        for (const id of group.keys()) {
          const district = this.districts.get(id);
          if (district) this.drop(id, district);
        }
        continue;
      }
      let table: TowerSource | undefined;
      for (const [id, keys] of group) {
        if (this.districts.has(id)) continue;
        const district: District = { entries: new Map(), tiles: new Map(), ready: false };
        this.districts.set(id, district);
        table ??= this.source();
        void this.load(id, district, keys, table).catch((e: unknown) => this.failed(id, district, e));
      }
    }
  }

  private async load(id: string, district: District, keys: number[], source: TowerSource) {
    const tiles = await Promise.all(keys.map((key) => source.tile(key)));
    if (this.districts.get(id) !== district) return;
    for (const [i, tile] of tiles.entries()) {
      if (!tile.entries.length) continue;
      district.tiles.set(keys[i]!, tile);
      for (const entry of tile.entries) {
        const b = this.index.get(entry.id);
        if (b !== undefined) district.entries.set(b, entry);
      }
    }
    if (!district.entries.size) {
      district.ready = true;
      return;
    }
    district.job = bakeTowers(this.d, this.field, id, district.entries, PROFILES[this.ctx.tier], this.ctx.kit.night, this.crown);
  }

  private failed(id: string, district: District, e: unknown) {
    if (this.districts.get(id) !== district) return;
    delete district.job;
    district.batch?.dispose();
    delete district.batch;
    district.ready = true;
    console.warn('Miami tower batch failed, retaining blockout', id, e);
  }

  /** A generator step is one bake operation, including the final atlas and geometry upload preparation. */
  step(budget: number): boolean {
    const end = performance.now() + budget;
    let done = true;
    for (const [id, district] of this.districts) {
      while (district.job && performance.now() < end) {
        try {
          const result = withSyncPipelines(this.renderer, () => district.job!.next());
          if (!result.done) continue;
          delete district.job;
          district.batch = result.value;
          const compiled = this.ctx.compile?.(result.value.mesh);
          if (compiled) void compiled.then(() => this.publish(id, district), (e: unknown) => this.failed(id, district, e));
          else this.publish(id, district);
        } catch (e) {
          this.failed(id, district, e);
        }
      }
      if (!district.ready) done = false;
    }
    return done;
  }

  private publish(id: string, district: District) {
    if (this.districts.get(id) !== district) return;
    const batch = district.batch!;
    const profile = PROFILES[this.ctx.tier];
    // Squeezed layers bypass the camera's far cull. Allow for the district's full span
    // on the far side of the nearest streamed tile.
    this.ctx.detail?.add(batch.mesh, profile.miamiSkyline + profile.miamiDistrict.slack + batch.mesh.geometry.boundingSphere!.radius * 2);
    this.proxy.group.add(batch.mesh);
    for (const [b, entry] of district.entries) {
      this.proxy.replaceTower(b, true);
      this.crown.add(entry);
      if (this.cuts.has(b)) batch.set(b, -1);
    }
    district.ready = true;
    for (const key of district.tiles.keys()) {
      this.byTile.set(key, district);
      this.refresh(key);
    }
  }

  tile(key: number): TowerTile {
    return this.byTile.get(key)?.tiles.get(key) ?? { entries: [] };
  }

  show(b: number, shown: boolean) {
    if (shown) this.shown.add(b);
    else this.shown.delete(b);
    this.byTile.get(this.d.buildingTile[b]!)?.batch?.set(b, this.cuts.has(b) ? -1 : shown ? 1 : 0);
  }

  cut(b: number, cut: boolean) {
    if (cut) this.cuts.add(b);
    else this.cuts.delete(b);
    this.show(b, this.shown.has(b));
  }

  private drop(id: string, district: District, closing = false) {
    this.districts.delete(id);
    delete district.job;
    if (!district.batch) return;
    if (district.ready) this.ctx.detail?.remove(district.batch.mesh);
    district.batch.dispose();
    if (!district.ready) return;
    for (const [b, entry] of district.entries) {
      this.shown.delete(b);
      this.proxy.replaceTower(b, false);
      this.crown.free(entry);
    }
    for (const key of district.tiles.keys()) {
      this.byTile.delete(key);
      if (!closing) this.refresh(key);
    }
  }

  dispose() {
    for (const [id, district] of this.districts) this.drop(id, district, true);
    this.shown.clear();
    this.cuts.clear();
  }
}
