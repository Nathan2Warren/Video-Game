import type { MiamiBlockout } from '@game/shared';
import { seasonsPalm, seasonsTerrace } from './four-seasons-garden';
import { vizcayneDeck, vizcayneFront } from './vizcayne-podium';
import { PRISM_ID, prismParking } from './prism-tower';
import { musesFrame } from './muses-frame';
import { MASSING_FOOT, prismCap, prismRings } from '@game/shared/miami-blockout-code';
import { CITY_CENTRE, baysOf, edgeFrames, lobbyGlass, offsetRing, podiumBayM, podiumHash, pointInRing, RETAIL_CANOPY, ringArea2, shaftStarts, type EdgeFrame, type FaceRole, type ScreenLook, type TowerCanopy, type TowerEntry, type TowerTier, type UpperLook } from '@game/shared/miami-towers';
import { centreCamber, centreHedges, centreRetail } from './city-centre-retail';
import { ICON_DECK, iconDeck, iconScreen } from './icon-brickell-deck';

/**
 * The tower kit's podiums (MI8, #1422): builds a tower's street-level part from its TowerEntry (shared
 * world/miami/tower-record.ts) on the blockout's own prisms, as plain arrays for one mesh per material per 256 m tile
 * (podium-view.ts). No three.js here, so tests run it without a renderer.
 *
 * What it makes, per podium tier (a blockout prism the kit takes over from the massing):
 * - a ground storey by each face's role: bays between stone piers with lobby or shop glazing set back behind them, a
 *   plinth and a head band, an entrance, a garage's way in, plain service walls;
 * - the storeys above by the tier's look: a garage behind louvres, ribbed or perforated screens (dark open slots between
 *   spandrels, never windows), glazing with spandrels, or panel cladding;
 * - a coping and a roof: plain with plant, or a pool deck with loungers and umbrellas (the beach's own);
 * - canopies: flat, sweeping or glass, a porte-cochère on columns over a paved drop-off, thin ones along shop fronts.
 *
 * No two bases are alike without a record saying so: the bay rhythm, the piers (stone piers, heavy ones or metal fins),
 * the cladding's finish, the mullions, the louvres' pitch and where a garage's stair cores stand are picked by a seed
 * from the building's id (podiumStyle), and an adjoining podium takes its tower's. Behind every tier's faces stands a
 * plain core wall on the outline moved in (mitred, so closed at every corner): what a recess, a reveal or two faces
 * meeting at an odd angle would otherwise let the sky through, now that the massing's prism is gone.
 *
 * Fine pattern (louvre blades, ribs, perforations, panel joints, pavers, mullions, lit rooms) is painted by the
 * materials from each vertex's facade metres and `look`, so a podium is a few thousand triangles, not a few hundred
 * thousand. Four slots, so at most four draws a tile: `wall` (everything opaque), `glass` (glazing and pool water),
 * `sign` (lettering) and `detail` (furniture, drawn only near).
 */

type PodiumFootprints = Pick<MiamiBlockout, 'buildingPrism' | 'prismBottom' | 'prismRing' | 'ringStart' | 'xz'>;

export const PODIUM_SLOTS = ['wall', 'glass', 'sign', 'detail'] as const;
export type PodiumSlot = (typeof PODIUM_SLOTS)[number];

/**
 * `look.x` of the wall and detail slots: which surface the material paints. A Panel's `look.w` is its finish
 * (WallFinish); a Soffit's `look.z` 1 is a plain glow with no downlight discs (a narrow one seen edge-on from the
 * street reads as a dotted line), 2 timber boards with the discs, and its `look.w` how strong it is at night.
 */
export const WallStyle = { Panel: 0, Louvre: 1, Ribs: 2, Perforated: 3, Dark: 4, Deck: 5, Metal: 6, Soffit: 7, Lawn: 8 } as const;
/** A panel's finish: precast or stucco, honed stone (smoother, veined), or painted metal panels. */
export const WallFinish = { Precast: 0, Stone: 1, Metal: 2 } as const;
/**
 * `look.x` of the glass slot: the style, plus how lit the room behind is at night (0..1) times LIT_SCALE in its
 * fraction. `look.y` is the mullions' spacing (m), `look.z` the pane's foot (m over the ground) and `look.w` its height.
 */
export const GlassStyle = { Lobby: 0, Shop: 1, Office: 2, Water: 3, Clear: 4 } as const;
export const LIT_SCALE = 0.9;

/** How far glazing sits behind the piers' line (m), and how far piers, bands and spandrels stand proud of it. */
const RECESS = 0.3;
const PROUD = 0.14;
/** The core wall behind a tier's faces: this far inside the outline (m), behind every recess. */
export const CORE_IN = RECESS + 0.06;
/** A shop sign's letters (m): one height along a sign band. */
export const SIGN_LETTER_M = 0.56;

/**
 * What a podium picks by its seed (its building's id, or its tower's for an adjoining podium): tools/miami/src/towers.ts
 * places shop signs by the same bay rhythm (tower-record.ts podiumBayM).
 */
export interface PodiumStyle {
  /** Bays along a lobby or shop face (m). */
  bayM: number;
  /** Stone piers, heavy masonry piers, or thin metal fins standing well proud of a glass wall. */
  pier: 'pier' | 'heavy' | 'fin';
  /** A stone pier's half-width as a share of its bay. */
  pierShare: number;
  finish: number;
  /** Mullions along lobby glass (m). */
  mullionM: number;
  /** Louvre blades' pitch on a garage (m). */
  louvreM: number;
  /** How much of the tint the glass keeps (each building a shade its own). */
  glassShade: number;
}

export function podiumStyle(seedId: string): PodiumStyle {
  const h = podiumHash(`style:${seedId}`);
  return {
    bayM: podiumBayM(seedId),
    pier: (['pier', 'pier', 'heavy', 'fin', 'pier', 'fin'] as const)[h % 6]!,
    pierShare: [0.05, 0.065, 0.08][(h >>> 4) % 3]!,
    finish: [WallFinish.Precast, WallFinish.Stone, WallFinish.Precast, WallFinish.Stone, WallFinish.Metal][(h >>> 7) % 5]!,
    mullionM: [1.5, 1.8, 2.4][(h >>> 11) % 3]!,
    louvreM: [0.16, 0.2, 0.27][(h >>> 14) % 3]!,
    glassShade: 0.82 + ((h >>> 17) % 5) * 0.06,
  };
}
/** The head band over a ground storey's glazing (m). */
const HEAD = 0.5;
/** A coping's height over a plain roof, and a parapet's round a deck people use (m). */
export const COPING_M = 0.45;
/** How far a coping stands out from its wall (m): enough that it never fights a shaft's wall flush with the podium's, seen from across the bay. */
const COPING_PROUD = 0.1;
export const PARAPET_M = 1.1;

type V3 = readonly [number, number, number];
type RGB = readonly [number, number, number];
type V4 = readonly [number, number, number, number];
type Pt = readonly [number, number];

export interface PodiumPart {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  look: Float32Array;
  index: Uint32Array;
  /** Each building's run in the index ([start, count]): a building cut into chunks leaves its podium out. */
  runs: Map<number, [number, number]>;
}

/** A small model stamped onto pool decks (the beach's lounger and umbrella): positions, normals, colours (linear), triangles. */
export interface PodiumStamp {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  color: ArrayLike<number>;
  index: ArrayLike<number>;
}

/** Where lettering lives: a uv rect per text and its width over its height. */
export interface PodiumSignAtlas {
  sign(text: string): { uv: readonly [number, number, number, number]; aspect: number };
}

export interface PodiumOptions {
  /** Low: fewer sides on columns, fewer loungers. */
  coarse?: boolean;
  atlas?: PodiumSignAtlas;
  lounger?: PodiumStamp;
  umbrella?: PodiumStamp;
}

/** What one podium came to (tests, the PR's numbers). */
export interface PodiumStats {
  triangles: Record<PodiumSlot, number>;
  /** Every lobby or glazed ground face's glass, bottom and top over the ground (m). */
  lobbyGlass: { role: FaceRole; y0: number; y1: number }[];
  /** The highest point of every canopy built (m over the ground). */
  canopyTops: number[];
  /** Each sign band's letter height (m), one per face that has signs. */
  signHeights: number[];
  /** Each tier's deck (m over the ground), in the entry's order. */
  tierTops: number[];
}

class Arrays {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly look: number[] = [];
  readonly idx: number[] = [];
  readonly runs = new Map<number, [number, number]>();
  get vertices(): number {
    return this.pos.length / 3;
  }

  /** Where every array stands now: `rewind` cuts them back to it. */
  mark(): { pos: number; nrm: number; uv: number; col: number; look: number; idx: number } {
    return { pos: this.pos.length, nrm: this.nrm.length, uv: this.uv.length, col: this.col.length, look: this.look.length, idx: this.idx.length };
  }

  rewind(m: { pos: number; nrm: number; uv: number; col: number; look: number; idx: number }): void {
    this.pos.length = m.pos;
    this.nrm.length = m.nrm;
    this.uv.length = m.uv;
    this.col.length = m.col;
    this.look.length = m.look;
    this.idx.length = m.idx;
  }

  /** A quad a, b, c, d (in order round it), wound to face `n`. `uv`: [u0, v0, u1, v1] for a and c, b and d taking one of each. */
  quad(a: V3, b: V3, c: V3, d: V3, n: V3, uv: V4, col: RGB, look: V4): void {
    const v0 = this.vertices;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let k = 0; k < 4; k++) {
      this.nrm.push(n[0], n[1], n[2]);
      this.col.push(col[0], col[1], col[2]);
      this.look.push(look[0], look[1], look[2], look[3]);
    }
    this.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = (uy * wz - uz * wy) * n[0] + (uz * wx - ux * wz) * n[1] + (ux * wy - uy * wx) * n[2];
    if (facing >= 0) this.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    else this.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
  }

  part(): PodiumPart {
    return { position: Float32Array.from(this.pos), normal: Float32Array.from(this.nrm), uv: Float32Array.from(this.uv), color: Float32Array.from(this.col), look: Float32Array.from(this.look), index: Uint32Array.from(this.idx), runs: this.runs };
  }
}

/** An sRGB hex colour as linear RGB (vertex colours are linear). */
export function linear(hex: string, shade = 1): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => {
    const s = v / 255;
    return (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * shade;
  };
  return [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)];
}

const UP: V3 = [0, 1, 0];
const DOWN: V3 = [0, -1, 0];
const DARK: RGB = [0.012, 0.013, 0.015];
const ROOF: RGB = linear('#8f8e8a');
const FRAME: RGB = linear('#2a2d30');
/** A porte-cochère's ceiling: warm timber boards under the white fascia (a guess, as its size is). */
const TIMBER_SOFFIT: RGB = linear('#b08d68');

/** A face of a tier being built: its frame, where its facade metres start, and the building's base. */
interface Face {
  f: EdgeFrame;
  /** Facade metres at the edge's start (run round the ring, so panel joints carry round corners). */
  U: number;
  base: number;
}

type Cols = {
  wall: RGB; trim: RGB; glass: RGB; screen: RGB; canopy: RGB;
  deckLight?: { paving: number; coping: number };
};

export class PodiumBuilder {
  private readonly slots: Record<PodiumSlot, Arrays> = { wall: new Arrays(), glass: new Arrays(), sign: new Arrays(), detail: new Arrays() };
  podiums = 0;
  /** The style of the podium being added. */
  private style: PodiumStyle = podiumStyle('');

  constructor(private readonly opts: PodiumOptions = {}) {}

  /**
   * Adds building `b`'s podium, standing on `base` (ground.ts miamiBaseY). All of it or none: if any part throws,
   * every slot is cut back to where it stood, so no half-built podium is drawn while the massing still draws the
   * building, and the error is thrown on.
   */
  add(d: PodiumFootprints, b: number, entry: TowerEntry, base: number): PodiumStats {
    const marks = PODIUM_SLOTS.map((s) => this.slots[s].mark());
    try {
      return this.build(d, b, entry, base, marks.map((m) => m.idx));
    } catch (err) {
      PODIUM_SLOTS.forEach((s, k) => this.slots[s].rewind(marks[k]!));
      throw err;
    }
  }

  private build(d: PodiumFootprints, b: number, entry: TowerEntry, base: number, starts: readonly number[]): PodiumStats {
    const p = entry.podium;
    const seedId = entry.of ?? entry.id;
    const style = (this.style = podiumStyle(seedId));
    const first = d.buildingPrism[b]!;
    const count = d.buildingPrism[b + 1]! - first;
    const soffit = d.prismBottom[first]!;
    const stats: PodiumStats = { triangles: { wall: 0, glass: 0, sign: 0, detail: 0 }, lobbyGlass: [], canopyTops: [], signHeights: [], tierTops: [] };
    const tierPrisms = new Set(p.tiers.flatMap((t) => [t.prism, ...(t.also ?? [])]));
    // What stands on the podium's roofs (the shafts, and tiers on tiers): pools and plant keep clear of them.
    const ringsOf = (k: number): Pt[][] => (k < count ? (prismRings(d, first + k) as Pt[][]) : []);
    const glass = linear(p.colours.glass, style.glassShade);
    const poolCourt = entry.id === 'dt-w992535953';
    const col: Cols = { wall: linear(p.colours.wall), trim: linear(p.colours.trim), glass, screen: linear(p.colours.screen), canopy: linear(p.colours.canopy) };
    // Reuse the pool court's warm light on Panorama's terrace and lift cores.
    if (poolCourt) col.deckLight = { paving: 1.65, coping: 5.95 };
    else if (entry.key === 'panorama-tower') col.deckLight = { paving: 0.88, coping: 2.7 };
    p.tiers.forEach((t, ti) => {
      const rings = ringsOf(t.prism);
      const ring = rings[0];
      if (!ring || ring.length < 3) return;
      const frames = edgeFrames(ring);
      const faces: Face[] = [];
      let U = 0;
      for (const f of frames) {
        faces.push({ f, U, base });
        U += f.len;
      }
      stats.tierTops.push(t.y1);
      if (entry.id === CITY_CENTRE && t.prism === 0) {
        const lawn: V4 = [WallStyle.Lawn, 0, 0, 0];
        for (const h of centreHedges(d, first, entry))
          this.box('wall', h.centre, h.axis, h.width, h.depth, base + h.deck, h.height, linear('#3b582a'), lawn, lawn);
        return centreRetail(this.slots, d, first, base, t,
          (ring, y, up) => this.cap([ring], base + y, col.screen, [WallStyle.Metal, 0, 0, 0], up));
      }
      if (t.canopy) {
        const { wall, glass } = this.slots;
        const w = wall.pos.length, g = glass.pos.length;
        this.trellis(t, faces, rings, base, col.canopy, col.glass);
        if (entry.id === CITY_CENTRE) {
          centreCamber(wall, w, ring[0]!, base + t.y0);
          centreCamber(glass, g, ring[0]!, base + t.y0);
        }
        stats.canopyTops.push(t.y1);
        return;
      }
      const terrace = entry.key === 'four-seasons' && seasonsTerrace(t.part);
      if (terrace) {
        const face = faces[terrace.edge]!, len = face.f.len;
        const sill = terrace.from + 0.55;
        this.proud('wall', face, 0, len, terrace.from, sill, 0, 0.35, col.trim, this.panel(3.6, 0));
        for (const u of [0, len - 0.6])
          this.proud('wall', face, u, u + 0.6, sill, t.y1, 0, 0.32, col.trim, this.panel(0, 1.6), true, false, false);
      }
      const height = t.y1 - t.y0;
      // The ground storey: a lobby base is all of it; a low tier (under a storey and a half over it) too.
      const split = t.y0 === 0 && height >= p.groundM + 2.6 ? p.groundM : height;
      const ribbon = (t.y0 === 0 || t.prism === 0) && p.ribbonM !== undefined && p.ribbonM < t.y1 - 1 ? p.ribbonM : 0;
      const roofed = !shaftStarts(entry).some(([k, from]) => k === t.prism && Math.abs(from - t.y1) < 0.01);
      // The core wall's line: the outline moved in. A sliver too thin to hold one (the line would cross itself and
      // stand outside the far face) goes without: nothing is recessed deep enough in it to matter.
      const moved = offsetRing(ring, -CORE_IN);
      const inner = moved.every(([x, z]) => pointInRing(ring, x, z)) ? moved : null;
      const coreOf = (face: Face, i: number, y0: number, gate: Gate | null): void => {
        if (!inner) return;
        this.core(face, inner[i]!, inner[(i + 1) % inner.length]!, y0, t.y1, col.wall, gate);
        if (!poolCourt && entry.id !== 'dt-w992535952') return;
        // Close a sharp re-entrant corner behind the recessed cladding. At an acute
        // notch the mitre alone can leave a deep slit between the two screens.
        const prev = faces[(i + faces.length - 1) % faces.length]!;
        const f = face.f, g = prev.f;
        if (f.dx * g.nx + f.dz * g.nz <= 0 || Math.hypot(f.ax - inner[i]![0], f.az - inner[i]![1]) <= CORE_IN * 1.5) return;
        const lo = t.y0 || split;
        if (lo >= t.y1) return;
        const a = (y: number) => this.at(prev, g.len, y, -0.1);
        const b = (y: number) => this.at(face, 0, y, -0.1);
        const n = Math.hypot(f.nx + g.nx, f.nz + g.nz);
        this.slots.wall.quad(a(lo), b(lo), b(t.y1), a(t.y1), [(f.nx + g.nx) / n, 0, (f.nz + g.nz) / n], [0, lo, 0.2, t.y1], col.wall, this.panel(0, 0));
      };
      faces.forEach((face, i) => {
        // An edge too short to build a face on still closes the core's line.
        if (face.f.len < 0.05) return coreOf(face, i, t.y0 > 0 ? t.y0 : MASSING_FOOT, null);
        const role = (t.faces[i] ?? 'B') as FaceRole;
        const seed = podiumHash(`${entry.id}:${ti}:${i}`);
        const upper: UpperLook = role === 'B' ? 'solid' : ({ s: 'screen', g: 'glazed', p: 'solid' } as const)[t.uppers?.[i] as 's' | 'g' | 'p'] ?? t.upper;
        if (t.y0 > 0) {
          coreOf(face, i, t.y0, null);
          if (seedId === PRISM_ID && role !== 'B') return prismParking(this.slots.wall, face.f, base, t.y0, t.y1, p.groundM);
          // The second level of shops continues over the open street.
          const band = role !== 'B' && ribbon > t.y0 + 2 ? ribbon : t.y0;
          if (band > t.y0) {
            this.upper(face, t.y0, band, 'glazed', p.screen, p.levelM, col, false, seed, true);
            this.proud('wall', face, 0, face.f.len, band - 0.9, band, 0, 0.4, col.canopy, [WallStyle.Metal, 0, 0, 0]);
          }
          this.upper(face, band, t.y1, role === 'B' ? 'solid' : upper, p.screen, p.levelM, col, role === 'B', seed, !roofed);
          return;
        }
        // On the ground: the storey at the street by role, then (a retail ribbon, then) the storeys above.
        const top = role === 'B' || role === 'S' ? split : Math.max(split, ribbon);
        const signs = p.signs.filter((s) => s.tier === ti && s.edge === i);
        const door = p.canopies.find((c) => c.tier === ti && c.edge === i);
        let gate: Gate | null = null;
        if (entry.id === 'dt-r5984014' && role !== 'P' && role !== 'B') {
          coreOf(face, i, MASSING_FOOT, null);
          this.baysideDeck(face, split, t.y1, col, false);
          return;
        }
        if (role === 'B') this.wallQuad('wall', face, 0, face.f.len, MASSING_FOOT, split, 0, col.wall, this.panel(0, 0));
        else if (role === 'S' || role === 'U') this.service(face, split, col, seed);
        else {
          const built = this.bays(face, role, split, ribbon, p.use ?? '', col, signs, door ? (door.u0 + door.u1) / 2 : face.f.len / 2, seed);
          stats.lobbyGlass.push(...built.glass);
          if (built.letter) stats.signHeights.push(built.letter);
          gate = built.gate;
        }
        coreOf(face, i, MASSING_FOOT, gate);
        if (seedId === PRISM_ID && role !== 'B') return prismParking(this.slots.wall, face.f, base, top, t.y1, p.groundM);
        if (entry.id === 'dt-r5984014' && role === 'P') return this.baysideDeck(face, split, t.y1, col, true);
        if (entry.id === 'dt-w1105389913' && upper === 'glazed') {
          return vizcayneFront(this.slots, face.f, base, top, t.y1, style.bayM, door,
            (...args) => this.lettering(face, ...args));
        }
        if (entry.id === ICON_DECK && i === 22) return iconScreen(this.slots.wall, face.f, base, top, t.y1);
        if (entry.id === 'dt-w436126818') {
          // North and west each have intermediate survey points along a straight run.
          const corner = (other: EdgeFrame) => face.f.dx * other.dx + face.f.dz * other.dz < 0.999;
          const left = corner(frames[(i + frames.length - 1) % frames.length]!);
          const right = corner(frames[(i + 1) % frames.length]!);
          return this.metOneParking(face, top, t.y1, p.levelM, col, left, right);
        }
        if (entry.id === 'dt-w204197048' && role === 'L') {
          this.proud('wall', face, 0, face.f.len, 3.86, 5.12, -RECESS, 0.29, col.wall, this.panel(0, 0));
        }
        if (t.y1 > top + 0.05) this.upper(face, top, t.y1, upper, p.screen, p.levelM, col, role === 'B', seed, !roofed, poolCourt);
      });
      // A courtyard's walls (a hole in the tier's outline): plain cladding looking into it.
      for (const hole of rings.slice(1)) {
        let HU = 0;
        for (const f of edgeFrames(hole)) {
          // The frame turned round: along the edge the other way, looking into the hole.
          const into: EdgeFrame = { ax: f.ax + f.dx * f.len, az: f.az + f.dz * f.len, dx: -f.dx, dz: -f.dz, nx: -f.nx, nz: -f.nz, len: f.len, facing: (f.facing + 180) % 360 };
          if (f.len >= 0.05) this.wallQuad('wall', { f: into, U: HU, base }, 0, f.len, t.y0 > 0 ? t.y0 : MASSING_FOOT, t.y1, 0, col.wall, this.panel(3.6, p.levelM / 2));
          HU += f.len;
        }
      }
      // The street sees the underside of the overhang. The ground-floor
      // wings meet it directly without exposed roofs, plant or parapets.
      if (soffit > 0 && t.prism === 0) this.cap(rings, base + soffit, col.wall, [WallStyle.Panel, 0, 0, 0], -1);
      if (soffit > 0 && t.y0 === 0 && Math.abs(t.y1 - soffit) < 0.01) return;
      if (roofed && entry.id === 'dt-w1105389913' && t.roof === 'pool') {
        const south = p.canopies.find(c => c.shape === 'glass')!;
        return vizcayneDeck(this.slots, ring, base + t.y1, south.edge, !!this.opts.coarse, (x, z, yaw) => {
          if (this.opts.lounger) this.stamp(this.opts.lounger, x, base + t.y1, z, yaw, 1);
        });
      }
      if (roofed) this.roof(t, rings, base, col, tierPrisms, ringsOf, count, podiumHash(entry.id + ti), poolCourt, entry);
    });
    for (const c of p.canopies) {
      const t = p.tiers[c.tier];
      const ring = t ? ringsOf(t.prism)[0] : undefined;
      if (!t || !ring) continue;
      const frames = edgeFrames(ring);
      const f = frames[c.edge];
      if (!f) continue;
      const face = { f, U: 0, base };
      if (entry.key === 'four-seasons') {
        for (const u of [c.u0 + 2, c.u1 - 2]) {
          const [x, y, z] = this.at(face, u, 0, 1.1);
          seasonsPalm(this.slots.detail, x, y, z, 2.2, u, !!this.opts.coarse);
        }
      }
      stats.canopyTops.push(entry.id === 'dt-w204197048' ? this.portHotelAwning(face, c, col) : this.canopy(face, c, col));
    }
    const framed = entry.shafts?.find((s) => s.exoskeleton === 'muses');
    if (framed) {
      const ring = framed.prisms.map(([k]) => ringsOf(k)[0]).find((r) => r?.length === 4);
      if (ring) {
        const lift = ([x, y, z]: V3): V3 => [x, y + base, z];
        musesFrame(ring, framed.fromM, framed.roofM, 'podium', (a, b, c, d, n) => {
          this.slots.wall.quad(lift(a), lift(b), lift(c), lift(d), n, [0, a[1], 1, c[1]], col.wall, this.panel(0, 0));
        });
      }
    }
    this.podiums++;
    PODIUM_SLOTS.forEach((s, k) => {
      const a = this.slots[s];
      const n = a.idx.length - starts[k]!;
      if (n) a.runs.set(b, [starts[k]!, n]);
      stats.triangles[s] = n / 3;
    });
    return stats;
  }

  /** The built parts, by slot (a slot with nothing in it is left out). */
  finish(): Map<PodiumSlot, PodiumPart> {
    const out = new Map<PodiumSlot, PodiumPart>();
    for (const s of PODIUM_SLOTS) if (this.slots[s].idx.length) out.set(s, this.slots[s].part());
    return out;
  }

  // ---- primitives ----

  /** A cladding look in the podium's finish: joints every `pw` metres along and `ph` up (0: none). */
  private panel(pw: number, ph: number): V4 {
    return [WallStyle.Panel, pw, ph, this.style.finish];
  }

  private at(face: Face, u: number, y: number, out: number): V3 {
    const f = face.f;
    return [f.ax + f.dx * u + f.nx * out, face.base + y, f.az + f.dz * u + f.nz * out];
  }

  /** A quad in a face's plane moved `out`, from u0 to u1 along it and y0 to y1 over the base. */
  private wallQuad(slot: PodiumSlot, face: Face, u0: number, u1: number, y0: number, y1: number, out: number, col: RGB, look: V4): void {
    if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3) return;
    const f = face.f;
    this.slots[slot].quad(this.at(face, u0, y0, out), this.at(face, u1, y0, out), this.at(face, u1, y1, out), this.at(face, u0, y1, out), [f.nx, 0, f.nz], [face.U + u0, y0, face.U + u1, y1], col, look);
  }

  /** A quad across a face (a reveal, an end cap) at `u`, from out0 to out1, facing along the face (`dir` 1) or back along it (-1). */
  private sideQuad(slot: PodiumSlot, face: Face, u: number, out0: number, out1: number, y0: number, y1: number, dir: 1 | -1, col: RGB, look: V4): void {
    if (Math.abs(out1 - out0) < 1e-3 || y1 - y0 < 1e-3) return;
    const f = face.f;
    this.slots[slot].quad(this.at(face, u, y0, out0), this.at(face, u, y0, out1), this.at(face, u, y1, out1), this.at(face, u, y1, out0), [f.dx * dir, 0, f.dz * dir], [out0, y0, out1, y1], col, look);
  }

  /** A level quad (a ledge, a soffit) from u0 to u1 and out0 to out1 at height y, facing up or down. */
  private flatQuad(slot: PodiumSlot, face: Face, u0: number, u1: number, out0: number, out1: number, y: number, up: boolean, col: RGB, look: V4): void {
    if (u1 - u0 < 1e-3 || Math.abs(out1 - out0) < 1e-3) return;
    this.slots[slot].quad(this.at(face, u0, y, out0), this.at(face, u1, y, out0), this.at(face, u1, y, out1), this.at(face, u0, y, out1), up ? UP : DOWN, [face.U + u0, out0, face.U + u1, out1], col, look);
  }

  /** A box standing proud of a face: its front, the sides and the top and bottom asked for. */
  private proud(slot: PodiumSlot, face: Face, u0: number, u1: number, y0: number, y1: number, out0: number, out1: number, col: RGB, look: V4, sides = true, top = true, bottom = true): void {
    this.wallQuad(slot, face, u0, u1, y0, y1, out1, col, look);
    if (sides) {
      this.sideQuad(slot, face, u0, out0, out1, y0, y1, -1, col, look);
      this.sideQuad(slot, face, u1, out0, out1, y0, y1, 1, col, look);
    }
    if (top) this.flatQuad(slot, face, u0, u1, out0, out1, y1, true, col, look);
    if (bottom) this.flatQuad(slot, face, u0, u1, out0, out1, y0, false, col, look);
  }

  /**
   * The core wall behind a face: from c0 to c1 (the tier's outline moved in by CORE_IN, mitred, so the cores of two
   * faces meet at every corner), plain cladding. Round a garage's way in it leaves the throat open.
   */
  private core(face: Face, c0: Pt, c1: Pt, y0: number, y1: number, col: RGB, gate: Gate | null): void {
    const f = face.f;
    const wall = this.slots.wall;
    const shade: RGB = [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8];
    const look = this.panel(0, 0);
    const piece = (a: Pt, b: Pt, lo: number, hi: number): void => {
      if (hi - lo < 1e-3 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-3) return;
      wall.quad([a[0], face.base + lo, a[1]], [b[0], face.base + lo, b[1]], [b[0], face.base + hi, b[1]], [a[0], face.base + hi, a[1]], [f.nx, 0, f.nz], [face.U, lo, face.U + f.len, hi], shade, look);
    };
    if (!gate) return piece(c0, c1, y0, y1);
    const on = (u: number): Pt => [f.ax + f.dx * u - f.nx * CORE_IN, f.az + f.dz * u - f.nz * CORE_IN];
    piece(c0, on(gate.u0), y0, y1);
    piece(on(gate.u1), c1, y0, y1);
    piece(on(gate.u0), on(gate.u1), gate.h, y1);
  }

  // ---- the ground storey ----

  /** A wall quad with a rectangular opening cut in it (hu0..hu1 along, hy0..hy1 up): four pieces round the hole. */
  private holed(face: Face, u0: number, u1: number, y0: number, y1: number, out: number, col: RGB, look: V4, hu0: number, hu1: number, hy0: number, hy1: number): void {
    this.wallQuad('wall', face, u0, u1, y0, hy0, out, col, look);
    this.wallQuad('wall', face, u0, u1, hy1, y1, out, col, look);
    this.wallQuad('wall', face, u0, hu0, hy0, hy1, out, col, look);
    this.wallQuad('wall', face, hu1, u1, hy0, hy1, out, col, look);
  }

  /**
   * A ventilation grille: an opening in the wall with a sill and reveals, and deep blades set back in it (dark between
   * them), in the wall's own trim. Not a grey panel in a black frame.
   */
  private vent(face: Face, u0: number, u1: number, y0: number, y1: number, out: number, col: Cols): void {
    const back = out - 0.16;
    const blades: RGB = [col.screen[0] * 0.5, col.screen[1] * 0.5, col.screen[2] * 0.52];
    this.wallQuad('wall', face, u0, u1, y0, y1, back, blades, [WallStyle.Louvre, 0.24, 0, 0]);
    const plain = this.panel(0, 0);
    const shade: RGB = [col.trim[0] * 0.7, col.trim[1] * 0.7, col.trim[2] * 0.7];
    this.sideQuad('wall', face, u0, back, out, y0, y1, 1, shade, plain);
    this.sideQuad('wall', face, u1, back, out, y0, y1, -1, shade, plain);
    this.flatQuad('wall', face, u0, u1, back, out + 0.05, y0, true, col.trim, plain);
    this.flatQuad('wall', face, u0, u1, back, out, y1, false, shade, plain);
  }

  /** A plain service face: panel cladding over a darker base course, with a door and a vent where it is long enough. */
  private service(face: Face, top: number, col: Cols, seed: number): void {
    const len = face.f.len;
    const base = Math.min(0.9, top * 0.2);
    this.wallQuad('wall', face, 0, len, MASSING_FOOT, base, 0.03, [col.wall[0] * 0.72, col.wall[1] * 0.72, col.wall[2] * 0.72], this.panel(1.8, 0));
    this.flatQuad('wall', face, 0, len, 0, 0.03, base, true, col.trim, this.panel(0, 0));
    const u = 2 + ((seed % 1000) / 1000) * (len - 6.4);
    const vented = len > 14 && top > 4.4;
    const cladding = this.panel(3.6, Math.min(1.8, top / 2));
    if (vented) this.holed(face, 0, len, base, top, 0, col.wall, cladding, u + 3.2, u + 6.4, 2.5, 3.9);
    else this.wallQuad('wall', face, 0, len, base, top, 0, col.wall, cladding);
    if (len < 9 || top < 3.2) return;
    this.proud('wall', face, u - 0.08, u + 1.98, 0.05, 2.43, 0, 0.06, FRAME, [WallStyle.Metal, 0, 0, 0], true, true, false);
    this.wallQuad('wall', face, u, u + 1.9, 0.05, 2.35, 0.065, [0.2, 0.21, 0.22], [WallStyle.Metal, 0, 0, 0]);
    if (vented) this.vent(face, u + 3.2, u + 6.4, 2.5, 3.9, 0, col);
  }

  /**
   * A face of bays between piers. L the entrance front and G glazed: lobby glass from the plinth to the head band. R:
   * shop windows over a bulkhead, a sign band, a clerestory. P: the garage's way in between panelled bays. With a
   * `ribbon` (m), a second retail level of display glazing under a pale band at its top.
   */
  private bays(face: Face, role: FaceRole, g: number, ribbon: number, use: string, col: Cols, signs: readonly { u: number; text: string }[], doorU: number, seed: number): { glass: { role: FaceRole; y0: number; y1: number }[]; gate: Gate | null; letter: number } {
    const style = this.style;
    const len = face.f.len;
    const n = baysOf(len, style.bayM);
    const bw = len / n;
    const fin = style.pier === 'fin' && role !== 'P';
    const half = fin ? 0.09 : style.pier === 'heavy' ? Math.min(0.95, Math.max(0.5, bw * 0.11)) : Math.min(0.55, Math.max(0.28, bw * style.pierShare));
    const proud = fin ? 0.42 : style.pier === 'heavy' ? 0.2 : PROUD;
    const pierCol = fin ? FRAME : col.trim;
    const pierLook: V4 = fin ? [WallStyle.Metal, 0, 0, 0] : this.panel(0, style.pier === 'heavy' ? 0.85 : 1.7);
    const top = Math.max(g, ribbon);
    const glassSpan: { role: FaceRole; y0: number; y1: number }[] = [];
    const lobby = lobbyGlass(g);
    const shop = role === 'R';
    const plinth = shop ? 0.5 : lobby.y0;
    const head = g - HEAD;
    let gateAt: Gate | null = null;
    // Piers: at each bay line, full height (through a ribbon's second level too). The two at the face's ends are
    // always solid corners, a fin front's too.
    for (let k = 0; k <= n; k++) {
      const c = k * bw;
      const end = k === 0 || k === n;
      const [h2, pr, pc, pl] = end && fin ? [0.3, PROUD, col.trim, this.panel(0, 1.7)] : [half, proud, pierCol, pierLook];
      const [u0, u1] = [k === 0 ? -PROUD : c - h2, k === n ? len + PROUD : c + h2];
      this.wallQuad('wall', face, u0, u1, MASSING_FOOT, top, pr, pc, pl);
      this.sideQuad('wall', face, u0, k > 0 ? -RECESS : 0, pr, MASSING_FOOT, top, -1, pc, pl);
      this.sideQuad('wall', face, u1, k < n ? -RECESS : 0, pr, MASSING_FOOT, top, 1, pc, pl);
    }
    // The head band over the glazing, its soffit (a plain glow at night, no discs; none on a garage's face, which
    // stays dark: a lit hairline along a black wall reads as a fault), and the ledge on top of it.
    this.wallQuad('wall', face, -PROUD, len + PROUD, head, g, PROUD, col.trim, this.panel(0, 0));
    this.flatQuad('wall', face, 0, len, -RECESS, PROUD, head, false, col.trim, [WallStyle.Soffit, 2.4, 1, role === 'P' ? 0 : 0.35]);
    this.flatQuad('wall', face, -PROUD, len + PROUD, 0, PROUD, top, true, col.trim, this.panel(0, 0));
    const gate = role === 'P' ? Math.floor(n / 2) : -1;
    const entrance = role === 'L' ? Math.min(n - 1, Math.max(0, Math.floor(doorU / bw))) : -1;
    const retail = /shop|retail/i.test(use);
    // One letter height along the sign band: what fits the widest name in a bay.
    let letter = 0;
    if (shop && signs.length && this.opts.atlas) {
      letter = SIGN_LETTER_M;
      for (const s of signs) letter = Math.min(letter, (bw - 2 * half - 0.8) / this.opts.atlas.sign(s.text).aspect);
    }
    const windowTop = RETAIL_CANOPY.y - 0.15;
    const fasciaTop = Math.min(head, 5.3);
    if (role !== 'P') {
      // The plinth (a shop's bulkhead) and its ledge: one run along the face, behind the piers.
      this.wallQuad('wall', face, 0, len, MASSING_FOOT, plinth, 0, col.trim, this.panel(0, 0));
      this.flatQuad('wall', face, 0, len, -RECESS, 0, plinth, true, col.trim, this.panel(0, 0));
    }
    if (shop) {
      // The transom over the shop windows and the sign band over the canopy, one run each.
      this.wallQuad('wall', face, 0, len, windowTop, RETAIL_CANOPY.y + RETAIL_CANOPY.thick, -RECESS, FRAME, [WallStyle.Metal, 0, 0, 0]);
      this.proud('wall', face, 0, len, RETAIL_CANOPY.y + RETAIL_CANOPY.thick, fasciaTop, -RECESS, PROUD + 0.02, FRAME, [WallStyle.Metal, 0, 0, 0], false, true, false);
      if (head - fasciaTop <= 0.5) this.wallQuad('wall', face, 0, len, fasciaTop, head, -RECESS, col.trim, this.panel(0, 0));
    }
    for (let k = 0; k < n; k++) {
      const [u0, u1] = [k * bw + half, (k + 1) * bw - half];
      if (u1 - u0 < 0.3) continue;
      const bay = podiumHash(`${seed}:${k}`);
      if (role === 'P') {
        if (k === gate) {
          // The way in: a dark throat with a soffit and a header.
          const h = Math.min(3.5, g - 1.2);
          const depth = 5;
          this.wallQuad('wall', face, u0, u1, MASSING_FOOT, h, -depth, DARK, [WallStyle.Dark, 0, 0, 0]);
          this.flatQuad('wall', face, u0, u1, -depth, 0, h, false, [0.05, 0.05, 0.05], [WallStyle.Dark, 0, 0, 0]);
          this.flatQuad('wall', face, u0, u1, -depth, 0, 0.02, true, [0.07, 0.07, 0.07], [WallStyle.Dark, 0, 0, 0]);
          this.sideQuad('wall', face, u0, -depth, -RECESS, MASSING_FOOT, h, 1, [0.06, 0.06, 0.06], [WallStyle.Dark, 0, 0, 0]);
          this.sideQuad('wall', face, u1, -depth, -RECESS, MASSING_FOOT, h, -1, [0.06, 0.06, 0.06], [WallStyle.Dark, 0, 0, 0]);
          this.wallQuad('wall', face, u0, u1, h, head, -0.02, col.wall, this.panel(0, 0));
          this.lettering(face, (u0 + u1) / 2, h + Math.min(0.9, (head - h) / 2), Math.min(0.46, (head - h) * 0.5), u1 - u0 - 1, 0.02, 'PARK');
          gateAt = { u0, u1, h };
        } else {
          // A panelled bay with the garage's ventilation grille over a solid dado.
          if (head > 4.6 && u1 - u0 > 2) {
            this.holed(face, u0, u1, MASSING_FOOT, head, -0.02, col.wall, this.panel(3.6, 1.6), u0 + 0.45, u1 - 0.45, 1.15, head - 0.55);
            this.vent(face, u0 + 0.45, u1 - 0.45, 1.15, head - 0.55, -0.02, col);
          } else this.wallQuad('wall', face, u0, u1, MASSING_FOOT, head, -0.02, col.wall, this.panel(3.6, 1.6));
        }
        continue;
      }
      if (shop) {
        // The shop window and a clerestory under the head band. One shop in six is shut at night; the rest are each
        // as bright as they are.
        const lit = bay % 6 === 0 ? 0.07 : 0.34 + ((bay >>> 3) % 8) * 0.09;
        this.wallQuad('glass', face, u0, u1, plinth, windowTop, -RECESS, col.glass, [GlassStyle.Shop + lit * LIT_SCALE, 2.4, plinth, windowTop - plinth]);
        if (head - fasciaTop > 0.5) this.wallQuad('glass', face, u0, u1, fasciaTop, head, -RECESS, col.glass, [GlassStyle.Shop + lit * 0.7 * LIT_SCALE, 1.2, fasciaTop, head - fasciaTop]);
      } else {
        const shopBay = role === 'L' && retail && k !== entrance;
        // Brighter at night where the entrance is; a glazed side face is a dimmer room, one in five of them dark.
        const lit = role === 'L' ? (k === entrance ? 1 : 0.55 + ((bay >>> 3) % 4) * 0.1) : bay % 5 === 0 ? 0.06 : 0.22 + ((bay >>> 3) % 6) * 0.09;
        this.wallQuad('glass', face, u0, u1, plinth, head, -RECESS, col.glass, [(shopBay ? GlassStyle.Shop : GlassStyle.Lobby) + lit * LIT_SCALE, style.mullionM, plinth, head - plinth]);
        if (k === 0 || k === entrance) glassSpan.push({ role, y0: plinth, y1: head });
        if (k === entrance) this.entrance(face, Math.min(u1 - 1.6, Math.max(u0 + 1.6, doorU)), plinth);
      }
      if (ribbon > g + 2) {
        // The second retail level: display glazing between the piers, under a pale band at the ribbon's top.
        const [y0, y1] = [g + 0.9, ribbon - 1.5];
        const lit = (bay >>> 7) % 5 === 0 ? 0.06 : 0.25 + ((bay >>> 9) % 6) * 0.1;
        if (y1 - y0 > 1.5) this.wallQuad('glass', face, u0, u1, y0, y1, -RECESS, col.glass, [GlassStyle.Shop + lit * LIT_SCALE, 1.8, y0, y1 - y0]);
      }
    }
    if (ribbon > g + 2) {
      // The second level's sill and head: one run each along the face, behind the piers.
      const [y0, y1] = [g + 0.9, ribbon - 1.5];
      this.wallQuad('wall', face, 0, len, g, y0, -0.02, col.wall, this.panel(0, 0));
      this.flatQuad('wall', face, 0, len, -RECESS, 0, y0, true, col.trim, this.panel(0, 0));
      this.wallQuad('wall', face, 0, len, y1, ribbon, -0.02, col.wall, this.panel(0, 0));
      this.flatQuad('wall', face, 0, len, -RECESS, -0.02, y1, false, col.trim, this.panel(0, 0));
      if (y1 - y0 <= 1.5) this.wallQuad('wall', face, 0, len, y0, y1, -0.02, col.wall, this.panel(0, 0));
      this.proud('wall', face, -0.4, len + 0.4, ribbon - 0.9, ribbon, 0, 0.4, col.canopy, [WallStyle.Metal, 0, 0, 0]);
      this.flatQuad('wall', face, -PROUD, len + PROUD, -0.02, PROUD, g, true, col.trim, this.panel(0, 0));
    }
    if (shop) {
      // The thin canopy along the shop front, and the names on the band over it, all one height.
      this.slab(face, 0, len, 0, RETAIL_CANOPY.out, RETAIL_CANOPY.y, RETAIL_CANOPY.thick, col.canopy, 0, 0, false);
      for (const s of signs) this.lettering(face, s.u, (RETAIL_CANOPY.y + RETAIL_CANOPY.thick + Math.min(head, 5.3)) / 2, letter, bw - 2 * half - 0.8, PROUD + 0.05, s.text);
    }
    return { glass: glassSpan, gate: gateAt, letter };
  }

  /** An entrance: a dark metal portal of two leaves, proud of the lobby glass. */
  private entrance(face: Face, u: number, floor: number): void {
    const [w, h, t] = [1.5, 2.55, 0.09];
    const out = -RECESS + 0.1;
    const look: V4 = [WallStyle.Metal, 0, 0, 0];
    for (const c of [u - w, u, u + w]) this.proud('wall', face, c - t / 2, c + t / 2, floor, h, -RECESS, out, FRAME, look, true, false, false);
    this.proud('wall', face, u - w - t / 2, u + w + t / 2, h, h + 0.16, -RECESS, out, FRAME, look, true, true, true);
    // Push plates: a pale bar on each leaf.
    for (const c of [u - 0.14, u + 0.14]) this.wallQuad('wall', face, c - 0.02, c + 0.02, floor + 0.85, floor + 1.45, -RECESS + 0.05, [0.7, 0.7, 0.68], look);
  }

  // ---- above the ground storey ----

  /** Met 1's white concrete perimeter surrounds a tall central screen. The outer
   * pairs of bays have a much deeper spandrel at every parking level. */
  private metOneParking(face: Face, foot: number, roof: number, pitch: number, col: Cols, left: boolean, right: boolean): void {
    const w = face.f.len;
    const plain = this.panel(0, 0);
    if (w < 12) {
      this.wallQuad('wall', face, 0, w, foot, roof, 0, col.wall, plain);
      return;
    }
    const start = left ? 3.9 : 0.32;
    const end = w - (right ? 3.9 : 0.32);
    const columns = Math.max(2, Math.round((end - start) / 5.5));
    const bay = (end - start) / columns;
    const low = foot + 1.25;
    const high = roof - 1.95;
    const rows = Math.round((high - low) / pitch);
    const step = (high - low) / rows;
    this.wallQuad('wall', face, 0, w, foot, roof, -RECESS, col.screen, [WallStyle.Ribs, 0.18, step, low]);
    for (const [a, b] of [[0, start], [end, w]] as const) {
      this.proud('wall', face, a, b, foot, roof, -RECESS, 0.24, col.wall, plain);
    }
    for (const [a, b] of [[foot, low], [high, roof]] as const) {
      this.proud('wall', face, start, end, a, b, -RECESS, 0.24, col.wall, plain, false);
    }
    for (let k = 1; k < columns; k++) {
      const u = start + bay * k;
      this.proud('wall', face, u - 0.32, u + 0.32, low, high, -RECESS, 0.18, col.trim, plain, true, false, false);
    }
    const outer = Math.min(2, columns - 1) * bay;
    const screenStart = left ? start + outer : start;
    const screenEnd = right ? end - outer : end;
    for (let k = 0; k < columns; k++) {
      const u = start + (k + 0.5) * bay;
      this.wallQuad('wall', face, u - 0.048, u + 0.048, low, high, -0.16, col.trim, plain);
    }
    for (let j = 1; j < rows; j++) {
      const y = low + step * j;
      const crossbars = j === rows - 2 ? [[start, end]] as const
        : [[start, screenStart], [screenEnd, end]] as const;
      this.wallQuad('wall', face, screenStart, screenEnd, y - 0.06, y + 0.06, -0.19, col.trim, plain);
      for (const [a, b] of crossbars) {
        if (a === b) continue;
        this.proud('wall', face, a, b, y - 0.5, y + 0.5, -RECESS, 0.13, col.trim, plain, false);
      }
    }
  }

  /** Bayside's two open-looking decks. Keep the recessed core behind the railings
   * and the two existing parking throats on the actual service approaches. */
  private baysideDeck(face: Face, split: number, roof: number, col: Cols, gate: boolean): void {
    const w = face.f.len;
    const bays = Math.max(1, Math.round(w / 7.8));
    const plain = this.panel(0, 0);
    const dark: V4 = [WallStyle.Soffit, 0, 1, 0.052];
    for (const [foot, head] of [[MASSING_FOOT, split], [split, roof]] as const) {
      if (gate && head === split) continue;
      const beam = head - 1.13;
      this.wallQuad('wall', face, 0, w, foot, head, -RECESS, col.screen, dark);
      this.proud('wall', face, 0, w, beam, head, -RECESS, 0.22, col.wall, plain, false, true, false);
      this.flatQuad('wall', face, 0, w, -RECESS, 0.22, beam, false, col.trim, [WallStyle.Soffit, 4, 0, 0.22]);
      // A second row of supports and a fluorescent fixture in each recessed bay.
      // The lit faces share the soffit material. No point lights on the deck.
      const bay = w / bays;
      for (let j = 0; j < bays && bay > 3; j++) {
        const u = (j + 0.5) * bay;
        this.wallQuad('wall', face, u - 0.16, u + 0.16, foot, beam, -0.24, linear('#585b58'), plain);
        this.wallQuad('wall', face, u - 1.4, u + 1.4, beam - 0.37, beam - 0.27, -0.16, col.trim, [WallStyle.Soffit, 0, 1, 1.4]);
      }
      for (let j = 0; j <= bays; j++) {
        const u = w * j / bays;
        this.proud('wall', face, Math.max(0, u - 0.34), Math.min(w, u + 0.34), foot, beam, -RECESS, 0.08, col.trim, plain, true, false, false);
      }
      if (head === split) this.proud('wall', face, 0, w, foot, 1.16, -RECESS, 0.19, col.wall, plain, false, true, false);
    }
    for (const h of [0.29, 0.63, 1.01]) {
      this.proud('wall', face, 0, w, split + h, split + h + 0.09, 0.105, 0.2, col.wall, plain, false);
    }
    for (let j = 0; j < bays * 2; j++) {
      const u = Math.max(0.06, w * j / (bays * 2));
      this.proud('wall', face, u - 0.055, u + 0.055, split, split + 1.1, 0, 0.16, col.trim, plain, true, false, false);
    }
    if (!gate) return;
    // The ribbed entrance hood extends onto the bays flanking the gate.
    const zinc: V4 = [WallStyle.Ribs, 0.36, 0, 0];
    for (const [a, b] of [[-4, 0], [w, w + 4]] as const) {
      this.proud('wall', face, a, b, 3.14, 3.41, 0, 2.8, col.canopy, zinc);
    }
    this.wallQuad('wall', face, -4, w + 4, 3.14, 3.41, 2.815, col.canopy, zinc);
    const blue = linear('#116ca0');
    this.proud('wall', face, w + 0.65, w + 3.8, 3.5, 4.52, 0.23, 0.39, blue, plain);
    this.lettering(face, w + 2.225, 4, 0.6, 2.8, 0.41, 'PARK');
    for (const u of [0.46, w - 0.46]) {
      this.column(face, u, 1.65, 0.14, MASSING_FOOT, 1.48, 8, blue, 'top');
      this.column(face, u, 1.65, 0.15, 1.18, 1.34, 8, col.wall, null);
    }
  }

  /** The Port hotel's dark canvas hood has a shallow barrel vault over the doors. */
  private portHotelAwning(face: Face, c: TowerCanopy, col: Cols): number {
    const { f } = face;
    const width = c.u1 - c.u0;
    const metal: V4 = [WallStyle.Metal, 0, 0, 0];
    const rise = width * 0.145;
    const height = (t: number) => c.y + c.thick + 4 * rise * t * (1 - t);
    const count = this.opts.coarse ? 8 : 14;
    for (let j = 0; j < count; j++) {
      const a = c.u0 + width * j / count, b = c.u0 + width * (j + 1) / count;
      const ya = height(j / count), yb = height((j + 1) / count);
      const slope = (ya - yb) / (b - a);
      const scale = 1 / Math.hypot(1, slope);
      const n: V3 = [f.dx * slope * scale, scale, f.dz * slope * scale];
      const left = this.at(face, a, ya, c.out), right = this.at(face, b, yb, c.out);
      this.slots.wall.quad(left, right, this.at(face, b, yb, 0), this.at(face, a, ya, 0), n, [a, 0, b, c.out], col.canopy, metal);
      this.slots.wall.quad(this.at(face, a, c.y, c.out), this.at(face, b, c.y, c.out), right, left, [f.nx, 0, f.nz], [a, 0, b, c.thick], col.canopy, metal);
    }
    this.flatQuad('wall', face, c.u0, c.u1, 0, c.out, c.y, false, col.canopy, [WallStyle.Soffit, 2, 0, 0.48]);
    this.sideQuad('wall', face, c.u0, 0, c.out, c.y, height(0), -1, col.canopy, metal);
    this.sideQuad('wall', face, c.u1, 0, c.out, c.y, height(1), 1, col.canopy, metal);
    if (c.text) this.lettering(face, (c.u0 + c.u1) / 2, c.y + 0.4, 0.43, width - 1, c.out + 0.02, c.text);
    return height(0.5);
  }

  /**
   * A face's storeys from y0 to y1 by its look. `blank`: a hidden or party wall, one plain quad. `banded`: a band
   * closes its top (where a shaft stands on it and no coping will).
   *
   * A garage is not sixteen identical bands: its first level sits on a deeper transfer band, a long face has solid
   * stair cores standing proud of the screens (where: by the seed), and the louvres' pitch is the building's own.
   */
  private upper(face: Face, y0: number, y1: number, upper: UpperLook, screen: ScreenLook, levelM: number, col: Cols, blank: boolean, seed: number, banded: boolean, poolCourt = false): void {
    const len = face.f.len;
    const h = y1 - y0;
    if (blank || h < 1.2) {
      this.wallQuad('wall', face, 0, len, y0, y1, 0, col.wall, this.panel(0, 0));
      return;
    }
    const levels = Math.max(1, Math.round(h / levelM));
    const lh = h / levels;
    if (upper === 'solid') {
      this.wallQuad('wall', face, 0, len, y0, y1, 0, col.wall, this.panel(3.6, lh / 2));
      return;
    }
    // Stair and lift cores: solid strips up a long garage face.
    if (upper === 'screen' && len >= 24 && h >= 6) {
      const cores = Math.max(1, Math.round(len / 46));
      for (let k = 0; k < cores; k++) {
        const w = 3.4 + ((seed >>> (k * 3 + 2)) % 3) * 0.6;
        const c = ((k + 0.28 + (((seed >>> (k * 5)) % 100) / 100) * 0.44) * len) / cores;
        const u = Math.min(len - w - 1.2, Math.max(1.2, c - w / 2));
        this.proud('wall', face, u, u + w, y0, y1, 0, 0.22, col.wall, col.deckLight ? [WallStyle.Soffit, 0, 1, 0.88] : this.panel(w / 2, lh), true, false, false);
        // A slot window up it, dark.
        this.wallQuad('wall', face, u + w / 2 - 0.3, u + w / 2 + 0.3, y0 + 1.2, y1 - 1.2, 0.225, [0.05, 0.06, 0.07], [WallStyle.Dark, 0, 0, 0]);
      }
    }
    if (banded && h >= 6) this.proud('wall', face, -PROUD, len + PROUD, y1 - 0.75, y1, 0, 0.16, col.trim, this.panel(0, 0), false, true, true);
    if (upper === 'screen' && screen !== 'louvres') {
      // One skin over every level: ribbed or perforated metal, with the dark slot of each deck painted by the
      // material, over a transfer band.
      const band = Math.min(1.1, lh * 0.34);
      this.wallQuad('wall', face, 0, len, y0 + band, y1, 0, col.screen, [screen === 'ribs' ? WallStyle.Ribs : WallStyle.Perforated, screen === 'ribs' ? 0.3 : 2.4, lh, y0]);
      this.proud('wall', face, -PROUD * 0.7, len + PROUD * 0.7, y0, y0 + band, 0, PROUD, col.wall, poolCourt ? [WallStyle.Soffit, 0, 1, 2.8] : this.panel(3.6, 0), false, true, false);
      return;
    }
    // Spandrels proud of what is behind them: louvres over a garage's open decks, or ribbon glazing.
    const sp = upper === 'screen' ? Math.min(1.15, lh * 0.36) : Math.min(0.95, lh * 0.3);
    const back = upper === 'screen' ? -0.12 : -0.1;
    if (upper === 'screen') this.wallQuad('wall', face, 0, len, y0, y1, back, col.screen, [WallStyle.Louvre, this.style.louvreM, lh, y0 + sp]);
    else this.wallQuad('glass', face, 0, len, y0, y1, back, col.glass, [GlassStyle.Office, 1.5, y0 + sp, lh]);
    for (let k = 0; k < levels; k++) {
      const s0 = y0 + k * lh;
      // The first is the transfer band over the ground storey: half as deep again.
      const d = k === 0 && upper === 'screen' ? Math.min(lh * 0.6, sp * 1.5) : sp;
      this.proud('wall', face, -PROUD * 0.7, len + PROUD * 0.7, s0, s0 + d, back, PROUD * 0.7, col.wall, this.panel(3.6, 0), false, true, k > 0);
    }
  }

  // ---- roofs ----

  private cap(rings: readonly Pt[][], y: number, deck: RGB, look: V4, normal: 1 | -1): void {
    const wall = this.slots.wall;
    const cap = prismCap(rings.map((r) => r.map(([x, z]) => [x, z] as [number, number])));
    const v0 = wall.vertices;
    for (const [x, z] of cap.ring) {
      wall.pos.push(x, y, z);
      wall.nrm.push(0, normal, 0);
      wall.uv.push(x, z);
      wall.col.push(deck[0], deck[1], deck[2]);
      wall.look.push(look[0], look[1], look[2], look[3]);
    }
    for (let k = 0; k < cap.tris.length; k += 3) wall.idx.push(v0 + cap.tris[k]!, v0 + cap.tris[k + (normal > 0 ? 1 : 2)]!, v0 + cap.tris[k + (normal > 0 ? 2 : 1)]!);
  }

  private roof(t: TowerTier, rings: readonly Pt[][], base: number, col: Cols, tiers: ReadonlySet<number>, ringsOf: (k: number) => Pt[][], prisms: number, seed: number, poolCourt: boolean, entry: TowerEntry): void {
    const wall = this.slots.wall;
    const ring = rings[0]!;
    const y = base + t.y1;
    const used = t.roof !== 'plain';
    const deck: RGB = used ? linear('#d8cfbd') : ROOF;
    const look: V4 = col.deckLight ? [WallStyle.Soffit, 5.5, 3, col.deckLight.paving] : used ? [WallStyle.Deck, 0.6, 0, 0] : [WallStyle.Panel, 0, 0, 0];
    this.cap(rings, y, deck, look, 1);
    // The coping (a parapet round a deck people use): proud of the wall, 0.3 m thick; round a courtyard too.
    const h = used ? PARAPET_M : COPING_M;
    const frames = edgeFrames(ring);
    rings.forEach((r, ri) => {
      // A hole's wall looks into the hole: its coping stands proud that way, and its thickness is on the deck's side.
      const side = ri === 0 ? 1 : -1;
      const outer = offsetRing(r, side * COPING_PROUD);
      const inner = offsetRing(r, side * -0.3);
      const fr = ri === 0 ? frames : edgeFrames(r);
      const n = r.length;
      let U = 0;
      for (let i = 0; i < n; i++) {
        const f = fr[i]!;
        const j = (i + 1) % n;
        const [o0, o1, i0, i1] = [outer[i]!, outer[j]!, inner[i]!, inner[j]!];
        const trim = col.trim;
        const lk: V4 = col.deckLight ? [WallStyle.Soffit, 2.7, 0, col.deckLight.coping] : this.panel(0, 0);
        wall.quad([o0[0], y - 0.05, o0[1]], [o1[0], y - 0.05, o1[1]], [o1[0], y + h, o1[1]], [o0[0], y + h, o0[1]], [side * f.nx, 0, side * f.nz], [U, t.y1, U + f.len, t.y1 + h], trim, lk);
        wall.quad([o0[0], y + h, o0[1]], [o1[0], y + h, o1[1]], [i1[0], y + h, i1[1]], [i0[0], y + h, i0[1]], UP, [U, 0, U + f.len, 0.35], trim, lk);
        wall.quad([i0[0], y, i0[1]], [i1[0], y, i1[1]], [i1[0], y + h, i1[1]], [i0[0], y + h, i0[1]], [-side * f.nx, 0, -side * f.nz], [U, t.y1, U + f.len, t.y1 + h], trim, lk);
        U += f.len;
      }
    });
    if (entry.id === ICON_DECK && t.roof === 'pool') {
      return iconDeck(this.slots, frames[20]!, y, this.opts, this.box.bind(this), this.stamp.bind(this));
    }
    // Where the roof is open: the middle of the biggest clear circle, away from the edges and whatever stands on it.
    const standing: Pt[][] = [];
    for (let k = 0; k < prisms; k++) if (k !== t.prism && !t.also?.includes(k) && !(tiers.has(k) && k < t.prism)) for (const r of ringsOf(k).slice(0, 1)) standing.push(r);
    const keepOut = [...rings.slice(1), ...standing];
    const spot = clearSpot(ring, keepOut);
    if (!spot || spot.r < 4) return;
    // Along the tier's longest edge.
    const long = frames.reduce((a, f) => (f.len > a.len ? f : a));
    const place = (lx: number, lz: number): [number, number] => [spot.x + long.dx * lx - long.dz * lz, spot.z + long.dz * lx + long.dx * lz];
    const yaw = Math.atan2(-long.dz, long.dx);
    /**
     * A raised slab on the deck (a pool's surround, a timber platform, a planter): its top `h` over the deck and its
     * four sides. Nothing on a deck is a flat sheet a few centimetres over it: from a helicopter those fight the deck
     * for the same depth.
     */
    const raised = (slot: PodiumSlot, x0: number, x1: number, z0: number, z1: number, hh: number, top: RGB, topLook: V4, side: RGB, sideLook: V4): void => {
      const a = this.slots[slot];
      const [p0, p1, p2, p3] = [place(x0, z0), place(x1, z0), place(x1, z1), place(x0, z1)];
      const P = (q: [number, number], ly: number): V3 => [q[0], y + ly, q[1]];
      a.quad(P(p0, hh), P(p1, hh), P(p2, hh), P(p3, hh), UP, [x0, z0, x1, z1], top, topLook);
      const sides: [[number, number], [number, number], number, number, number][] = [
        [p0, p1, long.dz, -long.dx, x1 - x0],
        [p3, p2, -long.dz, long.dx, x1 - x0],
        [p0, p3, -long.dx, -long.dz, z1 - z0],
        [p1, p2, long.dx, long.dz, z1 - z0],
      ];
      for (const [q0, q1, nx, nz, w] of sides) a.quad(P(q0, 0), P(q1, 0), P(q1, hh), P(q0, hh), [nx, 0, nz], [0, 0, w, hh], side, sideLook);
    };
    const stone: RGB = linear('#efe9dc');
    const grass: RGB = linear('#5d8246');
    const plain = this.panel(0, 0);
    /** How clear (m) a point of the deck is of its edges and of what stands on it (0: off the deck). */
    const clearAt = (x: number, z: number): number => {
      if (!pointInRing(ring, x, z) || keepOut.some((k) => pointInRing(k, x, z))) return 0;
      let r = Infinity;
      for (const k of [ring, ...keepOut]) r = Math.min(r, ringGap(k, x, z));
      return r;
    };
    /** Planters over the open deck round a court of half-size (cx, cz): lawn in a stone kerb on an 11 m grid, wherever 5 m is clear. */
    const planters = (cx: number, cz: number, most: number): void => {
      let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of ring) {
        const [lx, lz] = [(x - spot.x) * long.dx + (z - spot.z) * long.dz, -(x - spot.x) * long.dz + (z - spot.z) * long.dx];
        [w, e, n, s] = [Math.min(w, lx), Math.max(e, lx), Math.min(n, lz), Math.max(s, lz)];
      }
      const pitch = 11;
      let made = 0;
      for (let ix = Math.ceil(w / pitch); ix * pitch <= e && made < most; ix++) {
        for (let iz = Math.ceil(n / pitch); iz * pitch <= s && made < most; iz++) {
          const [lx, lz] = [ix * pitch, iz * pitch];
          if (Math.abs(lx) < cx + 4 && Math.abs(lz) < cz + 4) continue;
          const [x, z] = place(lx, lz);
          if (clearAt(x, z) < 5) continue;
          const k = podiumHash(`${seed}:${ix}:${iz}`);
          const [hw, hd] = [2.4 + (k % 3) * 0.5, 2.4 + ((k >>> 3) % 3) * 0.5];
          raised('wall', lx - hw, lx + hw, lz - hd, lz + hd, 0.45, stone, poolCourt ? [WallStyle.Soffit, 0, 1, 5] : plain, stone, plain);
          raised('wall', lx - hw + 0.25, lx + hw - 0.25, lz - hd + 0.25, lz + hd - 0.25, 0.52 + ((k >>> 6) % 3) * 0.25, grass, [WallStyle.Lawn, 0, 0, 0], linear('#3f6a36'), [WallStyle.Lawn, 0, 0, 0]);
          if (poolCourt) {
            // Keep the palms and warm uplighting in the same podium batch.
            // One tapered crown per planter, rooted within its stone border.
            const trunk = 4.5 + ((k >>> 8) % 5) * 0.76;
            this.box('wall', [x, z], long, 0.35, 0.35, y + 0.45, trunk, linear('#745036'), [WallStyle.Soffit, 0, 1, 1.84]);
            this.box('wall', [x, z], long, 1.7, 1.7, y + 1.03, 0.13, stone, [WallStyle.Soffit, 0, 1, 7], [WallStyle.Soffit, 0, 1, 9]);
            const count = this.opts.coarse ? 7 : 10;
            for (let j = 0; j < count; j++) {
              const angle = (j / count) * 2 * Math.PI + k % 7;
              const dx = Math.cos(angle), dz = Math.sin(angle);
              const reach = 2.3 + (j % 3) * 0.46;
              const leaf = (u: number, v: number, h: number): V3 =>
                [x + dx * u * reach - dz * v, y + trunk + h, z + dz * u * reach + dx * v];
              const mid = 0.94 + (j % 2) * 0.72;
              const blade = leaf(0, 0, 0.4), left = leaf(0.51, -0.48, mid), right = leaf(0.51, 0.48, mid);
              const tip = leaf(1, 0, mid - 1.6);
              const shade = j % 2 ? linear('#456f30') : linear('#65883e');
              wall.quad(blade, left, tip, right, UP, [0, 0, 1, 1], shade, plain);
              wall.quad(blade, left, tip, right, [0, -1, 0], [0, 0, 1, 1], shade, plain);
            }
          }
          made++;
        }
      }
    };
    if (t.roof === 'pool' && spot.r >= 6.5) {
      // A pool court in the roof's biggest clear circle (radius r): the water along the tier's long side in a raised
      // stone surround, loungers down both sides of it on timber platforms, lawns behind hedges beyond them where
      // there's room, and planters over the rest of the deck.
      const r = spot.r;
      const a = Math.min(24, r * 0.78);
      const b = Math.min(7.5, r * 0.34);
      const kerb = 0.6;
      // The surround (0.32 m over the deck) with the water 6 cm under its top: the basin's inner sides show.
      raised('wall', -a - kerb, a + kerb, -b - kerb, -b, 0.32, stone, plain, stone, plain);
      raised('wall', -a - kerb, a + kerb, b, b + kerb, 0.32, stone, plain, stone, plain);
      raised('wall', -a - kerb, -a, -b, b, 0.32, stone, plain, stone, plain);
      raised('wall', a, a + kerb, -b, b, 0.32, stone, plain, stone, plain);
      const [w0, w1, w2, w3] = [place(-a, -b), place(a, -b), place(a, b), place(-a, b)];
      this.slots.glass.quad([w0[0], y + 0.26, w0[1]], [w1[0], y + 0.26, w1[1]], [w2[0], y + 0.26, w2[1]], [w3[0], y + 0.26, w3[1]], UP, [-a, -b, a, b], linear('#2f9fbe'), [GlassStyle.Water, 0, 0, poolCourt ? b : 0]);
      if (entry.key === 'four-seasons') {
        for (let i = 0; i < 5; i++) {
          const [x, z] = place((i - 2) * a * 0.39, (i % 2 ? -1 : 1) * b * 0.48);
          seasonsPalm(wall, x, y, z, 6.8 + (i * 3 % 5) * 0.58, i, !!this.opts.coarse);
        }
      }
      // Loungers down both long sides on a timber platform, facing the water, an umbrella between each pair.
      const rowZ = b + kerb + 1.75;
      const rowX = Math.min(a, Math.sqrt(Math.max(0, r * r - (rowZ + 1.1) ** 2)));
      const boards = 0.14;
      if (rowX >= 2) {
        const beds = Math.max(2, Math.min(this.opts.coarse ? 6 : 10, Math.floor((2 * rowX) / 2.1)));
        for (const side of [-1, 1] as const) {
          const timber: RGB = linear('#a98a66');
          raised('wall', -rowX, rowX, side > 0 ? b + kerb + 0.4 : -b - kerb - 3.1, side > 0 ? b + kerb + 3.1 : -b - kerb - 0.4, boards, timber, [WallStyle.Deck, 0.16, 0, 0], [timber[0] * 0.7, timber[1] * 0.7, timber[2] * 0.7], [WallStyle.Deck, 0.16, 0, 0]);
          for (let k = 0; k < beds; k++) {
            const lx = -rowX + ((k + 0.5) * 2 * rowX) / beds;
            const [x, z] = place(lx, side * rowZ);
            if (this.opts.lounger) this.stamp(this.opts.lounger, x, y + boards, z, yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2), 1);
            if (this.opts.umbrella && k % 2 === 0) {
              const [ux, uz] = place(lx + 1.05, side * (rowZ + 0.4));
              this.stamp(this.opts.umbrella, ux, y + boards, uz, yaw, 1);
            }
          }
        }
      }
      // Lawns either side, each in a kerb behind a hedge.
      const lawn0 = b + kerb + 3.8;
      const depth = Math.min(8, r - lawn0 - 1);
      const lawnX = Math.min(a + 2, Math.sqrt(Math.max(0, r * r - (lawn0 + depth) ** 2)) * 0.95);
      let court = lawn0;
      if (depth >= 2.5 && lawnX >= 3) {
        for (const side of [-1, 1] as const) {
          raised('wall', -lawnX, lawnX, side > 0 ? lawn0 : -lawn0 - depth, side > 0 ? lawn0 + depth : -lawn0, 0.3, grass, [WallStyle.Lawn, 0, 0, 0], stone, plain);
          this.box('detail', place(0, side * (lawn0 + depth - 0.45)), long, 2 * lawnX, 0.9, y + 0.3, 1.0, linear('#4f7a41'), [WallStyle.Lawn, 0, 0, 0], [WallStyle.Lawn, 0, 0, 0]);
        }
        court = lawn0 + depth;
      }
      // Paramoon's attached parking roof carries the pool court. A warm
      // stone border and six open cabanas share the existing wall batch.
      if (poolCourt) {
        const lamp: V4 = [WallStyle.Soffit, 0, 1, 9];
        for (const side of [-1, 1]) {
          const z = side * (b + kerb / 2);
          this.box('wall', place(0, z), long, a * 2, kerb, y + 0.32, 0.16, stone, lamp, lamp);
          this.box('wall', place(side * (a + kerb / 2), 0), long, kerb, 2 * (b + kerb), y + 0.32, 0.16, stone, lamp, lamp);
          const back = side * (b + 5.9);
          for (const pos of [-0.56, 0, 0.56]) {
            const x = a * pos;
            if (clearAt(...place(x, back)) < 3.8) continue;
            for (const dx of [-2.1, 2.1]) {
              this.box('wall', place(x + dx, back), long, 0.32, 3.6, y + 0.3, 2.87, stone, [WallStyle.Soffit, 0, 1, 3]);
            }
            this.box('wall', place(x, back), long, 4.85, 4.1, y + 3.17, 0.4, stone, lamp, [WallStyle.Soffit, 0, 1, 3.4]);
            this.box('wall', place(x, back + side * 1.52), long, 4, 0.3, y + 0.3, 2.87, stone, [WallStyle.Soffit, 2, 0, 4.4]);
          }
        }
      }
      planters(a + kerb, court, this.opts.coarse ? 24 : 40);
      return;
    }
    if (t.roof === 'terrace') {
      planters(0, 0, this.opts.coarse ? 8 : 14);
      return;
    }
    if (t.roof === 'plain' && spot.r >= 5) {
      // Rooftop plant: a couple of units on the open roof.
      const units = 1 + (seed % 3);
      for (let k = 0; k < units; k++) {
        const [w, dd, hh] = [2.6 + ((seed >>> (k * 3)) % 3) * 0.6, 1.8, 1.5 + ((seed >>> (k * 2 + 5)) % 2) * 0.5];
        this.box('detail', place((k - (units - 1) / 2) * 4.2, 0), long, w, dd, y, hh, linear('#a9aca9'), [WallStyle.Louvre, 0.09, 0, 0]);
      }
    }
  }

  /** A box on a roof, `w` along `axis` and `d` across, centred at c. */
  private box(slot: PodiumSlot, c: readonly [number, number], axis: EdgeFrame, w: number, d: number, y: number, h: number, col: RGB, look: V4, top: V4 = [WallStyle.Metal, 0, 0, 0]): void {
    const a = this.slots[slot];
    const p = (lx: number, lz: number, ly: number): V3 => [c[0] + axis.dx * lx - axis.dz * lz, y + ly, c[1] + axis.dz * lx + axis.dx * lz];
    const [x, z] = [w / 2, d / 2];
    a.quad(p(-x, -z, 0), p(x, -z, 0), p(x, -z, h), p(-x, -z, h), [axis.dz, 0, -axis.dx], [0, 0, w, h], col, look);
    a.quad(p(-x, z, 0), p(x, z, 0), p(x, z, h), p(-x, z, h), [-axis.dz, 0, axis.dx], [0, 0, w, h], col, look);
    a.quad(p(-x, -z, 0), p(-x, z, 0), p(-x, z, h), p(-x, -z, h), [-axis.dx, 0, -axis.dz], [0, 0, d, h], col, look);
    a.quad(p(x, -z, 0), p(x, z, 0), p(x, z, h), p(x, -z, h), [axis.dx, 0, axis.dz], [0, 0, d, h], col, look);
    a.quad(p(-x, -z, h), p(x, -z, h), p(x, z, h), p(-x, z, h), UP, [0, 0, w, d], col, top);
  }

  private stamp(s: PodiumStamp, x: number, y: number, z: number, yaw: number, k: number): void {
    const a = this.slots.detail;
    const v0 = a.vertices;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    for (let i = 0; i < s.position.length; i += 3) {
      const [px, py, pz] = [s.position[i]! * k, s.position[i + 1]! * k, s.position[i + 2]! * k];
      const [nx, ny, nz] = [s.normal[i]!, s.normal[i + 1]!, s.normal[i + 2]!];
      a.pos.push(x + px * cos + pz * sin, y + py, z - px * sin + pz * cos);
      a.nrm.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      a.uv.push(px, pz);
      a.col.push(s.color[i]!, s.color[i + 1]!, s.color[i + 2]!);
      a.look.push(WallStyle.Panel, 0, 0, 0);
    }
    for (let i = 0; i < s.index.length; i++) a.idx.push(v0 + s.index[i]!);
  }

  /**
   * A canopy over the podium that the data has as a part (Brickell City Centre's Climate Ribbon): an open trellis, not
   * a slab. Painted steel ribs across it every 4.5 m on purlins every 9 m, glass blades over every other gap (the
   * rest open to the sky), an edge beam round it, on slender posts off the roof it stands on. What is under it shows
   * through from above, and the sky from below.
   */
  private trellis(t: TowerTier, faces: readonly Face[], rings: readonly Pt[][], base: number, col: RGB, glass: RGB): void {
    const wall = this.slots.wall;
    const metal: V4 = [WallStyle.Metal, 0, 0, 0];
    const [y0, y1] = [base + t.y0, base + t.y1];
    const long = faces.reduce((a, f) => (f.f.len > a.f.len ? f : a)).f;
    const [ox, oz] = rings[0]![0]!;
    // Local frame: l along the longest edge, c across it.
    const local = ([x, z]: Pt): [number, number] => [(x - ox) * long.dx + (z - oz) * long.dz, -(x - ox) * long.dz + (z - oz) * long.dx];
    const world = (l: number, c: number): [number, number] => [ox + long.dx * l - long.dz * c, oz + long.dz * l + long.dx * c];
    const loc = rings.map((r) => r.map(local));
    let [l0, l1, c0, c1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [l, c] of loc[0]!) [l0, l1, c0, c1] = [Math.min(l0, l), Math.max(l1, l), Math.min(c0, c), Math.max(c1, c)];
    /** Where the line at `v` on one axis is inside the outline: [from, to] pairs along the other. */
    const spans = (v: number, axis: 0 | 1): [number, number][] => {
      const hits: number[] = [];
      for (const r of loc) {
        for (let i = 0; i < r.length; i++) {
          const [a, b] = [r[i]!, r[(i + 1) % r.length]!];
          const [a0, b0] = [a[axis], b[axis]];
          if (a0 > v !== b0 > v) hits.push(a[1 - axis]! + ((v - a0) / (b0 - a0)) * (b[1 - axis]! - a[1 - axis]!));
        }
      }
      hits.sort((p, q) => p - q);
      const out: [number, number][] = [];
      for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1]! - hits[i]! > 0.6) out.push([hits[i]!, hits[i + 1]!]);
      return out;
    };
    /** A beam from a to b (local), `w` wide and `d` deep under y1 - drop: two sides, its underside and its top. */
    const beam = (al: number, ac: number, bl: number, bc: number, w: number, d: number, drop: number): void => {
      const [dl, dc] = [bl - al, bc - ac];
      const len = Math.hypot(dl, dc);
      if (len < 0.05) return;
      const [sl, sc] = [(-dc / len) * (w / 2), (dl / len) * (w / 2)];
      const P = (l: number, c: number, y: number): V3 => {
        const [x, z] = world(l, c);
        return [x, y, z];
      };
      const [top, bot] = [y1 - drop, y1 - drop - d];
      const nrm = (l: number, c: number): V3 => {
        const [x, z] = [long.dx * l - long.dz * c, long.dz * l + long.dx * c];
        const m = Math.hypot(x, z) || 1;
        return [x / m, 0, z / m];
      };
      wall.quad(P(al + sl, ac + sc, bot), P(bl + sl, bc + sc, bot), P(bl + sl, bc + sc, top), P(al + sl, ac + sc, top), nrm(sl, sc), [0, 0, len, d], col, metal);
      wall.quad(P(al - sl, ac - sc, bot), P(bl - sl, bc - sc, bot), P(bl - sl, bc - sc, top), P(al - sl, ac - sc, top), nrm(-sl, -sc), [0, 0, len, d], col, metal);
      wall.quad(P(al - sl, ac - sc, bot), P(bl - sl, bc - sc, bot), P(bl + sl, bc + sc, bot), P(al + sl, ac + sc, bot), DOWN, [0, 0, len, w], col, metal);
      wall.quad(P(al - sl, ac - sc, top), P(bl - sl, bc - sc, top), P(bl + sl, bc + sc, top), P(al + sl, ac + sc, top), UP, [0, 0, len, w], col, metal);
    };
    const RIB = 4.5;
    const tint: RGB = [glass[0] * 0.55 + 0.4, glass[1] * 0.55 + 0.4, glass[2] * 0.55 + 0.4];
    let rib = 0;
    for (let l = l0 + RIB / 2; l < l1; l += RIB, rib++) {
      for (const [a, b] of spans(l, 0)) {
        beam(l, a, l, b, 0.3, 0.6, 0);
        // A post under every third rib's ends, from the roof it stands on.
        if (rib % 3 === 0 && y1 - y0 > 2) {
          for (const c of b - a > 8 ? [a + 0.8, b - 0.8] : [(a + b) / 2]) {
            const [x, z] = world(l, c);
            this.box('wall', [x, z], long, 0.36, 0.36, y0, y1 - y0 - 0.6, col, metal);
          }
        }
      }
      // Glass blades over every other gap, tilted a little: seen from both sides.
      if (rib % 2 === 0) {
        for (const [a, b] of spans(l + RIB / 2, 0)) {
          const P = (ll: number, c: number, y: number): V3 => {
            const [x, z] = world(ll, c);
            return [x, y, z];
          };
          const [g0, g1] = [l + 0.35, l + RIB - 0.35];
          for (const [n, lift] of [[UP, 0], [DOWN, -0.02]] as const) this.slots.glass.quad(P(g0, a + 0.3, y1 - 0.34 + lift), P(g1, a + 0.3, y1 - 0.12 + lift), P(g1, b - 0.3, y1 - 0.12 + lift), P(g0, b - 0.3, y1 - 0.34 + lift), n, [g0, a, g1, b], tint, [GlassStyle.Clear, 1.5, 0, 0]);
        }
      }
    }
    for (let c = c0 + 4.5; c < c1; c += 9) for (const [a, b] of spans(c, 1)) beam(a, c, b, c, 0.22, 0.4, 0.6);
    // The edge beam, seen from outside and from under the trellis.
    faces.forEach((face, i) => {
      if (t.faces[i] === 'B' || face.f.len < 0.05) return;
      const f = face.f;
      const [a, b] = [local([f.ax, f.az]), local([f.ax + f.dx * f.len, f.az + f.dz * f.len])];
      beam(a[0], a[1], b[0], b[1], 0.3, 0.9, 0);
    });
  }

  // ---- canopies and signs ----

  /**
   * A slab standing out from a face (a canopy): its top, a soffit, and fascias round its three free edges. `rise`: how
   * far its outer edge sweeps up (m). `lip`: how far the fascias hang under the soffit (m), so the soffit reads as a
   * recessed ceiling and the canopy as a thing with depth, not a sheet. `lights`: downlight discs in the soffit.
   * `boards`: the soffit is timber boards along the face (with the downlights).
   */
  private slab(face: Face, u0: number, u1: number, out0: number, out1: number, y: number, thick: number, col: RGB, rise: number, lip: number, lights: boolean, soffit: RGB = [0.86, 0.85, 0.82], boards = false): number {
    const steps = rise > 0 ? (this.opts.coarse ? 4 : 6) : 1;
    const metal: V4 = [WallStyle.Metal, 0, 0, 0];
    const lift = (o: number) => rise * ((o - out0) / (out1 - out0)) ** 2;
    const wall = this.slots.wall;
    const P = (u: number, o: number, h: number) => this.at(face, u, h, o);
    const f = face.f;
    for (let s = 0; s < steps; s++) {
      const [a, b] = [out0 + ((out1 - out0) * s) / steps, out0 + ((out1 - out0) * (s + 1)) / steps];
      const [ya, yb] = [y + lift(a), y + lift(b)];
      const [ta, tb] = [ya + thick, yb + thick];
      const slope = Math.atan2(yb - ya, b - a);
      const n = (sign: 1 | -1): V3 => [-f.nx * Math.sin(slope) * sign, Math.cos(slope) * sign, -f.nz * Math.sin(slope) * sign];
      wall.quad(P(u0, a, ta), P(u1, a, ta), P(u1, b, tb), P(u0, b, tb), n(1), [face.U + u0, a, face.U + u1, b], ROOF, metal);
      wall.quad(P(u0, a, ya), P(u1, a, ya), P(u1, b, yb), P(u0, b, yb), n(-1), [u0, a, u1, b], soffit, [WallStyle.Soffit, 2.4, boards ? 2 : lights ? 0 : 1, lights ? 1 : 0.5]);
      // The side fascias, hanging `lip` under the soffit, and their inner faces.
      for (const [u, dir] of [[u0, -1], [u1, 1]] as const) {
        wall.quad(P(u, a, ya - lip), P(u, b, yb - lip), P(u, b, tb), P(u, a, ta), [f.dx * dir, 0, f.dz * dir], [a, ya - lip, b, tb], col, metal);
        if (lip > 0) wall.quad(P(u - dir * 0.02, a, ya - lip), P(u - dir * 0.02, b, yb - lip), P(u - dir * 0.02, b, yb), P(u - dir * 0.02, a, ya), [-f.dx * dir, 0, -f.dz * dir], [a, ya - lip, b, yb], col, metal);
      }
    }
    const [yo, to] = [y + lift(out1), y + lift(out1) + thick];
    this.wallQuad('wall', face, u0, u1, yo - lip, to, out1, col, metal);
    if (lip > 0) {
      wall.quad(P(u0, out1 - 0.02, yo - lip), P(u1, out1 - 0.02, yo - lip), P(u1, out1 - 0.02, yo), P(u0, out1 - 0.02, yo), [-f.nx, 0, -f.nz], [u0, yo - lip, u1, yo], col, metal);
      // The fascias' undersides.
      this.flatQuad('wall', face, u0, u1, out1 - 0.02, out1, yo - lip, false, col, metal);
    }
    return to;
  }

  /** A TowerCanopy; returns its highest point (m over the ground). */
  private canopy(face: Face, c: TowerCanopy, col: Cols): number {
    const porte = c.type === 'porte-cochere';
    let top: number;
    if (c.shape === 'glass') {
      // A glass leaf on steel arms off the wall, tilted up a little toward its edge.
      const rise = c.out * 0.12;
      const [ya, yb] = [c.y + 0.3, c.y + 0.3 + rise];
      const g = this.slots.glass;
      const P = (u: number, o: number, h: number) => this.at(face, u, h, o);
      const tint: RGB = [col.glass[0] * 0.6 + 0.3, col.glass[1] * 0.6 + 0.3, col.glass[2] * 0.6 + 0.3];
      g.quad(P(c.u0, 0.1, ya), P(c.u1, 0.1, ya), P(c.u1, c.out, yb), P(c.u0, c.out, yb), UP, [c.u0, 0, c.u1, c.out], tint, [GlassStyle.Clear, 1.2, 0, 0]);
      g.quad(P(c.u0, 0.1, ya - 0.02), P(c.u1, 0.1, ya - 0.02), P(c.u1, c.out, yb - 0.02), P(c.u0, c.out, yb - 0.02), DOWN, [c.u0, 0, c.u1, c.out], tint, [GlassStyle.Clear, 1.2, 0, 0]);
      const arms = Math.max(2, Math.round((c.u1 - c.u0) / 2.6) + 1);
      for (let k = 0; k < arms; k++) {
        const u = c.u0 + 0.15 + ((c.u1 - c.u0 - 0.3) * k) / (arms - 1);
        this.proud('wall', face, u - 0.05, u + 0.05, c.y, c.y + 0.26, 0, c.out * 0.96, FRAME, [WallStyle.Metal, 0, 0, 0]);
      }
      this.proud('wall', face, c.u0, c.u1, c.y + 0.1 + rise, c.y + 0.24 + rise, c.out - 0.12, c.out, FRAME, [WallStyle.Metal, 0, 0, 0]);
      top = yb + 0.02;
    } else {
      // A porte-cochère's roof is a deep thing: fascias hanging under a lit, recessed soffit.
      top = this.slab(face, c.u0, c.u1, 0, c.out, c.y, c.thick, col.canopy, c.shape === 'sweep' ? c.out * 0.18 : 0, porte ? 0.4 : c.thick >= 0.4 ? 0.12 : 0, porte || c.out >= 3, porte ? TIMBER_SOFFIT : undefined, porte);
    }
    if (c.columns > 0) {
      // Columns under its outer edge, each on a base and under a capital, and the paved drop-off under it.
      const sides = this.opts.coarse ? 8 : 14;
      const r = porte ? 0.42 : 0.24;
      const lift = c.shape === 'sweep' ? c.out * 0.18 * ((c.out - 1 - r) / c.out) ** 2 : c.shape === 'glass' ? c.out * 0.1 : 0;
      for (let k = 0; k < c.columns; k++) {
        const u = c.columns === 1 ? (c.u0 + c.u1) / 2 : c.u0 + 1 + ((c.u1 - c.u0 - 2) * k) / (c.columns - 1);
        const h = c.y + lift + 0.02;
        this.column(face, u, c.out - 1 - r, r, MASSING_FOOT, h, sides, col.trim, null);
        this.column(face, u, c.out - 1 - r, r * 1.45, MASSING_FOOT, 0.55, sides, col.trim, 'top');
        // The capital: closed underneath (seen from the drop-off it is looked up into).
        this.column(face, u, c.out - 1 - r, r * 1.3, h - 0.42, h, sides, col.trim, 'bottom');
      }
    }
    if (porte) {
      const [o0, o1] = [0.2, c.out + 2.5];
      const [a, b] = [c.u0 - 3, c.u1 + 3];
      const P = (u: number, o: number): V3 => this.at(face, u, 0.085, o);
      this.slots.wall.quad(P(a, o0), P(b, o0), P(b, o1), P(a, o1), UP, [a, o0, b, o1], linear('#b9a995'), [WallStyle.Deck, 0.3, 1, 0]);
    }
    if (c.text && c.shape !== 'glass') this.lettering(face, (c.u0 + c.u1) / 2, top + 0.5, 0.8, c.u1 - c.u0 - 1, c.out - 0.12, c.text);
    return top;
  }

  /** A round drum from y0 to y1, at `u` along a face and `out` from it; `cap`: with a flat top (a column's base) or a flat underside (its capital). */
  private column(face: Face, u: number, out: number, r: number, y0: number, y1: number, sides: number, col: RGB, cap: 'top' | 'bottom' | null): void {
    const wall = this.slots.wall;
    const c = this.at(face, u, 0, out);
    const look = this.panel(0, 0);
    for (let k = 0; k < sides; k++) {
      const [a0, a1] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
      const am = (a0 + a1) / 2;
      const p = (a: number, y: number): V3 => [c[0] + Math.cos(a) * r, face.base + y, c[2] + Math.sin(a) * r];
      const v0 = wall.vertices;
      // Smooth round the shaft: each corner takes its own radial normal.
      wall.quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), [Math.cos(am), 0, Math.sin(am)], [(k / sides) * 2 * Math.PI * r, y0, ((k + 1) / sides) * 2 * Math.PI * r, y1], col, look);
      [a0, a1, a1, a0].forEach((a, q) => {
        wall.nrm[(v0 + q) * 3] = Math.cos(a);
        wall.nrm[(v0 + q) * 3 + 2] = Math.sin(a);
      });
      if (cap) {
        const y = cap === 'top' ? y1 : y0;
        const centre: V3 = [c[0], face.base + y, c[2]];
        wall.quad(centre, p(a0, y), p(a1, y), centre, cap === 'top' ? UP : DOWN, [0, 0, r, r], col, look);
      }
    }
  }

  /** Letters on a face: centred at (u, y), `h` tall, no wider than `maxW`, `out` from the face. */
  private lettering(face: Face, u: number, y: number, h: number, maxW: number, out: number, text: string): void {
    const atlas = this.opts.atlas;
    if (!atlas || maxW < 0.6 || h <= 0) return;
    const s = atlas.sign(text);
    const hh = Math.min(h, maxW / s.aspect);
    const w = hh * s.aspect;
    const f = face.f;
    // Read from outside, the face's left is its far end (u runs right to left for a ring wound this way), so the text
    // runs along whichever way reads left to right for someone facing the wall.
    const flip = f.dx * f.nz - f.dz * f.nx > 0 ? 1 : -1;
    const [ul, ur] = [u - (flip * w) / 2, u + (flip * w) / 2];
    this.slots.sign.quad(this.at(face, ul, y - hh / 2, out), this.at(face, ur, y - hh / 2, out), this.at(face, ur, y + hh / 2, out), this.at(face, ul, y + hh / 2, out), [f.nx, 0, f.nz], [s.uv[0], s.uv[1], s.uv[2], s.uv[3]], [1, 1, 1], [1, 0, 0, 0]);
  }
}

/** A garage's way in on a face: from u0 to u1 along it, h tall. The core wall leaves it open. */
interface Gate {
  u0: number;
  u1: number;
  h: number;
}

/** How far (x, z) is from a ring's wall (m). */
function ringGap(ring: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const [ex, ez] = [x1 - x0, z1 - z0];
    const t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(x0 + ex * t - x, z0 + ez * t - z));
  }
  return best;
}

/**
 * The most open spot inside `ring` (the centre of about the biggest circle clear of its edges and of `keepOut` rings),
 * found on a 2.5 m grid; null when the ring is too small.
 */
export function clearSpot(ring: readonly Pt[], keepOut: readonly (readonly Pt[])[]): { x: number; z: number; r: number } | null {
  let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
  const step = Math.max(2.5, Math.max(e - w, s - n) / 40);
  const edges = (r: readonly Pt[]) => r.map((p, i) => [p, r[(i + 1) % r.length]!] as const);
  const all = [...edges(ring), ...keepOut.flatMap(edges)];
  let best: { x: number; z: number; r: number } | null = null;
  for (let x = w + step / 2; x < e; x += step) {
    for (let z = n + step / 2; z < s; z += step) {
      if (!pointInRing(ring, x, z) || keepOut.some((k) => pointInRing(k, x, z))) continue;
      let r = Infinity;
      for (const [a, b] of all) {
        const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
        r = Math.min(r, Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z));
        if (best && r <= best.r) break;
      }
      if (!best || r > best.r) best = { x, z, r };
    }
  }
  return best;
}

/** A ring's area (m2). */
export const ringArea = (ring: readonly Pt[]): number => Math.abs(ringArea2(ring)) / 2;
