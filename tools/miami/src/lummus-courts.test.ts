import { describe, expect, it } from 'vitest';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { BEACH_VOLLEYBALL, courtPoint, LUMMUS_COURTS, LUMMUS_COURT_POSTS } from '../../../packages/shared/src/world/miami/lummus-courts';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { readLocal, type Pt } from './data';

describe('Lummus beach pitches (#1533)', () => {
  it('uses all 22 surveyed polygons and follows both long edges of each one', () => {
    const polygons = readLocal<{ items: { osm: string; class: string; outline: Pt[] }[] }>('landuse.json').items;
    const pitches = polygons.filter(p => p.class === 'pitch' && p.outline.every(([x, z]) =>
      x > 35 && x < 495 && z > -1700 && z < -150));
    expect(pitches).toHaveLength(22);
    expect(LUMMUS_COURTS.map(c => c.osm).sort()).toEqual(pitches.map(p => p.osm).sort());
    expect(BEACH_VOLLEYBALL).toMatchObject({ osm: 'w313194239', halfWidth: 4, halfLength: 8 });
    for (const c of LUMMUS_COURTS) {
      const ring = pitches.find(p => p.osm === c.osm)!.outline;
      let area2 = 0, x = 0, z = 0;
      const edges = ring.map(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        const weight = ax * bz - bx * az;
        area2 += weight;
        x += (ax + bx) * weight;
        z += (az + bz) * weight;
        return { length: Math.hypot(bx - ax, bz - az), angle: Math.atan2(bx - ax, bz - az) };
      }).sort((a, b) => b.length - a.length);
      const centre = miamiToLocal(c.x, c.z);
      expect(Math.hypot(centre.x - x / (3 * area2), centre.z - z / (3 * area2)), c.osm).toBeLessThan(0.01);
      for (const e of edges.slice(0, 2)) {
        expect(Math.abs(Math.sin(e.angle - c.yaw)), c.osm).toBeLessThan(Math.sin(2 * Math.PI / 180));
        expect(Math.abs(e.length - 2 * c.halfLength), c.osm).toBeLessThan(0.55);
      }
      expect(courtPoint(c, 0, c.halfLength).z).toBeGreaterThan(c.z);
    }
  });

  it('keeps all 44 posts off the footways and beach access routes', () => {
    const ways = readLocal<{ items: { points: Pt[]; widthM: number }[] }>('streets.json').items;
    const segments = ways.flatMap(({ points, widthM }) => points.slice(1).flatMap(([x, z], i) => {
      const [a, b] = points[i]!;
      if (Math.max(a, x) < 50 || Math.min(a, x) > 520 || Math.max(b, z) < -1700 || Math.min(b, z) > -120) return [];
      return [{ a, b, x, z, widthM }];
    }));
    expect(segments.length).toBeGreaterThan(0);
    expect(LUMMUS_COURT_POSTS).toHaveLength(44);
    for (const [i, p] of LUMMUS_COURT_POSTS.entries()) {
      const c = LUMMUS_COURTS[Math.floor(i / 2)]!;
      expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeCloseTo(4.5, 6);
      const { x, z } = miamiToLocal(p.x, p.z);
      let clearance = Infinity;
      for (const s of segments) clearance = Math.min(clearance, segDistance(x, z, s.a, s.b, s.x, s.z) - s.widthM / 2);
      expect(clearance, c.osm).toBeGreaterThan(1.5);
    }
  });
});
