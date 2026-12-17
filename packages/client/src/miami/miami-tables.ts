import { type LiveGroundField } from '@game/shared';
import { MiamiGroundStore, readMiamiBathymetry, readMiamiTable, type Inflate, type MiamiTableEntry, type MiamiTableFile, type MiamiTableId } from '@game/shared/miami-tables';

/** A table's manifest entry and its URL (AssetLibrary.miamiTable), or null when the build has none. */
export type MiamiTableLookup = (id: MiamiTableId) => { url: string; entry: MiamiTableEntry } | null;

/** Raw deflate in the browser: the platform's DecompressionStream (no inflate library in the bundle). */
export const browserInflate: Inflate = async (bytes) => {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/**
 * Real Miami's data tables on the client (#1551): in the lazy Miami chunk only (miami-view.ts makes one; nothing of it is
 * in the first download), fetched by manifest id from game-assets/ (content-hashed, served immutable) the first time
 * something asks, decoded once, and dropped with the view (leaving Miami or the room frees them; a late fetch is ignored).
 */
export class MiamiTablesClient {
  private readonly files = new Map<MiamiTableId, Promise<MiamiTableFile>>();
  private ground: MiamiGroundStore | null = null;
  private groundLoad: Promise<MiamiGroundStore | null> | null = null;
  /** Every ground tile decoded (or the build has no ground table): what the view's whole-Miami builds wait for. */
  private groundAll: Promise<void> | null = null;
  /** Set once groundAll has settled. */
  groundDone = false;
  private readonly lifetime = new AbortController();

  private get disposed(): boolean {
    return this.lifetime.signal.aborted;
  }

  /** Table ids fetched so far (__game.miami.tables). */
  readonly fetched: MiamiTableId[] = [];

  /**
   * `field`: the world session's live ground field (ground.ts liveGroundField), which the ground store fills with every
   * tile (#1338: the drawn ground, massing, far proxy and dressing are built for all of Miami at once, ~10 MB decoded) and
   * the prediction world stands on; put back to waiting when the view goes. Without one, the store keeps its own maps.
   */
  constructor(
    private readonly lookup: MiamiTableLookup,
    private readonly fetchImpl: (url: string, options: { signal: AbortSignal }) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }> = (url, options) => fetch(url, options),
    private readonly inflate: Inflate = browserInflate,
    private readonly field: LiveGroundField | null = null,
  ) {}

  /** A table by manifest id: fetched and read once. Rejects when the build lacks it or after dispose. */
  load(id: MiamiTableId): Promise<MiamiTableFile> {
    const { signal } = this.lifetime;
    if (signal.aborted) return Promise.reject(signal.reason);
    let p = this.files.get(id);
    if (!p) {
      const found = this.lookup(id);
      p = !found
        ? Promise.reject(new Error(`Miami table ${id} is not in the asset manifest`))
        : this.fetchImpl(found.url, { signal })
            .then(async (res) => {
              signal.throwIfAborted();
              if (!res.ok) throw new Error(`Miami table ${id}: HTTP error`);
              const bytes = await res.arrayBuffer();
              signal.throwIfAborted();
              const file = readMiamiTable(new Uint8Array(bytes));
              if (file.schemaVersion !== found.entry.schemaVersion || file.sourceSha256 !== found.entry.sourceSha256) throw new Error(`Miami table ${id} doesn't match its manifest entry`);
              this.fetched.push(id);
              return file;
            });
      this.files.set(id, p);
    }
    return p;
  }

  /** An advertised district file may not have reached the edge yet. Keep the
   * prediction hold until the file decodes, or the session hold times out.
   * A source checkout without an asset manifest never takes this path. */
  async districtData<T>(id: MiamiTableId, decode: (file: MiamiTableFile) => Promise<T>): Promise<T | undefined> {
    if (!this.lookup(id)) return undefined;
    let delay = 500;
    while (!this.disposed) {
      try {
        const rows = await decode(await this.load(id));
        return this.disposed ? undefined : rows;
      } catch (e) {
        if (this.disposed) return undefined;
        if (delay === 500) console.warn('Retrying Miami district data', id, e);
        this.files.delete(id);
        const i = this.fetched.indexOf(id);
        if (i >= 0) this.fetched.splice(i, 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 5000);
      }
    }
    return undefined;
  }

  /** The real ground's store (miami/ground), or null when the build has no ground table. */
  groundStore(): Promise<MiamiGroundStore | null> {
    if (this.disposed) return Promise.resolve(null);
    this.groundLoad ??= this.load('miami/ground').then(
      (file) => (this.disposed ? null : (this.ground = new MiamiGroundStore(file, this.inflate, this.field ?? undefined))),
      (error: unknown) => {
        if (this.disposed) return null;
        console.warn('Miami ground table', error);
        // No heights to wait for: Miami on the datum.
        if (this.field) this.field.pending = () => false;
        return null;
      },
    );
    return this.groundLoad;
  }

  /** The view and prediction share the field. A late decode must not write into the next view's field. */
  private async loadBed(): Promise<void> {
    if (!this.field || this.disposed) return;
    const survey = await this.districtData('miami/bathymetry', (file) => readMiamiBathymetry(file, this.inflate));
    this.files.delete('miami/bathymetry');
    if (!this.disposed && survey) this.field.bathymetry = survey;
  }

  /** The bed and every ground tile must be in before the view bakes its meshes. */
  groundEverywhere(): Promise<void> {
    this.groundAll ??= Promise.all([
      this.loadBed(),
      this.groundStore().then((store) => (store && !this.disposed ? store.want(this, store.keys()) : undefined)).catch((error: unknown) => {
        if (this.disposed) return;
        console.warn('Miami ground tiles', error);
        if (this.field) this.field.pending = () => false;
      }),
    ]).then(() => { this.groundDone = true; });
    return this.groundAll;
  }

  /** The ground tiles in the field now (heights by tileKey), or null before the table is in. */
  get groundField(): MiamiGroundStore['field'] | null {
    return this.ground?.field ?? null;
  }

  /** What's loaded (the debug readout). */
  get counts(): { fetched: readonly string[]; groundTiles: number } {
    return { fetched: [...this.fetched], groundTiles: this.ground?.size ?? 0 };
  }

  /** Drops every table and decoded tile (the view's dispose). */
  dispose(): void {
    this.lifetime.abort(new Error('Miami tables were dropped'));
    this.ground?.release(this);
    this.ground = null;
    this.groundAll = null;
    // The session's field stays (the prediction world holds it), empty and waiting until a view fills it again.
    if (this.field) {
      this.field.bathymetry = null;
      this.field.tiles.clear();
      this.field.leaves.clear();
      this.field.pending = () => true;
    }
    this.groundLoad = null; // A fulfilled promise also retains the store and its compressed table.
    this.files.clear();
    this.fetched.length = 0;
  }
}
