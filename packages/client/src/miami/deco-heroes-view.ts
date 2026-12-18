import { isTowerKitHero } from '@game/shared';
import { soundScape } from './soundscape';
import { trimHeroDraw } from './hero-visibility';
import type { AssetLibrary } from '../assets';
import * as THREE from 'three/webgpu';
import { attribute, color, cos, dot, exp, float, fract, max, mix, normalWorld, positionWorld, reflectVector, smoothstep, texture, uniform, uv, varying, vec2, vec3, vertexColor } from 'three/tsl';
import { legacySignPower } from '@game/shared/miami-venue-fronts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { checkFacade, OCEAN_DRIVE_HEROES, placeFacade, placeFootprint, tileCentre, type FacadeShape } from '@game/shared/miami-heroes';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { DecoBuilder, DECO_EXTRA, DECO_SLOTS, VILLA_SLOTS, FACE_GLOW, WASH_PERCENT, FLOOD_MIN, FLOOD_STOREY_ZERO, FLOOD_STEPS, FLOOD_SHOP, PLAIN_ATLAS, SHOP_LIT, type DecoAtlas, type DecoCar, type DecoPalm, type DecoPart, type DecoSignArt, type DecoSlot } from './deco-kit';
import { PALM_DISTANT_MODEL, PALM_FAR_MODEL, PALM_MODEL } from '../props';
import { toFloatGeometry } from '../car-fleet';

/**
 * The parked car a record's site may stand (SiteItem 'car'): the game's own traffic sedan (car-styles.ts; every tier
 * already draws it in traffic, so it is no new download), its paint the material that takes the record's colour.
 */
export const HERO_CAR_MODEL = 'traffic-sedan';
export const HERO_CAR_PAINT = 'Sedan_Body';

/**
 * Real Miami's hero hotels (docs/MIAMI-ISLAND.md MI5, docs/miami/facades.md): every facade record in
 * assets/miami/facades/*.json built on its footprint. Each district shares one sign texture and one set
 * of materials, each owner tile has independent bounds and detail. The grid is baked offline with hero-footprints.
 *
 * Neon is emissive, never a light. By day the tubes read as coloured glass and signs as painted channel letters; at night
 * they glow in their own colour, with additive halo cards on every tier (and bloom on Medium and High). A share of windows light up at night (the record's litShare), the ground
 * floor's café or bar glows, and light pools under canopies and porches.
 */

/** A hero's footprint as hero-footprints.json has it (buildings.json's, copied; packet-local until placed). */
export interface HeroFootprint {
  id: string;
  outline: [number, number][];
  roofM: number;
}

/** What the view borrows from the city kit (kit/kit-view.ts `Kit`): its surfaces and its night uniform. Not ours to free. */
export interface DecoKitSource {
  material(name: string): THREE.Material;
  readonly night: THREE.UniformNode<'float', number>;
}

/** Where the palm model comes from (the AssetLibrary: models are shared, never ours to free). */
export interface DecoModelSource extends Partial<Pick<AssetLibrary, 'material' | 'setMaps' | 'setTexture' | 'releaseTexture'>> {
  has(id: string): boolean;
  gltf(id: string, lod?: number): Promise<{ scene: THREE.Object3D }>;
}

export interface DecoContext {
  groundField?: import('@game/shared').MiamiGroundField | null;
  roomTick?: () => number;
  kit: DecoKitSource;
  /** The game's models (for the site's palms: the city's own palm). Absent: no palms. */
  models?: DecoModelSource | null;
  /** The quality tier (the settings object's): Low gets halo cards (no bloom) and drops detail past 150 m. */
  tier: 'low' | 'medium' | 'high';
  bloom: boolean;
  /**
   * Builds an object's shaders off the frame (the renderer's compileAsync against the world scene and camera): the
   * heroes' meshes join the scene only after it, so their first draw doesn't compile them. Absent (tests): they join at once.
   */
  compile?: (object: THREE.Object3D) => Promise<unknown>;
}

export interface DecoHeroesOptions {
  records: readonly FacadeShape[];
  tileById?: ReadonlyMap<string, number>;
  footprints?: (ids: readonly string[]) => Promise<Map<string, HeroFootprint>>;
  groundY?: (x: number, z: number) => number;
  /** Paints signs on a canvas (default when there's a DOM). Off: a plain stand-in texture (tests). */
  canvas?: boolean;
  /** Waits between slices so a build never holds one frame long (default: a macrotask; the game's: build-pause.ts). */
  pause?: () => Promise<void>;
}

// Test tools can ask for the complete inventory. The game requests only a resident district.
export async function loadFacadeRecords(): Promise<FacadeShape[]> {
  return (await Promise.all(HERO_DISTRICTS.map((d) => d.load()))).flat().map((e) => e.record);
}

export async function loadHeroFootprints(ids: readonly string[]): Promise<Map<string, HeroFootprint>> {
  const want = new Set(ids);
  const entries = (await Promise.all(HERO_DISTRICTS.map((d) => d.load()))).flat();
  return new Map(entries.filter((e) => want.has(e.footprint.id)).map((e) => [e.footprint.id, e.footprint]));
}

/** Detail (frames, rails, furniture, rooftop units) drawn within this far of a hero (m). */
const DETAIL_RANGE = { low: 150, medium: 300, high: 450 } as const;
const ATLAS = 1024;
const OCEAN_DRIVE_KEYS = new Set(OCEAN_DRIVE_HEROES.map((h) => h.key));

/** Atlas items that are not signs: the white patch, the bar, the spot and a blank cell (a dropped sign maps there). */
const FIXED_ITEMS = 4;
/** The smallest the signs are shrunk to before one is dropped instead. */
const MIN_SIGN_SCALE = 0.3;

/**
 * How an atlas's items were placed: a rect per item in atlas pixels (x, y, w, h as placed; null: dropped), whether it
 * was turned a quarter (a tall sign lies on its side, so the fins' long strips pack as rows), and the signs' scale.
 */
export interface AtlasLayout {
  rects: ([number, number, number, number] | null)[];
  turned: boolean[];
  scale: number;
  /** Items that didn't fit even at MIN_SIGN_SCALE (their signs are left out). */
  dropped: number[];
}

/**
 * The sign atlas: a white patch for tubes, a soft bar and spot for halos and light pools, and each sign's lettering.
 * One canvas texture for a district's heroes (1024 px, grown to 2048 x 1024 or 2048 px when their signs need it). Signs are collected while the heroes build (each gets a provisional uv
 * rect: u in [2 id, 2 id + 1]), then packed largest first and painted, and the neon and halo uvs remapped (`remap`).
 * A tall sign (a fin's) is packed on its side. If they don't fit they are all shrunk (to MIN_SIGN_SCALE at most); a sign that still doesn't fit is left out (its
 * quads map to a blank cell and the alpha test drops them) and named in `dropped`, so one sign too many never costs the
 * other heroes theirs.
 */
export class SignAtlas implements DecoAtlas {
  readonly white: [number, number] = [0.5, 0.5];
  readonly bar: [number, number, number, number] = [2, 0, 3, 1];
  readonly spot: [number, number, number, number] = [4, 0, 5, 1];
  private readonly items: { w: number; h: number; text?: string; paint: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void }[] = [];
  /** Signs already asked for, by art and size (a fin's two flanks share one). */
  private readonly ids = new Map<string, number>();
  /** Final uv rect per item, once laid out, and whether it lies on its side. */
  private rects: [number, number, number, number][] = [];
  private turned: boolean[] = [];
  /** The signs left out (their text), once laid out. */
  readonly dropped: string[] = [];
  /** The canvas's size in px, once laid out: `size` square, grown to 2x1 and then 2x2 of it while the signs don't fit. */
  width: number;
  height: number;

  constructor(private readonly size = ATLAS) {
    this.width = this.height = size;
    // Big enough that the tubes' texel stays white (and opaque) down the mip chain.
    this.items.push({
      w: 32,
      h: 32,
      paint: (g, x, y, w, h) => {
        g.fillStyle = '#fff';
        g.fillRect(x, y, w, h);
      },
    });
    this.items.push({ w: 256, h: 64, paint: (g, x, y) => paintBar(g, x, y) });
    this.items.push({ w: 128, h: 128, paint: (g, x, y) => paintSpot(g, x, y) });
    // Left transparent.
    this.items.push({ w: 8, h: 8, paint: () => {} });
  }

  /** Signs asked for so far. */
  get signs(): number {
    return this.items.length - FIXED_ITEMS;
  }

  sign(art: DecoSignArt, wM: number, hM: number): [number, number, number, number] {
    // Up to 90 px a metre, no side over 960 px.
    const density = Math.min(90, art.pixelsPerM ?? 90);
    let pw = Math.max(16, wM * density);
    let ph = Math.max(16, hM * density);
    const k = Math.min(1, 960 / Math.max(pw, ph));
    pw = Math.round(pw * k);
    ph = Math.round(ph * k);
    const key = `${art.text}|${art.colour}|${art.style}|${art.glow}|${art.vertical}|${art.panel}|${art.day}|${art.tube}|${art.script}|${pw}x${ph}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.items.length;
      this.ids.set(key, id);
      this.items.push({ w: pw, h: ph, text: art.text, paint: (g, x, y, w, h) => paintSign(g, art, x, y, w, h) });
    }
    return [2 * id, 0, 2 * id + 1, 1];
  }

  /**
   * A flat patch of `hex`, painted as a sign's letter face is (PAINT_ALPHA: unlit by day, lit at night): a neon tube
   * with a day colour maps to its middle. 32 px, like the white patch, so it holds its colour down the mip chain.
   */
  swatch(hex: string): [number, number] {
    const key = `swatch|${hex}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.items.length;
      this.ids.set(key, id);
      this.items.push({
        w: 32,
        h: 32,
        text: `swatch ${hex}`,
        paint: (g, x, y, w, h) => {
          g.fillStyle = hexRgba(hex, PAINT_ALPHA);
          g.fillRect(x, y, w, h);
        },
      });
    }
    return [2 * id + 0.5, 0.5];
  }

  /** Places every item (no canvas needed): see the class comment. Sets the uv rects `remap` uses. */
  layout(): AtlasLayout {
    const items = this.items.map((it): [number, number] => [it.w, it.h]);
    // The smallest canvas that holds every sign at full size: one district's heroes fit 1024 px until about eight
    // hotels' signs (Ocean Drive's), then 2048 x 1024 (8 MB, not 16); past 2048 px square they shrink, then drop.
    const S = this.size;
    let out!: AtlasLayout;
    for (const [w, h] of [[S, S], [2 * S, S], [2 * S, 2 * S]] as const) {
      out = layoutAtlas(items, FIXED_ITEMS, w, h);
      [this.width, this.height] = [w, h];
      if (out.scale === 1 && !out.dropped.length) break;
    }
    const blank = out.rects[FIXED_ITEMS - 1]!;
    const [W, H] = [this.width, this.height];
    this.rects = out.rects.map((r) => {
      const [x, y, w, h] = r ?? blank;
      // Inset half a texel so filtering never reaches the neighbour.
      return [(x + 0.5) / W, 1 - (y + h - 0.5) / H, (x + w - 0.5) / W, 1 - (y + 0.5) / H];
    });
    this.turned = out.turned;
    this.dropped.length = 0;
    for (const i of out.dropped) this.dropped.push(this.items[i]!.text ?? `item ${i}`);
    return out;
  }

  /** Lays out and paints every item onto a new canvas. */
  bake(): HTMLCanvasElement {
    const out = this.layout();
    if (out.scale < 1) console.warn(`deco signs: atlas shrunk to ${Math.round(out.scale * 100)}%`);
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const g = canvas.getContext('2d')!;
    out.rects.forEach((r, i) => {
      if (!r) return;
      if (!out.turned[i]) return this.items[i]!.paint(g, r[0], r[1], r[2], r[3]);
      // On its side: the art's top runs down the rect's left edge (art (px, py) lands at (x + py, y + w - px)).
      g.save();
      g.setTransform(0, -1, 1, 0, r[0], r[1] + r[3]);
      this.items[i]!.paint(g, 0, 0, r[3], r[2]);
      g.restore();
    });
    return canvas;
  }

  /** Maps a part's provisional uvs onto the laid-out atlas. */
  remap(uvs: Float32Array): void {
    for (let i = 0; i < uvs.length; i += 2) {
      const id = Math.min(this.rects.length - 1, Math.max(0, Math.floor(uvs[i]! / 2)));
      const r = this.rects[id]!;
      const lu = uvs[i]! - 2 * id;
      const lv = uvs[i + 1]!;
      if (this.turned[id]) {
        uvs[i] = r[0] + (r[2] - r[0]) * (1 - lv);
        uvs[i + 1] = r[1] + (r[3] - r[1]) * lu;
      } else {
        uvs[i] = r[0] + (r[2] - r[0]) * lu;
        uvs[i + 1] = r[1] + (r[3] - r[1]) * lv;
      }
    }
  }
}

/**
 * Lays items (w, h px) out in a `size` x `height` canvas: the first `fixed` at full size, the rest (signs; a tall one on its side,
 * so the long strips stack as rows instead of fighting for the full height) shrunk together until
 * they all fit, down to MIN_SIGN_SCALE; past that the signs that still don't fit are dropped (null), largest first.
 */
export function layoutAtlas(given: readonly (readonly [number, number])[], fixed: number, size = ATLAS, height = size): AtlasLayout {
  const turned = given.map(([w, h], i) => i >= fixed && h > w);
  const sizes = given.map(([w, h], i): [number, number] => (turned[i] ? [h, w] : [w, h]));
  const big = (i: number) => Math.max(sizes[i]![0], sizes[i]![1]);
  // Largest first, the fixed items among them (put first, the spot's square split the full-width rows the fins need).
  const order = [...sizes.keys()].sort((a, b) => big(b) - big(a) || a - b);
  const at = (scale: number) => order.map((i): [number, number] => (i < fixed ? [sizes[i]![0], sizes[i]![1]] : [Math.ceil(sizes[i]![0] * scale), Math.ceil(sizes[i]![1] * scale)]));
  let scale = 1;
  for (;;) {
    const items = at(scale);
    let placed = packGuillotine(items, size, height);
    // A guillotine cut can split usable space across two adjacent gaps. Try maximal empty
    // rectangles once before growing the district texture or shrinking any lettering.
    if (scale === 1 && placed.includes(null) && items.reduce((area, [w, h]) => area + (w + 4) * (h + 4), 0) <= size * height) {
      placed = packRects(items, size, height, 'maximal');
    }
    if (placed.every((r) => r !== null)) return { rects: unorder(order, placed), turned, scale, dropped: [] };
    if (scale * 0.85 < MIN_SIGN_SCALE) break;
    scale *= 0.85;
  }
  // Still too many at the smallest: drop the largest sign that didn't fit (or, if only a fixed item missed, the largest
  // sign), one at a time, until the rest do.
  const smallest = new Map(at(scale).map((wh, k) => [order[k]!, wh]));
  const kept = [...order];
  for (;;) {
    const placed = packGuillotine(kept.map((i) => smallest.get(i)!), size, height);
    const missed = kept.filter((_, k) => placed[k] === null);
    if (!missed.length) {
      const rects: ([number, number, number, number] | null)[] = sizes.map(() => null);
      kept.forEach((i, k) => (rects[i] = placed[k]!));
      return { rects, turned, scale, dropped: order.filter((i) => !kept.includes(i)) };
    }
    // kept is in size order: the first sign is the largest.
    const victim = missed.find((i) => i >= fixed) ?? kept.find((i) => i >= fixed);
    if (victim === undefined) throw new Error('deco signs: the atlas is too small for its fixed items');
    kept.splice(kept.indexOf(victim), 1);
  }
}

function unorder<T>(order: readonly number[], placed: readonly T[]): T[] {
  const out: T[] = [];
  order.forEach((i, k) => (out[i] = placed[k]!));
  return out;
}

type AtlasRect = [x: number, y: number, width: number, height: number];

/** Places rects (w, h) in a `size` x `height` canvas with a 4 px gutter, in the order given; null for any that don't fit. */
export function packGuillotine(sizes: readonly (readonly [number, number])[], size = ATLAS, height = size): (AtlasRect | null)[] {
  return packRects(sizes, size, height, 'guillotine');
}

/** Maximal rectangles can overlap, so remove the occupied area from every gap it touches.
 * Keep all four possible strips, discarding duplicates and gaps contained in another. */
function subtractSign(free: AtlasRect[], left: number, top: number, right: number, bottom: number): AtlasRect[] {
  const gaps: AtlasRect[] = [];
  for (const box of free) {
    const [x, y, w, h] = box;
    if (x >= right || y >= bottom || x + w <= left || y + h <= top) {
      gaps.push(box);
      continue;
    }
    if (x < left) gaps.push([x, y, left - x, h]);
    if (y < top) gaps.push([x, y, w, top - y]);
    if (x + w > right) gaps.push([right, y, x + w - right, h]);
    if (y + h > bottom) gaps.push([x, bottom, w, y + h - bottom]);
  }
  // The blank patch is the smallest item at 8 px, plus 4 px of padding.
  return gaps.filter(([x, y, w, h], i) => {
    if (w < 12 || h < 12) return false;
    return !gaps.some(([a, b, width, height], j) => {
      if (width === w && height === h) return j < i && a === x && b === y;
      return a <= x && b <= y && a + width >= x + w && b + height >= y + h;
    });
  });
}

function packRects(sizes: readonly (readonly [number, number])[], size: number, height: number, mode: 'guillotine' | 'maximal'): (AtlasRect | null)[] {
  let free: AtlasRect[] = [[0, 0, size, height]];
  const out: (AtlasRect | null)[] = [];
  for (const [w, h] of sizes) {
    const [gw, gh] = [w + 4, h + 4];
    let best = -1;
    let score = Infinity;
    free.forEach(([, , fw, fh], i) => {
      if (fw >= gw && fh >= gh && Math.min(fw - gw, fh - gh) < score) {
        score = Math.min(fw - gw, fh - gh);
        best = i;
      }
    });
    if (best < 0) {
      out.push(null);
      continue;
    }
    const [fx, fy, fw, fh] = free[best]!;
    out.push([fx + 2, fy + 2, w, h]);
    if (mode === 'maximal') {
      free = subtractSign(free, fx, fy, fx + gw, fy + gh);
      continue;
    }
    free.splice(best, 1);
    // Split so the larger leftover stays whole.
    if (fw - gw > fh - gh) free.push([fx + gw, fy, fw - gw, fh], [fx, fy + gh, gw, fh - gh]);
    else free.push([fx, fy + gh, fw, fh - gh], [fx + gw, fy, fw - gw, gh]);
    free = free.filter(([, , a, b]) => a > 8 && b > 8);
  }
  return out;
}

/** A soft bar: gaussian across, fading at the ends (neon tube halos). */
function paintBar(g: CanvasRenderingContext2D, x0: number, y0: number): void {
  const img = g.createImageData(256, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 256; x++) {
      const ay = Math.exp(-(((y - 31.5) / 14) ** 2));
      const ax = Math.min(1, x / 40, (255 - x) / 40);
      const v = Math.round(255 * ay * Math.max(0, ax));
      img.data.set([v, v, v, 255], (y * 256 + x) * 4);
    }
  g.putImageData(img, x0, y0);
}

/** A soft round spot with no rim (light pools, sign halos). */
function paintSpot(g: CanvasRenderingContext2D, x0: number, y0: number): void {
  const s = g.createImageData(128, 128);
  // Its radius squared (px): 64, the spot fills the square.
  const R2 = 64 * 64;
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const r2 = ((x - 63.5) ** 2 + (y - 63.5) ** 2) / R2;
      const v = Math.round((255 * Math.max(0, Math.exp(-r2 * 4) - Math.exp(-4))) / (1 - Math.exp(-4)));
      s.data.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  g.putImageData(s, x0, y0);
}

const FONT = (px: number) => `800 ${px}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;

/**
 * Lettering into a cell. The alpha carries what glows (neonMaterial): channel letters are painted in their day colour
 * at PAINT_ALPHA (their faces light at night), the neon tube round each letter at full alpha (it glows by day a little
 * too), and a panel at PANEL_ALPHA (never lit). What glows does so in the vertex colour: the sign's neon.
 */
function paintSign(g: CanvasRenderingContext2D, art: DecoSignArt, x: number, y: number, w: number, h: number): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const paint = (hex: string) => hexRgba(hex, PAINT_ALPHA);
  if (art.style === 'panel') {
    g.fillStyle = hexRgba(art.panel, PANEL_ALPHA);
    g.fillRect(x, y, w, h);
  }
  const text = art.text.toUpperCase();
  const script = (px: number) => `italic 600 ${px}px "Georgia", "Times New Roman", serif`;
  const glyph = (ch: string, cx: number, cy: number, px: number, maxW: number, font = FONT) => {
    g.font = font(px);
    const m = g.measureText(ch).width;
    if (m > maxW) {
      px = Math.floor((px * maxW) / m);
      g.font = font(px);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.fillStyle = paint(art.day);
    g.fillText(ch, cx, cy);
    if (art.glow > 0 && art.tube) {
      // The tube: the neon's own colour (opaque: it is what lights), a little paler down its middle.
      g.strokeStyle = art.colour;
      g.lineWidth = Math.max(2, px * (art.script ? 0.04 : 0.075));
      g.strokeText(ch, cx, cy);
      g.strokeStyle = mixHex(art.colour, '#ffffff', 0.35);
      g.lineWidth = Math.max(1, px * (art.script ? 0.015 : 0.025));
      g.strokeText(ch, cx, cy);
    }
  };
  if (art.script) {
    const split = text.indexOf(' ');
    glyph(text.slice(0, split), x + w * 0.295, y + h * 0.55, h * 0.94, w * 0.56, script);
    glyph(text.slice(split + 1), x + w * 0.785, y + h * 0.55, h * 0.62, w * 0.39);
  } else if (art.vertical) {
    const letters = [...text.replace(/\s+/g, '')];
    const pitch = h / Math.max(1, letters.length);
    // As big as the widest letter allows: stacked letters fill the blade (a fin's name reads from down the street).
    g.font = FONT(100);
    const widest = Math.max(1, ...letters.map((ch) => g.measureText(ch).width));
    const px = Math.floor(Math.min((100 * w * 0.9) / widest, pitch * 0.86));
    letters.forEach((ch, i) => glyph(ch, x + w / 2, y + pitch * (i + 0.5), px, w * 0.9));
  } else {
    g.font = FONT(100);
    g.letterSpacing = '4px';
    const m = g.measureText(text).width;
    const px = Math.floor(Math.min(h * 0.78, (100 * w * 0.92) / Math.max(1, m)));
    glyph(text, x + w / 2, y + h / 2 + px * 0.04, px, w * 0.94);
    g.letterSpacing = '0px';
  }
  g.restore();
}

/** Alpha of a sign's letters' paint (lit at night as channel letters' faces) and of a panel behind them (never lit): both above the material's alpha test, below its tube mask. */
const PAINT_ALPHA = 0.8;
const PANEL_ALPHA = 0.6;

function hexRgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function mixHex(a: string, b: string, k: number): string {
  const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)];
  const c = (sh: number) => Math.round(((x >> sh) & 255) * (1 - k) + ((y >> sh) & 255) * k);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/** Metres one repeat of the kit's stucco set covers (assets/materials/materials.json `stucco.tile`). */
const STUCCO_TILE = 2.5;
/** The stucco colour map's mean (linear): its grain is measured against it. */
const STUCCO_MEAN = 0.66;
/** The warm bounce's strength (a fraction of the wall's own colour). */
const BOUNCE = 0.7;
/**
 * The stucco's own bounce, stronger than the decks': under AgX at the day's exposure a white wall in shade came out a
 * cool 190 grey and in the sun about 228, so painted white read as grey concrete. The warm fill lifts the shade to a
 * warm off-white and the sun to nearly white, without touching the shadows' direction (it is emissive: no light).
 */
const STUCCO_BOUNCE = 1.1;
/** How much of the sky's image light a hero's wall takes (the rest of its view is street, sand and the building opposite). */
const SKY_SEEN = 0.5;
/**
 * The night's uplight wash on the stucco at the foot of a wall (a fraction of the wall's own colour, emissive): bright
 * enough that the stucco reads as floodlit paint, not dead grey, and well under the shopfronts and neon.
 */
const WASH = 0.26;

/**
 * The heroes' stucco: the city kit's stucco set (its maps, shared, not ours), tinted by the vertex colour that carries
 * the record's paint and the kit's baked shading (grime, the shadow under ledges, per-face jitter), and made to read at
 * street distance (MI5 review: by day the heroes read as flat, cool, untextured massing):
 *
 * - the grain is boosted (the set's own is about 7% and averages away in the mips by 20 m), and a second, coarse sample
 *   of the same map (one repeat in 12 m) mottles the paint the way sun and rain weather it, which survives distance;
 * - a warm bounce: Ocean Drive's sunlit pavement and sand throw warm light into the shaded fronts (the east faces are in
 *   shade from noon), where the sky's blue image light alone turned cream walls blue-grey. It is emissive by day only,
 *   strongest on faces turned down and sideways, about a tenth of the wall's own colour: no light, no shadow.
 *
 * - at night an uplight wash: Ocean Drive's fronts are floodlit from the pavement. Emissive (no light, no shadow), in
 *   each hotel's wash colour (the vertex attribute `wash`: a warm white tinted by its neon, deco-kit.ts washOf),
 *   strongest at the foot of the wall and fading up it, with a long faint tail so the upper storeys aren't dead grey;
 *   undersides (eyebrows, canopies) catch more of it, tops less, as light from below does.
 *
 * One material for every hero (the wall slot's single draw). Without the set's maps (tests, a build with no assets) it is
 * the flat tint. `ground` is the heroes' ground height (the wash fades up from it).
 */
function stuccoMaterial(base: THREE.Material, night: THREE.UniformNode<'float', number>, ground = 0): THREE.MeshStandardNodeMaterial {
  const src = base as THREE.MeshStandardNodeMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  m.name = 'deco-stucco';
  let paint: THREE.Node<'vec3'> = vec3(1, 1, 1);
  if (src.map) {
    const fine = dot(texture(src.map, uv().div(STUCCO_TILE)).rgb, vec3(1 / 3)).div(STUCCO_MEAN);
    const coarse = dot(texture(src.map, uv().div(STUCCO_TILE * 4.8).add(vec2(0.37, 0.61))).rgb, vec3(1 / 3)).div(STUCCO_MEAN);
    // Grain at 1.25x the set's, mottling at 0.75x its contrast over 12 m; both about their mean so the paint keeps its value.
    const grain = fine.sub(1).mul(1.25).add(1);
    const mottle = coarse.sub(1).mul(0.6).add(1);
    paint = vec3(grain.mul(mottle).clamp(0.55, 1.3));
    if (src.normalMap) {
      m.normalMap = src.normalMap;
      m.normalScale.set(1.4, 1.4);
    }
  }
  // A wall on a street sees half the sky: the image light treats the lower half as more sky, so cut it (aoNode only
  // scales indirect light; the sun is untouched) and give the lower half back as the warm bounce off the pavement.
  m.aoNode = float(SKY_SEEN);
  const facing = float(0.75).sub(normalWorld.y.mul(0.25));
  const bounce = vertexColor().mul(paint).mul(color(0xffdcb0)).mul(max(facing, 0.4)).mul(float(1).sub(night)).mul(STUCCO_BOUNCE);
  const wash = attribute<'vec4'>('wash', 'vec4');
  // Restore the original 1/255 increments at the vertex, including on streets sharing this material.
  const code = wash.a.mul(255);
  const flood = varying(code.greaterThan(FLOOD_MIN - 0.5).select(float(1), float(0)));
  const strength = varying(code.mul(255 / WASH_PERCENT).round().div(255));
  const h = positionWorld.y.sub(ground).max(0);
  const fade = exp(h.div(-4)).mul(0.65).add(exp(h.div(-14)).mul(0.35));
  const below = float(1).sub(normalWorld.y.mul(0.6));
  const uplight = vertexColor().mul(paint).mul(wash.rgb).mul(strength).mul(fade).mul(below).mul(night).mul(WASH);
  // Light catches the fascia and the underside of each projecting ledge,
  // with a dimmer band across the bedroom windows between storeys.
  const level = code.sub(FLOOD_STOREY_ZERO).div(FLOOD_STEPS);
  const edge = cos(level.mul(2 * Math.PI)).mul(0.5).add(0.5);
  const pier = cos(uv().x.mul(1.5)).mul(0.5).add(0.5).pow(3);
  const ledge = edge.pow(5).mul(1.08).add(0.12).add(pier.mul(0.15));
  const canopy = float(1).sub(smoothstep(0.0, 0.42, level.abs())).mul(0.9);
  const spill = wash.rgb.mul(ledge.add(canopy)).mul(below).mul(paint)
    .mul(vertexColor().mul(0.7).add(0.3)).mul(night);
  // Reduce the neutral sky fill on floodlit plaster so the coloured wash stays saturated.
  m.colorNode = paint.mul(float(1).sub(flood.mul(night).mul(0.96)));
  m.emissiveNode = bounce.add(mix(uplight, spill, flood));
  return m;
}

/**
 * The heroes' terrazzo and decks: the kit's tile set (maps shared) in the vertex colour, honed, taking the same share
 * of the sky's image light as the stucco and a little warm bounce, so a tan deck reads tan in the sun and the shade
 * instead of sky-blue (the kit's own room tile takes the full blue sky).
 */
function tileMaterial(base: THREE.Material, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const src = base as THREE.MeshStandardNodeMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, map: src.map, normalMap: src.normalMap });
  m.name = 'deco-tile';
  m.aoNode = float(SKY_SEEN);
  // Keep the stonework dark after sunset. The lit tesserae share the same tile draw.
  const bounce = vertexColor().mul(color(0xffdcb0)).mul(float(1).sub(night)).mul(BOUNCE * 0.5);
  m.emissiveNode = bounce.add(vertexColor().mul(attribute<'float'>('underlight', 'float')).mul(night));
  return m;
}

/**
 * Glass whose tint is the record's, lit at night the way the city kit's is (kit-view.ts): a lit room, a drawn curtain.
 * A lit ground-floor shopfront (red over 1.5: SHOP_LIT plus its glow, deco-kit.ts) is a café's interior instead: a warm
 * bulb held to SHOP_GLOW (full strength it read as a flat sheet of paper), a lit ceiling and a darker floor, pools under
 * pendant lamps along it and the dark shapes of tables and people low down, so it reads as a room seen through glass.
 */
function glassMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const pane = vertexColor();
  const shop = pane.r.greaterThan(SHOP_LIT - 0.5);
  const bright = pane.r.greaterThan(FLOOD_SHOP - 0.5);
  const lit = shop.select(pane.r.sub(bright.select(float(FLOOD_SHOP), float(SHOP_LIT))), pane.r);
  const bulb = mix(color(0xffb566), color(0xcfe0ff), fract(lit.mul(13.7)).pow(3));
  const up = pane.g.clamp(0, 1);
  const across = pane.b.clamp(0, 1);
  const ceiling = mix(float(0.5), float(1.15), smoothstep(0.05, 0.95, up));
  const middle = float(1).sub(across.sub(0.5).abs().mul(0.6));
  const drawn = fract(lit.mul(29.3)).mul(0.85);
  const fromLeft = fract(lit.mul(7.1)).greaterThan(0.5);
  const curtained = fromLeft.select(across.lessThan(drawn), across.greaterThan(float(1).sub(drawn)));
  const room = ceiling.mul(middle).mul(curtained.select(float(0.3), float(1)));
  // The café: along the glass (uv x is metres along the face) pendant lamps every 2.4 m pool on a back wall that is
  // lit from above; tables, chairs and people make a broken dark band low down.
  const along = uv().x;
  const lamps = cos(along.mul((2 * Math.PI) / 2.4)).mul(0.5).add(0.5);
  const back = mix(float(0.16), float(0.62), smoothstep(0.12, 0.8, up)).add(lamps.pow(3).mul(smoothstep(0.3, 0.8, up)).mul(0.4));
  // The lamps' shades themselves: small bright patches just under the ceiling.
  const shades = lamps.pow(24).mul(smoothstep(0.7, 0.75, up)).mul(float(1).sub(smoothstep(0.8, 0.84, up))).mul(1.6);
  const ceilingBand = smoothstep(0.86, 0.96, up).mul(0.3);
  // Tables, chairs and people: a dark band low down, broken along the glass (a figure's head rises above it).
  const figure = fract(along.mul(0.83).add(lit.mul(3.1)));
  const top = mix(float(0.3), float(0.46), smoothstep(0.6, 0.66, figure).mul(float(1).sub(smoothstep(0.78, 0.84, figure))));
  const people = smoothstep(0.02, 0.08, up).mul(float(1).sub(smoothstep(top.sub(0.03), top, up))).mul(figure.greaterThan(0.4).select(float(0.6), float(0.35)));
  const cafe = back.add(ceilingBand).add(shades).mul(float(1).sub(people)).mul(float(1).sub(across.sub(0.5).abs().mul(0.3)));
  const shopBulb = mix(color(0xff9a48), color(0xffbe78), fract(along.mul(0.071)));
  const glow = shop.select(shopBulb.mul(cafe).mul(lit.min(1).mul(bright.select(float(3.6), float(SHOP_GLOW)))), bulb.mul(lit.mul(lit)).mul(room).mul(1.1));
  // Glass is a dielectric (4% straight on, a mirror only at a glance): the old 0.2 metalness mirrored the sky into
  // every pane, and the panes read as flat sky-blue paint.
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0 });
  // The image light is sky all round, but a window on a street mirrors the street, the palms and the building opposite
  // at and below the horizon, and the sky it does mirror is the pale sky near the horizon (the image light is a deeper
  // blue than the drawn sky): reflections that climb into the sky take about half its light, those level or lower a fifth.
  m.aoNode = mix(float(0.18), float(0.55), smoothstep(-0.05, 0.55, reflectVector.y));
  const tint = attribute<'vec3'>('tint', 'vec3');
  // Darker low in the pane, where the room behind shows (blinds, furniture), lighter up it where it mirrors more sky, so
  // a window doesn't read as one flat painted blue tone.
  m.colorNode = tint.mul(mix(float(0.5), float(1.05), smoothstep(0, 0.9, up)));
  // Pale glass (glass block, frosted) is rough: a mirror-smooth pale pane flares in the sun and the moon.
  m.roughnessNode = mix(float(0.06), float(0.5), smoothstep(0.35, 0.6, tint.g));
  m.emissiveNode = glow.mul(night);
  m.name = 'deco-glass';
  return m;
}
/** The brightest a lit shopfront's interior glows (linear). */
const SHOP_GLOW = 0.6;

/**
 * Tubes and lettering. By day a tube is coloured glass and a sign its painted letters (the atlas's colours); what glows
 * is the vertex colour (the neon's), on tubes everywhere and on sign art only where the atlas's alpha marks the tube.
 * The glow is the neon's hue normalised and deepened (its brightest channel at NEON_NIGHT), so the core keeps its colour
 * through the tone mapping instead of burning white; the coloured halo cards carry the spill.
 */
const signPower = () => uniform(new THREE.Vector2(1, 1));

function neonMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>, power: ReturnType<typeof signPower>): THREE.MeshStandardNodeMaterial {
  const art = texture(atlas, uv());
  const vc = vertexColor();
  const glow = attribute<'vec2'>('glow', 'vec2');
  const onSign = glow.y.min(1);
  // Encoded in the existing sign flag. Other lettering and all tubes stay steady.
  const intensity = mix(mix(float(1), power.x, glow.y.sub(1).clamp()), power.y, glow.y.sub(2).clamp());
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0, alphaTest: 0.5 });
  m.colorNode = mix(art.rgb.mul(vc), art.rgb, onSign);
  m.opacityNode = art.a;
  const hue = vc.div(max(max(vc.r, vc.g), max(vc.b, 0.001))).pow(1.5);
  // On sign art: the tube (alpha 1) and, at night, the letters' faces (lit channel letters, so a sign still reads far
  // off, where the mips blur its thin tubes into the paint); never a panel (alpha PANEL_ALPHA).
  const tube = mix(float(1), smoothstep(0.88, 0.97, art.a), onSign);
  const letter = mix(float(1), smoothstep(PANEL_ALPHA + 0.03, PAINT_ALPHA - 0.02, art.a), onSign);
  // The gain belongs only to the night term. Even bare tubes have a small daytime glow.
  const gain = glow.x.lessThan(0).select(onSign.mul(2).add(3.5), float(1));
  const lit = night.mul(NEON_NIGHT).mul(gain).mul(intensity).mul(letter).mul(tube.mul(1 - FACE_GLOW).add(FACE_GLOW)).add(tube.mul(NEON_DAY));
  m.emissiveNode = hue.mul(glow.x.abs()).mul(lit);
  m.name = 'deco-neon';
  return m;
}
/** The neon's glow at night and by day (brightest channel, linear). */
const NEON_NIGHT = 2.6;
const NEON_DAY = 0.25;

function haloMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>, power: ReturnType<typeof signPower>): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const circuit = attribute<'float'>('signCircuit', 'float');
  const intensity = mix(mix(float(1), power.x, circuit.clamp()), power.y, circuit.sub(1).clamp());
  m.colorNode = vertexColor().mul(texture(atlas, uv()).r).mul(night).mul(intensity);
  m.name = 'deco-halo';
  return m;
}

function waterMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  // As the Strip's pools (strip-pools-view.ts): clear blue, lit from below after dark.
  const m = new THREE.MeshStandardNodeMaterial({ color: 0x1c86a6, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.62, depthWrite: false });
  const density = vertexColor().r;
  m.opacityNode = density.mul(m.opacity);
  m.emissiveNode = color(0x37c4e6).mul(night).mul(0.9).mul(density);
  m.name = 'deco-water';
  return m;
}

/** A slot's geometry: position, normal, uv, colour and its extra attribute (at most five buffers, under WebGPU's 8). */
export function partGeometry(slot: DecoSlot, p: DecoPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 3));
  const extra = DECO_EXTRA[slot];
  if (extra && p.extra) {
    // RGB remains normalized. The fourth byte holds the wash strength or storey height.
    const data = extra.unorm8 ? Uint8Array.from(p.extra, (v, i) => Math.round(Math.min(255, Math.max(0, v * (i % 4 === 3 ? WASH_PERCENT : 255))))) : p.extra;
    g.setAttribute(extra.name, new THREE.BufferAttribute(data, extra.size, !!extra.unorm8));
  }
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Slots that cast shadows (the masonry and the solid furniture; not glass, neon, halos or water). */
const CASTS = new Set<DecoSlot>(['wall', 'metal', 'paint', 'tile', 'clay', 'foliage']);

// A tile spans 256 m along Ocean Drive. On Low the near end's frames and rails shouldn't
// bring in the far end's too. Keep one static index buffer per slot and trim either end.
const NORTH_DETAIL = 1;
const SOUTH_DETAIL = 2;

interface HeroBatch {
  centres: [number, number, number][];
  detail: number;
  palms?: { placements: DecoPalm[]; full: THREE.InstancedMesh[]; distant: THREE.InstancedMesh[]; near: boolean };
  ornaments: THREE.InstancedMesh[];
  // Plain site meshes (including SoundScape) have a single base range starting at zero.
  meshes: { mesh: THREE.Mesh; base: number; baseStart?: number; all: number }[];
}

function drawDetail(batch: HeroBatch): void {
  for (const { mesh, base, baseStart = 0, all } of batch.meshes) {
    const start = batch.detail & NORTH_DETAIL ? 0 : baseStart;
    const end = batch.detail & SOUTH_DETAIL ? all : baseStart + base;
    mesh.geometry.setDrawRange(start, end - start);
  }
}

export class DecoHeroesView {
  private readonly circuits = signPower();
  readonly group = new THREE.Group();
  /** Resolves when every hero is built (or the view was disposed first). */
  readonly ready: Promise<void>;
  private readonly owned: { dispose(): void }[] = [];
  private readonly batches = new Map<number, HeroBatch>();
  private readonly instances: THREE.InstancedMesh[] = [];
  /** The parked cars' instanced parts: the instances and their merged geometry are ours, the materials the model's. */
  private readonly cars: THREE.InstancedMesh[] = [];
  private disposed = false;
  /** Problems found building (bad records, missing footprints), for tests and the console. */
  readonly problems: string[] = [];
  triangles = 0;
  heroes = 0;

  constructor(
    private readonly ctx: DecoContext,
    opts: DecoHeroesOptions,
  ) {
    this.group.name = 'miami-heroes';
    this.ready = this.build(opts).catch((e: unknown) => {
      this.problems.push(String(e));
      console.warn('Miami heroes failed to build', e);
    });
  }

  private async build(opts: DecoHeroesOptions): Promise<void> {
    const records = opts.records.filter(r => !isTowerKitHero(r.buildingId));
    if (!records.length) return;
    const footprints = await (opts.footprints ?? loadHeroFootprints)(records.map((r) => r.buildingId));
    if (this.disposed) return;
    const pause = opts.pause ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
    const useCanvas = opts.canvas ?? typeof document !== 'undefined';
    const atlas = useCanvas ? new SignAtlas() : null;
    const builders = new Map<number, DecoBuilder>();
    let count = 0;
    /** The lowest ground under the heroes (the night wash fades up from it). */
    let ground = opts.groundY ? Infinity : 0;
    // One clock for the whole strip, not one per hotel: a pause after every record was a turn each whether or not the
    // slice was spent, 57 of them on Ocean Drive, and a turn costs a frame or more where frames run late.
    let slice = performance.now();
    for (const shipped of records) {
      const local = footprints.get(shipped.buildingId);
      if (!local) {
        this.problems.push(`${shipped.key}: footprint ${shipped.buildingId} not found`);
        continue;
      }
      const [r, fp] = [placeFacade(shipped), placeFootprint(local)];
      const errs = checkFacade(r, fp.outline, fp.roofM);
      if (errs.length) this.problems.push(...errs);
      const tile = opts.tileById?.get(shipped.buildingId) ?? 0;
      let builder = builders.get(tile);
      if (!builder) {
        builder = new DecoBuilder();
        builders.set(tile, builder);
        this.batches.set(tile, { centres: [], detail: NORTH_DETAIL | SOUTH_DETAIL, ornaments: [], meshes: [] });
      }
      const c = fp.outline.reduce((s, [x, z]) => [s[0] + x / fp.outline.length, s[1] + z / fp.outline.length], [0, 0]);
      const leadingDetail = this.ctx.tier === 'low' && !!opts.tileById && c[1]! < tileCentre(tile).z;
      // A face at a time, pausing whenever a slice has run 6 ms, so no frame waits on a whole hotel.
      const steps = builder.addSteps(r, fp.outline, {
        leadingDetail, atlas: atlas ?? PLAIN_ATLAS, halos: true, haloGain: this.ctx.bloom ? 0.6 : 1,
        oceanDrive: OCEAN_DRIVE_KEYS.has(r.key),
        groundField: this.ctx.groundField ?? null,
        ...(opts.groundY ? { groundY: opts.groundY } : {}),
      });
      while (!steps.next().done) {
        if (performance.now() - slice < 6) continue;
        await pause();
        if (this.disposed) return;
        slice = performance.now();
      }
      if (opts.groundY) for (const [x, z] of fp.outline) ground = Math.min(ground, opts.groundY(x, z));
      this.batches.get(tile)!.centres.push([c[0]!, c[1]!, leadingDetail ? NORTH_DETAIL : SOUTH_DETAIL]);
      count++;
    }
    // The rest (merging, the sign atlas, buffers, the materials' first compile) is split by pauses too, and the meshes
    // join the scene only once their shaders are built (ctx.compile), so Miami coming into range never holds a frame.
    await pause();
    if (this.disposed) return;
    let tex: THREE.Texture;
    if (atlas) {
      tex = new THREE.CanvasTexture(atlas.bake());
      for (const text of atlas.dropped) this.problems.push(`sign "${text}" left out: no room in the sign atlas`);
    } else tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.owned.push(tex);
    if (this.problems.length) console.warn('Miami heroes:', this.problems.join('; '));
    await pause();
    if (this.disposed) return;
    if (!Number.isFinite(ground)) ground = 0;
    const kit = this.ctx.kit;
    const own = <M extends THREE.Material>(m: M): M => {
      this.owned.push(m);
      return m;
    };
    const materials: Record<DecoSlot, () => THREE.Material> = {
      wall: () => own(stuccoMaterial(kit.material('stucco'), kit.night, ground)),
      glass: () => own(glassMaterial(kit.night)),
      metal: () => kit.material('metal'),
      tile: () => own(tileMaterial(kit.material('tile'), kit.night)),
      paint: () => kit.material('paint'),
      neon: () => own(neonMaterial(tex, kit.night, this.circuits)),
      halo: () => own(haloMaterial(tex, kit.night, this.circuits)),
      water: () => own(waterMaterial(kit.night)),
      clay: () => own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.83 })),
      foliage: () => own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 })),
    };
    const holder = new THREE.Group();
    const shared = new Map<DecoSlot, THREE.Material>();
    let streetHalos: THREE.Material | undefined;
    for (const [tile, builder] of builders) {
      const batch = this.batches.get(tile)!;
      const parts = builder.finish();
      for (const slot of [...DECO_SLOTS, ...VILLA_SLOTS]) {
        const p = parts.get(slot);
        if (!p) continue;
        if (atlas && (slot === 'neon' || slot === 'halo')) atlas.remap(p.uv);
        const geo = partGeometry(slot, p);
        this.owned.push(geo);
        let material = shared.get(slot);
        if (!material) {
          material = materials[slot]();
          if (slot === 'clay' || slot === 'foliage') {
            await this.villaMaps(material as THREE.MeshStandardNodeMaterial, slot);
            if (this.disposed) return;
          }
          shared.set(slot, material);
        }
        // Match Ocean Drive's road paint depth bias. Otherwise the asphalt hides
        // the far half of each light pool at a shallow viewing angle.
        if (slot === 'halo' && builder.streetLit) {
          streetHalos ??= Object.assign(own(material.clone()), { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 });
          material = streetHalos;
        }
        const mesh = new THREE.Mesh(geo, material);
        mesh.userData.miamiTile = tile;
        mesh.name = `miami-heroes:${slot}`;
        mesh.castShadow = CASTS.has(slot);
        // Leave small batches alone. Only the opaque slots can reorder their triangles.
        if (this.ctx.tier !== 'high' && mesh.castShadow && p.index.length >= 3 * 512) {
          trimHeroDraw(mesh, p.baseStart, p.baseCount);
        }
        mesh.receiveShadow = slot !== 'halo' && slot !== 'neon';
        mesh.matrixAutoUpdate = false;
        if (slot === 'halo') mesh.renderOrder = 3;
        if (slot === 'water') mesh.renderOrder = 1;
        batch.meshes.push({ mesh, base: p.baseCount, baseStart: p.baseStart, all: p.index.length });
        this.triangles += p.index.length / 3;
        holder.add(mesh);
      }
      await pause();
      if (this.disposed) return;
    }
    // Warm up the two site meshes with the hall. They share its district lifetime,
    // night uniform, tile owner and disposal, including cancellation mid-compile.
    const hall = records.find((r) => r.key === 'new-world-center');
    if (hall) {
      const tile = opts.tileById?.get(hall.buildingId) ?? 0;
      const batch = this.batches.get(tile);
      const foot = footprints.get(hall.buildingId);
      if (batch && foot) {
        for (const mesh of soundScape(kit.night, placeFootprint(foot).outline, opts.groundY ?? (() => 0))) {
          const all = mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count;
          mesh.userData.miamiTile = tile;
          this.owned.push(mesh.geometry, mesh.material);
          this.triangles += all / 3;
          batch.meshes.push({ mesh, base: all, all });
          holder.add(mesh);
        }
      }
    }
    if (this.ctx.compile) {
      await this.ctx.compile(holder).catch((e: unknown) => console.warn('Miami heroes warm-up failed', e));
      if (this.disposed) return;
    }
    for (const [tile, builder] of builders) {
      const batch = this.batches.get(tile)!;
      drawDetail(batch);
      for (const { mesh } of batch.meshes) this.group.add(mesh);
      if (builder.palms.length && this.ctx.models) await this.instanceProps(tile, builder.palms, this.ctx.models);
      if (this.disposed) return;
      if (this.ctx.models) for (const id of new Set(builder.ornaments.map((p) => p.id))) {
        await this.instanceProps(tile, builder.ornaments.filter((p) => p.id === id), this.ctx.models, id);
        if (this.disposed) return;
      }
      if (builder.cars.length && this.ctx.models) await this.parkCars(tile, builder.cars, this.ctx.models);
      if (this.disposed) return;
    }
    this.heroes = count;
  }

  /** Reuse the houses' clay relief and garden boxwood, only for a resident villa tile. */
  private async villaMaps(material: THREE.MeshStandardNodeMaterial, slot: 'clay' | 'foliage'): Promise<void> {
    const assets = this.ctx.models;
    const entry = assets?.material?.(slot === 'clay' ? 'barrel-tile' : 'boxwood');
    if (!entry || !assets?.setMaps || !assets.setTexture || !assets.releaseTexture) return;
    const maps = assets.setMaps(entry, 512);
    const release = assets.releaseTexture.bind(assets);
    const load = async (file: string | undefined, srgb: boolean) => {
      if (!file) return null;
      const t = await assets.setTexture!(file, { srgb, tile: entry.tile, anisotropy: 4 }).catch(() => null);
      if (!t) return null;
      if (this.disposed) {
        release(t);
        return null;
      }
      this.owned.push({ dispose: () => release(t) });
      return t;
    };
    const [map, normal] = await Promise.all([load(maps.color, true), load(maps.normal, false)]);
    if (this.disposed) return;
    material.normalMap = normal;
    if (slot === 'foliage') material.map = map;
    else if (map) {
      // As in house-roofs.ts, keep the relief of the mossy scan and the house's own clay colour.
      const lum = dot(texture(map, uv().div(entry.tile ?? 1)).rgb, vec3(0.2126, 0.7152, 0.0722));
      material.colorNode = vertexColor().rgb.mul(lum.div(0.0266).pow(0.45).clamp(0.35, 1.45));
    }
  }

  /**
   * One instanced mesh per submesh for palms and garden ornaments. The library owns the models.
   * Only the palm uses the two-part reduction on Low. Ornaments follow the tile's detail range.
   */
  private async instanceProps(tile: number, placements: DecoPalm[], models: DecoModelSource, model?: string): Promise<void> {
    const low = this.ctx.tier === 'low';
    const id = model ?? (low && models.has(PALM_FAR_MODEL) ? PALM_FAR_MODEL : PALM_MODEL);
    if (!models.has(id)) return;
    const gltf = await models.gltf(id, model ? 1 : undefined).catch(() => null);
    if (!gltf || this.disposed) return;
    const full = this.placeProps(tile, placements, gltf.scene, model);
    // Looking back from the Atlantic draws the hotel gardens twice, including
    // the reflection. Reuse the distant palm already loaded for street trees.
    if (model || this.ctx.tier !== 'medium' || !models.has(PALM_DISTANT_MODEL)) return;
    const lighter = await models.gltf(PALM_DISTANT_MODEL).catch(() => null);
    if (!lighter || this.disposed) return;
    const distant = this.placeProps(tile, placements, lighter.scene, undefined, true);
    if (distant.length) this.batches.get(tile)!.palms = { placements, full, distant, near: true };
  }

  private placeProps(tile: number, placements: DecoPalm[], scene: THREE.Object3D, model?: string, distant = false): THREE.InstancedMesh[] {
    const low = this.ctx.tier === 'low';
    scene.updateMatrixWorld(true);
    const height = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).y || 1;
    const subs: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) subs.push(o as THREE.Mesh);
    });
    // Low draws two parts, so the palms cost two draws: the fronds (the most triangles) and the trunk (the tallest of
    // the rest; the small parts are the leaf bases and coconuts).
    let parts = subs;
    if (!model && low && subs.length > 2) {
      const fronds = subs.reduce((a, b) => ((b.geometry.index?.count ?? 0) > (a.geometry.index?.count ?? 0) ? b : a));
      const tall = (m: THREE.Mesh) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).y;
      const trunk = subs.filter((m) => m !== fronds).reduce((a, b) => (tall(b) > tall(a) ? b : a));
      parts = [fronds, trunk];
    }
    const place = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    return parts.map((src) => {
      const inst = new THREE.InstancedMesh(src.geometry, src.material, placements.length);
      inst.userData.miamiTile = tile;
      inst.name = model ? 'miami-heroes:' + model : `miami-heroes:palm-${distant ? 'distant-' : ''}${src.name}`;
      inst.visible = !distant;
      placements.forEach((p, i) => {
        const k = p.h / height;
        place.compose(new THREE.Vector3(p.x, p.y, p.z), turn.setFromAxisAngle(Y, p.yaw), new THREE.Vector3(k, k, k)).multiply(src.matrixWorld);
        inst.setMatrixAt(i, place);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = !low;
      inst.receiveShadow = true;
      if (model) {
        const batch = this.batches.get(tile)!;
        inst.visible = !!batch.detail;
        batch.ornaments.push(inst);
      }
      this.instances.push(inst);
      this.group.add(inst);
      return inst;
    });
  }

  /**
   * The site's parked cars, from the game's own sedan (its far cut on Low, its middle one otherwise), instanced like
   * the palms: the model's parts merged by material (its fifteen meshes share eight), so a tile's cars cost one draw
   * per material however many there are. The paint takes each car's colour (the instance colour); the model and its
   * materials are the library's, shared: only the merged geometry and the instances are ours.
   */
  private async parkCars(tile: number, cars: DecoCar[], models: DecoModelSource): Promise<void> {
    if (!models.has(HERO_CAR_MODEL)) return;
    const gltf = await models.gltf(HERO_CAR_MODEL, this.ctx.tier === 'low' ? 2 : 1).catch(() => null);
    if (!gltf || this.disposed) return;
    gltf.scene.updateMatrixWorld(true);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      // Plain floats first: the pipeline's quantized vertices can't take the node's matrix (car-fleet.ts).
      const g = toFloatGeometry(mesh.geometry, true).applyMatrix4(mesh.matrixWorld);
      (byMaterial.get(mesh.material) ?? byMaterial.set(mesh.material, []).get(mesh.material)!).push(g);
    });
    // The model's nose is to -z; a car's yaw turns its nose from +x (as a bar's width axis).
    const place = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const paint = new THREE.Color();
    for (const [material, geos] of byMaterial) {
      // Parts merge only if all are indexed or none is.
      const parts = geos.every((g) => g.index) ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = parts.length === 1 ? parts[0]! : mergeGeometries(parts);
      for (const g of new Set([...geos, ...parts])) if (g !== merged) g.dispose();
      if (!merged) continue;
      const inst = new THREE.InstancedMesh(merged, material, cars.length);
      inst.userData.miamiTile = tile;
      inst.name = `miami-heroes:car-${material.name}`;
      const body = material.name === HERO_CAR_PAINT;
      cars.forEach((c, i) => {
        place.compose(new THREE.Vector3(c.x, c.y, c.z), turn.setFromAxisAngle(Y, c.yaw - Math.PI / 2), one);
        inst.setMatrixAt(i, place);
        if (body) inst.setColorAt(i, paint.setRGB(c.colour[0], c.colour[1], c.colour[2]));
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = this.ctx.tier !== 'low' && !material.transparent;
      inst.receiveShadow = true;
      this.cars.push(inst);
      this.group.add(inst);
    }
  }

  update(camX: number, camZ: number): void {
    if (this.ctx.roomTick) {
      const tick = this.ctx.roomTick();
      this.circuits.value.set(legacySignPower(1, tick), legacySignPower(2, tick));
    }
    const limit = DETAIL_RANGE[this.ctx.tier] ** 2;
    for (const batch of this.batches.values()) {
      const palms = batch.palms;
      if (palms) {
        // Keep the whole garden detailed near any of its palms. The gap avoids
        // swapping back and forth when the player walks along the boundary.
        const reach = palms.near ? 165 : 150;
        let close = false;
        for (const p of palms.placements) {
          if ((p.x - camX) ** 2 + (p.z - camZ) ** 2 < reach * reach) {
            close = true;
            break;
          }
        }
        if (close !== palms.near) {
          palms.near = close;
          for (const part of palms.full) part.visible = close;
          for (const part of palms.distant) part.visible = !close;
        }
      }
      let near = 0;
      for (const [x, z, side] of batch.centres) {
        if ((x - camX) ** 2 + (z - camZ) ** 2 < limit) {
          near |= side;
          if (near === (NORTH_DETAIL | SOUTH_DETAIL)) break;
        }
      }
      if (near === batch.detail) continue;
      batch.detail = near;
      for (const ornament of batch.ornaments) ornament.visible = !!near;
      drawDetail(batch);
    }
  }

  get drawCalls(): number {
    return this.group.children.length;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    // The palms and ornaments' instance buffers are ours; their geometry and material are the model's (the library's).
    for (const p of this.instances) p.dispose();
    this.instances.length = 0;
    // The cars' merged geometry and instance buffers are ours; their materials are the model's.
    for (const c of this.cars) {
      c.geometry.dispose();
      c.dispose();
    }
    this.cars.length = 0;
    this.batches.clear();
    this.group.clear();
  }
}
