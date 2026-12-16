import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '@game/shared';
import { faceFrames, placeFacade, placeFootprint } from '@game/shared/miami-heroes';
import { checkVenueFront, legacySignPower, VENUE_FRONTS } from '@game/shared/miami-venue-fronts';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from '../../../shared/src/world/miami/hero-data';
import { buildDeco, PLAIN_ATLAS, type DecoPart, type DecoSignArt, type DecoSlot } from './deco-kit';
import { partGeometry } from './deco-heroes-view';

const hero = (key: string) => {
  const record = MIAMI_HERO_RECORDS.find((r) => r.key === key)!;
  const footprint = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === record.buildingId)!;
  return { record: placeFacade(record), footprint: placeFootprint(footprint) };
};
const draw = (key: string, status?: string, showBox?: boolean) => {
  const { record, footprint } = hero(key);
  const signs: DecoSignArt[] = [];
  const parts = buildDeco(record, footprint.outline, {
    halos: true,
    venue: { ...(status ? { status2026: status } : {}), ...(showBox !== undefined ? { showBox } : {}) },
    atlas: { ...PLAIN_ATLAS, sign(art) { signs.push(art); return [0, 0, 1, 1]; } },
  });
  return { parts, signs };
};
const triangles = (parts: Map<DecoSlot, DecoPart>) =>
  Array.from(parts.values()).reduce((n, p) => n + p.index.length / 3, 0);

describe('Ocean Drive venue fronts (#1265)', () => {
  for (const front of Object.values(VENUE_FRONTS)) {
    it(`keeps ${front.gameName} on the street face of its own measured shell`, () => {
      const { record, footprint } = hero(front.key);
      expect(front.buildingId).toBe(record.buildingId);
      expect(front.sign.text).toBe(record.gameName.toUpperCase());
      expect(front.sign.text).not.toMatch(/mango'?s|palace/i);
      expect(checkVenueFront(front, footprint)).toEqual([]);
      expect(checkVenueFront({ ...front, edge: 0 }, footprint)).not.toEqual([]);
      for (const k of ['sign', 'awning', 'show'] as const) {
        for (const overrun of [{ out: 3.1 }, { width: 50 }, { y: footprint.roofM + 0.1 }]) {
          expect(checkVenueFront({ ...front, [k]: { ...front[k], ...overrun } }, footprint).join(' ')).toContain(k);
        }
      }
      expect(checkVenueFront({ ...front, show: { ...front.show, out: -3.1 } }, footprint)).not.toEqual([]);
      expect(checkVenueFront({ ...front, awning: { ...front.awning, out: 2.99 } }, footprint)).not.toEqual([]);
    });

    it(`seats the actual ${front.gameName} set inside the measured opening and removes it for an interior`, () => {
      const { footprint } = hero(front.key);
      const face = faceFrames(footprint.outline)[front.edge]!;
      const opening = (parts: Map<DecoSlot, DecoPart>, slot: DecoSlot, depth: number) => {
        const a = parts.get(slot)!.position;
        const us = [];
        for (let i = 0; i < a.length; i += 3) {
          const x = a[i]! - face.x, z = a[i + 2]! - face.z;
          const u = x * face.ux + z * face.uz;
          if (a[i + 1]! <= 3.05 && Math.abs(u - front.entranceU) < 2.1 &&
            Math.abs(x * face.nx + z * face.nz - depth) < 0.002) us.push(u);
        }
        return us;
      };
      const live = draw(front.key);
      const retired = draw(front.key, 'open', false);
      expect(retired.signs).toEqual(live.signs);
      const us = opening(live.parts, 'metal', front.show.out);
      expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(front.show.width, 2);
      expect(opening(live.parts, 'neon', front.show.out + 0.01)).toHaveLength(4);
      for (const closed of [retired, draw(front.key, 'closed', false)]) {
        expect(opening(closed.parts, 'metal', front.show.out)).toEqual([]);
        expect(opening(closed.parts, 'neon', front.show.out + 0.01)).toEqual([]);
        expect(opening(closed.parts, 'halo', front.show.out + 0.025)).toEqual([]);
      }
    });

    it(`replaces one sign and turns off the stage when ${front.gameName} closes`, () => {
      const open = draw(front.key);
      const closed = draw(front.key, 'closed');
      expect(front.status2026).toBe('open');
      expect(open.signs).toHaveLength(1);
      expect(open.signs[0]!.text).toBe(front.sign.text);
      expect(open.signs[0]!.glow).toBeGreaterThan(0);
      expect(closed.signs[0]!.glow).toBe(0);
      expect(open.parts.get('neon')!.index.length).toBeGreaterThan(closed.parts.get('neon')!.index.length);
      expect(open.parts.get('halo')!.index.length).toBeGreaterThan(closed.parts.get('halo')!.index.length);
    });
  }

  it('uses only the existing tile materials and stays below the combined Low budget', () => {
    let delta = 0;
    for (const key of ['mangos', 'palace']) {
      const { record, footprint } = hero(key);
      // A control with the original facade and no venue match. Same measured outline and random seed.
      const original = buildDeco({ ...record, key: 'control' }, footprint.outline, { halos: true });
      const { parts } = draw(key);
      delta += triangles(parts) - triangles(original);
      for (const [slot, part] of parts) {
        expect(original.has(slot), slot).toBe(true);
        expect(part.position.every(Number.isFinite)).toBe(true);
        const g = partGeometry(slot, part);
        expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
        g.dispose();
      }
    }
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeLessThanOrEqual(20_000);
  });

  it('marks only two legacy circuits in the merged sign attribute, with repeatable dips above zero', () => {
    for (const key of ['congress', 'winter-haven', 'mangos', 'palace', 'colony']) {
      const { signs, parts } = draw(key);
      const circuit = key === 'congress' ? 1 : key === 'winter-haven' ? 2 : 0;
      const extra = parts.get('neon')!.extra!;
      const flags = extra.filter((v, i) => i % 2 === 1 && v > 1);
      expect(signs.length).toBeGreaterThan(0);
      expect(new Set(signs.map((s) => s.circuit ?? 0))).toEqual(new Set([circuit]));
      expect(new Set(flags)).toEqual(new Set(circuit ? [circuit + 1] : []));
      const halos = parts.get('halo')!.extra!.filter((v) => v > 0);
      expect(new Set(halos)).toEqual(new Set(circuit ? [circuit] : []));
      if (!circuit) continue;
      const period = (circuit === 1 ? 5 : 7) * TICK_HZ;
      const values = Array.from({ length: period }, (_, t) => legacySignPower(circuit, t));
      expect(values).toEqual(values.map((_, t) => legacySignPower(circuit, t + period)));
      expect(Math.max(...values)).toBe(1);
      expect(Math.min(...values)).toBeGreaterThan(0);
      expect(Math.min(...values)).toBeLessThan(0.5);
    }
  });
});
