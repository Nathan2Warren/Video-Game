import * as THREE from 'three/webgpu';
import { HERO_DISTRICTS, type HeroDistrict, type HeroEntry } from '@game/shared/miami-hero-records';
import { MIAMI_TILE, tileCentre, type FacadeShape } from '@game/shared/miami-heroes';
import { BuildPause } from './build-pause';
import { DecoHeroesView, type DecoContext, type DecoHeroesOptions } from './deco-heroes-view';

interface Resident {
  view?: DecoHeroesView;
  afterLod?: (() => void) | undefined;
  ready: Promise<void>;
  error?: string;
}

function districtOptions(entries: readonly HeroEntry[], preview: boolean, pause: () => Promise<void>): DecoHeroesOptions {
  const footprints = new Map(entries.map(({ footprint }) => [footprint.id, footprint]));
  const tileById = new Map(entries.map(({ record, tile }) => [record.buildingId, tile]));
  const records = entries.map(({ record }) => record);
  // tools/miami/deco-shots.mjs can substitute a work in progress on the same footprint.
  if (import.meta.env.DEV && preview) {
    const extra = (globalThis as { __decoRecords?: FacadeShape[] }).__decoRecords;
    if (Array.isArray(extra)) for (const r of extra) {
      const i = records.findIndex((s) => s.key === r.key || s.buildingId === r.buildingId);
      if (i >= 0) records[i] = r;
      else records.push(r);
    }
  }
  return { records, tileById, footprints: async () => footprints, pause };
}

/** Demand-load the district containing a nearby hero. Only the baked grid decides who owns a record. */
export class HeroDistricts {
  readonly group = new THREE.Group();
  private readonly residents = new Map<HeroDistrict, Resident>();
  private readonly districts;
  private disposed = false;
  /** The builds' pauses: each frame lets them on, and buildAll drops them. */
  private readonly pauses: BuildPause;
  private inFlight = 0;

  constructor(
    private readonly ctx: DecoContext,
    sources: readonly HeroDistrict[] = HERO_DISTRICTS,
    private readonly track?: (work: Promise<void>) => void,
    pauses = new BuildPause(),
    /** The ground the hotels stand on (Miami's live field), or none (the datum). */
    private readonly groundY?: (x: number, z: number) => number,
    private readonly finish?: (group: THREE.Group, entries: readonly HeroEntry[]) => (() => void) | undefined,
  ) {
    this.pauses = pauses;
    this.group.name = 'miami-hero-districts';
    this.districts = sources.map((source) => ({ source, centres: source.tiles.map(tileCentre) }));
  }

  update(x: number, z: number): void {
    if (this.disposed) return;
    this.pauses.frame();
    for (const { source, centres } of this.districts) {
      const current = this.residents.get(source);
      const radius = (this.ctx.tier === 'low' ? 800 : 1200) + (current ? 300 : 0);
      let wanted = false;
      for (const c of centres) {
        const dx = Math.max(0, Math.abs(c.x - x) - MIAMI_TILE / 2);
        const dz = Math.max(0, Math.abs(c.z - z) - MIAMI_TILE / 2);
        if (dx * dx + dz * dz < radius * radius) {
          wanted = true;
          break;
        }
      }
      if (!wanted) {
        current?.view?.dispose();
        this.residents.delete(source);
      } else if (current) {
        current.view?.update(x, z);
        current.afterLod?.();
      } else {
        const resident: Resident = { ready: Promise.resolve() };
        this.residents.set(source, resident);
        resident.ready = this.build(source, resident);
        // A district can be resident long before its hotels are in range.
        // Register each real load, including returns, never an empty ready snapshot.
        this.track?.(resident.ready);
      }
    }
  }

  private async build(source: HeroDistrict, current: Resident): Promise<void> {
    // A rapid return can create a different resident while the first request is in flight.
    this.inFlight++;
    try {
      const entries = await source.load();
      if (this.residents.get(source) !== current) return;
      const view = new DecoHeroesView(this.ctx, { ...districtOptions(entries, source === this.districts[0]?.source, this.pauses.wait), ...(this.groundY ? { groundY: this.groundY } : {}) });
      current.view = view;
      this.group.add(view.group);
      await view.ready;
      if (this.residents.get(source) === current && this.finish) {
        current.afterLod = this.finish(view.group, entries);
        current.afterLod?.();
      }
    } catch (error) {
      current.error = String(error);
      console.warn('Miami hero district failed to load', source.id, error);
    } finally {
      if (--this.inFlight === 0) this.pauses.rush(false);
    }
  }

  /** True while a district's hotels are loading or building. */
  get building(): boolean {
    return this.inFlight > 0;
  }

  /**
   * Debug capture only: the builds in flight run on without pausing (what they read and compile is still awaited), so a
   * caller polling District.buildAll isn't waiting on a hundred timer turns between software-rendered frames.
   */
  buildAll(): void {
    if (this.inFlight > 0) this.pauses.rush(true);
  }

  get ready(): Promise<unknown> {
    return Promise.all([...this.residents.values()].map((r) => r.ready));
  }

  get heroes(): number {
    let n = 0;
    for (const r of this.residents.values()) n += r.view?.heroes ?? 0;
    return n;
  }

  get drawCalls(): number {
    let n = 0;
    for (const r of this.residents.values()) n += r.view?.drawCalls ?? 0;
    return n;
  }

  get problems(): string[] {
    return [...this.residents.values()].flatMap((r) => r.error ? [r.error] : r.view?.problems ?? []);
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.residents.values()) r.view?.dispose();
    this.residents.clear();
    this.group.clear();
    this.group.removeFromParent();
  }
}
