import { TICK_HZ } from '../../constants';
import { faceFrames, insideRing, type HeroFootprint } from './deco-facade';
import { VENUE_NAMES } from './hero-records/venue-names';

export { PALAIS_SHOW_ZONE } from './palais-show-zone';

type VenueKey = keyof typeof VENUE_NAMES;
export const RIBBON_RADIUS = 0.027;

/** #1265. Widths and offsets in the surveyed street face's frame. A positive out points east. */
interface FrontPiece {
  width: number;
  out: number;
  y: number;
}

export interface VenueFront {
  key: VenueKey;
  buildingId: string;
  gameName: string;
  status2026: string;
  edge: number;
  entranceU: number;
  /** Turn off the entire shallow set when the real interior arrives (#1316). */
  showBox: boolean;
  sign: FrontPiece & { text: string; height: number };
  awning: FrontPiece & { colour: string };
  show: FrontPiece & { colour: string; accent: string };
  shopEdges: readonly number[];
  pool: { radius: number; reach: number };
}

/** These two marquees already have their housings in the facade records. Dress the same signs once. */
export const VENUE_FRONTS: Readonly<Record<VenueKey, VenueFront>> = {
  mangos: {
    ...VENUE_NAMES.mangos, edge: 3, entranceU: 13.9, showBox: true,
    sign: { text: VENUE_NAMES.mangos.gameName.toUpperCase(), width: 5.1, height: 0.69, y: 4.49, out: 1.19 },
    awning: { width: 9.56, out: 2.97, y: 3.125, colour: '#36e6a2' },
    show: { width: 3.85, out: -2.52, y: 2.96, colour: '#ff4358', accent: '#ffb443' },
    shopEdges: [3], pool: { radius: 3.2, reach: 3.1 },
  },
  palace: {
    ...VENUE_NAMES.palace, edge: 3, entranceU: 1.77, showBox: true,
    sign: { text: VENUE_NAMES.palace.gameName.toUpperCase(), width: 2.86, height: 0.5, y: 2.99, out: 2.97 },
    awning: { width: 3.48, out: 2.97, y: 3.015, colour: '#efaeff' },
    show: { width: 1.8, out: -1.65, y: 2.94, colour: '#bf4cfa', accent: '#47d5ff' },
    shopEdges: [2, 4], pool: { radius: 2.7, reach: 2.75 },
  },
};

export function venueFor(key: string, buildingId: string): VenueFront | undefined {
  if (key !== 'mangos' && key !== 'palace') return undefined;
  const front = VENUE_FRONTS[key];
  return front.buildingId === buildingId ? front : undefined;
}

export function checkVenueFront(front: VenueFront, footprint: HeroFootprint): string[] {
  const errors: string[] = [];
  const frames = faceFrames(footprint.outline);
  const face = frames[front.edge];
  if (!face || face.nx < 0.8 || front.shopEdges.some((i) => (frames[i]?.nx ?? 0) < 0.8)) return ['expected Ocean Drive face'];
  const source = VENUE_NAMES[front.key];
  if (front.buildingId !== footprint.id || front.buildingId !== source.buildingId) errors.push('wrong building');
  if (front.gameName !== source.gameName || front.sign.text !== source.gameName.toUpperCase()) errors.push('unapproved lettering');
  for (const k of ['sign', 'awning', 'show'] as const) {
    const { width, out, y } = front[k];
    const radius = k === 'awning' ? RIBBON_RADIUS : 0;
    const top = y + (k === 'sign' ? front.sign.height : radius);
    const low = front.entranceU - width / 2;
    const high = front.entranceU + width / 2;
    if (!(width > 0 && low >= 0 && high <= face.length && y > 0 && top <= footprint.roofM &&
      Math.abs(out) + radius <= 3 && (k === 'show' ? out < 0 : out >= 0))) errors.push(`${k} outside street face`);
    if (k === 'show') {
      for (const u of [low, front.entranceU, high]) {
        if (!insideRing(footprint.outline, face.x + face.ux * u + face.nx * out, face.z + face.uz * u + face.nz * out)) {
          errors.push('show behind neighbouring footprint');
          break;
        }
      }
    }
  }
  return errors;
}

/** One short double dip on each old transformer. Both faces of the Congrats blade share a circuit. */
export function legacySignPower(circuit: 1 | 2, tick: number): number {
  const period = (circuit === 1 ? 5 : 7) * TICK_HZ;
  const phase = (tick + (circuit === 1 ? 17 : 103)) % period;
  return 1 - 0.73 * Math.max(0, 1 - Math.abs(phase - 6) / 4) - 0.38 * Math.max(0, 1 - Math.abs(phase - 13) / 2);
}
