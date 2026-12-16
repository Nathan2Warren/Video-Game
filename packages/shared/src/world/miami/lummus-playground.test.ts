import { beforeAll, describe, expect, it } from 'vitest';
import { CROSSING_BOX, initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { COAST_PIECES } from './coast-data';
import { provideMiamiCoast } from './coast-provide';
import { decodeCrossings, miamiCrossings } from './crossings';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { zoneCrossings } from './crossings-physics';
import { insideRing, ringDistance } from './deco-facade';
import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileAt, tileKey } from './grid';
import { makeGroundField } from './ground-mesh';
import { LUMMUS_PLAYGROUND } from './lummus-playground-data';
import { playgroundPieces } from './lummus-playground-physics';
import { segDistance } from './street-lights';
import LAND from '../../../../../assets/miami/landuse.json';
import LIGHTS from '../../../../../assets/miami/street-lights.json';
import TREES from '../../../../../assets/miami/street-trees.json';

const { equipment, outline } = LUMMUS_PLAYGROUND;
// Circles enclosing the entire kits, including the slide's chute and the swing frame's spread feet.
const radius = { slide: 4.3, swings: 2.5, climber: 1.7 };

beforeAll(async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
});

describe('Lummus Park playground (#1446)', () => {
  it('uses the mapped playground and keeps each fixture inside it, off the walks and clear of lamps and trunks', () => {
    const way = LAND.items.find((a) => a.osm === 'w595296289');
    expect(way?.class).toBe('playground');
    expect(LUMMUS_PLAYGROUND.osm).toBe(way?.osm);
    expect(outline).toEqual(way?.outline);
    expect(equipment.map((e) => e.part).sort()).toEqual(['climber', 'slide', 'swings']);

    const { streetKind, streetWidth, streetStart, streetXz: p } = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    for (const { part, x, z } of equipment) {
      const r = radius[part];
      expect(insideRing(outline, x, z), part).toBe(true);
      expect(ringDistance(outline, x, z), part).toBeGreaterThan(r);
      for (const obstacles of [LIGHTS.lamps, TREES.trees]) {
        expect(obstacles.some(([a, b]) => Math.hypot(x - a!, z - b!) < r + 0.5), part).toBe(false);
      }
      // The shipped paving uses the blockout's simplified centre lines in world metres.
      const w = miamiToWorld(x, z);
      let clearance = Infinity;
      for (let i = 0; i < streetKind.length; i++) {
        if (!streetKind[i]) continue;
        for (let k = streetStart[i]! + 1; k < streetStart[i + 1]!; k++) {
          const d = segDistance(w.x, w.z, p[k * 2 - 2]!, p[k * 2 - 1]!, p[k * 2]!, p[k * 2 + 1]!);
          clearance = Math.min(clearance, d - streetWidth[i]! / 2);
        }
      }
      expect(clearance, part).toBeGreaterThan(r);
      expect(clearance, part).toBeLessThan(12);
    }
  });

  it('places each collider group in world metres on the tile and lift of its fixture', () => {
    const pieces = playgroundPieces();
    expect(pieces).toHaveLength(equipment.length);
    for (const { part, x, z } of equipment) {
      const w = miamiToWorld(x, z);
      const { tx, tz } = tileAt(w.x, w.z);
      const piece = pieces.find((p) => p.lift?.x === w.x && p.lift.z === w.z);
      expect(piece?.tile, part).toBe(tileKey(tx, tz));
      const boxes = piece!.boxes!;
      expect(boxes.length).toBeGreaterThan(0);
      expect(boxes.length % CROSSING_BOX).toBe(0);
      for (let i = 0; i < boxes.length; i += CROSSING_BOX) {
        expect(Math.hypot(boxes[i]! - w.x, boxes[i + 2]! - w.z), part).toBeLessThan(radius[part]);
      }
    }
  });

  it('walks up the chute onto the deck and straight under the swings on raised ground', () => {
    const centre = (part: keyof typeof radius) => {
      const e = equipment.find((f) => f.part === part)!;
      return miamiToWorld(e.x, e.z);
    };
    const slide = centre('slide');
    const swings = centre('swings');
    const { tx, tz } = tileAt(slide.x, slide.z);
    const lift = 1.25;
    const heights = new Float32Array((MIAMI_TILE / 4 + 1) ** 2).fill(lift);
    const groundField = makeGroundField(4, new Map([[tileKey(tx, tz), heights]]));
    const lands = CITY_WITH_BASE.lands.map((l) => l.zone === 'miami' ? { ...l, groundField } : l);
    const physics = new PhysicsWorld({ ...CITY_WITH_BASE, lands });
    try {
      physics.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
      // Walk north along each centre line. Limit the steps so a blocked walker fails the test.
      const walkTo = (x: number, z: number) => {
        let p = physics.moveCharacter(1, 0, -0.1);
        for (let step = 0; step < 60 && p.z > z + 0.05; step++) p = physics.moveCharacter(1, 0, -0.1);
        expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(0.15);
        return p.y - lift;
      };
      physics.addCharacter(1, slide.x, lift, slide.z + 5);
      expect(Math.abs(walkTo(slide.x, slide.z + 2.6) - 0.83)).toBeLessThan(0.12);
      expect(walkTo(slide.x, slide.z)).toBeCloseTo(1.55, 1);
      physics.placeCharacter(1, swings.x, lift, swings.z + 2);
      expect(walkTo(swings.x, swings.z)).toBeCloseTo(0, 1);
      expect(walkTo(swings.x, swings.z - 2)).toBeCloseTo(0, 1);
    } finally {
      physics.dispose();
    }
  });
});
