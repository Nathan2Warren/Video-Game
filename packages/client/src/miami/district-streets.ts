import { MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK, type MiamiGroundField } from '@game/shared';
import { LampColliders, TreeColliders, type ZonePostHost } from '@game/shared/miami-lamp-physics';
import { FurnitureColliders, withOceanDriveCafes } from '@game/shared/miami-furniture-physics';
import type { ZoneMeshHost } from '@game/shared/miami-blockout-physics';
import { readMiamiFurniture, type MiamiFurnitureRecords, districtTableId, placeLincolnPosts, readMiamiLamps, readMiamiTrees, type MiamiDistrictChunk, type MiamiLampRecords, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { browserInflate, MiamiTablesClient, type MiamiTableLookup } from './miami-tables';

/** One download shared by the camera and the predicted player. A detached
 * camera never removes a solid post under the player or loads distant posts
 * into physics. The last reader out drops the decoded records too. */
export class DistrictStreets {
  readonly tables: MiamiTablesClient;
  readonly ready: Promise<void>;
  lamps?: MiamiLampRecords;
  trees?: MiamiTreeRecords;
  furniture?: MiamiFurnitureRecords;
  private cafeSolids?: MiamiFurnitureRecords;
  private solids: FurnitureColliders | null = null;
  private loaded = false;
  private disposed = false;
  private host: (ZonePostHost & ZoneMeshHost) | null = null;
  private posts: (LampColliders | TreeColliders)[] | null = null;

  /**
   * `ground`: the world session's live Miami ground the solid posts stand on (as the server's zone does), and `groundIn`
   * resolves once all its tiles are in: the records count as loaded only then, so no post is made on a waiting tile.
   */
  constructor(id: MiamiDistrictChunk, lookup: MiamiTableLookup, private readonly ground: MiamiGroundField | null = null, groundIn: Promise<void> = Promise.resolve()) {
    const tables = this.tables = new MiamiTablesClient(lookup);
    const lights = districtTableId(id, 'lamps');
    const trees = districtTableId(id, 'trees');
    this.ready = Promise.all([
      tables.districtData(lights, (f) => readMiamiLamps(f, browserInflate).then(placeLincolnPosts)),
      tables.districtData(trees, (f) => readMiamiTrees(f, browserInflate).then(placeLincolnPosts)),
      tables.districtData(districtTableId(id, 'furniture'), (f) => readMiamiFurniture(f, browserInflate)),
      groundIn,
    ]).then(([lamps, trunks, furniture]) => {
      if (this.disposed) return;
      if (lamps) this.lamps = lamps;
      if (trunks) this.trees = trunks;
      if (furniture) this.furniture = furniture;
      // South Beach's solids take Ocean Drive's café tables and hostess stands too, as the server's zone does (#1449).
      if (furniture && id === 'south-beach') this.cafeSolids = withOceanDriveCafes(furniture);
      this.loaded = true;
    });
  }

  predict(host: ZonePostHost & ZoneMeshHost, p: { x: number; z: number }): boolean {
    if (!this.loaded || this.disposed) return false;
    if (!this.posts) {
      const field = this.ground;
      this.posts = [];
      if (this.furniture) this.solids = new FurnitureColliders(this.cafeSolids ?? this.furniture, field);
      if (this.lamps) this.posts.push(new LampColliders(this.lamps, field));
      if (this.trees) this.posts.push(new TreeColliders(this.trees, field));
    }
    this.host = host;
    this.solids?.build(host, [p], 400, 40, MIAMI_PREDICT_REACH);
    this.solids?.trim(host, [p], MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK, 2);
    for (const source of this.posts) {
      source.build(host, [p], 200, 40, MIAMI_PREDICT_REACH);
      source.trim(host, [p], MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK, 2);
    }
    return true;
  }

  stopPredicting(): void {
    if (this.host) for (const source of this.posts ?? []) source.trim(this.host, [], 0);
    if (this.host) this.solids?.trim(this.host, [], 0);
    this.solids = null;
    this.host = this.posts = null;
  }

  dispose(): void {
    this.disposed = true;
    this.stopPredicting();
    this.tables.dispose();
  }
}
