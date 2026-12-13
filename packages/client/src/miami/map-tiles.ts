import { MIAMI_CHANNEL, MIAMI_SEA, tileAt, tileKey, type Bounds, type Land, type MiamiBlockout } from '@game/shared';
import type { MiamiCrossing } from '@game/shared/miami-crossings-code';
import { disposeBake, MAP_COLOURS, type BakedMap } from '../map-bake';
import { provideCoast } from './coast';
import { viewIndex, type ViewIndex } from './district-index';
import { districtMapId, readMiamiMap, type MiamiMapData, type MiamiTableId } from '@game/shared/miami-tables';
import { browserInflate, MiamiTablesClient, type MiamiTableLookup } from './miami-tables';
import { paintMiamiLayers } from './map-layers';

type MapDetail = 'full' | 'district' | 'district-or-full';

export const MIAMI_MAP_PX = 1024;
const MAX_TILES = 6;
const DETAIL_M = 2048;

function overlaps(a: Bounds, b: Bounds, pad = 0): boolean {
  return a.east + pad > b.west && a.west - pad < b.east && a.south + pad > b.north && a.north - pad < b.south;
}

/** The map grid is independent of the 256 m residency tiles. All its edges share the same pixel lattice. */
function grid(span: number): Bounds[] {
  const tiles: Bounds[] = [];
  for (let north = MIAMI_SEA.north; north < MIAMI_CHANNEL.south; north += span) {
    for (let west = MIAMI_SEA.west; west < MIAMI_SEA.east; west += span) {
      const tile = { west, north, east: west + span, south: north + span };
      if (overlaps(tile, MIAMI_SEA) || overlaps(tile, MIAMI_CHANNEL)) tiles.push(tile);
    }
  }
  return tiles;
}

const detail = grid(DETAIL_M);
// The full region fits in six 4 m/px tiles, slightly sharper than the original 2048 px overview.
const overview = grid(DETAIL_M * 2);

export function visibleMiamiTiles(view: Bounds): Bounds[] {
  if (!overlaps(view, MIAMI_SEA) && !overlaps(view, MIAMI_CHANNEL)) return [];
  const fine = detail.filter((tile) => overlaps(tile, view));
  const visible = fine.length <= MAX_TILES ? fine : overview.filter((tile) => overlaps(tile, view));
  // Paint the centre first during a pan or zoom.
  const distance = (t: Bounds) => (t.west + t.east - view.west - view.east) ** 2 + (t.north + t.south - view.north - view.south) ** 2;
  return visible.sort((a, b) => distance(a) - distance(b));
}

/** Draw only Miami, leaving the sea transparent so a partial tile never covers the rest of the world map. */
export function bakeMiamiTile(zone: readonly Land[], area: Bounds, canvas = document.createElement('canvas')): BakedMap {
  const x0 = area.west;
  const z0 = area.north;
  const scale = MIAMI_MAP_PX / (area.east - area.west);
  const lands = zone.filter((land) => overlaps(land, area, 8)); // Include the 16 m shoreline stroke.
  canvas.width = canvas.height = MIAMI_MAP_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, x0, z0, scale };
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);
  ctx.lineJoin = 'round';
  const coast = (l: Land) => {
    ctx.beginPath();
    if (l.outline) l.outline.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    else ctx.rect(l.west, l.north, l.east - l.west, l.south - l.north);
    ctx.closePath();
  };
  // The shallows' band round every shore, then the land (the Atlantic beach in sand).
  ctx.strokeStyle = MAP_COLOURS.shore;
  ctx.lineWidth = 16;
  for (const l of lands) {
    if (l.piled) continue; // Water runs under the ferry piers. They have no band of shallows.
    coast(l);
    ctx.stroke();
  }
  for (const l of lands) {
    coast(l);
    ctx.fillStyle = l.kind === 'sand' ? MAP_COLOURS.sand : MAP_COLOURS.land;
    ctx.fill();
  }
  return { canvas, x0, z0, scale };
}

/** A street this wide (m) or more is a main road on Miami's map: drawn bolder, and over the side streets. */
const MIAMI_MAIN_STREET = 8;
/** Narrower than this (m) is a service lane or a driveway: left off the map. */
const MIAMI_SIDE_STREET = 5;

/** Reject paths wholly to one side, including their stroke. Long crossings can have both endpoints off-tile. */
function touches(tile: BakedMap, points: Float64Array, start: number, end: number, pad = 0): boolean {
  const east = tile.x0 + tile.canvas.width / tile.scale + pad;
  const south = tile.z0 + tile.canvas.height / tile.scale + pad;
  let outside = 15;
  for (let i = start; i < end; i++) {
    const x = points[2 * i]!;
    const z = points[2 * i + 1]!;
    outside &= (x < tile.x0 - pad ? 1 : x > east ? 2 : 0) | (z < tile.z0 - pad ? 4 : z > south ? 8 : 0);
    if (!outside) return true;
  }
  return false;
}

/**
 * Draws Miami's blockout onto its map image once the lazy Miami chunk has it (main.ts, on loadMiamiBlockout): parks and
 * beaches, the side streets thin, the main streets (8 m and wider) bold. Paved walks and service lanes are left off.
 */
export function drawMiamiBlockout(tile: BakedMap, d: Pick<MiamiBlockout, 'streetKind' | 'streetWidth' | 'streetStart' | 'streetXz' | 'useKind' | 'useRing' | 'useRingStart' | 'useXz'>): void {
  const ctx = tile.canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(tile.scale, 0, 0, tile.scale, -tile.x0 * tile.scale, -tile.z0 * tile.scale);
  for (let i = 0; i < d.useKind.length; i++) {
    if (!touches(tile, d.useXz, d.useRingStart[d.useRing[i]!]!, d.useRingStart[d.useRing[i + 1]!]!)) continue;
    ctx.beginPath();
    for (let r = d.useRing[i]!; r < d.useRing[i + 1]!; r++) {
      for (let v = d.useRingStart[r]!; v < d.useRingStart[r + 1]!; v++) {
        const [x, z] = [d.useXz[v * 2]!, d.useXz[v * 2 + 1]!];
        if (v === d.useRingStart[r]) ctx.moveTo(x, z);
        else ctx.lineTo(x, z);
      }
      ctx.closePath();
    }
    ctx.fillStyle = d.useKind[i] === 1 ? MAP_COLOURS.sand : MAP_COLOURS.park;
    ctx.fill('evenodd');
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const px = 1 / tile.scale;
  for (const main of [false, true]) {
    ctx.strokeStyle = main ? MAP_COLOURS.road : MAP_COLOURS.street;
    for (let i = 0; i < d.streetKind.length; i++) {
      const w = d.streetWidth[i]!;
      if (d.streetKind[i] !== 0 || w < MIAMI_SIDE_STREET || (w >= MIAMI_MAIN_STREET) !== main) continue;
      const width = Math.max(w, (main ? 1.6 : 0.8) * px);
      if (!touches(tile, d.streetXz, d.streetStart[i]!, d.streetStart[i + 1]!, width / 2)) continue;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let v = d.streetStart[i]!; v < d.streetStart[i + 1]!; v++) {
        if (v === d.streetStart[i]) ctx.moveTo(d.streetXz[v * 2]!, d.streetXz[v * 2 + 1]!);
        else ctx.lineTo(d.streetXz[v * 2]!, d.streetXz[v * 2 + 1]!);
      }
      ctx.stroke();
    }
  }
}

/**
 * Draws Miami's causeways and bridges (world/miami/crossings.ts) onto its map image: each carriageway as a road the
 * width of its deck, over a deck-coloured edge where it stands on piers or fill over the water (the city's bridges are
 * drawn the same way: deck grey under the road), so the roads between the islands read on the map.
 */
export function drawMiamiCrossings(tile: BakedMap, crossings: readonly MiamiCrossing[]): void {
  const ctx = tile.canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(tile.scale, 0, 0, tile.scale, -tile.x0 * tile.scale, -tile.z0 * tile.scale);
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  const px = 1 / tile.scale;
  const stroke = (m: MiamiCrossing, over: (s: number) => boolean) => {
    const v = m.viaduct;
    let open = false;
    ctx.beginPath();
    for (let i = 0; i < v.points.length; i++) {
      const p = v.points[i]!;
      const mid = i + 1 < v.points.length ? (v.s[i]! + v.s[i + 1]!) / 2 : v.s[i]!;
      if (!over(mid)) {
        if (open) ctx.lineTo(p.x, p.z);
        open = false;
        continue;
      }
      if (!open) ctx.moveTo(p.x, p.z);
      else ctx.lineTo(p.x, p.z);
      open = true;
    }
    ctx.stroke();
  };
  const water = (m: MiamiCrossing) => (s: number) => m.sections.some((r) => r.kind !== 'land' && s >= r.s0 && s <= r.s1);
  ctx.strokeStyle = MAP_COLOURS.bridge;
  for (const m of crossings) {
    ctx.lineWidth = Math.max(m.data.widthM + 2, 3.2 * px);
    stroke(m, water(m));
  }
  ctx.strokeStyle = MAP_COLOURS.road;
  ctx.lineCap = 'round';
  for (const m of crossings) {
    ctx.lineWidth = Math.max(m.data.widthM - 2, 1.6 * px);
    stroke(m, () => true);
  }
}

/** One cache for both map views. A pending bake always uses the latest view, even after a quick pan. */
export class MiamiMapTiles {
  private readonly crossings = provideCoast();
  private readonly cache = new Map<Bounds, BakedMap>();
  private readonly dirty = new Set<Bounds>();
  private wanted: Bounds[] = [];
  private cancel: (() => void) | null = null;

  private tables: MiamiTablesClient | null = null;
  private data: MiamiMapData | null = null;
  private owners: ViewIndex | null = null;
  private source: MiamiTableId | null = null;
  private loaded: MiamiTableId | null = null;
  private readonly painting = new Map<Bounds, Generator<void, void>>();
  private buildings = false;
  private worstSlice = 0;

  constructor(private readonly lands: readonly Land[], private blockout: MiamiBlockout | null, private readonly lookup?: MiamiTableLookup) {}

  private requestLayers(view: Bounds, detail: MapDetail): void {
    if (!this.lookup || this.source === 'miami/map') return;
    const mini = detail !== 'full';
    // Wait for the baked ownership grid, never guess a district by bounds.
    // The full map can supersede a pending minimap load at any point.
    if (mini && !this.owners && this.lookup('miami/districts')) {
      if (this.tables) return;
      const tables = this.tables = new MiamiTablesClient(this.lookup);
      void tables.districtData('miami/districts', viewIndex).then((index) => {
        if (this.tables === tables && index) this.owners = index;
      });
      return;
    }
    const { tx, tz } = tileAt((view.west + view.east) / 2, (view.north + view.south) / 2);
    const owner = mini && this.owners?.get(tileKey(tx, tz));
    // Backdrop tiles have no owner. Avoid the citywide download during the minimap startup delay.
    if (!owner && detail === 'district') return;
    const id = owner ? districtMapId(owner) : 'miami/map';
    if (this.source === id || !this.lookup(id)) return;
    this.tables?.dispose();
    this.source = id;
    const tables = this.tables = new MiamiTablesClient(this.lookup);
    void tables.load(id).then((file) => readMiamiMap(file, browserInflate)).then((data) => {
      if (this.tables !== tables) return;
      this.loaded = id;
      this.data = data;
      this.invalidate();
    }).catch((error: unknown) => {
      if (this.tables === tables) console.warn('Miami map detail unavailable', error);
    });
  }

  private invalidate(): void {
    for (const job of this.painting.values()) job.return();
    this.painting.clear();
    for (const tile of this.cache.keys()) this.dirty.add(tile);
  }

  get stats() {
    return {
      source: this.loaded, detailed: !!this.data, buildings: this.buildings, maxSliceMs: this.worstSlice, resident: this.cache.size,
      ready: this.loaded === this.source && this.wanted.length > 0 && this.wanted.every((t) => this.cache.has(t) && !this.dirty.has(t)),
    };
  }

  setBlockout(data: MiamiBlockout): void {
    if (this.blockout === data) return;
    this.blockout = data;
    if (!this.data) this.invalidate();
  }

  /** A bare tile request (false) never initiates a download. */
  images(view: Bounds, pixelsPerMetre = 0, detail: MapDetail | false = 'full'): BakedMap[] {
    const wanted = visibleMiamiTiles(view);
    if (detail && wanted.length) this.requestLayers(view, detail);
    if (this.buildings !== (pixelsPerMetre > 1)) {
      this.buildings = pixelsPerMetre > 1;
      if (this.data) this.invalidate();
    }
    this.wanted = wanted;
    const result: BakedMap[] = [];
    for (const tile of wanted) {
      const hit = this.cache.get(tile);
      if (!hit) continue;
      this.cache.delete(tile);
      this.cache.set(tile, hit);
      result.push(hit);
    }
    if (!this.cancel && (result.length < wanted.length || wanted.some((t) => this.dirty.has(t)))) {
      // Only this draw can queue work. No callback chain filling every tile in one frame.
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(this.bakeNext, { timeout: 100 });
        this.cancel = () => cancelIdleCallback(id);
      } else {
        const id = setTimeout(this.bakeNext, 0);
        this.cancel = () => clearTimeout(id);
      }
    }
    return result;
  }

  private readonly bakeNext = (): void => {
    this.cancel = null;
    const tile = this.wanted.find((t) => !this.cache.has(t)) ?? this.wanted.find((t) => this.dirty.has(t));
    if (!tile) return;
    const start = performance.now();
    const prior = this.cache.get(tile);
    if (!prior && this.cache.size >= MAX_TILES) {
      // Every visible hit was touched above. The least recently used entry is outside this view.
      const [oldest, bitmap] = this.cache.entries().next().value!;
      this.painting.get(oldest)?.return();
      this.painting.delete(oldest);
      disposeBake(bitmap);
      this.cache.delete(oldest);
      this.dirty.delete(oldest);
    }
    let job = this.painting.get(tile);
    if (!job) {
      const image = bakeMiamiTile(this.lands, tile, prior?.canvas);
      this.cache.set(tile, image);
      if (this.data) {
        job = paintMiamiLayers(image, this.data, this.buildings);
        this.painting.set(tile, job);
      } else if (this.blockout) drawMiamiBlockout(image, this.blockout);
    }
    let finished = !job;
    if (job) {
      while (performance.now() - start < 5) {
        if (job.next().done) {
          finished = true;
          break;
        }
      }
    }
    if (finished) {
      drawMiamiCrossings(this.cache.get(tile)!, this.crossings);
      this.painting.delete(tile);
      this.dirty.delete(tile);
    } else this.dirty.add(tile);
    this.worstSlice = Math.max(this.worstSlice, performance.now() - start);
  };

  pause(): void {
    this.cancel?.();
    this.cancel = null;
    this.wanted.length = 0;
  }

  clear(): void {
    this.pause();
    this.invalidate();
    this.tables?.dispose();
    this.tables = null;
    this.source = this.loaded = null;
    this.owners = null;
    this.data = null;
    for (const image of this.cache.values()) disposeBake(image);
    this.cache.clear();
    this.dirty.clear();
  }
}
