import { MIAMI_ORIGIN, type MiamiBlockout } from '@game/shared';
import {
  KIT_TYPES,
  MIAMI_KIT_OUTLINE_COLUMNS,
  MiamiKitTable,
  STRINGS_COLUMN,
  WHOLE_TABLE,
  columnView,
  findSection,
  readStrings,
  sectionData,
  type KitType,
  type MiamiKit,
} from '@game/shared/miami-tables';
import { browserInflate, MiamiTablesClient, type MiamiTableLookup } from './miami-tables';
import { screenToWorld, type MapView } from '../map-math';

/**
 * `?kitmap` (#1348, MI7): the full map colours every real Miami footprint by its kit type (the `miami/kit` table), with
 * a legend and, under the pointer (or a tap), the footprint's id, type, variant, era and the rule that chose it. A
 * building part the blockout draws as its own prism (a tower in a podium) is coloured and hovered as that part. A
 * debugging view for the classifier: map-ui.ts imports this module dynamically only when the flag is set, so nothing
 * of it (nor the outlines table it fetches) is in the first download or loads without the flag. Owned by the map and
 * torn down with it (the world session).
 */

/** One colour per kit type, in KIT_TYPES order: neighbours that are easy to confuse get far-apart hues. */
export const KIT_MAP_COLOURS: Readonly<Record<KitType, string>> = {
  landmark: '#ffc107',
  shed: '#9e9e9e',
  sliver: '#ffffff',
  'deco-lowrise': '#f8bbd0',
  mimo: '#00e5c0',
  'condo-slab': '#1976d2',
  'office-midrise': '#7e57c2',
  'glass-tower': '#4fc3f7',
  house: '#8bc34a',
  'retail-strip': '#ff7043',
  'big-box': '#c62828',
  'gas-station': '#fff59d',
  'parking-garage': '#8d6e63',
  industrial: '#212121',
  'port-shed': '#1a237e',
  civic: '#e040fb',
};

const CSS = `
.kitmap-legend{position:absolute;right:calc(env(safe-area-inset-right) + 12px);top:calc(env(safe-area-inset-top) + 58px);background:rgba(5,14,20,.82);border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:8px 10px;font:600 12px system-ui,sans-serif;line-height:18px;pointer-events:none;max-height:calc(100% - 150px);overflow:hidden}
.kitmap-legend b{display:block;font-size:13px;margin-bottom:4px;letter-spacing:.06em}
.kitmap-legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:6px;vertical-align:-2px;border:1px solid rgba(0,0,0,.4)}
.kitmap-legend span{opacity:.65;margin-left:6px;font-weight:400}
.kitmap-tip{position:absolute;pointer-events:none;background:rgba(5,14,20,.92);border:1px solid rgba(255,255,255,.4);border-radius:6px;padding:6px 8px;font:500 12px system-ui,sans-serif;line-height:17px;white-space:nowrap;display:none;z-index:2}
.kitmap-tip b{font-weight:700}
`;

/** Hover lookup bucket size (m). */
const CELL = 64;

interface Shape {
  readonly id: string;
  readonly type: KitType;
  /** World x, z pairs. */
  readonly ring: Float64Array;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

function inside(ring: Float64Array, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const zi = ring[i + 1]!;
    const zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((ring[j]! - ring[i]!) * (z - zi)) / (zj - zi) + ring[i]!) hit = !hit;
  }
  return hit;
}

export class KitMapOverlay {
  private readonly tables: MiamiTablesClient;
  private readonly style = document.createElement('style');
  private readonly legend = document.createElement('div');
  private readonly tip = document.createElement('div');
  private readonly cleanups: (() => void)[] = [];
  private kit: MiamiKitTable | null = null;
  /** Footprints the blockout lacks (packet-local outlines moved to the world here). */
  private extra: Shape[] = [];
  private blockout: MiamiBlockout | null = null;
  private paths: Map<KitType, Path2D> | null = null;
  private readonly grid = new Map<string, Shape[]>();
  private disposed = false;
  private pointer: { x: number; y: number } | null = null;
  /** The id under the pointer (window.__game.map.kitMap.hovered, for tests). */
  hovered: string | null = null;
  /** Set once both tables are read (or failed: then `error`). */
  ready = false;
  error: string | null = null;

  constructor(
    lookup: MiamiTableLookup,
    host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly viewOf: () => MapView,
  ) {
    this.tables = new MiamiTablesClient(lookup);
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.legend.className = 'kitmap-legend';
    this.legend.textContent = 'Kit types: loading…';
    this.tip.className = 'kitmap-tip';
    host.append(this.legend, this.tip);
    const move = (e: PointerEvent): void => {
      const r = this.canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.probe();
    };
    const leave = (): void => {
      this.pointer = null;
      this.probe();
    };
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerdown', move);
    this.canvas.addEventListener('pointerleave', leave);
    this.cleanups.push(() => {
      this.canvas.removeEventListener('pointermove', move);
      this.canvas.removeEventListener('pointerdown', move);
      this.canvas.removeEventListener('pointerleave', leave);
    });
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [kitFile, outFile] = await Promise.all([this.tables.load('miami/kit'), this.tables.load('miami/kit-outlines')]);
      const kit = await MiamiKitTable.read(kitFile, browserInflate);
      const col = async (i: number) => {
        const s = findSection(outFile, WHOLE_TABLE, WHOLE_TABLE, i);
        if (!s) throw new Error(`kit outlines: no column ${i}`);
        return columnView(MIAMI_KIT_OUTLINE_COLUMNS[i]!.type, await sectionData(outFile, s, browserInflate), outFile.records);
      };
      const strSection = findSection(outFile, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN);
      const strings = strSection ? readStrings(await sectionData(outFile, strSection, browserInflate)) : [];
      const idCol = (await col(0)) as Uint32Array;
      const line = (await col(1)) as { offsets: Uint32Array; points: Float32Array };
      if (this.disposed) return;
      const extra: Shape[] = [];
      for (let i = 0; i < outFile.records; i++) {
        const id = strings[idCol[i]!]!;
        const k = kit.get(id);
        if (!k) continue;
        const a = line.offsets[i]!;
        const b = line.offsets[i + 1]!;
        const ring = new Float64Array((b - a) * 2);
        for (let p = a; p < b; p++) {
          ring[(p - a) * 2] = line.points[p * 2]! + MIAMI_ORIGIN.x;
          ring[(p - a) * 2 + 1] = line.points[p * 2 + 1]! + MIAMI_ORIGIN.z;
        }
        extra.push(this.shape(id, k.type, ring));
      }
      this.kit = kit;
      this.extra = extra;
      this.rebuild();
      this.ready = true;
    } catch (e) {
      if (this.disposed) return;
      this.error = String(e);
      this.legend.textContent = 'Kit types: unavailable in this build';
    }
  }

  /** The blockout holds most footprints' outlines; it arrives when the Miami view first loads. */
  setBlockout(d: MiamiBlockout | null): void {
    if (d === this.blockout) return;
    this.blockout = d;
    this.rebuild();
  }

  private shape(id: string, type: KitType, ring: Float64Array): Shape {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      z0 = Math.min(z0, ring[i + 1]!);
      z1 = Math.max(z1, ring[i + 1]!);
    }
    return { id, type, ring, x0, z0, x1, z1 };
  }

  private rebuild(): void {
    const kit = this.kit;
    if (!kit || this.disposed) return;
    const shapes: Shape[] = [...this.extra];
    const d = this.blockout;
    if (d) {
      for (let b = 0; b < d.ids.length; b++) {
        const id = d.ids[b]!;
        if (!kit.get(id)) continue;
        // Every prism's outline: the base in the building's type, each part prism in its own part's (a glass tower
        // standing in a podium shows as one), hovered by the part's id.
        const first = d.buildingPrism[b]!;
        for (let p = first; p < d.buildingPrism[b + 1]!; p++) {
          const part = kit.partAt(id, p - first);
          const k = kit.prismKit(id, p - first)!;
          const r = d.prismRing[p]!;
          const ring = d.xz.slice(d.ringStart[r]! * 2, d.ringStart[r + 1]! * 2);
          shapes.push(this.shape(part ?? id, k.type, ring));
        }
      }
    }
    this.grid.clear();
    const paths = new Map<KitType, Path2D>();
    const counts = new Map<KitType, Set<string>>();
    for (const s of shapes) {
      let path = paths.get(s.type);
      if (!path) paths.set(s.type, (path = new Path2D()));
      path.moveTo(s.ring[0]!, s.ring[1]!);
      for (let i = 2; i < s.ring.length; i += 2) path.lineTo(s.ring[i]!, s.ring[i + 1]!);
      path.closePath();
      let seen = counts.get(s.type);
      if (!seen) counts.set(s.type, (seen = new Set()));
      seen.add(s.id);
      for (let gx = Math.floor(s.x0 / CELL); gx <= Math.floor(s.x1 / CELL); gx++) {
        for (let gz = Math.floor(s.z0 / CELL); gz <= Math.floor(s.z1 / CELL); gz++) {
          const key = `${gx},${gz}`;
          const list = this.grid.get(key);
          if (list) list.push(s);
          else this.grid.set(key, [s]);
        }
      }
    }
    this.paths = paths;
    this.legend.textContent = '';
    const title = document.createElement('b');
    title.textContent = 'KIT TYPES';
    this.legend.append(title);
    for (const t of KIT_TYPES) {
      const row = document.createElement('div');
      const sw = document.createElement('i');
      sw.style.background = KIT_MAP_COLOURS[t];
      const n = document.createElement('span');
      n.textContent = String(counts.get(t)?.size ?? 0);
      row.append(sw, t, n);
      this.legend.append(row);
    }
    if (!d) {
      const note = document.createElement('div');
      note.textContent = '(blockout not loaded yet)';
      this.legend.append(note);
    }
    this.probe();
  }

  /** The footprint under a world point (the smallest when they overlap: a part over its podium). */
  at(x: number, z: number): { id: string; kit: MiamiKit } | null {
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list || !this.kit) return null;
    let best: Shape | null = null;
    let bestArea = Infinity;
    for (const s of list) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1 || !inside(s.ring, x, z)) continue;
      const area = (s.x1 - s.x0) * (s.z1 - s.z0);
      if (area < bestArea) { best = s; bestArea = area; }
    }
    const kit = best && this.kit.get(best.id);
    return best && kit ? { id: best.id, kit } : null;
  }

  private probe(): void {
    const p = this.pointer;
    const hit = p ? this.at(...this.worldOf(p)) : null;
    this.hovered = hit?.id ?? null;
    if (!hit || !p) {
      this.tip.style.display = 'none';
      return;
    }
    const k = hit.kit;
    this.tip.textContent = '';
    const head = document.createElement('b');
    head.textContent = k.type + (k.variant ? ` · ${k.variant}` : '');
    const lines = [`era ${k.era}`, `rule ${k.rule}`, hit.id];
    this.tip.append(head, ...lines.flatMap((l) => [document.createElement('br'), l]));
    this.tip.style.display = 'block';
    const w = this.canvas.clientWidth;
    this.tip.style.left = `${Math.min(p.x + 14, w - 220)}px`;
    this.tip.style.top = `${p.y + 14}px`;
  }

  private worldOf(p: { x: number; y: number }): [number, number] {
    const at = screenToWorld(this.viewOf(), this.canvas.clientWidth, this.canvas.clientHeight, p.x, p.y);
    return [at.x, at.z];
  }

  /** Fills every footprint in its type's colour over the map (called by drawFull with the map's CSS-pixel transform set). */
  draw(c: CanvasRenderingContext2D, v: MapView, w: number, h: number): void {
    const paths = this.paths;
    if (!paths) return;
    c.save();
    c.translate(w / 2 - v.cx * v.scale, h / 2 - v.cz * v.scale);
    c.scale(v.scale, v.scale);
    c.globalAlpha = 0.92;
    for (const t of KIT_TYPES) {
      const path = paths.get(t);
      if (!path) continue;
      c.fillStyle = KIT_MAP_COLOURS[t];
      c.fill(path);
    }
    if (v.scale > 1.5) {
      c.globalAlpha = 0.5;
      c.lineWidth = 1 / v.scale;
      c.strokeStyle = '#000';
      for (const path of paths.values()) c.stroke(path);
    }
    c.restore();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const f of this.cleanups) f();
    this.legend.remove();
    this.tip.remove();
    this.style.remove();
    this.tables.dispose();
    this.paths = null;
    this.extra = [];
    this.grid.clear();
    this.kit = null;
    this.blockout = null;
  }
}
