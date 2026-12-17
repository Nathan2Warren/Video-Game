import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout.ts';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data.ts';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { miamiBaseY } from '../../../packages/shared/src/world/miami/ground';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { miamiToWorld, navd88ToGameY } from '../../../packages/shared/src/world/miami/frame.ts';
import {
  MUSEUM_PARK_BUILDING,
  PAMM_BAY_STAIR,
  PAMM_CANOPY_BOTTOM,
  PAMM_LENGTH,
  PAMM_PLINTH,
  PAMM_WIDTH,
  PAMM_ORIGIN,
  PAMM_U,
  PAMM_V,
  pammColumns,
  pammGardens,
  pammPrisms,
  FROST_ARM_BOTTOM,
  FROST_COVER,
  FROST_PLANT,
  FROST_BRIDGE,
  FROST_BRIDGE_DEPTH,
  FROST_DECK,
  FROST_SHADE,
  FROST_SITE,
  FROST_SPHERE,
  FROST_STAIR,
  FROST_VISTA,
  FROST_AQ_LOW,
  frostPrisms,
  museumParkPrisms,
} from '../../../packages/shared/src/world/miami/museum-park.ts';
import { museumParkJson } from './museum-park.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(MUSEUM_PARK_BUILDING);
const prisms = pammPrisms();

/** (u, v) in the museum's frame of a world point. */
const frameOf = (x: number, z: number): [number, number] => {
  const o = miamiToWorld(PAMM_ORIGIN[0], PAMM_ORIGIN[1]);
  const [dx, dz] = [x - o.x, z - o.z];
  return [dx * PAMM_U[0] + dz * PAMM_U[1], dx * PAMM_V[0] + dz * PAMM_V[1]];
};

describe('Museum Park sources (#1475)', () => {
  type Footprint = { id: string; outline: [number, number][]; roofM: number; groundNavd88: number; buildingId?: string };
  const { items, parts } = JSON.parse(readFileSync(resolve(ROOT, 'assets/miami/buildings.json'), 'utf8')) as {
    items: Footprint[]; parts: Footprint[];
  };
  const complex = items.find(i => i.id === MUSEUM_PARK_BUILDING)!;
  const field = shippedGround(resolve(ROOT, 'assets/miami/ground'));
  const base = miamiBaseY(d, b, field);

  it('keeps the shared OSM outline on the built deck and the two museum footprints', () => {
    const first = d.buildingPrism[b]!;
    const canopy = d.buildingPrism[b + 1]! - prisms.length + prisms.findIndex(p => p.role === 'canopy');
    // Shared plaza, Frost plinth, PAMM canopy. Exterior stairs extend onto the lawn.
    const rings = [first, first + 1, canopy].map(k => prismRings(d, k)[0]!);
    for (const [x, z] of complex.outline) {
      const w = miamiToWorld(x, z);
      const distances = rings.flatMap(r => r.map(([ax, az], i) => {
        const [bx, bz] = r[(i + 1) % r.length]!;
        return segDistance(w.x, w.z, ax, az, bx, bz);
      }));
      expect(Math.min(...distances), [x, z].join()).toBeLessThanOrEqual(0.5);
    }
  });

  it('checks a roof return for every overlapping OSM part on the shipped terrain', () => {
    // LiDAR sees the highest surface in a column. Above the gallery it sees
    // the canopy. The shared deck footprint includes the Vista and bridges.
    const all = museumParkPrisms();
    const first = d.buildingPrism[b + 1]! - all.length;
    const roof = (role: string) => Math.max(...all.flatMap((p, i) => p.role === role ? [d.prismTop[first + i]!] : []));
    const heights: Record<string, number> = {
      'pt-w484587327': roof('canopy'),
      'pt-w316749780': roof('canopy'),
      'pt-w484587328': roof('frost-vista'),
      'pt-w1381279642': FROST_COVER.crown,
      'pt-w484587351': FROST_PLANT[0]!.top,
      'pt-w1381279640': roof('frost-core'),
      'pt-w484587349': roof('frost-sphere'),
    };
    const site = parts.filter(p => p.buildingId === complex.id);
    expect(site.map(p => p.id).sort()).toEqual(Object.keys(heights).sort());
    for (const p of site) {
      const target = navd88ToGameY(complex.groundNavd88 + p.roofM);
      expect(Math.abs(base + heights[p.id]! - target), p.id).toBeLessThanOrEqual(0.5);
    }
  });

  it('keeps the unclassified small campus roof exactly once, separate from the station', () => {
    const roof = items.find(i => i.id === 'dt-w1381279641')!;
    const i = d.ids.indexOf(roof.id);
    expect(d.ids.filter(id => id === roof.id)).toHaveLength(1);
    expect(d.buildingPrism[i + 1]! - d.buildingPrism[i]!).toBe(1);
    const top = miamiBaseY(d, i, field) + d.prismTop[d.buildingPrism[i]!]!;
    expect(Math.abs(top - navd88ToGameY(roof.groundNavd88 + roof.roofM))).toBeLessThanOrEqual(0.5);
    expect(d.ids.indexOf('dt-w484587329')).toBeGreaterThanOrEqual(0);
  });
});

describe('Pérez Art Museum prisms (#1475)', () => {
  it('assets/miami/museum-park.json is what the design writes (pnpm --filter @game/miami museum-park)', () => {
    expect(readFileSync(resolve(ROOT, 'assets/miami/museum-park.json'), 'utf8')).toBe(museumParkJson());
  });

  it('ends its building in the blockout, prism for prism (the drawing skips them by count)', () => {
    expect(b).toBeGreaterThanOrEqual(0);
    const first = d.buildingPrism[b + 1]! - prisms.length;
    expect(first).toBeGreaterThan(d.buildingPrism[b]!);
    prisms.forEach((p, i) => {
      const k = first + i;
      expect(d.prismTop[k]!).toBeCloseTo(p.top, 0.9);
      expect(Math.abs(d.prismBottom[k]! - p.bottom)).toBeLessThan(0.06);
      const ring = prismRings(d, k)[0]!;
      expect(ring.length).toBe(p.ring.length);
      p.ring.forEach(([x, z], j) => {
        const w = miamiToWorld(x, z);
        expect(Math.hypot(ring[j]![0] - w.x, ring[j]![1] - w.z)).toBeLessThan(0.12);
      });
    });
  });

  it('leaves nothing of the old slab under the canopy above the plinth (no stray walls on its stairs)', () => {
    const last = d.buildingPrism[b + 1]! - museumParkPrisms().length;
    for (let k = d.buildingPrism[b]!; k < last; k++) {
      if (d.prismTop[k]! <= PAMM_PLINTH + 0.06) continue;
      for (const [x, z] of prismRings(d, k)[0]!) {
        const [u, v] = frameOf(x, z);
        const inside = u > 0.2 && u < PAMM_LENGTH - 0.2 && v > 0.2 && v < PAMM_WIDTH - 0.2;
        expect(inside, `prism ${k} vertex at u ${u.toFixed(1)}, v ${v.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('can be walked: stairs within the step-up, headroom under the canopy and the gardens', () => {
    const steps = prisms.filter((p) => p.role.endsWith('-step')).map((p) => p.top);
    const bay = [PAMM_PLINTH, ...prisms.filter((p) => p.role === 'bay-step').map((p) => p.top)];
    const park = [PAMM_PLINTH, ...prisms.filter((p) => p.role === 'park-step').map((p) => p.top)];
    expect(steps.length).toBe(PAMM_BAY_STAIR.steps + park.length - 1);
    for (const run of [bay, park]) for (let i = 1; i < run.length; i++) expect(run[i - 1]! - run[i]!).toBeLessThanOrEqual(0.3);
    expect(PAMM_CANOPY_BOTTOM - PAMM_PLINTH).toBeGreaterThan(12);
    for (const g of pammGardens()) {
      const floor = g.u > PAMM_BAY_STAIR.u0 ? 1.2 : PAMM_PLINTH;
      expect(PAMM_CANOPY_BOTTOM - g.length - floor).toBeGreaterThanOrEqual(2.5);
      expect(g.length).toBeGreaterThanOrEqual(8.5);
    }
    expect(pammGardens().length).toBe(67);
    expect(pammColumns().length).toBeGreaterThan(20);
  });
});

/** Is a packet-local point inside a ring (even-odd)? */
const inRing = (ring: readonly (readonly [number, number])[], x: number, z: number): boolean => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!, [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

describe('Frost Museum of Science prisms (#1475)', () => {
  const frost = frostPrisms();
  const all = museumParkPrisms();

  it('comes just before PAMM\'s at the end of its building, prism for prism', () => {
    expect(all.length).toBe(frost.length + prisms.length);
    const first = d.buildingPrism[b + 1]! - all.length;
    expect(first).toBeGreaterThan(d.buildingPrism[b]!);
    frost.forEach((p, i) => {
      const k = first + i;
      expect(Math.abs(d.prismTop[k]! - p.top), `${p.role} ${i} top`).toBeLessThan(0.06);
      expect(Math.abs(d.prismBottom[k]! - p.bottom), `${p.role} ${i} bottom`).toBeLessThan(0.06);
      const ring = prismRings(d, k)[0]!;
      expect(ring.length).toBe(p.ring.length);
      p.ring.forEach(([x, z], j) => {
        const w = miamiToWorld(x, z);
        expect(Math.hypot(ring[j]![0] - w.x, ring[j]![1] - w.z)).toBeLessThan(0.12);
      });
    });
  });

  it('leaves no OSM slab on its site (the old 24 to 31 m parts over the plaza and courtyard)', () => {
    const last = d.buildingPrism[b + 1]! - all.length;
    for (let k = d.buildingPrism[b]!; k < last; k++) {
      for (const [wx, wz] of prismRings(d, k)[0]!) {
        // World to packet-local: the frame is a translation (miamiToWorld of the site's first corner).
        const o = miamiToWorld(FROST_SITE[0]![0], FROST_SITE[0]![1]);
        const [x, z] = [wx - o.x + FROST_SITE[0]![0], wz - o.z + FROST_SITE[0]![1]];
        // A point 0.25 m in from a vertex would be inside if the vertex were on the site.
        const inside = [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].every(([dx, dz]) => inRing(FROST_SITE, x + dx!, z + dz!));
        expect(inside, `prism ${k} (top ${d.prismTop[k]!.toFixed(1)}) vertex at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('can be walked: the stair within the step-up, headroom under the arm, bridges, shade and aquarium', () => {
    const steps = [FROST_DECK, ...frost.filter((p) => p.role === 'frost-step').map((p) => p.top)];
    expect(steps.length).toBe(FROST_STAIR.steps + 1);
    for (let i = 1; i < steps.length; i++) expect(steps[i - 1]! - steps[i]!).toBeLessThanOrEqual(0.3);
    // The last step to the park lawn (LiDAR +1.35 to +1.7 over the base).
    expect(steps.at(-1)! - 1.35).toBeLessThanOrEqual(0.3);
    expect(FROST_ARM_BOTTOM - FROST_DECK).toBeGreaterThan(4.5);
    expect(FROST_BRIDGE - FROST_BRIDGE_DEPTH - FROST_DECK).toBeGreaterThan(10);
    expect(FROST_SHADE.bottom - FROST_DECK).toBeGreaterThan(15);
    expect(FROST_AQ_LOW - FROST_DECK).toBeGreaterThan(6);
    // Everything raised clears the deck by more than a storey; the bridges and the Vista are floors.
    for (const p of frost) if (p.bottom > 0 && p.role !== 'frost-sphere') expect(p.bottom - FROST_DECK, p.role).toBeGreaterThan(2.5);
    expect(frost.filter((p) => p.role === 'frost-bridge').some((p) => Math.abs(p.top - FROST_VISTA) < 0.01)).toBe(true);
  });

  it('builds the sphere from slices that hold it, from the deck to its crown', () => {
    const slices = frost.filter((p) => p.role === 'frost-sphere');
    expect(slices[0]!.bottom).toBeCloseTo(FROST_DECK, 5);
    expect(slices.at(-1)!.top).toBeCloseTo(FROST_SPHERE.y + FROST_SPHERE.r, 5);
    for (let i = 1; i < slices.length; i++) expect(slices[i]!.bottom).toBeCloseTo(slices[i - 1]!.top, 5);
    // The crown measured by the LiDAR: 21.47 m over the base.
    expect(FROST_SPHERE.y + FROST_SPHERE.r).toBeCloseTo(21.5, 0);
  });
});
