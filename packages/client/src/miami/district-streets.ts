import { MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK, type PropField, type MiamiGroundField } from '@game/shared';
import { PostColliders, LampColliders, TreeColliders, type ZonePostHost } from '@game/shared/miami-lamp-physics';
import { beachFurniture, beachLamps, FurnitureColliders, withOceanDriveCafes } from '@game/shared/miami-furniture-physics';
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
  private posts: PostColliders[] | null = null;
  private lights?: ReturnType<typeof beachLamps>;
  private loose?: ReturnType<typeof beachFurniture>;

  /**
   * `ground`: the world session's live Miami ground the solid posts stand on (as the server's zone does), and `groundIn`
   * resolves once all its tiles are in: the records count as loaded only then, so no post is made on a waiting tile.
   */
  constructor(id: MiamiDistrictChunk, lookup: MiamiTableLookup, private readonly ground: MiamiGroundField | null = null, groundIn: Promise<void> = Promise.resolve(), private readonly props?: PropField) {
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
      // Use the same South Beach row ids for physics and rendering, even if only the camera is here.
      if (id === 'south-beach') {
        if (furniture) {
          this.cafeSolids = withOceanDriveCafes(furniture);
          this.loose = beachFurniture(furniture, id);
          if (props) props.streetFurniture = this.loose.props;
        }
        if (lamps) {
          this.lights = beachLamps(lamps, id);
          if (props) props.streetLights = this.lights.props;
        }
      }
      this.loaded = true;
    });
  }

  predict(host: ZonePostHost & ZoneMeshHost, p: { x: number; z: number }): boolean {
    if (!this.loaded || this.disposed) return false;
    if (!this.posts) {
      const field = this.ground;
      this.posts = [];
      if (this.furniture) this.solids = new FurnitureColliders(this.cafeSolids ?? this.furniture, field);
      if (this.loose) this.posts.push(new PostColliders(this.loose.source, field, 0.25));
      if (this.lamps) this.posts.push(new LampColliders(this.lamps, field, this.lights?.byRow));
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
    if (this.props && this.loose && this.props.streetFurniture === this.loose.props) delete this.props.streetFurniture;
    if (this.props && this.lights && this.props.streetLights === this.lights.props) delete this.props.streetLights;
    this.tables.dispose();
  }
}
