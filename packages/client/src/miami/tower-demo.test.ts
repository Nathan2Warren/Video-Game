import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { CITY_WITH_BASE, insideLand, MIAMI_LANDS, resolvePlace } from '@game/shared';
import { pointInRing, SHAFT_SKINS, TOWER_TYPE_IDS, TOWER_USES } from '@game/shared/miami-towers';
import { crownPrisms } from './crown-kit';
import { COAST_PIECES } from '../../../shared/src/world/miami/coast-data';
import { COAST_LANDINGS } from '../../../shared/src/world/miami/crossings-data';
import { provideMiamiCoast } from '../../../shared/src/world/miami/coast-provide';
import { CrownLight } from './crown-light';
import { DetailKind, ShaftStyle } from './shaft-kit';
import { crownRow, demoTower, towerRow } from './tower-demo';

it('faces the review lot from the bay viewpoint and retains the separate crown swatches', () => {
  const bay = resolvePlace(CITY_WITH_BASE, 'bay-skyline')!;
  const row = resolvePlace(CITY_WITH_BASE, 'tower-kit')!;
  expect(row).toMatchObject({ x: bay.x, z: bay.z, id: 'tower-kit' });
  const centre = demoTower('podium-setback', true).footprint.xz;
  expect(row.x - 676 * Math.sin(row.yaw)).toBeCloseTo((centre[0]! + centre[4]!) / 2);
  expect(row.z - 676 * Math.cos(row.yaw)).toBeCloseTo((centre[1]! + centre[5]!) / 2);
  const swatches = crownRow(uniform(0), new CrownLight());
  expect(swatches.name).toBe('miami-crown-demo');
  swatches.geometry.dispose();
  swatches.material.dispose();
});

it('keeps every display platform clear of the measured shoreline', () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  for (const id of TOWER_TYPE_IDS) {
    const platform = demoTower(id, false).prisms.at(-1)!.rings[0]!;
    for (const [x, z] of platform) expect(MIAMI_LANDS.some(land => insideLand(land, x, z)), id).toBe(false);
  }
});

it('keeps the mechanical well inside the narrow cap of the octagonal pyramid', () => {
  const { prisms, shaft } = demoTower('octa-pyramid', false);
  const cap = prisms.find(p => p.top === shaft.roofM)!;
  crownPrisms(cap, shaft.roofM, { kind: 'flat' });
  expect(cap.roofWell).toHaveLength(4);
  for (const [x, z] of cap.roofWell!) expect(pointInRing(cap.topRing!, x, z)).toBe(true);
});

it.each(['low', 'medium'] as const)('batches the complete 13-type row on %s without extra window or crown meshes', (tier) => {
  const concrete = new THREE.MeshStandardNodeMaterial();
  const meshes = towerRow({ night: uniform(0), material: () => concrete }, tier);
  const skin = meshes.find(m => m.name.endsWith(':skin'))!.geometry;
  const trim = meshes.find(m => m.name.endsWith(':detail'))!.geometry;
  const walls = meshes.find(m => m.name.endsWith(':wall'))!.geometry;
  const glass = meshes.find(m => m.name.endsWith(':glass'))!.geometry;
  expect(meshes).toHaveLength(4);
  expect(new Set(meshes.map(m => m.material.name)).size).toBe(meshes.length);
  const row = resolvePlace(CITY_WITH_BASE, 'tower-kit')!;
  const byLot = new Map<string, number>();
  for (const m of meshes) {
    const g = m.geometry;
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
    expect(g.groups).toHaveLength(0);
    for (const attr of Object.values(g.attributes)) expect(attr.array.every(Number.isFinite)).toBe(true);
    const pos = g.getAttribute('position');
    const seen = new Set<number>();
    for (let i = 0; i < g.index!.count; i += 3) {
      // Project the triangle centroid onto the axis of the row.
      let across = 0;
      for (let j = 0; j < 3; j++) {
        const vertex = g.index!.getX(i + j);
        across += (pos.getX(vertex) - row.x) * Math.cos(row.yaw) - (pos.getZ(vertex) - row.z) * Math.sin(row.yaw);
      }
      const lot = Math.round(across / (3 * 84)) + 6;
      // End faces at the shared platform seams belong to either adjacent lot.
      if ((lot < 0 || lot > 12) && Math.abs(Math.abs(across / 3) - 546) < 0.01) continue;
      const id = TOWER_TYPE_IDS[lot]!;
      if (!id) throw new Error('Outside review lot');
      seen.add(lot);
      byLot.set(id, (byLot.get(id) ?? 0) + 1);
    }
    if (g !== trim) expect(seen.size).toBe(13);
  }
  const towers = TOWER_TYPE_IDS.map(id => demoTower(id, tier === 'low'));
  expect(new Set(towers.map(t => t.shaft.skin))).toEqual(new Set(SHAFT_SKINS));
  expect(new Set(towers.map(t => t.shaft.use))).toEqual(new Set(TOWER_USES));
  for (const { shaft } of towers) {
    expect(byLot.get(shaft.type), shaft.type).toBeLessThanOrEqual(tier === 'low' ? 60000 : 150000);
    expect(shaft.fromM + shaft.floors * shaft.floorM).toBeCloseTo(shaft.roofM);
  }
  const codes = (g: THREE.BufferGeometry, attr: string) => {
    const a = g.getAttribute(attr);
    return new Set(Array.from({ length: a.count }, (_, i) => a.getX(i)));
  };
  const styles = codes(skin, 'look');
  for (const v of [ShaftStyle.Curtain, ShaftStyle.Ribbon, ShaftStyle.Punched, ShaftStyle.Fins]) expect(styles.has(v)).toBe(true);
  const details = codes(trim, 'uv');
  for (const v of [DetailKind.Slab, DetailKind.Fin]) expect(details.has(v)).toBe(true);
  // The glass fronts encode the floor, face seed and edge above the plain detail codes.
  expect([...details].some(code => code >= 4)).toBe(true);
  expect(walls.boundingBox!.max.y).toBeGreaterThan(14);
  expect(glass.boundingBox!.min.y).toBeLessThan(2);
  for (const mesh of meshes) {
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
  concrete.dispose();
});
