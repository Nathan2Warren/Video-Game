import { decodeCrossings, miamiCrossings, ON_STREET, sectionAt, type CrossingsModule, type SectionKind } from './crossings';
import { SegGrid } from './street-lights';

/**
 * Keeping street dressing (trees, lamps, furniture) off and out from under Miami's crossings (MI4: the causeways, the
 * bridges and their ramps, I-395, I-95). The blockout's streets don't draw those decks, so the street placements see
 * open ground there and planted it: a palm under a ramp grew its crown up through the road, a lamp post stood in an
 * embankment (the 2026-12-13 report). Each placement drops what this says clashes, at the end, so every other rule still
 * places what it did.
 *
 * Where a crossing comes down to the street (its road within ON_STREET of the ground) it is the street, and the street
 * placement's own rules hold, but for what asks to be kept off the road itself (`onRoad`: trees).
 */

/** One carriageway's deck: centreline stations (world x, z, road game y h), width, structure depth, and each chord's kind. */
export interface MiamiDeck {
  readonly points: readonly { readonly x: number; readonly z: number; readonly h: number }[];
  /** Between the barriers' outer faces (m). */
  readonly width: number;
  /** Slab and girder under a bridge's road (m): its soffit is the road less this. */
  readonly depth: number;
  /** Each chord's stretch (points i to i + 1): open under a bridge, solid under fill and on an embankment. */
  readonly kinds: readonly SectionKind[];
}

/** Under an embankment's or fill's road, the solid starts this far down (m): a kerb's depth. */
const SOLID_LID = 0.4;
/** A top this close under a soffit (m) reads as touching it. */
const SOFFIT_CLEAR = 0.5;

/** Every Miami carriageway as a deck, from the crossings data as the game builds it (miamiCrossings). */
export function miamiDecks(data: CrossingsModule): MiamiDeck[] {
  return miamiCrossings(decodeCrossings(data)).map((m) => {
    const v = m.viaduct;
    const kinds: SectionKind[] = [];
    for (let i = 1; i < v.points.length; i++) kinds.push(sectionAt(m.data, (v.s[i - 1]! + v.s[i]!) / 2));
    return { points: v.points, width: v.width, depth: v.depth, kinds };
  });
}

/** The decks indexed by chord for point tests. */
export class MiamiDeckIndex {
  private readonly grid = new SegGrid(16);
  /** Per chord: its lowest road (game y), and how far under the road something meets structure (m). */
  private readonly road: number[] = [];
  private readonly under: number[] = [];
  private readonly solid: boolean[] = [];

  /** `reach`: the widest margin or crown any test will ask for (m). */
  constructor(decks: readonly MiamiDeck[], reach = 8) {
    for (const d of decks) {
      const half = d.width / 2;
      for (let i = 1; i < d.points.length; i++) {
        const [a, b] = [d.points[i - 1]!, d.points[i]!];
        this.grid.add(a.x, a.z, b.x, b.z, half, half + reach);
        const bridge = d.kinds[i - 1] === 'bridge';
        this.road.push(Math.min(a.h, b.h));
        this.under.push(bridge ? d.depth : SOLID_LID);
        this.solid.push(!bridge);
      }
    }
  }

  /**
   * Whether a thing standing on `ground` at (x, z), `height` tall, clashes with a raised deck: it stands within `margin`
   * of the deck's edge (or under it) in its fill or embankment, or its top reaches the structure under the road there;
   * or it reaches `spread` out (a crown, a lamp's arm) over the deck while its top is above that structure. `onRoad`
   * (m, negative: inside the edge): also clashes that far inside the road where it is down on the street.
   */
  clash(x: number, z: number, height: number, ground: number, margin = 0, spread = 0, onRoad = -Infinity): boolean {
    const top = ground + height;
    for (const i of this.grid.near(x, z)) {
      const road = this.road[i]!;
      const c = this.grid.clearance(i, x, z);
      if (c < onRoad) return true;
      if (road - ground <= ON_STREET) continue;
      const reaches = top > road - this.under[i]! - SOFFIT_CLEAR;
      if (c < margin && (this.solid[i] || reaches)) return true;
      if (c < spread && reaches) return true;
    }
    return false;
  }
}
