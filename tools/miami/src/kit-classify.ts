/**
 * The kit classifier (#1348, MI7): gives every footprint in assets/miami/buildings.json (OSM records and the #1337
 * LiDAR traces) and every building part a kit type, era and variant, chosen by the first matching rule of
 * KIT_RULE_TABLE (the one rule table; its thresholds are KIT_THRESHOLDS), then applies assets/miami/kit-overrides.json
 * (the reserved hand-built footprints and the per-footprint overrides the fabric tiles add). Writes assets/miami/kit.json,
 * which `pnpm assets` ships as the table `miami/kit` (tools/assets/src/miami/registry.ts; reader:
 * packages/shared/src/world/miami/kit.ts).
 *
 * A step of its own: it reads only the committed tables (buildings, landmarks and their extensions, nightlife, places,
 * landuse, streets), so it runs in a few seconds without the LiDAR cache, and `tools/miami/py/build.py` and
 * `lidar_trace.py` call it at their end (`kit_step.py`). Pure and deterministic: the same inputs give byte-identical
 * output; seeded variants use `hash(id)`, never Math.random.
 *
 *   pnpm --filter @game/miami kit            # write assets/miami/kit.json
 *   pnpm --filter @game/miami kit -- --check    # exit 1 if kit.json is stale
 *
 * Everything is in packet-local metres (the data's own frame), so a move of MIAMI_ORIGIN changes nothing here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT_ERAS, KIT_RULES, KIT_STOREFRONTS, KIT_TYPE_VARIANTS, KIT_TYPES, KIT_VARIANTS, type KitEra, type KitRule, type KitType } from '../../../packages/shared/src/world/miami/kit.ts';
import { MIAMI_HEROES } from '../../../packages/shared/src/world/miami/hero-list.ts';
import { OCEAN_DRIVE_FRONTAGE } from '../../../packages/shared/src/world/miami/frontage-list.ts';
import { MIAMI_STATIONS } from '../../../packages/shared/src/world/miami/stations.ts';
import { MIAMI_DATA_DIR, MIAMI_DATA_FRAME, readLocal, type MiamiBuilding, type MiamiBuildingPart, type Pt } from './data.ts';

export const KIT_FILE = join(MIAMI_DATA_DIR, 'kit.json');
export const KIT_OVERRIDES_FILE = join(MIAMI_DATA_DIR, 'kit-overrides.json');
export const KIT_COMMAND = 'pnpm --filter @game/miami kit';

/**
 * The rule thresholds (metres, square metres), tuned against the 100 spot checks (kit-classify.test.ts). The ticket's
 * starting numbers are kept unless a comment says otherwise; docs/miami/approximations.md lists the final ones.
 */
export const KIT_THRESHOLDS = {
  /** R02: lower roofs are sheds. */
  shedRoofM: 2.5,
  /** R03: a minimum rotated rectangle narrower than this is a sliver. */
  sliverWidthM: 3.0,
  /** R04: a parking name or category needs at least this roof to be a garage (a lower one is a surface-lot booth). */
  parkingMinRoofM: 6,
  /** R05: a footprint whose places are mostly fuel is a station only this low (a taller one is a neighbour the place was matched to). */
  fuelMaxRoofM: 9,
  /** R06: a civic Overture category types a building only up to this roof (a school or clinic in an office tower doesn't). */
  civicPlaceMaxRoofM: 30,
  /** R08: industrial land use, or a marine business this near the Miami River, below this roof. */
  riverM: 60,
  industrialMaxRoofM: 20,
  /** R09: towers. */
  towerRoofM: 45,
  towerLevels: 14,
  /** R10: big boxes (ticket: roof <= 14 m, area >= 2,500 m²). A store brand's name (Publix, Target...) also types one up to the brand roof and down to the brand area. */
  bigBoxMaxRoofM: 14,
  bigBoxMinAreaM2: 2500,
  bigBoxBrandMaxRoofM: 25,
  bigBoxBrandMinAreaM2: 1200,
  /**
   * R11: houses. On the bay's residential islands up to `islandHouseRoofM` (ticket: 12 m; raised to 15 m because 21 of the
   * islands' homes, mansions and townhouse rows, measure 12 to 15 m) and under `islandHouseMaxLevels` mapped storeys (a
   * mapped 4-storey building there is apartments); elsewhere outside South Beach up to `houseRoofM` and `houseAreaM2`.
   */
  islandHouseRoofM: 15,
  islandHouseMaxLevels: 4,
  houseRoofM: 9,
  houseAreaM2: 450,
  /**
   * R12: retail strips: a shop or food place, or this near a primary, secondary or trunk street, under `retailRoofM`
   * (plus `retailRoofToleranceM`: the LiDAR roofs carry centimetres, and a 7.51 m shop is the same one-storey shop).
   * In South Beach and South Pointe only within `retailStreetM` of a car-strip street (CAR_STRIP_STREETS), and never
   * with lodging: the other low shopfronts there are Deco (R15's `commercial` variant).
   */
  retailRoofM: 7.5,
  retailRoofToleranceM: 0.05,
  retailStreetM: 20,
  /**
   * R12, R10: how near a car-strip street a beach footprint must be to count as on the strip. Wider than `retailStreetM`
   * (was 20 m) because Alton Road's east side fronts the alleys behind it, 22 to 35 m from the street's centreline.
   */
  carStripM: 35,
  /** R14: a beach footprint this near Lincoln Road, Washington Avenue or Collins Avenue fronts a shopping street (not a MiMo apartment block). */
  shopStreetM: 20,
  /**
   * R13: MiMo hotels within `collinsM` of Collins Avenue north of `collinsNorthZ` (packet-local z). The line was 14th
   * Street (z -1175), but the South Beach data stops at about 20th Street (z -2200), so that caught only Collins between
   * 14th and 20th: the heart of the Deco district. It now stands at about 23rd Street, north of every footprint the data
   * has, for the north extension (docs/miami/NORTH.md), where Collins's post-war hotels are; the two MiMo hotels in the
   * present data (the Nautilus, the former DiLido) are typed by override. An estimate: re-tune it with the north data.
   */
  mimoMinRoofM: 9,
  collinsM: 25,
  collinsNorthZ: -2400,
  /** R14: MiMo apartment slabs. */
  mimoSlabMaxRoofM: 16,
  mimoSlabMinAreaM2: 400,
  mimoSlabMaxAreaM2: 2000,
  mimoSlabAspect: 2,
  /** R15: Deco low-rise in South Beach up to this roof; the share given the Mediterranean-revival variant by seed. */
  decoMaxRoofM: 22,
  decoMedRevivalShare: 0.15,
  /**
   * R16: slabs anywhere else from `slabRoofM`; outside South Beach and South Pointe also from `slabMainlandRoofM` or
   * `slabMinLevels` mapped storeys (the mainland's three-to-five-storey apartment blocks, which were falling to R17).
   * The share of condo slabs with ribbon windows, of offices with ribbons.
   */
  slabRoofM: 15,
  slabMainlandRoofM: 12,
  slabMainlandMinAreaM2: 150,
  slabMinLevels: 4,
  slabRibbonShare: 0.3,
  officeRibbonShare: 0.5,
  /** R16: living places (lodging, apartments) make a building flats only when they are at least this share of its places (one hotel listing among 13 offices doesn't). */
  livingPlaceShare: 0.25,
  /** R16a: walk-up apartment blocks on residential land off Miami Beach, from this roof (R16 takes them from `slabMainlandRoofM` on a 150 m² plate) and on at least this plate. */
  walkupMinRoofM: 9,
  walkupMaxRoofM: 15,
  walkupMinAreaM2: 120,
  walkupMaxAreaM2: 2000,
  /** Parts: a part under an R09 tower is a podium (`part-podium`) below `towerRoofM` and below this share of the tower's roof (higher ones are the shaft's own steps, or a tower under construction). */
  podiumMaxShare: 0.6,
} as const;
const T = KIT_THRESHOLDS;

/** The bay's residential islands (#1335 `island` ids): the Venetian chain, and Star, Palm and Hibiscus. */
const VENETIAN = new Set(['biscayne-island', 'san-marco', 'san-marino', 'di-lido', 'rivo-alto', 'belle-isle']);
const STAR_PALM_HIBISCUS = new Set(['star-island', 'palm-island', 'hibiscus-island']);
/** The port islands: PortMiami (Dodge Island) and Terminal Island (the Coast Guard and port offices). */
const PORT_ISLANDS = new Set(['portmiami', 'terminal-island']);
const BEACH = new Set(['south-beach', 'south-pointe']);

/** Land-use classes that say what a footprint is used for (cover classes such as grass or tree are ignored). */
const USE_CLASSES = new Set(['residential', 'commercial', 'retail', 'industrial', 'brownfield', 'school', 'college', 'university', 'religious', 'hospital', 'clinic', 'military', 'construction']);
const MAIN_STREETS = new Set(['primary', 'secondary', 'trunk']);

/** Store brands (names only offline: nothing here ships; brand names in game strings go through the parody table). */
const FUEL_NAME = /^(shell|chevron|exxon|mobil|marathon|sunoco|citgo|valero|bp|speedway|texaco|gulf|amoco|circle k|7-eleven|wawa|raceway|racetrac)$/i;
const BIG_BOX_NAME = /^(publix|target|walmart|home depot|lowe'?s|whole foods( market)?|ross|marshalls|tj ?maxx|best buy|winn-dixie|sedano'?s|costco|bj'?s|kmart|bed bath (&|and) beyond|trader joe'?s|aldi|burlington|dollar tree)$/i;
const PARKING_NAME = /garage|parking/i;
/** A church named for a biblical mount ("Mt. Olivette", "Mount Zion"), not every "Mount ..." apartment block. */
const MOUNT_CHURCH = /^(mt\.?|mount) (olive|olivet|olivette|zion|calvary|carmel|pleasant|tabor|hermon|moriah|sinai)\b/i;
/** Civic names that type a building whatever its height (a courthouse, a hospital, a school or college building). */
const CIVIC_NAME_ANY_HEIGHT = /\b(courthouse|school|academy|preschool|head start|college|university)\b|(?<!animal )\bhospital\b/i;
/**
 * Civic names that type a building only up to `civicPlaceMaxRoofM`, and never in a name that says it is a tower, a club
 * or a bar (Museum Tower is a 105 m office tower; Museum Club is a bar).
 */
const CIVIC_NAME = /\b(church|cathedral|temple|synagogue|congregation|chabad|chapel|mosque|community cent(er|re)|fire ?station|firehouse|fire department|fire rescue|fire \/ rescue|library|museum|police|city hall|post office|consulate|theat(er|re)|amphitheat(er|re)|homeless)\b/i;
const NOT_CIVIC_NAME = /\b(tower|club|bar|lounge|pub)\b/i;
/** A medical campus building (UM/Jackson): a research institute or clinic on university land is not a school kit. */
const MEDICAL_NAME = /\b(institute|research|medical|medicine|health|hospital|clinic|eye|biomedical|professional building|life center)\b/i;
const CHURCH_WORDS = /\b(church|cathedral|temple|synagogue|congregation|chabad|chapel|mosque)\b/i;
/** Names that make a building a works or storage shed whatever its land use (R08). */
const INDUSTRIAL_NAME = /\b(maintenance facility|public storage|self storage|treatment plant)\b/i;
/** Storage by name or Overture category: a storage block is a warehouse at any height (R08). */
const STORAGE_NAME = /\b(public storage|self storage|storage facility)\b/i;
const STORAGE_CATEGORY = /self_storage|storage_facility/;
/** Streets in South Beach and South Pointe built for cars (strip centres and drive-in shops, not the Deco blocks' shopfronts). */
const CAR_STRIP_STREETS = new Set(['Alton Road', 'West Avenue', '5th Street', 'Dade Boulevard', 'MacArthur Causeway']);
const SCHOOL_WORDS = /\b(school|academy|preschool|head start|college|university)\b/i;
const FIRE_WORDS = /\bfire\b|firehouse/i;
/** Shopping streets of the Deco district (R14: a block fronting one is a shopfront, not a MiMo apartment block). */
const SHOP_STREETS = new Set(['Lincoln Road', 'Washington Avenue', 'Collins Avenue']);
/** Places that make a building a shopfront or a venue, not flats (R14). */
const SHOPFRONT_CATEGORY = /store|shop|theat|cinema|venue|florist|music|night_?club/;
/**
 * R15a: names on the beach that say a building is new (a condo, lofts or residences, or a modern hotel brand), not a
 * 1930s Deco hotel; a condominium *association* is often a converted Deco building, so it is not counted.
 */
const MODERN_BEACH_NAME = /\b(condo|condominium|lofts?|residences)\b(?!.*\bassociation\b)|\b(residence inn|courtyard (miami|by marriott)|marriott|crowne plaza|urbanica|hilton|hyatt|hampton inn|holiday inn|aloft|moxy|ac hotel)\b/i;
/** Hotel brands' collections of converted historic hotels (a Deco building, whatever the chain's name). */
const HISTORIC_BRAND_NAME = /\b(curio|autograph|tribute|unbound|historic)\b/i;
const MED_REVIVAL_NAME = /mediterranean|spanish|villa|casa|espa[nñ]ola|hispaniola|mission/i;

/** Overture categories (places.json) by what they say about the building. */
const FUEL_CATEGORY = /^(gas_station|fuel|ev_charging_station|truck_stop)$/;
const PARKING_CATEGORY = /parking/;
const CIVIC_CATEGORY = /^(school|elementary_school|middle_school|high_school|preschool|day_care_preschool|college_university|university|library|church|place_of_worship|synagogue|mosque|temple|fire_station|fire_department|police_department|police_station|courthouse|government_office|town_hall|post_office|community_center|public_school|private_school|charter_school)$|_school$/;
const CHURCH_CATEGORY = /church|worship|synagogue|mosque|temple/;
const SCHOOL_CATEGORY = /school|college|university|preschool/;
const FIRE_CATEGORY = /^fire/;
const BIG_BOX_CATEGORY = /^(supermarket|grocery_store|department_store|warehouse_club_store|home_improvement_store|discount_store|hypermarket|wholesale_store|big_box_store|furniture_store|electronics_store)$/;
const MARINE_CATEGORY = /^(boat_service|boat_dealer|boat_parts_store|boat_builder|boat_repair|shipyard|marina|boatyard|boating_place|boat_storage|boat_hire_service)$/;
const OFFICE_STOREFRONTS = new Set(['office', 'bank']);
/** A service place that is an office tenant (a clinic, a doctor's or dentist's suite) when R16 asks offices or flats. */
/** A service place with a counter or a yard (R11: not a home office). */
const SERVICE_COUNTER_CATEGORY = /store|shop|dealer|repair|body|wash|rental|storage|gallery|studio|salon|school|center|venue/;
const OFFICE_SERVICE_CATEGORY = /health_care|doctor|dentist|medical|clinic|physical_therapy|chiropractor|optometrist|counseling|psychologist|psychiatrist|laboratory/;
const LIVING_CATEGORY = /hotel|lodging|resort|hostel|motel|inn$|bed_and_breakfast|apartment|condominium|residential|service_apartment|vacation_rental/;
const RETAIL_STOREFRONTS = new Set(['cafe', 'restaurant', 'fast-food', 'bar', 'club', 'grocery', 'convenience', 'pharmacy', 'fashion', 'jewelry', 'souvenir', 'beach-shop', 'salon']);

// ---------------------------------------------------------------------------------------------------------------
// Geometry (packet-local metres)

function ringArea(r: readonly Pt[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1];
  return Math.abs(s) / 2;
}

export function footprintArea(b: Pick<MiamiBuilding, 'outline' | 'holes'>): number {
  return ringArea(b.outline) - (b.holes ?? []).reduce((s, h) => s + ringArea(h), 0);
}

function inRing(x: number, z: number, r: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]!;
    const [xj, zj] = r[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(x: number, z: number, outline: readonly Pt[], holes: readonly Pt[][] = []): boolean {
  return inRing(x, z, outline) && !holes.some((h) => inRing(x, z, h));
}

function hull(points: readonly Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The minimum-area rotated rectangle's sides (short, long), by trying each hull edge's direction. */
export function rotatedRect(outline: readonly Pt[]): { short: number; long: number } {
  const h = hull(outline);
  if (h.length < 3) return { short: 0, long: 0 };
  let best = { area: Infinity, short: 0, long: 0 };
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i]!;
    const [bx, bz] = h[(i + 1) % h.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of h) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const a = (u1 - u0) * (v1 - v0);
    if (a < best.area) best = { area: a, short: Math.min(u1 - u0, v1 - v0), long: Math.max(u1 - u0, v1 - v0) };
  }
  return { short: best.short, long: best.long };
}

function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l = dx * dx + dz * dz;
  const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l));
  const x = ax + t * dx - px;
  const z = az + t * dz - pz;
  return x * x + z * z;
}

/** Line segments in 64 m buckets, for nearest-distance queries out to a few tens of metres. */
class SegmentIndex {
  private readonly cells = new Map<string, number[]>();
  private readonly segs: number[] = [];
  private static readonly CELL = 64;

  add(points: readonly Pt[]): void {
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az] = points[i]!;
      const [bx, bz] = points[i + 1]!;
      const k = this.segs.push(ax, az, bx, bz) / 4 - 1;
      const C = SegmentIndex.CELL;
      for (let cx = Math.floor(Math.min(ax, bx) / C); cx <= Math.floor(Math.max(ax, bx) / C); cx++) {
        for (let cz = Math.floor(Math.min(az, bz) / C); cz <= Math.floor(Math.max(az, bz) / C); cz++) {
          const key = `${cx},${cz}`;
          const list = this.cells.get(key);
          if (list) list.push(k);
          else this.cells.set(key, [k]);
        }
      }
    }
  }

  /** The distance from a polygon (its vertices and edges) to the nearest segment, or Infinity past `reach`. */
  distance(outline: readonly Pt[], reach: number): number {
    const C = SegmentIndex.CELL;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of outline) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const seen = new Set<number>();
    let best = Infinity;
    for (let cx = Math.floor((x0 - reach) / C); cx <= Math.floor((x1 + reach) / C); cx++) {
      for (let cz = Math.floor((z0 - reach) / C); cz <= Math.floor((z1 + reach) / C); cz++) {
        for (const k of this.cells.get(`${cx},${cz}`) ?? []) {
          if (seen.has(k)) continue;
          seen.add(k);
          const s = this.segs;
          const [ax, az, bx, bz] = [s[4 * k]!, s[4 * k + 1]!, s[4 * k + 2]!, s[4 * k + 3]!];
          if (inRing(ax, az, outline) || inRing(bx, bz, outline)) return 0;
          for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
            const [px, pz] = outline[i]!;
            const [qx, qz] = outline[j]!;
            best = Math.min(best, segDist2(px, pz, ax, az, bx, bz), segDist2(ax, az, qx, qz, px, pz), segDist2(bx, bz, qx, qz, px, pz));
          }
        }
      }
    }
    const d = Math.sqrt(best);
    return d <= reach ? d : Infinity;
  }
}

/** Polygons in 64 m buckets by their boxes, for "which polygon holds this point". */
class PolygonIndex<P extends { outline: Pt[]; holes?: Pt[][] }> {
  private readonly cells = new Map<string, P[]>();
  private static readonly CELL = 64;

  constructor(polys: readonly P[]) {
    const C = PolygonIndex.CELL;
    for (const p of polys) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of p.outline) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) {
        for (let cz = Math.floor(z0 / C); cz <= Math.floor(z1 / C); cz++) {
          const key = `${cx},${cz}`;
          const list = this.cells.get(key);
          if (list) list.push(p);
          else this.cells.set(key, [p]);
        }
      }
    }
  }

  at(x: number, z: number): P[] {
    const C = PolygonIndex.CELL;
    return (this.cells.get(`${Math.floor(x / C)},${Math.floor(z / C)}`) ?? []).filter((p) => inPolygon(x, z, p.outline, p.holes));
  }
}

/** FNV-1a over the id and a salt, as a fraction in [0, 1): the seeded variant draw (never Math.random). */
export function kitSeed(id: string, salt: string): number {
  let h = 0x811c9dc5;
  const s = `${salt}:${id}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

function pick<V>(id: string, salt: string, options: readonly (readonly [V, number])[]): V {
  const total = options.reduce((s, o) => s + o[1], 0);
  let r = kitSeed(id, salt) * total;
  for (const [v, w] of options) {
    if (r < w) return v;
    r -= w;
  }
  return options[options.length - 1]![0];
}

// ---------------------------------------------------------------------------------------------------------------
// Inputs

interface Place { buildingId: string | null; category: string; storefront: string; floor: string }
interface LandUse { class: string; outline?: Pt[]; holes?: Pt[][]; points?: Pt[]; name?: string }
interface Street { class: string; name?: string; points: Pt[] }

export interface KitOverride {
  type?: KitType;
  era?: KitEra;
  variant?: string;
  tint?: string;
  accent?: string;
  storefront?: string;
  note?: string;
}
export interface KitReserved { id: string; ticket: number; owner: string; note?: string }
export interface KitOverridesDoc {
  meta: Record<string, unknown>;
  reserved: KitReserved[];
  overrides: Record<string, KitOverride>;
}

export interface KitInputs {
  buildings: MiamiBuilding[];
  parts: MiamiBuildingPart[];
  /** Every footprint a hand-built ticket owns, with where that comes from (landmarks.json, a hero...). */
  landmarkIds: Map<string, string>;
  places: Place[];
  landuse: LandUse[];
  streets: Street[];
  overrides: KitOverridesDoc;
}

/** An island landmark's site owns the footprint it falls in only when its stated uncertainty is at most this (m). */
const ISLAND_LANDMARK_SURE_M = 25;

/** A street-level nightlife venue owns its OSM footprint only up to this roof (m). */
const NIGHTLIFE_OWN_MAX_ROOF_M = 16;

/** Island landmark roles whose footprint (the one holding its site point) a hand-built ticket owns. */
const ISLAND_LANDMARK_ROLES = new Set(['public landmark', 'public attraction', 'historic structure', 'terminal or port site locator', 'historic campus locator']);

/** Reads the committed tables (packet-local, as written). */
export function loadKitInputs(): KitInputs {
  const b = readLocal<{ items: MiamiBuilding[]; parts: MiamiBuildingPart[] }>('buildings.json');
  const lm = readLocal<{ items: { key: string; buildingId?: string | null; buildingIds?: string[] | null; markerBuildingId?: string | null }[] }>('landmarks.json');
  const sb = readLocal<{ footprints: { key: string; buildingId: string }[] }>('sb-landmarks.json');
  const night = readLocal<{ items: { key: string; buildingId?: string | null; siteSource?: string; level?: string }[] }>('nightlife.json');
  const islandLm = readLocal<{ items: { id: string; role: string; site: Pt; positionUncertaintyM: number; beyondSea?: boolean }[] }>('island-landmarks.json');
  const civic = readLocal<{ footprints: { landmark: string; buildingId?: string; inBuildings?: boolean; contextOnly?: boolean }[] }>('civic.json');
  const ids = new Set(b.items.map((x) => x.id));
  const landmarkIds = new Map<string, string>();
  const own = (id: string | null | undefined, why: string) => {
    if (id && ids.has(id) && !landmarkIds.has(id)) landmarkIds.set(id, why);
  };
  for (const x of b.items) if (x.landmark) own(x.id, `landmark ${x.landmark}`);
  for (const x of lm.items) {
    own(x.buildingId, `landmarks.json ${x.key}`);
    for (const id of x.buildingIds ?? []) own(id, `landmarks.json ${x.key}`);
    own(x.markerBuildingId, `landmarks.json ${x.key} (marker)`);
  }
  for (const f of sb.footprints) own(f.buildingId, `sb-landmarks.json ${f.key}`);
  for (const f of civic.footprints) if (f.inBuildings && !f.contextOnly) own(f.buildingId, `civic.json ${f.landmark}`);
  // A nightlife venue owns its footprint when it is at street level in an OSM footprint of its own (not a host landmark)
  // that is low enough to be the venue's building (a bar on a tower's ground floor doesn't own the tower).
  const roof = new Map(b.items.map((x) => [x.id, x.roofM]));
  for (const v of night.items) {
    if (v.siteSource === 'osm-footprint' && v.level === 'street' && v.buildingId && (roof.get(v.buildingId) ?? Infinity) <= NIGHTLIFE_OWN_MAX_ROOF_M) own(v.buildingId, `nightlife.json ${v.key}`);
  }
  // Ocean Drive's generic frontage records (frontage-list.ts) stand in for the kit until #1349: they keep their kit type.
  const frontage = new Set(OCEAN_DRIVE_FRONTAGE.map((h) => h.buildingId));
  for (const h of MIAMI_HEROES) if (!frontage.has(h.buildingId)) own(h.buildingId, `hero ${h.key}`);
  for (const s of MIAMI_STATIONS) own(s.buildingId, `station ${s.key}`);
  // Island landmarks are site points with an uncertainty (#1336): the footprint holding the point, for the roles that
  // are buildings, when the point is sure enough to name one footprint (or the footprint's own name agrees, as Cruise
  // Terminal V's does). A rough locator inside a neighbour (port-terminal-a's lands in Garage A) owns nothing.
  const byPoint = new PolygonIndex(b.items);
  for (const l of islandLm.items) {
    if (l.beyondSea || !ISLAND_LANDMARK_ROLES.has(l.role)) continue;
    for (const x of byPoint.at(l.site[0], l.site[1])) {
      if (l.positionUncertaintyM <= ISLAND_LANDMARK_SURE_M || /\bterminal\b/i.test(x.name ?? '')) own(x.id, `island-landmarks.json ${l.id}`);
    }
  }
  const places = readLocal<{ places: Place[] }>('places.json').places;
  const landuse = readLocal<{ items: LandUse[] }>('landuse.json').items;
  const streets = readLocal<{ items: Street[] }>('streets.json').items;
  const overrides = JSON.parse(readFileSync(KIT_OVERRIDES_FILE, 'utf8')) as KitOverridesDoc;
  return { buildings: b.items, parts: b.parts, landmarkIds, places, landuse, streets, overrides };
}

// ---------------------------------------------------------------------------------------------------------------
// Features and the rule table

/** What the rules read about one footprint. */
export interface KitFeatures {
  id: string;
  district: MiamiBuilding['district'];
  island: string | null;
  roofM: number;
  levels: number | null;
  name: string;
  areaM2: number;
  rect: { short: number; long: number };
  z: number;
  landuse: string | null;
  places: Place[];
  /** Distances (m) to the nearest primary/secondary/trunk street, Collins Avenue and the Miami River (Infinity: far). */
  mainStreetM: number;
  collinsM: number;
  riverM: number;
  /** Distance (m) to the nearest car-strip street (CAR_STRIP_STREETS), in South Beach and South Pointe only (Infinity: far or elsewhere). */
  carStripM: number;
  /** Distance (m) to Lincoln Road, Washington Avenue or Collins Avenue (SHOP_STREETS), on the beach only (Infinity: far or elsewhere). */
  shopStreetM: number;
  landmark: string | null;
  /** South Beach and South Pointe, and the few Miami Beach `outer` footprints beside them (MI0's `place` miami-beach, off the islands). */
  beach: boolean;
}

export interface KitResult {
  type: KitType;
  era: KitEra;
  variant: string | null;
}

export interface KitRuleSpec {
  name: Exclude<KitRule, 'override' | 'part-podium'>;
  /** What the rule matches, in words (docs and the overlay's hover). */
  says: string;
  test(f: KitFeatures): KitResult | null;
}

const hasCategory = (f: KitFeatures, re: RegExp) => f.places.some((p) => re.test(p.category));
/** More than half of a footprint's places are in the category (one matched to a neighbour doesn't type it). */
const mostly = (f: KitFeatures, re: RegExp) => f.places.filter((p) => re.test(p.category)).length * 2 > f.places.length;
/** A name that says people live there (R16: flats, not offices, whatever businesses are registered inside). */
const RESIDENTIAL_NAME = /\b(apartments?|condo(minium)?s?|condiminium|residences?|lofts?)\b/i;
const LODGING_NAME = /\b(hotel|suites?|inn|hostel|motel|resort|lodge)\b/i;
/** A hotel: a hotel-lobby or lodging place, or a hotel's name (Overture misses some small ones' lobbies). */
const lodging = (f: KitFeatures) => LODGING_NAME.test(f.name) || f.places.some((p) => p.storefront === 'hotel-lobby' || LIVING_CATEGORY.test(p.category) && !/apartment|condominium|residential/.test(p.category));
const shops = (f: KitFeatures) => f.places.some((p) => RETAIL_STOREFRONTS.has(p.storefront));
/** A low shopfront: under the retail line (with its tolerance), with a shop or food place or on a main street. */
const lowShopfront = (f: KitFeatures) => f.roofM <= T.retailRoofM + T.retailRoofToleranceM && (shops(f) || f.mainStreetM <= T.retailStreetM);
/**
 * A small building's places allow a house (R11) when there is at most one and it is an office or a service with no
 * shop counter: a home office (a contractor, an agent, Overture's `service/unknown`). A shop, food, bank or lodging
 * place, a service that sells or repairs on site (a dealer, a body shop, a phone store), or more than one business
 * makes it commercial.
 */
const homeOfficeOnly = (f: KitFeatures) =>
  f.places.length === 0 ||
  (f.places.length === 1 && (f.places[0]!.storefront === 'office' || (f.places[0]!.storefront === 'service' && !SERVICE_COUNTER_CATEGORY.test(f.places[0]!.category))));
/**
 * R11 on residential land: no place with a counter (a shop, food, bank, lodging, or a service that sells or repairs on
 * site). Home offices are fine; a soul-food kitchen or six salons are not a house.
 */
const storefrontFree = (f: KitFeatures) =>
  f.places.every((p) => !RETAIL_STOREFRONTS.has(p.storefront) && p.storefront !== 'bank' && p.storefront !== 'hotel-lobby' && !(p.storefront === 'service' && SERVICE_COUNTER_CATEGORY.test(p.category)));
const officeLike = (p: Place) => OFFICE_STOREFRONTS.has(p.storefront) || (p.storefront === 'service' && OFFICE_SERVICE_CATEGORY.test(p.category));
/** A shop or restaurant on a campus (more than half its places are shops) is not a civic building. */
const mostlyShops = (f: KitFeatures) => f.places.filter((p) => RETAIL_STOREFRONTS.has(p.storefront)).length * 2 > f.places.length;
const r = (type: KitType, era: KitEra, variant: string | null = null): KitResult => ({ type, era, variant });
/** An Overture category that is a hotel itself (its lobby is in the building), not a generic lodging or rental listing. */
const HOTEL_CATEGORY = /^(hotel|resort|beach_resort|motel|hostel)$/;
/**
 * People live there (R16, and a tower's podium): a residential or lodging name, a hotel place, or other living places
 * (lodging and rental listings, apartments) that are at least `livingPlaceShare` of its places (one lodging listing
 * among a dozen offices is a stray match: an office tenant's address, a short-term rental).
 */
function living(f: KitFeatures): boolean {
  if (RESIDENTIAL_NAME.test(f.name) || LODGING_NAME.test(f.name) || hasCategory(f, HOTEL_CATEGORY)) return true;
  const n = f.places.filter((p) => p.storefront === 'hotel-lobby' || LIVING_CATEGORY.test(p.category)).length;
  return n > 0 && n >= T.livingPlaceShare * f.places.length;
}
/** Offices, not flats (R16, and a tower's podium): mostly office or clinic places, or Downtown, and nobody lives there. */
const officeUse = (f: KitFeatures) => {
  if (living(f)) return false;
  const offices = f.places.filter(officeLike).length;
  return (offices > 0 && offices * 2 >= f.places.length) || f.district === 'downtown';
};
const officeKit = (id: string, era: KitEra = '1970-99') => r('office-midrise', era, kitSeed(id, 'office') < T.officeRibbonShare ? 'ribbon' : 'punched');
const slabKit = (id: string, era: KitEra = '1970-99') => r('condo-slab', era, kitSeed(id, 'slab') < T.slabRibbonShare ? 'ribbon' : 'balcony-band');

/** Civic names whose building is none of the school, church or fire-station kits (a shelter, a consulate, a theatre). */
const GENERIC_CIVIC_NAME = /\b(homeless|consulate|theat(er|re)|amphitheat(er|re)|school board)\b/i;

function civicVariant(f: KitFeatures): string {
  if (GENERIC_CIVIC_NAME.test(f.name)) return 'generic';
  if (CHURCH_WORDS.test(f.name) || MOUNT_CHURCH.test(f.name) || f.landuse === 'religious' || hasCategory(f, CHURCH_CATEGORY)) return 'church';
  if (FIRE_WORDS.test(f.name) || hasCategory(f, FIRE_CATEGORY)) return 'fire-station';
  // A medical campus building on university land (a research institute, an eye hospital, a clinic block) is not a school.
  if (!SCHOOL_WORDS.test(f.name) && (MEDICAL_NAME.test(f.name) || (f.landuse !== 'school' && mostly(f, OFFICE_SERVICE_CATEGORY)))) return 'generic';
  if (SCHOOL_WORDS.test(f.name) || f.landuse === 'school' || f.landuse === 'college' || f.landuse === 'university' || hasCategory(f, SCHOOL_CATEGORY)) return 'school';
  return 'generic';
}

/** A civic category types a building when most of its places are civic (a school renting a floor of a tower doesn't). */
function civicByPlaces(f: KitFeatures): boolean {
  if (f.roofM > T.civicPlaceMaxRoofM || f.places.length === 0) return false;
  const civic = f.places.filter((p) => CIVIC_CATEGORY.test(p.category)).length;
  return civic * 2 > f.places.length;
}

/** House variants and the era each implies (an estimate: listed in approximations.md). */
const HOUSE_ERA: Record<string, KitEra> = { 'med-revival': '1920-45', ranch: '1946-69', 'mid-century': '1946-69', 'modern-white': '2000-', duplex: '1946-69' };

/** The one rule table: first match wins. */
export const KIT_RULE_TABLE: readonly KitRuleSpec[] = [
  {
    name: 'R01-landmark',
    says: 'owned by a hand-built ticket: landmark, hero, station, nightlife venue, island landmark or reserved',
    test: (f) => (f.landmark ? r('landmark', 'unknown') : null),
  },
  { name: 'R02-shed', says: `roof under ${T.shedRoofM} m`, test: (f) => (f.roofM < T.shedRoofM ? r('shed', 'unknown') : null) },
  { name: 'R03-sliver', says: `narrower than ${T.sliverWidthM} m`, test: (f) => (f.rect.short < T.sliverWidthM ? r('sliver', 'unknown') : null) },
  {
    name: 'R04-parking',
    says: `parking name or category, roof ${T.parkingMinRoofM} m or more`,
    test: (f) => ((PARKING_NAME.test(f.name) || hasCategory(f, PARKING_CATEGORY)) && f.roofM >= T.parkingMinRoofM ? r('parking-garage', 'unknown') : null),
  },
  {
    name: 'R05-fuel',
    says: `fuel brand name, or mostly fuel places on a footprint under ${T.fuelMaxRoofM} m`,
    test: (f) => (FUEL_NAME.test(f.name) || (mostly(f, FUEL_CATEGORY) && f.roofM < T.fuelMaxRoofM) ? r('gas-station', 'unknown') : null),
  },
  {
    name: 'R06-civic',
    says: `courthouse, hospital or school name at any height; other civic names (church, fire, library, museum, police, theatre...) up to ${T.civicPlaceMaxRoofM} m and not a tower, club or bar; school/college/religious/hospital land use unless the name says tower; or mostly civic places`,
    test: (f) => {
      const notCivic = NOT_CIVIC_NAME.test(f.name);
      const byName = CIVIC_NAME_ANY_HEIGHT.test(f.name) || ((CIVIC_NAME.test(f.name) || MOUNT_CHURCH.test(f.name)) && !notCivic && f.roofM <= T.civicPlaceMaxRoofM);
      const byUse = ['school', 'college', 'university', 'religious', 'hospital', 'clinic'].includes(f.landuse ?? '') && !mostlyShops(f) && !notCivic;
      return byName || byUse || civicByPlaces(f) ? r('civic', 'unknown', civicVariant(f)) : null;
    },
  },
  { name: 'R07-port', says: 'on PortMiami (Dodge Island) or Terminal Island', test: (f) => (f.island && PORT_ISLANDS.has(f.island) ? r('port-shed', 'unknown') : null) },
  {
    name: 'R08-industrial',
    says: `storage by name or mostly storage places at any height; else industrial or brownfield land use, a works name, or a marine business within ${T.riverM} m of the Miami River, roof under ${T.industrialMaxRoofM} m`,
    test: (f) => {
      if (STORAGE_NAME.test(f.name) || mostly(f, STORAGE_CATEGORY)) return r('industrial', 'unknown', 'warehouse');
      if (f.roofM >= T.industrialMaxRoofM) return null;
      const marine = hasCategory(f, MARINE_CATEGORY) && f.riverM <= T.riverM;
      if (marine) return r('industrial', 'unknown', 'boatyard');
      return f.landuse === 'industrial' || f.landuse === 'brownfield' || INDUSTRIAL_NAME.test(f.name) ? r('industrial', 'unknown', 'warehouse') : null;
    },
  },
  {
    name: 'R09-tower',
    says: `roof ${T.towerRoofM} m or more (or ${T.towerLevels}+ levels in Brickell and Downtown): glass tower, but a condo slab in South Beach, South Pointe and the islands`,
    test: (f) => {
      const core = f.district === 'brickell' || f.district === 'downtown';
      if (!(f.roofM >= T.towerRoofM || (core && (f.levels ?? 0) >= T.towerLevels))) return null;
      const slab = f.beach || (f.island !== null && f.island !== 'brickell-key');
      return slab ? r('condo-slab', '1970-99', 'balcony-band') : r('glass-tower', '2000-');
    },
  },
  {
    name: 'R10-big-box',
    says: `roof up to ${T.bigBoxMaxRoofM} m, ${T.bigBoxMinAreaM2} m² or more, retail/commercial land use or a big-store place; or a store brand's name up to ${T.bigBoxBrandMaxRoofM} m; never with lodging unless the brand names it (a resort is not a store), nor a low beach shopfront block off the car strips (a row of Deco shops)`,
    test: (f) => {
      const brand = BIG_BOX_NAME.test(f.name) && f.roofM <= T.bigBoxBrandMaxRoofM && f.areaM2 >= T.bigBoxBrandMinAreaM2;
      const decoShops = f.beach && lowShopfront(f) && f.carStripM > T.carStripM;
      const box = !lodging(f) && !decoShops && f.roofM <= T.bigBoxMaxRoofM && f.areaM2 >= T.bigBoxMinAreaM2 && (f.landuse === 'retail' || f.landuse === 'commercial' || hasCategory(f, BIG_BOX_CATEGORY));
      return brand || box ? r('big-box', 'unknown') : null;
    },
  },
  {
    name: 'R11-house',
    says: `Venetian, Star, Palm or Hibiscus island up to ${T.islandHouseRoofM} m and under ${T.islandHouseMaxLevels} storeys; or outside South Beach up to ${T.houseRoofM} m and ${T.houseAreaM2} m² on residential land with no shop, food, bank or counter place, or off a main street with no place but one home office (an office, or a service with no counter); never lodging`,
    test: (f) => {
      const island = f.island !== null && (VENETIAN.has(f.island) || STAR_PALM_HIBISCUS.has(f.island));
      let ok = island && !lodging(f) && f.roofM <= T.islandHouseRoofM && (f.levels ?? 0) < T.islandHouseMaxLevels;
      if (!ok && !f.beach && f.roofM <= T.houseRoofM && f.areaM2 <= T.houseAreaM2) {
        ok = (f.landuse === 'residential' && storefrontFree(f)) || (homeOfficeOnly(f) && f.mainStreetM > T.retailStreetM && f.landuse !== 'commercial' && f.landuse !== 'retail');
      }
      if (!ok) return null;
      const v = f.island !== null && STAR_PALM_HIBISCUS.has(f.island)
        ? pick(f.id, 'house', [['modern-white', 1], ['med-revival', 1]] as const)
        : pick(f.id, 'house', [['ranch', 3], ['mid-century', 2], ['med-revival', 3], ['duplex', 2]] as const);
      return r('house', HOUSE_ERA[v]!, v);
    },
  },
  {
    name: 'R12-retail-strip',
    says: `roof up to ${T.retailRoofM} m with a shop or food place, or within ${T.retailStreetM} m of a primary, secondary or trunk street; in South Beach and South Pointe only within ${T.carStripM} m of a car-strip street (Alton Road, West Avenue, 5th Street, Dade Boulevard, MacArthur Causeway) and never with lodging`,
    test: (f) => {
      if (!lowShopfront(f)) return null;
      if (f.beach && (lodging(f) || f.carStripM > T.carStripM)) return null;
      return r('retail-strip', 'unknown');
    },
  },
  {
    name: 'R13-mimo-collins',
    says: `South Beach, ${T.mimoMinRoofM} to ${T.towerRoofM} m, within ${T.collinsM} m of Collins Avenue north of about 23rd Street (beyond the present data: for the north extension)`,
    test: (f) => (f.beach && f.roofM >= T.mimoMinRoofM && f.roofM < T.towerRoofM && f.collinsM <= T.collinsM && f.z < T.collinsNorthZ ? r('mimo', '1946-69', 'hotel') : null),
  },
  {
    name: 'R15a-beach-modern',
    says: `South Beach or South Pointe, ${T.mimoMinRoofM} to ${T.decoMaxRoofM} m, whose name says it is new (condo, lofts, residences, or a modern hotel brand; not a condominium association or a brand's historic collection): a condo slab, era 2000-`,
    test: (f) => {
      if (!f.beach || f.roofM < T.mimoMinRoofM || f.roofM > T.decoMaxRoofM || !MODERN_BEACH_NAME.test(f.name) || HISTORIC_BRAND_NAME.test(f.name)) return null;
      return slabKit(f.id, '2000-');
    },
  },
  {
    name: 'R14-mimo-slab',
    says: `South Beach, ${T.mimoMinRoofM} to ${T.mimoSlabMaxRoofM} m, ${T.mimoSlabMinAreaM2} to ${T.mimoSlabMaxAreaM2} m², long side ${T.mimoSlabAspect}x the short, no hotel, shop or venue in it, not on retail land or within ${T.shopStreetM} m of Lincoln Road, Washington Avenue or Collins (South Beach's long, narrow Deco hotels and shopfronts stay Deco). A heuristic on lot shape: the data can't tell a 1930s block from a 1950s one`,
    test: (f) =>
      f.beach && !lodging(f) && !shops(f) && !hasCategory(f, SHOPFRONT_CATEGORY) && f.landuse !== 'retail' && f.shopStreetM > T.shopStreetM && f.roofM >= T.mimoMinRoofM && f.roofM <= T.mimoSlabMaxRoofM && f.areaM2 >= T.mimoSlabMinAreaM2 && f.areaM2 <= T.mimoSlabMaxAreaM2 && f.rect.long >= T.mimoSlabAspect * f.rect.short
        ? r('mimo', '1946-69', 'apartment')
        : null,
  },
  {
    name: 'R15-deco',
    says: `South Beach up to ${T.decoMaxRoofM} m (a low shopfront with no lodging: commercial; else Mediterranean revival by name, or ${T.decoMedRevivalShare * 100}% by seed)`,
    test: (f) => {
      if (!f.beach || f.roofM > T.decoMaxRoofM) return null;
      if (lowShopfront(f) && !lodging(f)) return r('deco-lowrise', '1920-45', 'commercial');
      const med = MED_REVIVAL_NAME.test(f.name) || kitSeed(f.id, 'deco') < T.decoMedRevivalShare;
      return r('deco-lowrise', '1920-45', med ? 'med-revival' : 'deco');
    },
  },
  {
    name: 'R16-slab',
    says: `roof ${T.slabRoofM} m or more (outside South Beach also ${T.slabMainlandRoofM} m over ${T.slabMainlandMinAreaM2} m² that is not mostly shops or retail land, or ${T.slabMinLevels}+ mapped storeys): condo slab, or an office when its places are mostly offices or clinics, or it is in Downtown, and nobody lives there (a residential or lodging name, or living places at least ${T.livingPlaceShare * 100}% of its places); on Fisher Island Mediterranean revival up to ${T.decoMaxRoofM} m, condo slabs above`,
    test: (f) => {
      // The 12 m line reads only roofs over a real floor plate that is not a row of shops (a 14 m shopping arcade or a
      // stair tower stays low-rise); mapped storeys count whatever the plate.
      const mainlandRoof = f.roofM >= T.slabMainlandRoofM && f.areaM2 >= T.slabMainlandMinAreaM2 && !mostlyShops(f) && f.landuse !== 'retail';
      const mainland = !f.beach && (mainlandRoof || (f.levels ?? 0) >= T.slabMinLevels);
      if (f.roofM < T.slabRoofM && !mainland) return null;
      // Fisher Island is a resort of Mediterranean-revival mid-rises and club buildings, never offices.
      if (f.island === 'fisher-island') return f.roofM <= T.decoMaxRoofM ? r('deco-lowrise', 'unknown', 'med-revival') : slabKit(f.id);
      return officeUse(f) ? officeKit(f.id) : slabKit(f.id);
    },
  },
  {
    name: 'R16a-walkup',
    says: `residential land off Miami Beach and the islands, ${T.walkupMinRoofM} to ${T.walkupMaxRoofM} m on ${T.walkupMinAreaM2} to ${T.walkupMaxAreaM2} m², at most two shops: a walk-up apartment block (condo slab, balcony band, era 1946-69 as an estimate)`,
    test: (f) =>
      !f.beach && f.island === null && f.landuse === 'residential' && f.roofM >= T.walkupMinRoofM && f.roofM <= T.walkupMaxRoofM && f.areaM2 >= T.walkupMinAreaM2 && f.areaM2 <= T.walkupMaxAreaM2 && f.places.filter((p) => RETAIL_STOREFRONTS.has(p.storefront)).length <= 2
        ? r('condo-slab', '1946-69', 'balcony-band')
        : null,
  },
  {
    name: 'R17-lowrise-fallback',
    says: 'everything left: commercial low-rise (Mediterranean revival on Fisher Island; never a seeded Deco look off the beach)',
    test: (f) => r('deco-lowrise', 'unknown', f.island === 'fisher-island' ? 'med-revival' : 'commercial'),
  },
];

/** Builds the features of every building (the slow part: the spatial queries). */
export function kitFeatures(inputs: KitInputs): KitFeatures[] {
  const uses = inputs.landuse.filter((l) => USE_CLASSES.has(l.class) && l.outline) as (LandUse & { outline: Pt[] })[];
  const useArea = new Map(uses.map((u) => [u, ringArea(u.outline)]));
  const useIndex = new PolygonIndex(uses);
  const main = new SegmentIndex();
  const collins = new SegmentIndex();
  const carStrip = new SegmentIndex();
  const shopStreet = new SegmentIndex();
  for (const s of inputs.streets) {
    if (MAIN_STREETS.has(s.class)) main.add(s.points);
    if (s.name === 'Collins Avenue') collins.add(s.points);
    if (s.name && CAR_STRIP_STREETS.has(s.name)) carStrip.add(s.points);
    if (s.name && SHOP_STREETS.has(s.name)) shopStreet.add(s.points);
  }
  const river = new SegmentIndex();
  for (const l of inputs.landuse) {
    if (l.class !== 'river' || l.name !== 'Miami River') continue;
    if (l.points) river.add(l.points);
    if (l.outline) river.add([...l.outline, l.outline[0]!]);
  }
  const placesBy = new Map<string, Place[]>();
  for (const p of inputs.places) {
    if (!p.buildingId) continue;
    const list = placesBy.get(p.buildingId);
    if (list) list.push(p);
    else placesBy.set(p.buildingId, [p]);
  }
  const reserved = new Map(inputs.overrides.reserved.map((x) => [x.id, `reserved for #${x.ticket} ${x.owner}`]));
  return inputs.buildings.map((b) => {
    const [ox, oz] = b.owner ?? b.outline[0]!;
    const beach = BEACH.has(b.district) || (b.district === 'outer' && b.place === 'miami-beach' && !b.island);
    const use = useIndex.at(ox, oz).sort((a, c) => useArea.get(a)! - useArea.get(c)!)[0];
    return {
      id: b.id,
      district: b.district,
      island: b.island ?? null,
      roofM: b.roofM,
      levels: b.levels ?? null,
      name: b.name ?? '',
      areaM2: footprintArea(b),
      rect: rotatedRect(b.outline),
      z: oz,
      landuse: use?.class ?? null,
      places: placesBy.get(b.id) ?? [],
      mainStreetM: main.distance(b.outline, Math.max(T.retailStreetM, 1)),
      collinsM: b.district === 'south-beach' || b.district === 'south-pointe' ? collins.distance(b.outline, T.collinsM) : Infinity,
      riverM: river.distance(b.outline, T.riverM),
      carStripM: beach ? carStrip.distance(b.outline, T.carStripM) : Infinity,
      shopStreetM: beach ? shopStreet.distance(b.outline, T.shopStreetM) : Infinity,
      landmark: inputs.landmarkIds.get(b.id) ?? reserved.get(b.id) ?? null,
      beach,
    };
  });
}

/** One classified footprint: the result and the rule that chose it, plus any override fields. */
export interface KitRecord extends KitResult {
  id: string;
  rule: KitRule;
  tint?: string;
  accent?: string;
  storefront?: string;
}

/** The rules alone (no overrides) for one footprint's features. */
export function classifyFeatures(f: KitFeatures): KitRecord {
  for (const rule of KIT_RULE_TABLE) {
    const res = rule.test(f);
    if (res) return { id: f.id, rule: rule.name, ...res };
  }
  throw new Error(`kit: no rule matched ${f.id}`); // R17 always matches.
}

/** Checks an override's fields against the kit's enums (throws on an unknown type, era, variant or storefront). */
export function checkOverride(id: string, o: KitOverride): void {
  if (o.type !== undefined && !(KIT_TYPES as readonly string[]).includes(o.type)) throw new Error(`kit override ${id}: ${o.type} is not a KitType`);
  if (o.era !== undefined && !(KIT_ERAS as readonly string[]).includes(o.era)) throw new Error(`kit override ${id}: ${o.era} is not a KitEra`);
  if (o.storefront !== undefined && !(KIT_STOREFRONTS as readonly string[]).includes(o.storefront)) throw new Error(`kit override ${id}: ${o.storefront} is not a storefront`);
  for (const c of [o.tint, o.accent]) if (c !== undefined && !/^#[0-9a-f]{6}$/i.test(c)) throw new Error(`kit override ${id}: colour ${c} is not #rrggbb`);
}

/** Applies an override to a rule's result (the loader: after the rules; `rule` becomes `override`). */
export function applyOverride(rec: KitRecord, o: KitOverride): KitRecord {
  checkOverride(rec.id, o);
  const type = o.type ?? rec.type;
  const variants = KIT_TYPE_VARIANTS[type] as readonly string[];
  let variant = o.variant ?? (o.type && o.type !== rec.type ? null : rec.variant);
  if (variant !== null && !variants.includes(variant)) throw new Error(`kit override ${rec.id}: ${variant} is not a variant of ${type}`);
  if (variant === null && variants.length) variant = variants[0]!;
  const out: KitRecord = { id: rec.id, type, era: o.era ?? rec.era, variant, rule: 'override' };
  if (o.tint) out.tint = o.tint.toLowerCase();
  if (o.accent) out.accent = o.accent.toLowerCase();
  if (o.storefront) out.storefront = o.storefront;
  return out;
}

export interface KitClassification {
  buildings: KitRecord[];
  parts: KitRecord[];
  /** The rules' answer before overrides, by id (the spot-check score reads it). */
  byRules: Map<string, KitRecord>;
}

/** Classifies every building (rules, then the `extends` traces take their building's kit, then overrides) and part. */
export function classifyAll(inputs: KitInputs, features: KitFeatures[] = kitFeatures(inputs)): KitClassification {
  const byRules = new Map<string, KitRecord>();
  for (const f of features) byRules.set(f.id, classifyFeatures(f));
  const ov = inputs.overrides.overrides;
  const final = new Map<string, KitRecord>();
  const finalOf = (id: string): KitRecord => {
    const got = final.get(id);
    if (got) return got;
    const rec = byRules.get(id)!;
    const o = ov[id];
    const out = o ? applyOverride(rec, o) : rec;
    final.set(id, out);
    return out;
  };
  const byId = new Map(inputs.buildings.map((b) => [b.id, b]));
  const buildings = inputs.buildings.map((b) => {
    // A trace that continues an OSM building (#1337 `extends`) is that building: it takes its kit and rule.
    if (b.extends && byId.has(b.extends) && !ov[b.id]) {
      const parent = finalOf(b.extends);
      const rec = { ...parent, id: b.id };
      final.set(b.id, rec);
      return rec;
    }
    return finalOf(b.id);
  });
  const featById = new Map(features.map((f) => [f.id, f]));
  const parts = inputs.parts.map((p): KitRecord => {
    const parent = p.buildingId ? final.get(p.buildingId) : undefined;
    const pf = p.buildingId ? featById.get(p.buildingId) : undefined;
    const o = ov[p.id];
    let rec: KitRecord;
    const roof = p.roofM ?? 0;
    // A civic building's tower-height part is a tower unless the building is a courthouse, hospital or school (#1830 review).
    const civicTower = parent?.type === 'civic' && pf && roof >= T.towerRoofM && !CIVIC_NAME_ANY_HEIGHT.test(pf.name);
    if (!parent || !pf) rec = { id: p.id, type: 'deco-lowrise', era: 'unknown', variant: 'commercial', rule: 'R17-lowrise-fallback' };
    else if (parent.rule === 'R09-tower' && roof < T.towerRoofM && roof < T.podiumMaxShare * pf.roofM) {
      // A podium part under a tower (#1830 review): not curtain wall. Offices or flats by R16's evidence, the tower's era;
      // rule `part-podium` so the tower kit (#1422), which draws podiums itself, can tell it from the shaft.
      const kit = officeUse(pf) ? officeKit(p.id, parent.era) : slabKit(p.id, parent.era);
      rec = { id: p.id, rule: 'part-podium', ...kit };
    } else if (civicTower || (parent.type !== 'landmark' && roof >= T.towerRoofM && roof > pf.roofM)) {
      // A tower standing in a podium: R09 by the part's own height, in its building's district.
      const tower = KIT_RULE_TABLE.find((x) => x.name === 'R09-tower')!.test({ ...pf, roofM: p.roofM ?? 0, levels: p.levels ?? null })!;
      rec = { id: p.id, rule: 'R09-tower', ...tower };
    } else rec = { ...parent, id: p.id };
    return o ? applyOverride(rec, o) : rec;
  });
  return { buildings, parts, byRules };
}

// ---------------------------------------------------------------------------------------------------------------
// Output

const typeIndex = (t: KitType) => KIT_TYPES.indexOf(t);
const eraIndex = (e: KitEra) => KIT_ERAS.indexOf(e);
const variantIndex = (v: string | null) => (KIT_VARIANTS as readonly string[]).indexOf(v ?? '');
const ruleIndex = (r: KitRule) => KIT_RULES.indexOf(r);

/** Counts per type, per district and per rule (the PR and the docs quote them). */
export function kitCounts(c: KitClassification, buildings: readonly MiamiBuilding[]): { types: Record<string, number>; districts: Record<string, Record<string, number>>; rules: Record<string, number>; parts: Record<string, number> } {
  const types: Record<string, number> = {};
  const rules: Record<string, number> = {};
  const districts: Record<string, Record<string, number>> = {};
  const parts: Record<string, number> = {};
  const group = (b: MiamiBuilding) => (b.district !== 'outer' ? b.district : b.island ? `outer:${b.island}` : `outer:${b.place ?? 'none'}`);
  c.buildings.forEach((rec, i) => {
    types[rec.type] = (types[rec.type] ?? 0) + 1;
    rules[rec.rule] = (rules[rec.rule] ?? 0) + 1;
    const d = (districts[group(buildings[i]!)] ??= {});
    d[rec.type] = (d[rec.type] ?? 0) + 1;
  });
  for (const rec of c.parts) parts[rec.type] = (parts[rec.type] ?? 0) + 1;
  const sorted = <V>(o: Record<string, V>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { types: sorted(types), districts: sorted(Object.fromEntries(Object.entries(districts).map(([k, v]) => [k, sorted(v)]))), rules: sorted(rules), parts: sorted(parts) };
}

/** kit.json's text: the enum tables and counts in the meta, then one compact row per footprint and per part. */
export function kitText(inputs: KitInputs = loadKitInputs()): string {
  const c = classifyAll(inputs);
  const row = (rec: KitRecord) => JSON.stringify([rec.id, typeIndex(rec.type), eraIndex(rec.era), variantIndex(rec.variant), ruleIndex(rec.rule)]);
  const extras: Record<string, { tint?: string; accent?: string; storefront?: string }> = {};
  for (const rec of [...c.buildings, ...c.parts]) {
    if (rec.tint || rec.accent || rec.storefront) extras[rec.id] = { ...(rec.tint ? { tint: rec.tint } : {}), ...(rec.accent ? { accent: rec.accent } : {}), ...(rec.storefront ? { storefront: rec.storefront } : {}) };
  }
  const meta = {
    frame: MIAMI_DATA_FRAME,
    description: 'Kit type, era, variant and rule of every footprint in buildings.json (items) and every building part (parts), #1348. Rows are [id, type, era, variant, rule], indices into the tables below (variant 0: none). Generated: do not edit; change kit-overrides.json or the rules in tools/miami/src/kit-classify.ts and re-run.',
    command: KIT_COMMAND,
    sources: ['buildings.json', 'landmarks.json', 'sb-landmarks.json', 'civic.json', 'nightlife.json', 'island-landmarks.json', 'places.json', 'landuse.json', 'streets.json', 'kit-overrides.json', 'shared world/miami/hero-list.ts', 'shared world/miami/stations.ts'],
    types: KIT_TYPES,
    eras: KIT_ERAS,
    variants: KIT_VARIANTS,
    rules: KIT_RULES,
    thresholds: KIT_THRESHOLDS,
    counts: kitCounts(c, inputs.buildings),
  };
  return `{"meta":${JSON.stringify(meta)},\n"items":[\n${c.buildings.map(row).join(',\n')}\n],\n"parts":[\n${c.parts.map(row).join(',\n')}\n],\n"extras":${JSON.stringify(extras)}}\n`;
}

/** kit.json read back: id to its record (buildings and parts). */
export function readKitFile(text = readFileSync(KIT_FILE, 'utf8')): { meta: Record<string, unknown>; items: KitRecord[]; parts: KitRecord[] } {
  const doc = JSON.parse(text) as { meta: Record<string, unknown>; items: [string, number, number, number, number][]; parts: [string, number, number, number, number][]; extras: Record<string, { tint?: string; accent?: string; storefront?: string }> };
  const rec = ([id, t, e, v, r]: [string, number, number, number, number]): KitRecord => ({
    id,
    type: KIT_TYPES[t]!,
    era: KIT_ERAS[e]!,
    variant: v === 0 ? null : KIT_VARIANTS[v]!,
    rule: KIT_RULES[r]!,
    ...(doc.extras[id] ?? {}),
  });
  return { meta: doc.meta, items: doc.items.map(rec), parts: doc.parts.map(rec) };
}

/** The register (docs/miami/approximations.md): its R17 block is written by this tool between these markers. */
export const KIT_REGISTER_FILE = join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md');
const REGISTER_START = '<!-- kit-r17:start (written by pnpm --filter @game/miami kit) -->';
const REGISTER_END = '<!-- kit-r17:end -->';
const PREFIX_NAMES: Record<string, string> = { sb: 'South Beach', sp: 'South Pointe', bk: 'Brickell', dt: 'Downtown', ot: 'outer', pt: 'parts' };

/** The register with its R17 block (every footprint the fallback typed, by id prefix) replaced from `kit` (kit.json's text). */
export function kitRegister(kit: string, register: string): string {
  const doc = readKitFile(kit);
  const ids = [...doc.items, ...doc.parts].filter((r) => r.rule === 'R17-lowrise-fallback').map((r) => r.id).sort();
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const key = id.slice(0, 2);
    const list = groups.get(key) ?? [];
    list.push(id);
    groups.set(key, list);
  }
  const lines = [REGISTER_START, '', `${ids.length} footprints and parts typed by \`R17-lowrise-fallback\` (\`deco-lowrise\`, era \`unknown\`; an estimate each):`, ''];
  for (const [key, list] of [...groups].sort()) lines.push(`- **${PREFIX_NAMES[key] ?? key}** (${list.length}): ${list.join(' ')}`);
  lines.push('', REGISTER_END);
  const a = register.indexOf(REGISTER_START);
  const b = register.indexOf(REGISTER_END);
  if (a < 0 || b < a) throw new Error(`docs/miami/approximations.md has no kit R17 block (${REGISTER_START} ... ${REGISTER_END})`);
  return register.slice(0, a) + lines.join('\n') + register.slice(b + REGISTER_END.length);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = kitText();
  const register = readFileSync(KIT_REGISTER_FILE, 'utf8');
  const newRegister = kitRegister(text, register);
  if (process.argv.includes('--check')) {
    const now = readFileSync(KIT_FILE, 'utf8');
    if (now !== text || register !== newRegister) {
      console.error(`assets/miami/kit.json or its R17 block in docs/miami/approximations.md is stale: run ${KIT_COMMAND}`);
      process.exit(1);
    }
    console.log('assets/miami/kit.json and its register block are up to date');
  } else {
    writeFileSync(KIT_FILE, text);
    if (newRegister !== register) writeFileSync(KIT_REGISTER_FILE, newRegister);
    const meta = (JSON.parse(text) as { meta: { counts: unknown } }).meta;
    console.log(JSON.stringify(meta.counts, null, 1));
  }
}
