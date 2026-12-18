/**
 * Writes packages/shared/src/world/miami/place-list-data.ts (#1515): every Miami place worth finding, read from the
 * shipped tables, each with the spot a `?at=` link stands a player on and the point its map pin marks.
 *
 *   pnpm --filter @game/miami place-list
 *
 * Sources (all packet-local metres, as shipped):
 *   landmarks.json   named landmarks (hotels, venues, public buildings, towers), at their OSM footprint (`site`)
 *   nightlife.json   the venues built open (`placement: build`)
 *   water/marinas.json and landuse.json   marinas (a basin point, else the OSM outline's centre)
 *   landuse.json     named parks and beaches
 *   islands.json, island-landmarks.json   the islands and their sights
 * The stand spot is found on the walkable network nearby (streets.json footways, else a road's verge), outside every
 * footprint and clear of the street trees, lamps and furniture, about 14 m from a building (across its sidewalk, so the
 * camera sees it) and never more than 30 m. place-list.test.ts re-runs this and checks the file matches.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data.ts';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame.ts';
import { miamiDistance } from '../../../packages/shared/src/world/miami/lands.ts';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data.ts';
import { COAST_LANDINGS } from '../../../packages/shared/src/world/miami/crossings-data.ts';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide.ts';
import { FROST_SPHERE, PAMM_LENGTH, PAMM_WIDTH, pammXZ } from '../../../packages/shared/src/world/miami/museum-park.ts';

export const PLACE_LIST_FILE = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/place-list-data.ts');
export const PLACE_LIST_COMMAND = 'pnpm --filter @game/miami place-list';

/** The spec's place kinds (MiamiPlaceKind in shared world/miami/place-list.ts). */
export type Kind = 'landmark' | 'venue' | 'marina' | 'park' | 'beach' | 'public' | 'island' | 'view';
/** The map pin's look (shared map.ts PoiKind values), or '' for a place with no pin. */
export type Pin = '' | 'hotel' | 'landmark' | 'club' | 'marina' | 'park' | 'town';

/**
 * One generated row: id, kind, pin kind, pin label, link-list name, note, source (the pin), stand spot, look.
 * Packet-local metres. The same shape as shared world/miami/place-list.ts MiamiPlaceRow.
 */
export type Row = [id: string, kind: Kind, pin: Pin, label: string, name: string, note: string, source: Pt, stand: Pt, look: Pt];

/** The playable Miami box (shared frame.ts MIAMI_EXTENT, packet-local), less a margin. */
const EXTENT = { west: -8100 + 20, east: 860 - 20, north: -2200 + 20, south: 3400 - 20 };
const inExtent = ([x, z]: Pt): boolean => x >= EXTENT.west && x <= EXTENT.east && z >= EXTENT.north && z <= EXTENT.south;

/**
 * Ids the spec and other tickets fixed (docs/MIAMI-ISLAND.md section 10, #1515's adopted list), by source key.
 * Everything else takes its id from its game name.
 */
/**
 * A landmark sharing its building with another stands at its own site: the Pérez Art Museum (the centre of its canopy,
 * shared world/miami/museum-park.ts) and the Frost Museum of Science (its planetarium
 * sphere) share one OSM building, whose centroid is the deck between them.
 */
const SITES: Record<string, Pt> = {
  'perez-art-museum': pammXZ(PAMM_LENGTH / 2, PAMM_WIDTH / 2),
  'frost-science': [FROST_SPHERE.x, FROST_SPHERE.z],
};

const IDS: Record<string, string> = {
  clevelander: 'brooklyner', 'clevelander-beach-club': 'brooklyner-pool', breakwater: 'breakwaiter', colony: 'coloni',
  cardozo: 'cardoza', delano: 'delano', m2: 'club-m3', 'park-central': 'park-centrale', majestic: 'majestique',
  avalon: 'avalone', beacon: 'deacon', 'news-cafe': 'views-cafe', pelican: 'pelicano', 'waldorf-towers': 'wallsdorf',
  mangos: 'mangles', edison: 'addison', 'deco-welcome-center': 'deco-welcome', congress: 'congrats',
  'freedom-tower': 'freedom-tower', 'miami-tower': 'miami-tower', 'brickell-city-centre': 'brickell-city-centre',
  'waldorf-astoria': 'waldolph-astorium',
  'four-seasons': 'four-seasons', 'panorama-tower': 'panorama', 'icon-brickell-north-tower': 'icon-brickell',
  'southeast-financial-center': 'southeast-financial', 'bayside-marketplace': 'bayside', 'kaseya-center': 'bay-arena',
  'adrienne-arsht-center': 'arsht-center', 'miami-dade-county-courthouse': 'courthouse',
  'stephen-p-clark-center': 'government-center', 'maurice-a-ferre-park': 'museum-park', 'espanola-way': 'espanola-way-arcades',
  'miami-beach-convention-center': 'convention-center',
  // Marinas and parks (the first two are the hand-placed marina spots in place-list.ts).
  'miami-beach-marina': 'miami-marina', 'miamarina-bayside': 'miamarina', 'Flamingo Park': 'flamingo-park',
  'South Pointe Park': 'south-pointe', 'Miami Circle at Brickell Point': 'miami-circle', 'Lummus Park': 'lummus-park',
  'Bayfront Park': 'bayfront-park', 'Rickenbacker Marina': 'rickenbacker-marina',
  // Islands and their sights.
  'watson-causeway': 'watson-island', portmiami: 'portmiami', 'fisher-main': 'fisher-marina',
  'fisher-vanderbilt': 'vanderbilt-mansion', 'belle-park-reference': 'belle-isle-park', 'palm-park-reference': 'palm-island-park',
};

/** Landmarks with their name still pending that a spec or ticket links to anyway: the spot works before the name. */
const PENDING_LINKED = new Set(['panorama-tower', 'icon-brickell-north-tower']);
/** Statuses never built open (closed, demolished): no place. */
const GONE = /^(closed|demolished)/;

/** The islands the existing district pins already mark (map.ts), and the four Venetians under its one pin. */
const ISLAND_PINNED = new Set(['watson-causeway', 'portmiami', 'fisher-island', 'brickell-key', 'di-lido', 'san-marco', 'san-marino', 'rivo-alto', 'biscayne-island', 'belle-isle']);
/**
 * Marinas and island sights whose data name is a business's own name: shown by a plain place name instead (vetoable,
 * like the landmark parodies). Maps the data id to [link id, label].
 */
export const RENAMED: Readonly<Record<string, readonly [string, string]>> = {
  epic: ['river-mouth-marina', 'River Mouth Marina'],
  'vice-city': ['brickell-bay-marina', 'Brickell Bay Marina'],
  'fisher-main': ['fisher-marina', 'Fisher Island marina'],
  'fisher-vanderbilt': ['vanderbilt-mansion', 'Fisher Island mansion marina'],
  'sea-isle': ['sea-isle-marina', 'Sea Isle Marina'],
  'watson-jungle-island': ['watson-gardens', 'Watson Island gardens'],
  'port-terminal-b': ['port-terminal-b', 'PortMiami Terminal B'],
};

/**
 * Places with no game land to stand on yet, each with the ticket that builds it. The generator fails on any other miss.
 */
export const NO_LAND_YET: Readonly<Record<string, string>> = {
  'rickenbacker-marina': 'Virginia Key side of the causeway, #1492/#1493',
  'hobie-island-beach-park': 'Rickenbacker Causeway beaches, #1492',
  'virginia-key-beach-north-point-p': 'Virginia Key, #1492',
  'yacht-haven-grande-at-island-gar': 'Watson Island marina docks, #1512',
  'flagler-memorial': 'Monument Island, #1512',
  'flagler-memorial-monument': 'Monument Island, #1512',
  'monument-island': 'Monument Island, #1512',
};

/** Island sights that are a basin, a breakwater arm or a duplicate of a marina or island row: no place. */
const SIGHT_SKIP = /breakwater|center-dock|port-cruise|port-container-south|port-terminal-(aa|a|c|g)$|fisher-main-marina|fisher-mansion-marina|fisher-ferry|terminal-ferry|fisher-golf|fisher-eastern-beach|watson-marina/;
/** Parks smaller than this (m²) are pocket parks: no place of their own. */
const PARK_MIN_AREA = 4000;
/** Parks the existing district pins already mark. */
const PARK_PINNED = new Set(['Lummus Park', 'Bayfront Park']);

/** A link id from a name: lower case, ASCII, hyphens, at most 32 characters (PLACE_TEXT), starting with a letter. */
const slug = (s: string): string => {
  const id = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (/^[0-9]/.test(id) ? 'miami-' + id : id).slice(0, 32).replace(/-$/, '');
};

const r2 = (v: number): number => Math.round(v * 10) / 10;
const pt = (p: Pt): Pt => [r2(p[0]), r2(p[1])];

// ---------------------------------------------------------------------------------------------------------------------
// Geometry

type Seg = [number, number, number, number];

function distSeg(px: number, pz: number, [ax, az, bx, bz]: Seg): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

function inside(px: number, pz: number, ring: readonly Pt[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function edgeDist(px: number, pz: number, ring: readonly Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    d = Math.min(d, distSeg(px, pz, [ax, az, bx, bz]));
  }
  return d;
}

export function centroid(ring: readonly Pt[]): Pt {
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  if (!a) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  return [cx / (3 * a), cz / (3 * a)];
}

const area = (ring: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) a += ring[i]![0] * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * ring[i]![1];
  return Math.abs(a / 2);
};

/** A 32 m bucket grid of things with a position. */
class Grid<T> {
  private cells = new Map<string, T[]>();
  constructor(private readonly size = 32) {}
  private key(ix: number, iz: number): string {
    return ix + ',' + iz;
  }
  add(x0: number, z0: number, x1: number, z1: number, v: T): void {
    for (let ix = Math.floor(Math.min(x0, x1) / this.size); ix <= Math.floor(Math.max(x0, x1) / this.size); ix++)
      for (let iz = Math.floor(Math.min(z0, z1) / this.size); iz <= Math.floor(Math.max(z0, z1) / this.size); iz++) {
        const k = this.key(ix, iz);
        const list = this.cells.get(k);
        if (list) list.push(v);
        else this.cells.set(k, [v]);
      }
  }
  near(x: number, z: number, r: number): T[] {
    const seen = new Set<T>();
    for (let ix = Math.floor((x - r) / this.size); ix <= Math.floor((x + r) / this.size); ix++)
      for (let iz = Math.floor((z - r) / this.size); iz <= Math.floor((z + r) / this.size); iz++) for (const v of this.cells.get(this.key(ix, iz)) ?? []) seen.add(v);
    return [...seen];
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The walkable network and what stands on it

interface Street { class: string; name?: string; widthM?: number; bridge?: boolean; levelRules?: unknown[]; points: Pt[] }
interface Building { id: string; outline: Pt[]; roofM?: number }

/** Paths a player walks on, and roads whose verge (sidewalk) is a stand spot. */
const FOOT = new Set(['footway', 'pedestrian', 'path', 'living_street', 'cycleway']);
const ROAD = new Set(['residential', 'service', 'tertiary', 'secondary', 'primary', 'unclassified']);
/** Clearances (m): a footprint's wall, a street tree's trunk and crown, a lamp post, a piece of furniture. */
const CLEAR = { wall: 1.6, tree: 1.4, lamp: 0.9, furniture: 1.3 };

interface Candidate { x: number; z: number; foot: boolean }

export class Walkable {
  private readonly spots = new Grid<Candidate>();
  private readonly roads = new Grid<{ name: string; seg: Seg }>(64);
  readonly buildings = new Map<string, Building>();
  private readonly footprints = new Grid<Building>(48);
  private readonly obstacles = new Grid<[number, number, number]>(16);

  constructor() {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    const streets = readLocal<{ items: Street[] }>('streets.json').items;
    for (const s of streets) {
      if (s.bridge || (s.levelRules?.length ?? 0) > 0) continue;
      const foot = FOOT.has(s.class);
      const road = ROAD.has(s.class);
      for (let i = 0; i + 1 < s.points.length; i++) {
        const [ax, az] = s.points[i]!;
        const [bx, bz] = s.points[i + 1]!;
        if (s.name && (road || foot)) this.roads.add(ax, az, bx, bz, { name: s.name, seg: [ax, az, bx, bz] });
        if (!foot && !road) continue;
        const len = Math.hypot(bx - ax, bz - az);
        if (!len) continue;
        const n = Math.max(1, Math.round(len / 2));
        const off = road ? (s.widthM ?? 8) / 2 + 2.5 : 0;
        const [nx, nz] = [-(bz - az) / len, (bx - ax) / len];
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const x = ax + (bx - ax) * t;
          const z = az + (bz - az) * t;
          if (foot) this.spots.add(x, z, x, z, { x, z, foot: true });
          else for (const sgn of [1, -1]) this.spots.add(x + nx * off * sgn, z + nz * off * sgn, x + nx * off * sgn, z + nz * off * sgn, { x: x + nx * off * sgn, z: z + nz * off * sgn, foot: false });
        }
      }
    }
    for (const b of readLocal<{ items: Building[] }>('buildings.json').items) {
      this.buildings.set(b.id, b);
      const xs = b.outline.map((p) => p[0]);
      const zs = b.outline.map((p) => p[1]);
      this.footprints.add(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), b);
    }
    const put = (x: number, z: number, r: number): void => this.obstacles.add(x, z, x, z, [x, z, r]);
    for (const t of readLocal<{ trees: number[][] }>('street-trees.json').trees) put(t[0]!, t[1]!, CLEAR.tree);
    for (const l of readLocal<{ lamps: number[][] }>('street-lights.json').lamps) put(l[0]!, l[1]!, CLEAR.lamp);
    for (const f of readLocal<{ items: number[][] }>('street-furniture-poses.json').items) put(f[0]!, f[1]!, CLEAR.furniture);
  }

  /**
   * Whether a player can stand at (x, z): on the game's Miami land (its real coast, with a step of margin, so never on
   * a pier or a seawall's lip), outside every footprint by a wall's clearance and clear of street things.
   */
  clear(x: number, z: number): boolean {
    for (const [dx, dz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]] as const) {
      const p = miamiToWorld(x + dx, z + dz);
      if (miamiDistance(p.x, p.z, 1) > 0) return false;
    }
    for (const b of this.footprints.near(x, z, CLEAR.wall)) if (inside(x, z, b.outline) || edgeDist(x, z, b.outline) < CLEAR.wall) return false;
    for (const [ox, oz, r] of this.obstacles.near(x, z, 2)) if (Math.hypot(x - ox, z - oz) < r) return false;
    return true;
  }

  /** The named street nearest a point, for a place's note. */
  streetNear(x: number, z: number, r = 60): string | null {
    let best: string | null = null;
    let bd = r;
    for (const { name, seg } of this.roads.near(x, z, r)) {
      const d = distSeg(x, z, seg);
      if (d < bd) [best, bd] = [name, d];
    }
    return best;
  }

  /**
   * The best stand spot for a target: a walkable, clear point within `reach` of `at`, whose distance from the target
   * (its footprint's walls, or the point itself) is nearest `ideal` and at most `max`; footways win a tie with a verge.
   * `within`: only points inside this ring (a park's own paths). `front`: the street the building's address is on.
   */
  /** Metres from (x, z) to the nearest stretch of the street named `name` (OSM name, case ignored), up to `r`. */
  toStreet(x: number, z: number, name: string, r = 40): number {
    let d = r;
    const want = name.toLowerCase();
    for (const s of this.roads.near(x, z, r)) if (s.name.toLowerCase() === want) d = Math.min(d, distSeg(x, z, s.seg));
    return d;
  }

  stand(at: Pt, opts: { ring?: readonly Pt[]; ideal: number; max: number; reach: number; within?: readonly Pt[]; front?: string | null }): Pt | null {
    let best: Candidate | null = null;
    let bestScore = Infinity;
    for (const c of this.spots.near(at[0], at[1], opts.reach)) {
      if (Math.hypot(c.x - at[0], c.z - at[1]) > opts.reach) continue;
      if (!inExtent([c.x, c.z])) continue;
      if (opts.within && !inside(c.x, c.z, opts.within)) continue;
      let d: number;
      if (opts.ring) {
        if (inside(c.x, c.z, opts.ring)) continue;
        d = edgeDist(c.x, c.z, opts.ring);
      } else d = Math.hypot(c.x - at[0], c.z - at[1]);
      if (d > opts.max) continue;
      // A building's address street is its front: a spot on any other side (the alley behind) costs 25 m.
      const score = Math.abs(d - opts.ideal) + (c.foot ? 0 : 6) + (opts.front && this.toStreet(c.x, c.z, opts.front) > 25 ? 25 : 0);
      if (score >= bestScore || !this.clear(c.x, c.z)) continue;
      best = c;
      bestScore = score;
    }
    return best ? [best.x, best.z] : null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The list

interface Landmark {
  shafts?: { key: string; site: Pt }[];
  key: string; kind: string; realName: string; realAddress?: string | null; gameName: string | null;
  gameNamePending: string | null; status2026: string | null; site: Pt | null; buildingId?: string | null; nameRule?: string;
}
interface Venue { hostLandmark?: string; key: string; type: string; gameName: string; realAddress?: string; site: Pt | null; buildingId?: string | null; placement: string }
interface Marina { id: string; name: string; x?: number; z?: number; gridScope?: string | null }
interface LandUse { osm: string; class: string; name?: string; outline?: Pt[]; point?: Pt }
interface Island { id: string; name: string; beyondSea: boolean; outline: Pt[] }
interface Sight { id: string; name: string; island: string; site: Pt; beyondSea: boolean }

const NOTES: Record<string, string> = {
  hotel: 'Art Deco hotel', nightlife: 'bar and club', venue: 'venue', public: 'public building', retail: 'shop',
  museum: 'museum', theatre: 'theatre', residential: 'apartments', street: 'pedestrian street', complex: 'towers and mall',
  tower: 'tower',
};
const VENUE_NOTES: Record<string, string> = { club: 'nightclub', bar: 'bar', lounge: 'lounge', restaurant: 'restaurant and bar', rooftop: 'rooftop bar' };

const ABBREV: Record<string, string> = { NE: 'Northeast', NW: 'Northwest', SE: 'Southeast', SW: 'Southwest', N: 'North', S: 'South', E: 'East', W: 'West', St: 'Street', Ave: 'Avenue', Blvd: 'Boulevard', Dr: 'Drive', Rd: 'Road', Pl: 'Place', Ct: 'Court' };

/** The street an address is on, spelled as OSM spells it ("640 Ocean Drive" is Ocean Drive, "29 NE 11th St" Northeast 11th Street). */
export function frontStreet(address?: string | null): string | null {
  const m = /^\s*[\d-]+[A-Z]?\s+([^,]+)/.exec(address ?? '');
  if (!m) return null;
  return m[1]!.trim().split(/\s+/).map((w) => ABBREV[w.replace(/\.$/, '')] ?? w).join(' ');
}

/** Building stand: across the sidewalk from the walls, about 14 m off (at most 30 m). */
const BUILDING = { ideal: 14, max: 30, reach: 140 };
const LANDMARK_APPROACHES: Record<string, Pt> = {
  'miami-tower': [-5997.6, 262.9], // SE 2nd Street, clear of the corner lamp behind the camera.
  'frost-science': [-5691, -1176],
  'one-thousand-museum': [-5797, -1018],
  'four-seasons': [-6059.2, 1794.5],
  'southeast-financial-center': [-5550, 321],
  'waldorf-astoria': [-5666, -276],
  'vizcayne-north-tower': [-5642.4, -230.3],
  // West of the new palm and bin, still facing the NE 2nd Street doorway.
  'vizcayne-south-tower': [-5702.4, -134.1],
};

// The pin belongs to the shaft. Aim each approach at its doorway on the shared podium instead.
// Bay centres checked against the resolved entrance canopies in vizcayne-sites.test.ts.
const VIZCAYNE_DOORS: Record<string, Pt> = {
  'vizcayne-north-tower': [-5663.0, -223.0],
  'vizcayne-south-tower': [-5696.7, -147.0],
};

export function placeRows(w = new Walkable()): Row[] {
  const rows: Row[] = [];
  const ids = new Set<string>();
  const skipped: string[] = [];
  const add = (id: string, kind: Kind, pin: Pin, label: string, name: string, note: string, source: Pt, stand: Pt | null, look: Pt): void => {
    if (ids.has(id)) return;
    if (!stand) {
      skipped.push(id);
      return;
    }
    ids.add(id);
    rows.push([id, kind, pin, pin ? label : '', name, note, pt(source), pt(stand), pt(look)]);
  };
  const building = (site: Pt, buildingId?: string | null, address?: string | null): { ring: Pt[] | undefined; look: Pt; stand: Pt | null } => {
    const b = buildingId ? w.buildings.get(buildingId) : undefined;
    const ring = b?.outline;
    const look = ring ? centroid(ring) : site;
    const front = frontStreet(address);
    // Taller buildings are seen from further off: 14 m for a Deco hotel, up to 30 m for a tower.
    const ideal = Math.min(BUILDING.max - 2, Math.max(BUILDING.ideal, (b?.roofM ?? 0) * 0.4));
    return { ring, look, stand: w.stand(site, ring ? { ring, ...BUILDING, ideal, front } : { ideal: 8, max: 30, reach: 100, front }) };
  };

  const landmarks = readLocal<{ items: Landmark[] }>('landmarks.json').items;
  const landmarkKeys = new Set(landmarks.map((l) => l.key));
  // These three named towers share the complex parcel. Pin them at their separate survey samples.
  const shafts = landmarks.find(l => l.key === 'brickell-city-centre')?.shafts;
  for (const l of landmarks) {
    if (l.kind === 'lifeguard-station' || !l.site || !inExtent(l.site) || GONE.test(l.status2026 ?? '')) continue;
    const pending = !l.gameName || !!l.gameNamePending;
    if (pending && !PENDING_LINKED.has(l.key)) continue;
    const shaft = shafts?.find(s => s.key === l.key);
    const site = shaft?.site ?? SITES[l.key] ?? l.site;
    const built = building(site, l.buildingId, l.realAddress);
    // Its own site is what it looks at too (the shared building's centre is the other landmark's).
    const look = shaft?.site ?? VIZCAYNE_DOORS[l.key] ?? (SITES[l.key] ? site : built.look);
    // Centre the pavement and clearance solver on each reviewed approach.
    const approach = LANDMARK_APPROACHES[l.key];
    const stand = approach
      ? w.stand(approach, { ideal: 0, max: 15, reach: 15 }) ?? built.stand
      : built.stand;
    const street = w.streetNear(site[0], site[1]);
    const kind: Kind = l.kind === 'public' || l.kind === 'museum' || l.kind === 'theatre' || l.kind === 'street' ? 'public' : l.kind === 'nightlife' || l.kind === 'venue' ? 'venue' : 'landmark';
    const pin: Pin = pending ? '' : l.kind === 'hotel' ? 'hotel' : l.kind === 'nightlife' ? 'club' : 'landmark';
    const id = IDS[l.key] ?? slug(l.gameName ?? l.key);
    // A brand's real address is public; its real name never shows (place-list.test.ts).
    const where = l.nameRule === 'brand' ? (l.realAddress ?? (street ? `on ${street}` : '')) : (l.realAddress ?? '');
    const name = pending ? `Miami: a tower on ${street ?? 'Brickell'} ` : `Miami: ${l.gameName}${where ? `, ${where}` : ''}`;
    // Keep the full institutional name in the link list and its established URL.
    const label = l.key === 'frost-science' ? 'Frost Science' : l.gameName ?? '';
    add(id, kind, pin, label, name, NOTES[l.kind] ?? '', site, stand, look);
  }
  for (const v of readLocal<{ items: Venue[] }>('nightlife.json').items) {
    if (v.placement !== 'build' || !v.site || landmarkKeys.has(v.key) || !inExtent(v.site)) continue;
    const id = IDS[v.key] ?? slug(v.gameName);
    const site = shafts?.find(s => s.key === v.hostLandmark)?.site ?? v.site;
    const { look, stand } = building(site, v.buildingId, v.realAddress);
    add(id, 'venue', 'club', v.gameName, `Miami: ${v.gameName}${v.realAddress ? `, ${v.realAddress}` : ''}`, VENUE_NOTES[v.type] ?? 'bar and club', site, stand, look);
  }

  // Marinas: a basin point where the data has one, else the OSM outline's centre; stand on the quay facing it.
  const landuse = readLocal<{ items: LandUse[] }>('landuse.json').items;
  const quay = (at: Pt): Pt | null => w.stand(at, { ideal: 30, max: 140, reach: 160 });
  for (const m of readLocal<{ marinas: Marina[] }>('water/marinas.json').marinas) {
    if (m.x === undefined || m.z === undefined || m.gridScope === 'off_grid' || m.gridScope === 'outside_map_box') continue;
    if (m.id === 'brickell-key' || m.id === 'watson-seaplane') continue; // a baywalk where docking is barred; a launch ramp
    const at: Pt = [m.x, m.z];
    if (!inExtent(at)) continue;
    const [id, label] = RENAMED[m.id] ?? [IDS[m.id] ?? slug(m.name.replace(/\s*\(.*\)/, '')), m.name.replace(/\s*\(.*\)/, '')];
    add(id, 'marina', 'marina', label, `Miami: ${label}, from the quay`, 'marina', at, quay(at), at);
  }
  for (const name of ['Sunset Harbour Yacht Club', 'Rickenbacker Marina']) {
    const m = landuse.find((u) => u.class === 'marina' && u.name === name);
    if (!m) continue;
    if (!m.outline) continue;
    const at = centroid(m.outline);
    if (!inExtent(at)) continue;
    add(IDS[name] ?? slug(name), 'marina', 'marina', name, `Miami: ${name}, from the quay`, 'marina', at, quay(at), at);
  }

  // Parks and beaches: on one of the park's own paths nearest its middle (else the nearest walkable point), facing the middle.
  const named = new Map<string, LandUse>();
  const size = (u: LandUse): number => (u.outline ? area(u.outline) : 0);
  for (const u of landuse) {
    if ((u.class !== 'park' && u.class !== 'beach') || !u.name || /\(historical\)/.test(u.name)) continue;
    if (u.outline ? u.outline.length < 3 || (u.class === 'park' && size(u) < PARK_MIN_AREA && !IDS[u.name]) : !u.point) continue;
    const had = named.get(u.name);
    if (!had || size(u) > size(had)) named.set(u.name, u);
  }
  const landmarkNames = new Set(landmarks.map((l) => l.realName));
  for (const u of [...named.values()].sort((a, b) => a.osm.localeCompare(b.osm))) {
    if (landmarkNames.has(u.name!)) continue;
    const mid = u.outline ? centroid(u.outline) : u.point!;
    if (!inExtent(mid)) continue;
    const r = u.outline ? Math.min(300, Math.sqrt(size(u))) : 20;
    const stand = (u.outline && w.stand(mid, { ideal: 0, max: r + 40, reach: r + 60, within: u.outline })) || w.stand(mid, { ideal: 0, max: r + 60, reach: r + 80 });
    const kind: Kind = u.class === 'beach' ? 'beach' : 'park';
    // The two the district pins already mark keep their pin there (no second one).
    add(IDS[u.name!] ?? slug(u.name!), kind, PARK_PINNED.has(u.name!) ? '' : 'park', u.name!, `Miami: ${u.name}`, kind, mid, stand, mid);
  }

  // Islands (their middle) and their sights.
  for (const i of readLocal<{ items: Island[] }>('islands.json').items) {
    if (i.beyondSea) continue;
    const mid = centroid(i.outline);
    if (!inExtent(mid)) continue;
    const stand = w.stand(mid, { ideal: 0, max: 400, reach: 420, within: i.outline });
    const label = i.name.replace(/\s*\(.*\)/, '');
    add(IDS[i.id] ?? i.id, 'island', ISLAND_PINNED.has(i.id) ? '' : 'town', label, `Miami: ${i.name}`, 'island', mid, stand, mid);
  }
  for (const s of readLocal<{ items: Sight[] }>('island-landmarks.json').items) {
    if (s.beyondSea || SIGHT_SKIP.test(s.id) || !inExtent(s.site)) continue;
    const stand = w.stand(s.site, { ideal: 10, max: 120, reach: 160 });
    const [id, label] = RENAMED[s.id] ?? [IDS[s.id] ?? s.id, s.name];
    add(id, 'view', 'landmark', label, `Miami: ${label}`, 'island sight', s.site, stand, s.site);
  }
  const unexpected = skipped.filter((id) => !NO_LAND_YET[id]);
  if (unexpected.length) throw new Error(`no stand spot found for: ${unexpected.join(', ')} (add a spot or a NO_LAND_YET entry)`);
  return mergeStackedPins(rows);
}

/**
 * Rows whose pins would sit on one point (a hotel and its pool club, clubs in one building): the first keeps the pin
 * and carries every name, the rest keep only their link, so no pin hides under another.
 */
function mergeStackedPins(rows: Row[]): Row[] {
  const out: Row[] = [...rows];
  const first = new Map<string, number>();
  out.forEach((r, i) => {
    if (!r[2]) return;
    const key = `${r[6][0]},${r[6][1]}`;
    const at = first.get(key);
    if (at === undefined) {
      first.set(key, i);
      return;
    }
    const host = out[at]!;
    out[at] = [host[0], host[1], host[2], `${host[3]} · ${r[3]}`, host[4], host[5], host[6], host[7], host[8]];
    out[i] = [r[0], r[1], '', '', r[4], r[5], r[6], r[7], r[8]];
  });
  return out;
}

export function placeListText(rows: readonly Row[] = placeRows()): string {
  const lines = rows.map((r) => `  ${JSON.stringify(r)},`);
  return `/**
 * Real Miami's places (#1515): one row per landmark, venue, marina, park, beach, island and island sight, read from
 * assets/miami (landmarks.json, nightlife.json, water/marinas.json, landuse.json, islands.json, island-landmarks.json;
 * OpenStreetMap via Overture, ODbL, and the research packet). Packet-local metres, placed by the frame's miamiToWorld.
 * GENERATED by tools/miami/src/place-list.ts (\`${PLACE_LIST_COMMAND}\`): do not edit. Read by place-list.ts.
 *
 * Row: id, kind, pin kind ('' = no map pin), pin label, link-list name, note, pin point, stand spot, look-at point.
 */
import type { MiamiPlaceRow } from './place-list';

// prettier-ignore
export const MIAMI_PLACE_ROWS: readonly MiamiPlaceRow[] = [
${lines.join('\n')}
];
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = placeRows();
  writeFileSync(PLACE_LIST_FILE, placeListText(rows));
  console.log(`wrote ${rows.length} places to ${PLACE_LIST_FILE}`);
}
