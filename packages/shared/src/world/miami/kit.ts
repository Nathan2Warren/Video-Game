import { MIAMI_STOREFRONTS, placesTileKey } from './places';
import { columnView, findSection, readStrings, sectionData, STRINGS_COLUMN, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';

/**
 * Miami's kit types (#1348, MI7): every footprint in assets/miami/buildings.json gets a kit type, an era and a variant,
 * chosen offline by the first matching rule of one table (tools/miami/src/kit-classify.ts, written to
 * assets/miami/kit.json with the rule's name), so the kit type modules (#1349 to #1354) and the tower kit (#1279) know
 * how to dress it. Shipped by `pnpm assets` as the table `miami/kit` (tools/assets/src/miami/registry.ts): one columnar
 * table keyed by building id, records grouped by packet-local tile (listed in a section, KIT_TILES_COLUMN), read only
 * in the lazy Miami chunk (`@game/shared/miami-tables`), never in the eager index or at server boot.
 *
 * Kit fabric adds no destruction state: the type says how a footprint is dressed, never whether it can be destroyed
 * (that is the blockout's `destructible` bit, docs/miami/ARCHITECTURE.md section 9).
 */

/** The kit types, in the table's enum order (the ticket's list; the order is the encoding, append only). */
export const KIT_TYPES = [
  'landmark', 'shed', 'sliver', 'deco-lowrise', 'mimo', 'condo-slab', 'office-midrise', 'glass-tower', 'house',
  'retail-strip', 'big-box', 'gas-station', 'parking-garage', 'industrial', 'port-shed', 'civic',
] as const;
export type KitType = (typeof KIT_TYPES)[number];

export const KIT_ERAS = ['1920-45', '1946-69', '1970-99', '2000-', 'unknown'] as const;
export type KitEra = (typeof KIT_ERAS)[number];

/** Each type's variants (owned by the type tickets; listed here so the classifier can set them). Empty: no variant. */
export const KIT_TYPE_VARIANTS = {
  landmark: [],
  shed: [],
  sliver: [],
  'deco-lowrise': ['deco', 'med-revival', 'commercial'],
  mimo: ['hotel', 'apartment'],
  'condo-slab': ['balcony-band', 'ribbon'],
  'office-midrise': ['punched', 'ribbon'],
  'glass-tower': [],
  house: ['med-revival', 'ranch', 'mid-century', 'modern-white', 'duplex'],
  'retail-strip': [],
  'big-box': [],
  'gas-station': [],
  'parking-garage': [],
  industrial: ['warehouse', 'boatyard'],
  'port-shed': [],
  civic: ['school', 'church', 'fire-station', 'generic'],
} as const satisfies Record<KitType, readonly string[]>;
export type KitVariant = (typeof KIT_TYPE_VARIANTS)[KitType][number];

/** Every variant name once, '' first for none: the table's `variant` enum (append only). */
export const KIT_VARIANTS = [
  '', 'deco', 'med-revival', 'commercial', 'hotel', 'apartment', 'balcony-band', 'ribbon', 'punched', 'ranch',
  'mid-century', 'modern-white', 'duplex', 'school', 'church', 'fire-station', 'generic', 'warehouse', 'boatyard',
] as const;

/**
 * The rule names, in the table's order (first match wins; the thresholds and tests are in
 * tools/miami/src/kit-classify.ts KIT_RULE_TABLE, the one rule table). `override` is a footprint set by hand in
 * assets/miami/kit-overrides.json after the rules. Append only: the index is the encoding.
 */
export const KIT_RULES = [
  'R01-landmark', 'R02-shed', 'R03-sliver', 'R04-parking', 'R05-fuel', 'R06-civic', 'R07-port', 'R08-industrial',
  'R09-tower', 'R10-big-box', 'R11-house', 'R12-retail-strip', 'R13-mimo-collins', 'R14-mimo-slab', 'R15-deco',
  'R16-slab', 'R17-lowrise-fallback', 'override',
  // Appended (#1830 review): a part under a tower lower than the tower line (a podium), then two table rules (R15a runs
  // before R14, R16a between R16 and R17: the table's order is in KIT_RULE_TABLE, this list only encodes the names).
  'part-podium', 'R15a-beach-modern', 'R16a-walkup',
] as const;
export type KitRule = (typeof KIT_RULES)[number];

/** The `storefront` enum: '' (none) then the places table's storefront types. */
export const KIT_STOREFRONTS = ['', ...MIAMI_STOREFRONTS] as const;

/**
 * How a building id is keyed in the table: `<prefix>-<w|r><OSM number>` ids (all but a few hundred) as a form and a
 * number (stored as the step from the previous record in its tile, so it packs small); anything else (LiDAR traces,
 * LiDAR shafts, the extra outers of a relation) whole in the string column under `other`.
 */
export const KIT_ID_FORMS = ['sb-w', 'sb-r', 'sp-w', 'sp-r', 'bk-w', 'bk-r', 'dt-w', 'dt-r', 'ot-w', 'ot-r', 'pt-w', 'pt-r', 'other'] as const;
const ID_FORM = /^(sb|sp|bk|dt|ot|pt)-([wr])([1-9][0-9]{0,9})$/;

/** The table's columns, in section order (the registry writes these, readers check them against the meta). */
export const MIAMI_KIT_COLUMNS: readonly MiamiColumn[] = [
  { name: 'form', type: 'u8' },
  { name: 'step', type: 'varint' },
  { name: 'other', type: 'str' },
  { name: 'type', type: 'u8' },
  { name: 'era', type: 'u8' },
  { name: 'variant', type: 'u8' },
  { name: 'rule', type: 'u8' },
  { name: 'tint', type: 'u32' },
  { name: 'accent', type: 'u32' },
  { name: 'storefront', type: 'u8' },
  // Appended for the blockout's part prisms (see MiamiKitTable.prismKit): on a part record that the blockout draws as a
  // prism, 1 + its building's record index within the tile, and the prism's index within that building's prisms
  // (1 and up: prism 0 is the building's base). 0 and 0 on every other record.
  { name: 'building', type: 'varint' },
  { name: 'prism', type: 'varint' },
];

/** What kitPartPrisms reads of a building part (buildings.json `parts[]`). */
export interface KitPartHeights {
  readonly id: string;
  readonly roofM: number;
  readonly minHeightM?: number | null;
}

/**
 * Which prism of its building the blockout draws each part as (tools/miami/py/blockout.py, the rule this mirrors): a
 * building with parts is its base outline from the ground to min(its roof, the lowest part's roof), prism 0; then each
 * part, in id order (string order), from max(its minHeightM, that base) to its roof, skipping a part less than 0.3 m
 * tall there. Returns part id to prism index (1 and up); a skipped part is absent. `roofM` is the roof the blockout
 * gives the building (its LiDAR roof, or a construction stage's framed height). A later roof window changes a prism's
 * top, never which prisms there are.
 */
export function kitPartPrisms(roofM: number, parts: readonly KitPartHeights[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!parts.length) return out;
  const base = Math.min(roofM, ...parts.map((p) => p.roofM));
  let k = 1;
  for (const p of [...parts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const lo = Math.max(p.minHeightM ?? 0, base);
    if (p.roofM - lo >= 0.3) out.set(p.id, k++);
  }
  return out;
}

/** An id split into its table key (see KIT_ID_FORMS). */
export function kitIdKey(id: string): { form: (typeof KIT_ID_FORMS)[number]; num: number; other: string } {
  const m = ID_FORM.exec(id);
  if (m && Number(m[3]) <= 0xffffffff) return { form: `${m[1]}-${m[2]}` as (typeof KIT_ID_FORMS)[number], num: Number(m[3]), other: '' };
  return { form: 'other', num: 0, other: id };
}

/** A colour in the table's u32 columns: 0 is none, else 0x1000000 | 0xRRGGBB. */
export const kitColour = (v: number): number | null => (v === 0 ? null : v & 0xffffff);

/** One footprint's kit, as the kit modules read it. */
export interface MiamiKit {
  readonly type: KitType;
  readonly era: KitEra;
  /** One of KIT_TYPE_VARIANTS[type], or null where the type has none. */
  readonly variant: KitVariant | null;
  readonly rule: KitRule;
  /** Hand overrides only (kit-overrides.json): wall tint and accent as 0xRRGGBB, a storefront type; null when unset. */
  readonly tint: number | null;
  readonly accent: number | null;
  readonly storefront: (typeof MIAMI_STOREFRONTS)[number] | null;
}

/** The table's shipped meta (registry `shipped`). */
export interface MiamiKitMeta {
  readonly columns: readonly MiamiColumn[];
  readonly enums: Readonly<Record<'form' | 'type' | 'era' | 'variant' | 'rule' | 'storefront', readonly string[]>>;
}

/**
 * The section holding the tile list: int16 triples [tx, tz, records] for every tile with footprints (packet-local tile
 * indices), in record order. A section rather than meta (as miami/places has it) so it is deflated: 450 tiles of JSON
 * would be an eighth of the table.
 */
export const KIT_TILES_COLUMN = 0xfffe;

const same = (a: readonly string[] | undefined, b: readonly string[]) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

/** Checks a loaded table is the one this decoder reads. */
export function kitMeta(file: MiamiTableFile): MiamiKitMeta {
  const meta = file.meta as unknown as MiamiKitMeta;
  const e = meta.enums;
  if (
    !Array.isArray(meta.columns) ||
    !same(meta.columns.map((c) => `${c.name}:${c.type}`), MIAMI_KIT_COLUMNS.map((c) => `${c.name}:${c.type}`)) ||
    !e || !same(e.form, KIT_ID_FORMS) || !same(e.type, KIT_TYPES) || !same(e.era, KIT_ERAS) || !same(e.variant, KIT_VARIANTS) ||
    !same(e.rule, KIT_RULES) || !same(e.storefront, KIT_STOREFRONTS)
  ) {
    throw new Error('Miami kit: the table is not the layout this decoder reads');
  }
  return meta;
}

/**
 * A decoded `miami/kit` table (about 10,400 records of a few bytes): every footprint's kit by building id, every
 * building part's by part id, and each tile's ids. Owned by whoever loaded the table (a view or a zone) and dropped
 * with it; nothing here is module state.
 *
 * From the blockout: the blockout (blockout.ts) carries building ids and each building's prisms, not part ids. Prism 0
 * of a building is its base (`get(buildingId)`); a prism p > 0 is one of its OSM parts, and `prismKit(buildingId, p)`
 * gives that part's own kit (a glass-tower part standing in a podium, #1279), `partAt` its id.
 *
 * Podiums (#1830 review): a part under an R09 tower that is lower than the tower line (45 m) and than 0.6 of the
 * tower's roof has rule `part-podium` and type `office-midrise` or `condo-slab` (never `glass-tower`), with the tower's
 * era. The tower kit, which draws a tower's podium itself, tells podium prisms from the shaft by that rule; every other
 * part of a tower (rule `R09-tower`) is the shaft.
 */
export class MiamiKitTable {
  private readonly index = new Map<string, number>();
  private readonly ranges = new Map<number, readonly [number, number]>();
  private readonly ids: string[];
  /** Building record index to its drawn parts' record indices by prism (index 0 unused). */
  private readonly prisms = new Map<number, number[]>();

  private constructor(
    private readonly cols: { type: Uint8Array; era: Uint8Array; variant: Uint8Array; rule: Uint8Array; tint: Uint32Array; accent: Uint32Array; storefront: Uint8Array },
    ids: string[],
    tiles: readonly (readonly [number, number, number])[],
    building: Uint32Array,
    prism: Uint32Array,
  ) {
    this.ids = ids;
    ids.forEach((id, i) => this.index.set(id, i));
    let at = 0;
    for (const [tx, tz, n] of tiles) {
      this.ranges.set(placesTileKey(tx, tz), [at, at + n]);
      for (let i = at; i < at + n; i++) {
        if (!building[i] || !prism[i]) continue;
        const b = at + building[i]! - 1;
        if (b >= at + n) throw new Error(`Miami kit: part ${ids[i]} names a building outside its tile`);
        let list = this.prisms.get(b);
        if (!list) this.prisms.set(b, (list = []));
        list[prism[i]!] = i;
      }
      at += n;
    }
  }

  static async read(file: MiamiTableFile, inflate: Inflate): Promise<MiamiKitTable> {
    kitMeta(file);
    const n = file.records;
    const tileSection = findSection(file, WHOLE_TABLE, WHOLE_TABLE, KIT_TILES_COLUMN);
    if (!tileSection) throw new Error('Miami kit: no tile list');
    const t = await sectionData(file, tileSection, inflate);
    const tv = new Int16Array(t.buffer, t.byteOffset, t.byteLength / 2);
    const tiles: [number, number, number][] = [];
    for (let i = 0; i + 2 < tv.length; i += 3) tiles.push([tv[i]!, tv[i + 1]!, tv[i + 2]!]);
    if (tiles.reduce((s, x) => s + x[2], 0) !== n) throw new Error('Miami kit: the tile list does not add up to the records');
    const col = async (i: number) => {
      const s = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
      if (!s) throw new Error(`Miami kit: no column ${i}`);
      return columnView(MIAMI_KIT_COLUMNS[i]!.type, await sectionData(file, s, inflate), n);
    };
    const strSection = findSection(file, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN);
    const strings = strSection ? readStrings(await sectionData(file, strSection, inflate)) : [];
    const [form, step, other, type, era, variant, rule, tint, accent, storefront, building, prism] = (await Promise.all(MIAMI_KIT_COLUMNS.map((_, i) => col(i)))) as [
      Uint8Array, Uint32Array, Uint32Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint32Array, Uint32Array, Uint8Array, Uint32Array, Uint32Array,
    ];
    const ids: string[] = new Array<string>(n);
    let i = 0;
    for (const [, , count] of tiles) {
      let num = 0;
      for (let k = 0; k < count; k++, i++) {
        num += step[i]!;
        const f = KIT_ID_FORMS[form[i]!]!;
        ids[i] = f === 'other' ? strings[other[i]!]! : `${f}${num}`;
      }
    }
    return new MiamiKitTable({ type, era, variant, rule, tint, accent, storefront }, ids, tiles, building, prism);
  }

  get size(): number {
    return this.ids.length;
  }

  /**
   * A kit by building id (buildings.json `items[]`, the blockout's `ids`) or part id (buildings.json `parts[]`), or
   * undefined. The blockout has no part ids: from a blockout prism use prismKit.
   */
  get(id: string): MiamiKit | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : this.at(i);
  }

  /** The id of the part the blockout draws as prism `prism` (its index within the building's prisms) of a building, or undefined (prism 0, the base, or no such part). */
  partAt(buildingId: string, prism: number): string | undefined {
    const b = this.index.get(buildingId);
    const i = b === undefined || prism <= 0 ? undefined : this.prisms.get(b)?.[prism];
    return i === undefined ? undefined : this.ids[i];
  }

  /** The kit of one blockout prism: its part's own kit for a part prism, else the building's (undefined: unknown building). */
  prismKit(buildingId: string, prism: number): MiamiKit | undefined {
    const part = this.partAt(buildingId, prism);
    return part !== undefined ? this.get(part) : this.get(buildingId);
  }

  /** The grid.ts keys of the tiles that have footprints. */
  tileKeys(): IterableIterator<number> {
    return this.ranges.keys();
  }

  /** One tile's footprint ids by its grid.ts key (a part is filed in its building's tile). */
  tileIds(key: number): string[] {
    const r = this.ranges.get(key);
    return r ? this.ids.slice(r[0], r[1]) : [];
  }

  private at(i: number): MiamiKit {
    const c = this.cols;
    const type = KIT_TYPES[c.type[i]!]!;
    const v = KIT_VARIANTS[c.variant[i]!]!;
    const s = KIT_STOREFRONTS[c.storefront[i]!]!;
    return {
      type,
      era: KIT_ERAS[c.era[i]!]!,
      variant: v === '' ? null : (v as KitVariant),
      rule: KIT_RULES[c.rule[i]!]!,
      tint: kitColour(c.tint[i]!),
      accent: kitColour(c.accent[i]!),
      storefront: s === '' ? null : s,
    };
  }
}

/** The overlay's outlines table (`miami/kit-outlines`, `?kitmap` only): columns in section order. */
export const MIAMI_KIT_OUTLINE_COLUMNS: readonly MiamiColumn[] = [
  { name: 'id', type: 'str' },
  { name: 'outline', type: 'line' },
];
