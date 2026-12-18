import { centreShaft, centreTrim } from './city-centre-shafts';
import { CITY_CENTRE, WALDORF_ID, type MiamiBlockout } from '@game/shared';
import { prismCap, prismRings } from '@game/shared/miami-blockout-code';
import { podiumHash, ringArea2, SHAFT_PARAPET_M, type CrownProfile, type RailLook, type ShaftFace, type ShaftSkin, type TowerEntry, type TowerShaft, type TowerUseName } from '@game/shared/miami-towers';
import { activityFor, packUse, TowerUse } from '../skyline-towers';
import { crownPrisms, roofSeat } from './crown-kit';
import { linear, podiumStyle } from './podium-kit';
import { metOneShaft, portHotelShaft } from './biscayne-frontage';
import { seasonsSkin } from './four-seasons';
import { sailLoft } from './sail-loft';
import { PRISM_ID, prismCoping, prismGlass } from './prism-tower';
import { musesFrame } from './muses-frame';
import { CityGlass, PARAMOON, paramoonShaft, type GlassCode } from './paramoon';
import { PANORAMA_SHAFT, panoramaPlant, panoramaScreens, panoramaTrim } from './panorama-tower';
import { biscayneFacades } from './biscayne-facades';
import { shadeVizcayneSlabs, VIZCAYNE_BAY_GLASS, VIZCAYNE_ID, vizcayneShaft } from './vizcayne-facade';

/**
 * The tower kit's shafts (MI8, #1385): skins every prism of a tower above its podium, from its TowerEntry's `shafts`
 * (shared world/miami/tower-record.ts), as plain arrays for one mesh per 256 m tile (podium-view.ts). No three.js here,
 * so tests run it without a renderer.
 *
 * Two parts:
 * - the skin: one quad per wall of every prism, on the blockout's own outline (the silhouette is the massing's, to the
 *   vertex), a roof, and the underside of a raised prism. Everything a facade shows is painted by the material from
 *   each vertex's facade metres and three `look` vectors: mullions, spandrels, slab edges, punched openings with their
 *   reveals, fins and balconies seen in parallax, the rooms behind the glass and who lights them at night. So a shaft
 *   is a few dozen triangles wherever it is drawn, and a tile's shafts are one draw.
 * - the detail (ShaftDetailBuilder): what stands proud of a face, as real geometry, built only for tiles near the
 *   camera: a balcony slab and its rail at every floor of a ribbon skin's F faces, and a fins skin's fins. One more
 *   draw a tile, and only near. Past its range the skin paints the same slabs, rails and fins where the view ray would
 *   meet them, so nothing jumps when the geometry comes in.
 *
 * Floors: the floor lines fall every `floorM` from the shaft's `fromM` (the material's datum), on every prism of the
 * shaft alike, so two prisms of one tower never disagree about where a storey is. Mullions, bays and fins are fitted
 * to each face (a whole number of them, the nearest to the record's pitch), so a pane never ends short at a corner.
 */

/** `look.x` of the skin: what the material paints on a wall. */
export const ShaftStyle = { Curtain: 0, Ribbon: 1, Punched: 2, Fins: 3, Solid: 4, Roof: 5, LitTrim: 6 } as const;
const SKIN_STYLE: Record<ShaftSkin, number> = { curtain: ShaftStyle.Curtain, ribbon: ShaftStyle.Ribbon, punched: ShaftStyle.Punched, fins: ShaftStyle.Fins };
const RAIL_CODE: Record<RailLook, number> = { none: 0, glass: 1, solid: 2 };
export const SHAFT_USE: Record<TowerUseName, TowerUse> = { office: TowerUse.Office, residential: TowerUse.Residential, hotel: TowerUse.Hotel };
/** `uv.x` of the detail: a level slab (or anything plainly painted), a balcony's front (its slab edge under a glass or a solid rail), a fin. */
export const DetailKind = { Slab: 0, GlassFront: 1, SolidFront: 2, Fin: 3 } as const;
/** A balcony rail's height over its slab (m), and a fin's thickness (m). */
export const RAIL_M = 1.07;
export const FIN_THICK_M = 0.2;
/** A slab end wall's punched windows: a bay, the solid under each window, the reveal (m). */
const END_WALL = { bayM: 3.6, sillM: 1, depthM: 0.3 } as const;
/** A solid face's panel joints (m along). */
const PANEL_M = 3;
/** Balconies start this far over a shaft prism's foot and stop this far under its roof (m). */
const SLAB_CLEAR_FOOT = 2.2;
const SLAB_CLEAR_ROOF = 1.6;

type Pt = readonly [number, number];

/** A colour as one number the material unpacks: seven bits a channel (sRGB), so a value a hair off between vertices still rounds to itself. */
export function packColour(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (((n >> 16) & 255) >> 1) * 16384 + (((n >> 8) & 255) >> 1) * 128 + ((n & 255) >> 1);
}

/** The pitch nearest `pitch` that divides `len` into a whole number of bays (one, on a face shorter than a bay and a half). */
export function fitPitch(len: number, pitch: number): number {
  return len / Math.max(1, Math.round(len / Math.max(0.1, pitch)));
}

/** A prism to skin: its rings (outline first), where its walls start and end (m over the base), and its faces. */
export interface ShaftPrism {
  rings: Pt[][];
  /** Matched to the foot, vertex for vertex, on a tapering wall. */
  topRing?: Pt[];
  /** A continuous facade across shorter stacked prisms. Interior joints have no roof. */
  parapetAt?: number;
  openTop?: boolean;
  /** Explicit slab ownership and depths at the foot of a shaped storey. */
  levels?: number[];
  depths?: number[];
  /** Optional balcony partitions, indexed by the vertex where each partition starts. */
  dividers?: boolean[];
  /** Unrecessed outline for the terrace fascia above the sliding doors. */
  terraceRim?: Pt[];
  /** Mirror curtain coating by edge of the outer ring, applied on P faces. */
  coatings?: GlassCode[];
  /** Smooth outline normals for a silvered ribbon, ordered like the foot and top rings. */
  silvered?: { foot: number[][]; head: number[][] };
  /** Solid trim has its own finish on the sides, underside and cap. */
  finish?: string;
  /** Static, non-programmable cap strip on the outward face. */
  litFace?: { edge: number; colour: string };
  roofWell?: Pt[];
  /** Inner wall of a recessed plant enclosure. Its cap closes the floor, and normals face inward. */
  well?: boolean;
  beacon?: boolean;
  slope?: { edge: number; gradient: number };
  fans?: { x: number; z: number; radius: number };
  pad?: { x: number; z: number; radius: number };
  from: number;
  top: number;
  /** A raised prism (not standing on a podium tier or the ground): it gets an underside. */
  raised: boolean;
  /** One ShaftFace per edge of the outline. */
  faces: string;
}

/** The prisms of building `b` that `shaft` skins, read from the blockout. */
export function shaftPrisms(d: MiamiBlockout, b: number, shaft: TowerShaft): ShaftPrism[] {
  const first = d.buildingPrism[b]!;
  const count = d.buildingPrism[b + 1]! - first;
  if (shaft.loft) return sailLoft(prismRings(d, first)[0]!, shaft);
  const out: ShaftPrism[] = [];
  shaft.prisms.forEach(([k, from], i) => {
    if (k >= count) return;
    const bottom = d.prismBottom[first + k]!;
    const top = d.prismTop[first + k]!;
    // Some mapped rooftop enclosures continue down inside their host shaft.
    // Clip only the solid skin, leaving the massing and physics prisms intact.
    const faces = shaft.faces[i] ?? '';
    if (shaft.part && from < shaft.roofM && top > shaft.roofM && /^S+$/.test(faces)) from = shaft.roofM;
    if (!(top > from + 1e-3)) return;
    out.push({ rings: prismRings(d, first + k) as Pt[][], from, top, raised: bottom > 0 && from <= bottom + 0.05, faces });
  });
  if (d.ids[b] === CITY_CENTRE) return centreShaft(out, shaft);
  if (d.ids[b] === PARAMOON) return paramoonShaft(out, shaft);
  if (d.ids[b] === VIZCAYNE_ID) return vizcayneShaft(out, shaft);
  if (d.ids[b] === 'dt-w436126818') return metOneShaft(out, shaft);
  if (d.ids[b] === 'dt-w204197048') return portHotelShaft(out, shaft);
  return out;
}

export interface ShaftSkinPart {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  look: Float32Array;
  look2: Float32Array;
  look3: Float32Array;
  index: Uint32Array;
  /** Each building's run in the index ([start, count]): a building cut into chunks leaves its shafts out. */
  runs: Map<number, [number, number]>;
}

export interface ShaftDetailPart {
  position: Float32Array;
  normal: Float32Array;
  /** rgb: linear paint. a: slab thickness in metres, or the pitches on a projected glass front. */
  paint: Float32Array;
  /** xy: kind and height, zw: unused except on glass fronts (see below). */
  uv: Float32Array;
  index: Uint32Array;
  runs: Map<number, [number, number]>;
}

/** What one building's shafts came to (tests, the debug readout, the PR's numbers). */
export interface ShaftStats {
  triangles: number;
  shafts: {
    skin: ShaftSkin;
    use: TowerUseName;
    /** look3.y: the use and how lit it is tonight (skyline-towers.ts packUse). */
    night: number;
    /** The floor lines the material draws on the main prism: the first, the pitch, and how many storeys to the roof. */
    floors: { fromM: number; floorM: number; count: number; roofM: number };
    /** Each wall built: the style painted, its length and fitted mullion (or bay) pitch. */
    walls: { style: number; face: ShaftFace; len: number; mullionM: number; finM: number; depthM: number; from: number; top: number }[];
  }[];
}

export interface ShaftDetailStats {
  triangles: number;
  /** Balcony slabs built (a face's slab at one floor), their depth (m) and their edge (m). */
  slabs: number;
  slabDepthM: number;
  slabEdgeM: number;
  /** Fins built, how far each stands out (m), and each face's fitted pitch. */
  fins: number;
  finDepthM: number;
  finPitches: number[];
}

class SkinArrays {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly look: number[] = [];
  readonly look2: number[] = [];
  readonly look3: number[] = [];
  readonly idx: number[] = [];
  readonly runs = new Map<number, [number, number]>();
  get vertices(): number {
    return this.pos.length / 3;
  }
  mark(): number[] {
    return [this.pos.length, this.nrm.length, this.uv.length, this.col.length, this.look.length, this.look2.length, this.look3.length, this.idx.length];
  }
  rewind(m: readonly number[]): void {
    [this.pos, this.nrm, this.uv, this.col, this.look, this.look2, this.look3, this.idx].forEach((a, i) => (a.length = m[i]!));
  }
  vertex(x: number, y: number, z: number, n: readonly number[], u: number, v: number, col: readonly number[], l: readonly number[], l2: readonly number[], l3: readonly number[]): void {
    this.pos.push(x, y, z);
    this.nrm.push(n[0]!, n[1]!, n[2]!);
    this.uv.push(u, v);
    this.col.push(col[0]!, col[1]!, col[2]!);
    this.look.push(l[0]!, l[1]!, l[2]!, l[3]!);
    this.look2.push(l2[0]!, l2[1]!, l2[2]!, l2[3]!);
    this.look3.push(l3[0]!, l3[1]!, l3[2]!, l3[3]!);
  }
  part(): ShaftSkinPart {
    return { position: Float32Array.from(this.pos), normal: Float32Array.from(this.nrm), uv: Float32Array.from(this.uv), color: Float32Array.from(this.col), look: Float32Array.from(this.look), look2: Float32Array.from(this.look2), look3: Float32Array.from(this.look3), index: Uint32Array.from(this.idx), runs: this.runs };
  }
}

/** Each wall of a prism's rings: its ends, outward normal (as the massing's own walls face) and which way its facade metres run. */
function* walls(pr: ShaftPrism): Generator<{ ring: number; i: number; a: Pt; b: Pt; ta: Pt; tb: Pt; len: number; nx: number; nz: number; flip: boolean; face: ShaftFace }> {
  for (let r = 0; r < pr.rings.length; r++) {
    const ring = pr.rings[r]!;
    // Outward: right of the walk for an outline wound counter-clockwise (x right, z up); holes the other way.
    const sign = ringArea2(ring) > 0 === (r === 0 && !pr.well) ? 1 : -1;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-3) continue;
      const [nx, nz] = [(sign * (b[1] - a[1])) / len, (sign * -(b[0] - a[0])) / len];
      const top = r === 0 && pr.topRing ? pr.topRing : ring;
      // Facade metres run along (n.z, -n.x), the tangent the material traces its rooms by (skyline.ts): against this
      // edge's own direction where the ring is wound the other way.
      const flip = (b[0] - a[0]) * nz + (b[1] - a[1]) * -nx < 0;
      yield { ring: r, i, a, b, ta: top[i]!, tb: top[(i + 1) % top.length]!, len, nx, nz, flip, face: r === 0 ? ((pr.faces[i] as ShaftFace | undefined) ?? 'P') : 'P' };
    }
  }
}

function packedActivity(h: number, name: TowerUseName, seedId: string): number {
  // Paramoon's evening reference shows a busy residential tower. Use one
  // occupancy on both the wall and the rail, with the usual per-flat lights.
  if (seedId === `${PARAMOON}:0` && name === 'residential') return packUse(TowerUse.Residential, 0.48);
  // Panorama's 22:00 reference has scattered lit units throughout the elevation.
  // Keep the per-window seeds and the same occupancy on wall and glass rail.
  if (seedId === PANORAMA_SHAFT && name === 'residential') return packUse(TowerUse.Residential, 1 / 3);
  const use = SHAFT_USE[name];
  return packUse(use, activityFor(use, (h & 0xffff) / 0x10000, ((h >>> 16) & 0xffff) / 0x10000));
}

const faceSeed = (h: number, pi: number, ring: number, i: number) =>
  ((h % 9973) / 9973 + (pi * 31 + ring * 17 + i) * 0.0137) % 1;

const highestShaft = (e: TowerEntry) => e.shafts!.reduce((a, b) => a.roofM >= b.roofM ? a : b);

/** Builds the skins of a tile's shafts into one part. */
export class ShaftBuilder {
  private readonly a = new SkinArrays();
  shafts = 0;

  /** Render the skin and its crown together, including their common cut/restore run. */
  crowned(prisms: ShaftPrism[], s: TowerShaft, base: number, seedId: string, profile?: CrownProfile, programme = false) {
    if (profile) {
      const p = prisms.find((p) => Math.abs(p.top - s.roofM) < 0.051 && !p.finish);
      if (!p) throw new Error('No roof for crown');
      if (seedId === PANORAMA_SHAFT && profile.kind === 'flat') prisms.push(panoramaPlant(p, s.roofM).well);
      else prisms.push(...crownPrisms(p, s.roofM, profile));
    }
    return this.shaft(prisms, s, base, seedId, programme);
  }

  /**
   * Adds building `b`'s shafts, standing on `base` (ground.ts miamiBaseY). All of them or none: if any part throws, the
   * arrays are cut back to where they stood and the error is thrown on, so the massing keeps the building whole.
   */
  add(d: MiamiBlockout, b: number, entry: TowerEntry, base: number): ShaftStats {
    const mark = this.a.mark();
    try {
      const stats: ShaftStats = { triangles: 0, shafts: [] };
      (entry.shafts ?? []).forEach((s, si) => {
        const prisms = shaftPrisms(d, b, s);
        if (entry.key === 'four-seasons') {
          const { hotel, homes, glass, split } = seasonsSkin(prisms, s);
          const seed = entry.id + ':0';
          const lower = this.shaft(hotel, { ...glass, floors: 14, roofM: split }, base, seed);
          const upper = this.shaft(homes, { ...glass, floors: 43, fromM: split, use: 'residential' }, base, seed);
          stats.shafts.push({ ...lower, floors: { ...lower.floors, count: glass.floors, roofM: glass.roofM },
            walls: [...lower.walls, ...upper.walls] });
          return;
        }
        const pad = entry.crown?.pad;
        if (pad) {
          const cap = prisms[s.prisms.findIndex(([k]) => k === pad.cap)];
          if (cap) cap.pad = roofSeat(prismRings(d, d.buildingPrism[b]! + pad.prism) as Pt[][]);
        }
        if (entry.id === PRISM_ID) {
          // The surveyed pad is wholly inside the top. Its fitted paint
          // is on the cap, so omit the buried cylinder and the undersides
          // of the crescents that stand directly on the lower plate.
          const padIndex = s.prisms.findIndex(([k]) => k === pad?.prism);
          if (padIndex >= 0) prisms.splice(padIndex, 1);
          for (const p of prisms) p.raised = false;
          const main = prisms.find(p => Math.abs(p.top - s.roofM) < 0.05);
          if (main) prisms.push(...prismCoping(main));
        }
        const profile = highestShaft(entry) === s ? entry.crown?.profile : undefined;
        const programme = entry.night !== 'windows' && !!entry.night?.schedule;
        stats.shafts.push(this.crowned(prisms, s, base, `${entry.of ?? entry.id}:${si}`, profile, programme));
        if (entry.key === 'panorama-tower') {
          panoramaScreens(prisms[0]!, s, base, (points, normal, bottom, top) => {
            const v = this.a.vertices;
            points.forEach(([x, y, z], i) => {
              this.a.vertex(x, y, z, normal, x + z, y - base, i < 2 ? bottom : top,
                [ShaftStyle.LitTrim, PANEL_M, s.floorM, s.fromM], [0, 0, 0, s.roofM], [0, 0, 0, 0]);
            });
            this.a.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
          });
        }
        if (s.exoskeleton === 'muses') this.muses(prisms, s, base, entry.podium.colours.wall);
        biscayneFacades({ d, b, entry, shaft: s, prisms, base, mesh: this.a, solid: ShaftStyle.Solid, litTrim: ShaftStyle.LitTrim, curtain: ShaftStyle.Curtain, packColour });
        const wave = entry.crown?.wave;
        if (wave) this.waveTrim(prisms, s, base, wave.facing, wave.colour);
      });
      const n = this.a.idx.length - mark[7]!;
      if (n) this.a.runs.set(b, [mark[7]!, n]);
      stats.triangles = n / 3;
      this.shafts += stats.shafts.length;
      return stats;
    } catch (err) {
      this.a.rewind(mark);
      throw err;
    }
  }

  /** Only the rectangular shaft carries the frame. The circular inset in the roof stays inside it. */
  private muses(prisms: readonly ShaftPrism[], s: TowerShaft, base: number, concrete: string): void {
    const ring = prisms.find((p) => p.rings[0]?.length === 4)?.rings[0];
    if (!ring) throw new Error('Missing One Thousand Muses shaft');
    const white = packColour(concrete);
    const edge = packColour('#b3bfc7');
    const tint = linear(concrete);
    const look = [ShaftStyle.Solid, PANEL_M, s.floorM, s.fromM];
    const shape = [0, 0, 0, s.roofM];
    musesFrame(ring, s.fromM, s.roofM, s, (a, b, c, d, n, balcony) => {
      const v = this.a.vertices;
      const colour = [0, 0, balcony ? edge : white, white];
      for (const [x, y, z] of [a, b, c, d]) {
        this.a.vertex(x, y + base, z, n, x + z, y, tint, look, shape, colour);
      }
      this.a.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    });
  }

  /** A curved lip over the last balcony, in the shaft's own draw and destruction range. The roof itself stays level. */
  private waveTrim(prisms: readonly ShaftPrism[], s: TowerShaft, base: number, facing: number, colour: string): void {
    const angle = facing * Math.PI / 180;
    const front = prisms.filter((p) => Math.abs(p.top - s.roofM) < 0.1)
      .flatMap((p) => [...walls(p)])
      .filter((w) => w.ring === 0 && w.nx * Math.sin(angle) - w.nz * Math.cos(angle) > 0.94)
      .sort((a, b) => b.len - a.len)[0];
    if (!front) return;
    const { nx, nz, len } = front;
    const [x, z] = front.flip ? front.tb : front.ta;
    const y = base + s.roofM;
    const depth = (front.face === 'F' ? s.depthM : 0) + 0.08;
    const lit = linear(colour), pale = linear(s.colours.frame);
    const frame = packColour(s.colours.frame);
    // u follows (nz, -nx). Each section goes from the wall under the soffit, up the face and back to the roof.
    const edge = (u: number) => {
      const wave = (1 - Math.cos(2 * Math.PI * u / len)) / 2;
      const top = 0.15 + 0.63 * wave;
      const low = -1.25 - 0.92 * wave;
      const point = (out: number, h: number) => [x + nz * u + nx * out, y + h, z - nx * u + nz * out] as const;
      return [point(0, low), point(depth, low), point(depth, top - 0.36), point(depth, top), point(0, 0)] as const;
    };
    const segments = 16;
    const normals = [[0, -1, 0], [nx, 0, nz], [nx, 0, nz], [0, 1, 0]];
    const stride = normals.length * 2;
    const sectionStart = this.a.vertices;
    const vertex = ([px, py, pz]: readonly [number, number, number], n: number[], u: number, light = false) => {
      const style = light ? ShaftStyle.LitTrim : ShaftStyle.Solid;
      this.a.vertex(px, py, pz, n, u, py - base, light ? lit : pale, [style, PANEL_M, s.floorM, s.fromM], [0, 0, 0, s.roofM], [0, 0, frame, frame]);
    };
    for (let i = 0; i <= segments; i++) {
      const u = len * i / segments;
      const section = edge(u);
      for (const [k, n] of normals.entries()) {
        const v = this.a.vertices;
        vertex(section[k]!, n, u, k === 1);
        vertex(section[k + 1]!, n, u, k === 1);
        const prev = v - stride;
        if (prev >= sectionStart) this.a.idx.push(prev, v, v + 1, prev, v + 1, prev + 1);
      }
    }
    for (const sign of [-1, 1]) {
      const v = this.a.vertices;
      const end = edge(sign < 0 ? 0 : len);
      for (const k of sign < 0 ? [0, 1, 3, 4] : [4, 3, 1, 0]) vertex(end[k]!, [nz * sign, 0, -nx * sign], k === 1 || k === 3 ? depth : 0);
      this.a.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }

  /** One shaft's skin on its prisms. `seedId` seeds what no record says: tonight's lights, each pane's shade. */
  shaft(prisms: readonly ShaftPrism[], s: TowerShaft, base: number, seedId: string, programme = false): ShaftStats['shafts'][number] {
    const h = podiumHash(`shaft:${seedId}`);
    const night = packedActivity(h, s.use, seedId);
    // The glass: the podium's own shade of it (podium-kit.ts podiumStyle), so base and shaft are one building.
    const towerId = seedId.replace(/:\d+$/, '');
    const panes = linear(s.colours.glass, podiumStyle(towerId).glassShade);
    const vizcayne = towerId === VIZCAYNE_ID;
    const bayGlass = vizcayne ? linear(VIZCAYNE_BAY_GLASS) : panes;
    const frame = packColour(s.colours.frame);
    // A signed spandrel marks Panorama's brighter residential exposure. Leave
    // the face seed and occupancy alone so the same flats light through the rails.
    const spandrel = packColour(s.colours.spandrel);
    const roof = linear('#8f8e8a');
    const pulse = (h % 997) / 997;
    const walled: ShaftStats['shafts'][number]['walls'] = [];
    prisms.forEach((pr, pi) => {
      const arc = towerId === PRISM_ID && !pr.finish ? prismGlass(pr) : undefined;
      const topAt = (x: number) => pr.slope ? pr.top - (pr.slope.edge - x) * pr.slope.gradient : pr.top;
      // Existing small solid enclosures already have the right footprint. Dress their walls in place.
      const louvres = pr.well || (!pr.finish && !pr.topRing && /^S+$/.test(pr.faces) && pr.from > s.roofM * 0.8 && !pr.levels);
      const trim = pr.finish ? packColour(pr.finish) : frame;
      for (const w of walls(pr)) {
        // What this face paints: the shaft's skin, a slab's end wall (punched), or a solid wall.
        const mirror = w.face === 'P' ? pr.coatings?.[w.i] : undefined;
        const cobalt = mirror === CityGlass.Cobalt;
        const bar = pr.litFace?.edge === w.i ? pr.litFace : undefined;
        const style = bar ? ShaftStyle.LitTrim : mirror ? ShaftStyle.Curtain : w.face === 'S' ? ShaftStyle.Solid : w.face === 'W' ? ShaftStyle.Punched : SKIN_STYLE[s.skin];
        const deep = w.face === 'F';
        const glass = bar ? linear(bar.colour) : pr.terraceRim && deep ? linear('#315064') : cobalt ? linear('#0863ae') : deep || w.face === 'P' ? bayGlass : panes;
        const mullion = fitPitch(w.len, style === ShaftStyle.Solid ? PANEL_M : w.face === 'W' ? END_WALL.bayM : s.mullionM);
        const band = mirror === CityGlass.Silver ? 0.23 : mirror ? 0.155 : w.face === 'W' ? END_WALL.sillM : s.bandM;
        const depth = style === ShaftStyle.Punched ? (w.face === 'W' ? END_WALL.depthM : s.depthM) : deep ? s.depthM : 0;
        const fin = style === ShaftStyle.Fins && deep ? fitPitch(w.len, s.finM) : 0;
        // The sign of the glass rail code opts this face into the coating. Keep seven attributes.
        const silver = mirror || (!pr.terraceRim && style === ShaftStyle.Ribbon && deep && s.rail === 'glass') ? pr.silvered : undefined;
        // Waldorf's flat glazing uses the same daytime coating with its own planar normals.
        const waldorfGlass = towerId === WALDORF_ID && style === ShaftStyle.Curtain;
        const aux = mirror ?? (silver || waldorfGlass ? -RAIL_CODE.glass : style === ShaftStyle.Ribbon ? (deep ? RAIL_CODE[s.rail] : 0) : fin);
        const seed = faceSeed(h, pi, w.ring, w.i);
        const l = [style, mullion, s.floorM, s.fromM];
        // Solid walls have no recess. Use that channel for screen louvres and the aviation lamp.
        const l2 = [band, pr.beacon ? 2 : louvres ? 1 : depth, aux, pr.parapetAt ?? pr.top];
        const left = deep && pr.depths ? [band, pr.depths[w.i]!, aux, l2[3]!] : l2;
        const right = deep && pr.depths ? [band, pr.depths[(w.i + 1) % pr.depths.length]!, aux, l2[3]!] : l2;
        // Beyond the real balconies, keep the same cool shade in their recesses.
        const l3 = mirror ? [seed, night, packColour('#8baabc'), packColour(cobalt ? '#1e5680' : '#516d84')]
          : [pr.beacon ? pulse : programme && style !== ShaftStyle.Solid ? -1 - seed : seed, night, vizcayne && deep ? spandrel : trim,
            seedId === PANORAMA_SHAFT && style === ShaftStyle.Ribbon ? -spandrel : spandrel];
        // Slope the normal with a swept lip or spire. Existing silvered skins supply their own normals.
        const tilt = pr.finish && pr.topRing ? ((w.a[0] - w.ta[0]) * w.nx + (w.a[1] - w.ta[1]) * w.nz) / (pr.top - pr.from) : 0;
        const len = Math.hypot(1, tilt);
        const n = [w.nx / len, tilt / len, w.nz / len];
        const [u0, u1] = w.flip ? [w.len, 0] : [0, w.len];
        const v0 = this.a.vertices;
        const j = silver ? (w.i + 1) % silver.foot.length : arc ? (w.i + 1) % arc.length : 0;
        const na = arc?.[w.i] ?? n, nb = arc?.[j] ?? n;
        this.a.vertex(w.a[0], base + pr.from, w.a[1], silver?.foot[w.i] ?? na, u0, pr.from, glass, l, left, l3);
        this.a.vertex(w.b[0], base + pr.from, w.b[1], silver?.foot[j] ?? nb, u1, pr.from, glass, l, right, l3);
        this.a.vertex(w.tb[0], base + topAt(w.tb[0]), w.tb[1], silver?.head[j] ?? nb, u1, topAt(w.tb[0]), glass, l, right, l3);
        this.a.vertex(w.ta[0], base + topAt(w.ta[0]), w.ta[1], silver?.head[w.i] ?? na, u0, topAt(w.ta[0]), glass, l, left, l3);
        // Front face towards the normal, as the massing winds its walls.
        const out = (w.b[1] - w.a[1]) * w.nx - (w.b[0] - w.a[0]) * w.nz > 0;
        if (out) this.a.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        else this.a.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
        walled.push({ style, face: w.face, len: w.len, mullionM: mullion, finM: fin, depthM: pr.terraceRim && deep ? left[1]! : depth, from: pr.from, top: pr.top });
      }
      // The roof, and the underside of a raised prism: plain, in world metres.
      const topRings = [pr.topRing ?? pr.rings[0]!, ...pr.rings.slice(1)];
      if (pr.roofWell) topRings.push(pr.roofWell);
      const caps: [number, number, Pt[][]][] = pr.openTop ? [] : [[pr.well ? pr.from : pr.top, 1, topRings]];
      const capColour = pr.finish ? linear(pr.finish) : roof;
      if (pr.raised) caps.push([pr.from, -1, pr.rings]);
      for (const [y, up, rings] of caps) {
        const cap = prismCap(rings as [number, number][][]);
        const v0 = this.a.vertices;
        const l = [up > 0 ? ShaftStyle.Roof : ShaftStyle.Solid, 0, s.floorM, s.fromM];
        const centre = up > 0 ? pr.pad ?? pr.fans : undefined;
        const slope = up > 0 ? pr.slope?.gradient ?? 0 : 0;
        const norm = Math.hypot(1, slope);
        for (const [x, z] of cap.ring) {
          this.a.vertex(x, base + (slope ? topAt(x) : y), z, [-slope / norm, up / norm, 0],
            centre ? x - centre.x : x, centre ? z - centre.z : z, capColour, l, [pr.fans ? -pr.fans.radius : centre?.radius ?? 0, pr.beacon ? 2 : 0, 0, y], [pr.beacon ? pulse : 0, night, trim, trim]);
        }
        for (let t = 0; t < cap.tris.length; t += 3) {
          if (up > 0) this.a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!);
          else this.a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 2]!, v0 + cap.tris[t + 1]!);
        }
      }
    });
    return { skin: s.skin, use: s.use, night, floors: { fromM: s.fromM, floorM: s.floorM, count: s.floors, roofM: s.roofM }, walls: walled };
  }

  finish(): ShaftSkinPart | null {
    return this.a.idx.length ? this.a.part() : null;
  }
}

/** Whether a shaft has anything standing proud of its faces (balconies or fins on an F face). */
export function shaftHasDetail(s: TowerShaft): boolean {
  if (!((s.skin === 'ribbon' && s.rail !== 'none') || s.skin === 'fins') || !(s.depthM > 0)) return false;
  return s.faces.some((f) => f.includes('F'));
}

/** Where the floor lines of a shaft fall on a prism from `from` to `top` that carry a balcony (m over the base). */
export function slabLevels(s: Pick<TowerShaft, 'fromM' | 'floorM'>, from: number, top: number): number[] {
  const out: number[] = [];
  const k0 = Math.ceil((from + SLAB_CLEAR_FOOT - s.fromM) / s.floorM - 1e-6);
  for (let k = k0; s.fromM + k * s.floorM <= top - SLAB_CLEAR_ROOF + 1e-6; k++) out.push(s.fromM + k * s.floorM);
  return out;
}

/**
 * Builds what stands proud of a tile's shafts: balcony slabs with their rails, and fins. `coarse` (Low): no end caps
 * on a balcony run.
 */
export class ShaftDetailBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly paint: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];
  private readonly runs = new Map<number, [number, number]>();

  constructor(private readonly opts: { coarse?: boolean } = {}) {}

  private quad(p: readonly (readonly [number, number, number])[], n: readonly number[], paint: readonly number[], kind: number, m0: number, m1: number): void {
    const v0 = this.pos.length / 3;
    p.forEach(([x, y, z], k) => {
      this.pos.push(x, y, z);
      this.nrm.push(n[0]!, n[1]!, n[2]!);
      this.paint.push(paint[0]!, paint[1]!, paint[2]!, paint[3]!);
      this.uv.push(kind, k < 2 ? m0 : m1, 0, 0);
    });
    // Wound to face its normal (drawn from both sides, but lit by which side the winding says is the front).
    const [a, b, c] = [p[0]!, p[1]!, p[2]!];
    const [ux, uy, uz, wx, wy, wz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = (uy * wz - uz * wy) * n[0]! + (uz * wx - ux * wz) * n[1]! + (ux * wy - uy * wx) * n[2]!;
    if (facing >= 0) this.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    else this.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
  }

  /** Attach the wall projection to the just-written glass quad. Packed integers of
   * at most 24 bits fit exactly in float attributes. Keep the two varying quantities
   * (activity and metres along the face) at full precision. */
  private projectGlass(code: number, activity: number, pitch: number, width: number,
    alongA: number, alongB: number, depthA: number, depthB: number): void {
    if (!code) return;
    for (let k = 0; k < 4; k++) {
      const i = this.uv.length - 16 + k * 4;
      const a = k === 0 || k === 3;
      this.uv[i] = code;
      this.uv[i + 1] = k < 2 ? -activity : activity;
      this.uv[i + 2] = a ? alongA : alongB;
      // Width in 5 cm increments, depth in mm. Negative marks a perpendicular return.
      this.uv[i + 3] = (width < 0 ? -1 : 1) * (Math.abs(width) * 4096 + (a ? depthA : depthB));
      this.paint[i + 3] = pitch;
    }
  }

  add(d: MiamiBlockout, b: number, entry: TowerEntry, base: number): ShaftDetailStats {
    const first = this.idx.length;
    const stats: ShaftDetailStats = { triangles: 0, slabs: 0, slabDepthM: 0, slabEdgeM: 0, fins: 0, finDepthM: 0, finPitches: [] };
    for (let si = 0; si < (entry.shafts?.length ?? 0); si++) {
      const s = entry.shafts![si]!;
      const start = this.pos.length / 3;
      const prisms = shaftPrisms(d, b, s);
      // The first residential terrace opens directly onto the podium deck.
      if (entry.key === 'panorama-tower') prisms[0]!.levels = Array.from({ length: s.floors }, (_, i) => s.fromM + i * s.floorM);
      const profile = highestShaft(entry) === s ? entry.crown?.profile : undefined;
      if (profile && profile.kind !== 'flat') {
        const p = prisms.find((p) => Math.abs(p.top - s.roofM) < 0.051 && !p.finish);
        if (p) crownPrisms(p, s.roofM, profile);
      }
      this.shaft(prisms, s, base, stats, `${entry.of ?? entry.id}:${si}`);
      if (entry.key === 'panorama-tower') {
        const paint = [...linear(s.colours.frame), 0];
        panoramaTrim(prisms[0]!, s, base, (points, normal, light) => {
          this.quad(points, normal, light ? [...light, 0] : paint, light ? -DetailKind.Fin : DetailKind.Fin, 0, 0);
        });
      }
      if (entry.id === PARAMOON || entry.id === CITY_CENTRE) {
        // Close trim, garden planting and gallery rails have the same lifetime as the balcony slabs.
        type Point = readonly [number, number, number];
        const detail = (points: Point[], normal: Point, colour: number, light?: Point) => {
          const channel = (shift: number) => 0.94 * (((colour >> shift) & 127) / 127) ** 2.2;
          const paint = light ?? [channel(14), channel(7), channel(0)];
          this.quad(points.map(([x, y, z]) => [x, base + y, z]), normal, [...paint, 0], light ? -DetailKind.Fin : DetailKind.Fin, 0, 0);
        };
        if (entry.id === CITY_CENTRE) centreTrim(s, prisms, detail);
        else biscayneFacades({
          d, b, entry, shaft: s, prisms, base, solid: ShaftStyle.Solid, litTrim: ShaftStyle.LitTrim, curtain: ShaftStyle.Curtain, packColour, detail,
        });
      }
      if (entry.id === VIZCAYNE_ID) {
        shadeVizcayneSlabs(this.paint, this.uv, start, DetailKind.Slab, linear(s.colours.spandrel));
      }
    }
    const n = this.idx.length - first;
    if (n) this.runs.set(b, [first, n]);
    stats.triangles = n / 3;
    return stats;
  }

  /** One shaft's balconies or fins, on the F faces of its prisms. */
  shaft(prisms: readonly ShaftPrism[], s: TowerShaft, base: number, stats: ShaftDetailStats, seedId: string): void {
    if (!shaftHasDetail(s)) return;
    const frame = linear(s.colours.frame);
    const D = s.depthM;
    const h = podiumHash(`shaft:${seedId}`);
    const activity = packedActivity(h, s.use, seedId);
    for (let pi = 0; pi < prisms.length; pi++) {
      const pr = prisms[pi]!;
      if (pr.finish) continue;
      const ring = pr.rings[0]!;
      const n = ring.length;
      const edges = new Map([...walls(pr)].filter((w) => w.ring === 0).map((w) => [w.i, w]));
      const isF = (i: number): boolean => edges.get((i + n) % n)?.face === 'F';
      if (s.skin === 'fins') {
        const paint = [...frame, 0];
        const [y0, y1] = [base + pr.from, base + pr.top - SHAFT_PARAPET_M];
        if (y1 - y0 < 2) continue;
        for (const w of edges.values()) {
          if (w.face !== 'F') continue;
          const pitch = fitPitch(w.len, s.finM);
          const count = Math.round(w.len / pitch);
          stats.finPitches.push(pitch);
          const [dx, dz] = [(w.b[0] - w.a[0]) / w.len, (w.b[1] - w.a[1]) / w.len];
          // One at every pitch, the face's two ends included (as the skin paints them past the detail range).
          for (let j = 0; j <= count; j++) {
            const [x, z] = [w.a[0] + dx * pitch * j, w.a[1] + dz * pitch * j];
            const [ox, oz] = [x + w.nx * D, z + w.nz * D];
            const [hx, hz] = [(dx * FIN_THICK_M) / 2, (dz * FIN_THICK_M) / 2];
            // The fin's blade (seen from either side) and its outer edge.
            this.quad([[x, y0, z], [ox, y0, oz], [ox, y1, oz], [x, y1, z]], [dx, 0, dz], paint, DetailKind.Fin, 0, 0);
            this.quad([[ox - hx, y0, oz - hz], [ox + hx, y0, oz + hz], [ox + hx, y1, oz + hz], [ox - hx, y1, oz - hz]], [w.nx, 0, w.nz], paint, DetailKind.Fin, 0, 0);
            stats.fins++;
          }
        }
        stats.finDepthM = D;
        continue;
      }
      // Balconies: a slab at every floor line along each F face, mitred into the next where that is one too.
      const T = s.bandM;
      // The detail shader takes the paint magnitude for daylight. Green's sign
      // matches the exposure flag on the wall behind these balcony fronts.
      const paint = [frame[0], seedId === PANORAMA_SHAFT ? -frame[1] : frame[1], frame[2], T];
      // A signed red channel distinguishes the clear, post-supported
      // terrace guards from the standard frosted glass in the same batch.
      const railPaint = pr.terraceRim ? [-frame[0], frame[1], frame[2], T] : paint;
      // Match the signed rail code used by the painted balcony beyond detail range.
      const kind = s.rail === 'solid' ? DetailKind.SolidFront : pr.silvered && !pr.terraceRim ? -DetailKind.GlassFront : DetailKind.GlassFront;
      const levels = pr.levels ?? slabLevels(s, pr.from, pr.top);
      if (!levels.length) continue;
      /** Where the slab's outer edge stands at vertex i of the ring, for the face leaving it (`next`) or reaching it. */
      const outer = (i: number, next: boolean): Pt => {
        const depth = pr.depths?.[i % n] ?? D;
        const [p, q] = [edges.get((i + n - 1) % n), edges.get(i % n)];
        const own = next ? q! : p!;
        const [x, z] = ring[i % n]!;
        if (p && q && p.face === 'F' && q.face === 'F') {
          const dot = p.nx * q.nx + p.nz * q.nz;
          const k = depth / Math.max(1 / 3, 1 + dot);
          return [x + (p.nx + q.nx) * k, z + (p.nz + q.nz) * k];
        }
        return [x + own.nx * depth, z + own.nz * depth];
      };
      for (const w of edges.values()) {
        if (w.face !== 'F') continue;
        const [oa, ob] = [outer(w.i, true), outer(w.i + 1, false)];
        const nrm = [w.nx, 0, w.nz];
        // The detail draw is opaque, even for glass. Let its shader trace the same lit room
        // from the rail. Pack constants as exact integers within 24 bits in the existing
        // four buffers. Metres along the face still interpolate at full precision.
        const seed = Math.round(Math.fround(faceSeed(h, pi, 0, w.i)) * 997);
        const pitch = Math.round(fitPitch(w.len, s.mullionM) * 1000);
        const storey = Math.round(s.floorM * 500);
        const length = Math.floor(w.len * 20);
        const origin = w.flip ? w.b : w.a;
        const alongA = (oa[0] - origin[0]) * w.nz - (oa[1] - origin[1]) * w.nx;
        const alongB = (ob[0] - origin[0]) * w.nz - (ob[1] - origin[1]) * w.nx;
        const depthA = Math.round((pr.depths?.[w.i] ?? D) * 1000);
        const depthB = Math.round((pr.depths?.[(w.i + 1) % n] ?? D) * 1000);
        const edge = Math.round(T * 100);
        const projects = s.rail === 'glass' && edge < 64 && pitch < 4096 && storey < 4096 &&
          length > 0 && length < 4096 && Math.max(depthA, depthB) < 4096;
        for (const level of levels) {
          const y = base + level;
          // The slab (its soffit's level: seen from below and from above) and its front: the edge, then the rail.
          this.quad([[w.a[0], y - T, w.a[1]], [w.b[0], y - T, w.b[1]], [ob[0], y - T, ob[1]], [oa[0], y - T, oa[1]]], [0, 1, 0], paint, DetailKind.Slab, 0, 0);
          this.quad([[oa[0], y - T, oa[1]], [ob[0], y - T, ob[1]], [ob[0], y + RAIL_M, ob[1]], [oa[0], y + RAIL_M, oa[1]]], nrm, railPaint, kind, 0, T + RAIL_M);
          const floor = Math.round((level - s.fromM) / s.floorM);
          // Above the three plain kinds, pack the face seed, floor and slab cm.
          // Keep the sign for coated glass. Unrepresentable dimensions stay plain.
          const code = projects && floor >= 0 && floor < 128 ? kind * (4 + seed + 1024 * (floor + 128 * edge)) : 0;
          // Pane pitch in mm, floor height in 2 mm steps. Stop at the parapet.
          const roomHeight = Math.min(storey, Math.round(((pr.parapetAt ?? pr.top) - level - SHAFT_PARAPET_M + T) * 500));
          const layout = pitch * 4096 + Math.max(0, roomHeight);
          this.projectGlass(code, activity, layout, length, alongA, alongB, depthA, depthB);
          if (pr.dividers?.[w.i]) {
            const [x, z] = w.a;
            const end = base + pr.top - T;
            const normal = [(w.b[0] - w.a[0]) / w.len, 0, (w.b[1] - w.a[1]) / w.len];
            this.quad([[x, y, z], [oa[0], y, oa[1]], [oa[0], end, oa[1]], [x, end, z]], normal, paint, DetailKind.Fin, 0, 0);
          }
          if (!this.opts.coarse) {
            // A run's open ends: the slab's edge and the rail's return.
            if (!isF(w.i - 1)) {
              this.quad([[w.a[0], y - T, w.a[1]], [oa[0], y - T, oa[1]], [oa[0], y + RAIL_M, oa[1]], [w.a[0], y + RAIL_M, w.a[1]]], [-(w.b[0] - w.a[0]) / w.len, 0, -(w.b[1] - w.a[1]) / w.len], railPaint, kind, 0, T + RAIL_M);
              this.projectGlass(code, activity, layout, -length, alongA, alongA, 0, depthA);
            }
            if (!isF(w.i + 1)) {
              this.quad([[w.b[0], y - T, w.b[1]], [ob[0], y - T, ob[1]], [ob[0], y + RAIL_M, ob[1]], [w.b[0], y + RAIL_M, w.b[1]]], [(w.b[0] - w.a[0]) / w.len, 0, (w.b[1] - w.a[1]) / w.len], railPaint, kind, 0, T + RAIL_M);
              this.projectGlass(code, activity, layout, -length, alongB, alongB, 0, depthB);
            }
          }
          stats.slabs++;
        }
      }
      stats.slabDepthM = Math.max(stats.slabDepthM, pr.terraceRim && pr.depths ? Math.max(...pr.depths) : D);
      stats.slabEdgeM = T;
    }
  }

  finish(): ShaftDetailPart | null {
    if (!this.idx.length) return null;
    return { position: Float32Array.from(this.pos), normal: Float32Array.from(this.nrm), paint: Float32Array.from(this.paint), uv: Float32Array.from(this.uv), index: Uint32Array.from(this.idx), runs: this.runs };
  }
}
