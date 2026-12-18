import { readRoadGraph, type RoadGraph } from '@game/shared/miami-roads';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { inflateRaw } from 'node:zlib';
import { liveGroundField, withMiamiGround, type BlockLayout, type LiveGroundField } from '@game/shared';
import { readDistrictIndex, type ViewIndex, MiamiGroundStore, readMiamiBathymetry, readMiamiFurniture, placeLincolnPosts, readMiamiLamps, readMiamiTable, readMiamiTrees, type Inflate, type MiamiFurnitureRecords, type MiamiLampRecords, type MiamiTreeRecords, type MiamiTableEntry, type MiamiTableFile, type MiamiTableId } from '@game/shared/miami-tables';

/** About what a ground collider's triangle takes of Rapier's heap (measured: 118k triangles of Miami's ground, 14.8 MB). */
const RAPIER_BYTES_PER_TRIANGLE = 80;
/** How far Rapier's heap is grown ahead at a time for the ground's colliders, and how near what they take may come first. */
const GROUND_HEAP_STEP = 8 * 2 ** 20;
const GROUND_HEAP_MARGIN = 2 * 2 ** 20;

/** zlib's raw inflate on libuv's pool (a table's sections). */
export const inflate: Inflate = (bytes) => new Promise((done, fail) => inflateRaw(bytes, (error, out) => (error ? fail(error) : done(new Uint8Array(out.buffer, out.byteOffset, out.byteLength)))));

/**
 * Real Miami's data tables on the server (#1551, docs/miami/ARCHITECTURE.md section 2 "Data tables"): one loader a
 * process, made by the game server and passed to every room (online-ready rule 1: no module-level state), so a table is
 * read and decoded at most once a process and every room shares it. Nothing is read at start-up or by the warm-up's
 * rooms (they get none): a table loads the first time a room's Miami zone wakes and asks for it, with async file I/O
 * between ticks (zlib's inflate runs on libuv's pool). Files come from the built assets on disk (the manifest's
 * `miami` ids, under STATIC_DIR's game-assets/ in the production image, or dist-assets/ in development), never over HTTP.
 */
export class MiamiTables {
  private manifest: Promise<Record<string, MiamiTableEntry>> | null = null;
  private readonly files = new Map<MiamiTableId, Promise<MiamiTableFile>>();
  private roads: Promise<RoadGraph> | null = null;
  private readonly roadOwners = new Set<object>();

  /** Share the immutable columns only while at least one room is awake. A failed or
   * cancelled load cannot evict the next generation. No indexing runs in a tick. */
  holdRoads(owner: object): Promise<RoadGraph> {
    this.roadOwners.add(owner);
    if (!this.roads) {
      const load = this.load('miami/roads');
      const roads = load.then((file) => readRoadGraph(file, inflate));
      this.roads = roads;
      void roads.catch(() => { if (this.roads === roads) this.roads = null; });
    }
    return this.roads;
  }

  releaseRoads(owner: object): void {
    this.roadOwners.delete(owner);
    if (!this.roadOwners.size) this.roads = null;
  }

  private bed: Promise<void> | null = null;
  private ground: Promise<MiamiGroundStore> | null = null;
  /**
   * Miami's ground for every room of the process (#1338): its tiles are the ground store's, decoded round the players of
   * every room's zone (game-server.ts gives the rooms' layout it: withMiamiGround). Every tile waits (pending) until the
   * table is in; without the table, none does: the datum.
   */
  readonly groundField: LiveGroundField = liveGroundField();
  private readonly layouts = new WeakMap<BlockLayout, BlockLayout>();

  /** `layout` with Miami's lands on the process's ground field (one copy a layout, shared by every room: Room's constructor). */
  onGround(layout: BlockLayout): BlockLayout {
    let on = this.layouts.get(layout);
    if (!on) this.layouts.set(layout, (on = withMiamiGround(layout, this.groundField)));
    return on;
  }
  private owners: Promise<ViewIndex> | null = null;

  districts(): Promise<ViewIndex> {
    this.owners ??= this.load('miami/districts').then((file) => readDistrictIndex(file, inflate));
    this.owners.catch(() => (this.owners = null));
    return this.owners;
  }

  private lampRecords: Promise<MiamiLampRecords> | null = null;
  private treeRecords: Promise<MiamiTreeRecords> | null = null;
  private furnitureRecords: Promise<MiamiFurnitureRecords> | null = null;
  /** Bytes of Rapier's heap the rooms' ground colliders take, about (made ahead or standing), and how far it's been grown ahead. */
  private groundHeapLive = 0;
  private groundHeapGrown = 0;
  /** Times it was grown ahead (tests, the perf readout). */
  groundHeapGrows = 0;

  /**
   * The process's ledger of Rapier's heap for Miami's ground colliders (one WebAssembly heap a process, every room's
   * world in it): told the triangles each zone's ground meshes made (and let go), it grows the heap by GROUND_HEAP_STEP
   * whenever what they'll take nears what it has grown to. Rapier grows its memory a 64 KB page at a time and V8 runs a
   * full GC for every grow (perf:miami: ~9 a second while two rooms' ground filled, ticks to 15-20 ms); one step ahead
   * is one. Called between ticks (ZoneGroundMeshes makes a tile's meshes there).
   */
  groundHeap(physics: { reserveHeap(bytes: number): void }, triangles: number): void {
    this.groundHeapLive = Math.max(0, this.groundHeapLive + triangles * RAPIER_BYTES_PER_TRIANGLE);
    if (triangles <= 0 || this.groundHeapLive < this.groundHeapGrown - GROUND_HEAP_MARGIN) return;
    // (One block the size of all they'll take and a step more: a block of a step alone would sit in the last one's free
    // space while the colliders it was for are still to be made, and grow nothing.)
    const target = this.groundHeapLive + GROUND_HEAP_STEP;
    physics.reserveHeap(target);
    this.groundHeapGrown = target;
    this.groundHeapGrows++;
  }
  /** Tables read and decoded so far (tests: once a process, however many rooms). */
  reads = 0;

  /** `dir` holds manifest.json and the built tables (game-assets/ or dist-assets/). */
  constructor(readonly dir: string) {}

  private entries(): Promise<Record<string, MiamiTableEntry>> {
    if (this.manifest) return this.manifest;
    const pending = readFile(join(this.dir, 'manifest.json'), 'utf8').then(
      (text) => (JSON.parse(text) as { miami?: Record<string, MiamiTableEntry> }).miami ?? {},
    );
    this.manifest = pending;
    // Let the next wake retry a failed read or parse, without invalidating a newer shared manifest.
    pending.catch(() => {
      if (this.manifest === pending) this.manifest = null;
    });
    return pending;
  }

  /** Whether the build has the table (a build without Miami's data, or before `pnpm assets`, has none). */
  async has(id: MiamiTableId): Promise<boolean> {
    return !!(await this.entries())[id];
  }

  /** A table by its manifest id: read once a process, then shared. Rejects if the build lacks it. */
  load(id: MiamiTableId): Promise<MiamiTableFile> {
    let p = this.files.get(id);
    if (!p) {
      p = this.entries().then(async (entries) => {
        const entry = entries[id];
        if (!entry) throw new Error(`Miami table ${id} is not in the asset manifest (run pnpm assets)`);
        const file = readMiamiTable(await readFile(join(this.dir, entry.file)));
        if (file.schemaVersion !== entry.schemaVersion || file.sourceSha256 !== entry.sourceSha256) throw new Error(`Miami table ${id} doesn't match its manifest entry`);
        this.reads++;
        return file;
      });
      // A failed read may be retried (a later wake asks again).
      p.catch(() => this.files.delete(id));
      this.files.set(id, p);
    }
    return p;
  }

  /** One survey per process, first requested by a waking zone. Keep only the inflated centimetres (~1.25 MiB). */
  bathymetry(): Promise<void> {
    if (!this.bed) {
      this.bed = this.load('miami/bathymetry')
        .then((file) => readMiamiBathymetry(file, inflate))
        .then((survey) => { this.groundField.bathymetry = survey; })
        .finally(() => this.files.delete('miami/bathymetry'));
      this.bed.catch(() => { this.bed = null; }); // A later wake can retry.
    }
    return this.bed;
  }

  /** The real ground's tiles (miami/ground), as one store every room's zone holds tiles in. */
  groundStore(): Promise<MiamiGroundStore> {
    if (!this.ground) {
      this.groundField.pending = () => true;
      this.ground = this.load('miami/ground').then((file) => new MiamiGroundStore(file, inflate, this.groundField));
      this.ground.catch(() => {
        this.ground = null;
        // A build without the table (or a failed read): Miami on the datum, nothing waiting for heights.
        this.groundField.pending = () => false;
      });
    }
    return this.ground;
  }

  /** The street lights (miami/lamps, #1440), decoded once a process (~14k records, a few hundred KB) and shared. */
  lamps(): Promise<MiamiLampRecords> {
    this.lampRecords ??= this.load('miami/lamps').then((file) => readMiamiLamps(file, inflate).then(placeLincolnPosts));
    this.lampRecords.catch(() => (this.lampRecords = null));
    return this.lampRecords;
  }

  /** The street trees (miami/trees, #1445), decoded once a process (~30k records) and shared. */
  trees(): Promise<MiamiTreeRecords> {
    this.treeRecords ??= this.load('miami/trees').then((file) => readMiamiTrees(file, inflate).then(placeLincolnPosts));
    this.treeRecords.catch(() => (this.treeRecords = null));
    return this.treeRecords;
  }

  /** The small street furniture (miami/furniture, #1442), decoded once a process (~37k records, ~0.8 MB) and shared. */
  furniture(): Promise<MiamiFurnitureRecords> {
    this.furnitureRecords ??= this.load('miami/furniture').then((file) => readMiamiFurniture(file, inflate));
    this.furnitureRecords.catch(() => (this.furnitureRecords = null));
    return this.furnitureRecords;
  }
}

/**
 * Where the built tables are: STATIC_DIR's game-assets/ (the production image: the client's dist copied to ./public),
 * else the repo's dist-assets/ (development, tests), else null (no build: Miami has its datum ground).
 */
export function miamiTablesDir(staticDir: string | undefined): string | null {
  const candidates = [staticDir && join(resolve(staticDir), 'game-assets'), resolve(import.meta.dirname, '../../../dist-assets')];
  for (const c of candidates) if (c && existsSync(join(c, 'manifest.json'))) return c;
  return null;
}
