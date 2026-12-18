import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { CITY_CENTRE, MIAMI_HERO_IDS, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { cityCentreParts, MIAMI_SITE_BUILDINGS } from '@game/shared/miami-blockout-physics';
import { CENTRE, EAST_PART, REACH_PART, RISE_PART, pointInRing, type TowerEntry } from '@game/shared/miami-towers';
import { PodiumBuilder } from './podium-kit';
import { ShaftBuilder, ShaftDetailBuilder, DetailKind, shaftPrisms } from './shaft-kit';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA), b = d.ids.indexOf(CITY_CENTRE), first = d.buildingPrism[b]!;
const towers: TowerEntry[] = JSON.parse(readFileSync(new URL('../../../../assets/miami/tower-table.json', import.meta.url), 'utf8')).towers;
const entry = towers.find(e => e.id === CITY_CENTRE)!;
const colliders = cityCentreParts(d);
const atlas = { sign: (text: string) => ({ uv: [0, 0, 1, 1] as const, aspect: text.length * 0.62 }) };

function surface(position: Float32Array, index: Uint32Array, x = 0, z = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.position.set(x, 0, z);
  mesh.updateMatrixWorld();
  return mesh;
}

const solids = colliders.map(({ hero: m }) => surface(m!.vertices, m!.indices, m!.x, m!.z));
function cast(meshes: THREE.Mesh[], x: number, z: number, y = 200, direction = -1) {
  const at = miamiToWorld(x, z);
  const ray = new THREE.Raycaster(new THREE.Vector3(at.x, y, at.z), new THREE.Vector3(0, direction, 0));
  return ray.intersectObjects(meshes, false)[0]?.point.y;
}

it.each([true, false])('matches the actual hero collider and visible roof at each LiDAR window (coarse %s)', coarse => {
  expect(MIAMI_HERO_IDS.has(CITY_CENTRE)).toBe(true);
  expect(d.destructible[b]).toBe(0);
  expect(colliders.every(p => p.heroId === CITY_CENTRE && p.tile === d.buildingTile[b] && p.triangles <= 200)).toBe(true);
  expect(entry.night).toBe('windows');
  const skin = new ShaftBuilder();
  const detail = new ShaftDetailBuilder({ coarse });
  const total = skin.add(d, b, entry, 0).triangles + detail.add(d, b, entry, 0).triangles;
  expect(total).toBeLessThan(coarse ? 60_000 : 150_000); // Even all shafts together.
  const mesh = skin.finish()!, close = detail.finish()!;
  const seen = [surface(mesh.position, mesh.index), surface(close.position, close.index)];
  for (const [part, k, x, z, roof, use, frame, glass] of [
    [RISE_PART, CENTRE.rise, -6286.96, 904.67, 158.28, 'residential', '#e6e2d9', '#758c9a'],
    [EAST_PART, CENTRE.east, -6102.56, 927.45, 156.06, 'hotel', '#cdced0', '#435a6b'],
    [REACH_PART, CENTRE.reach, -6069.08, 789.45, 158.36, 'residential', '#e7e4dc', '#7c99a8'],
  ] as const) {
    const shaft = entry.shafts!.find(s => s.part === part)!;
    expect(shaft).toMatchObject({ use, colours: { frame, glass } });
    expect(shaft.prisms[0]![0]).toBe(k);
    expect(shaft.roofM).toBeCloseTo(roof, 1);
    const point = miamiToWorld(x, z);
    expect(pointInRing(prismRings(d, first + k)[0]!, point.x, point.z)).toBe(true);
    for (const list of [seen, solids]) expect(Math.abs(cast(list, x, z)! - roof)).toBeLessThan(0.051);
  }
  // The outer storeys rise towards the middle of each roof. Neither the
  // decorative fascia nor a leftover flat collider should cover the incline.
  for (const [x, low, high] of [[-6287, 869, 889], [-6069, 819, 799]] as const) {
    const toe = cast(seen, x, low)!, head = cast(seen, x, high)!;
    expect(head - toe).toBeGreaterThan(5);
    expect(cast(solids, x, low)).toBeCloseTo(toe, 2);
    expect(cast(solids, x, high)).toBeCloseTo(head, 2);
  }
  // The two lower office slabs stay at their own LiDAR heights.
  for (const [x, z, roof] of [[-6080, 869, 63.75], [-6200, 871, 65.84]] as const) {
    for (const list of [seen, solids]) expect(Math.abs(cast(list, x, z)! - roof)).toBeLessThan(0.051);
  }
  // Level 40 is clear east of the indoor lounge and below its flat cap.
  for (const list of [seen, solids]) for (const x of [-6082, -6078, -6074, -6070]) {
    expect(cast(list, x, 924)).toBeCloseTo(152.28, 2);
  }
  const lit = Array.from(close.uv).flatMap((v, i) => i % 4 === 0 && v === -DetailKind.Fin ? [i / 4] : []);
  expect(lit.length).toBeGreaterThan(0);
  for (const i of lit) {
    expect(close.position[i * 3 + 1]!).toBeGreaterThan(152);
    expect(close.paint[i * 4]!).toBeGreaterThan(close.paint[i * 4 + 2]!);
  }
});

it('keeps both office outlines within 12 cm of the survey when joining straight wall segments', () => {
  const offices = entry.shafts!.find(s => !s.part)!;
  const slabs = shaftPrisms(d, b, offices);
  expect(slabs).toHaveLength(2);
  slabs.forEach((slab, i) => {
    const ring = slab.rings[0]!.map(([x, z]) => new THREE.Vector3(x, 0, z));
    expect(ring).toHaveLength(4);
    const edges = ring.map((a, j) => new THREE.Line3(a, ring[(j + 1) % ring.length]!));
    for (const [x, z] of prismRings(d, first + offices.prisms[i]![0])[0]!) {
      const point = new THREE.Vector3(x, 0, z);
      const distances = edges.map(e => e.closestPointToPoint(point, true, new THREE.Vector3()).distanceTo(point));
      expect(Math.min(...distances)).toBeLessThan(0.12);
    }
  });
});

it('keeps both crossings open below the retail bridges, and air above them up to the trellis', () => {
  const podium = new PodiumBuilder({ coarse: true, atlas });
  // The shipped podium kit also works with just the demo's footprint fields.
  const { buildingPrism, prismBottom, prismRing, ringStart, xz } = d;
  const built = podium.add({ buildingPrism, prismBottom, prismRing, ringStart, xz }, b, entry, 0);
  const parts = podium.finish();
  expect(entry.podium.tiers.find(t => t.part === 'pt-w813418715')!.prism).toBe(CENTRE.canopy);
  expect(entry.podium.tiers.filter(t => !t.y0).map(t => t.prism)).toEqual(CENTRE.wings);
  expect(entry.podium.ribbonM).toBe(CENTRE.ribbon);
  expect(built.canopyTops.every(y => y <= 156.06 * 0.4)).toBe(true);
  expect(parts.size + 2).toBeLessThanOrEqual(8);
  const seen = [...parts.values()].map(m => surface(m.position, m.index));
  // All three hedges stay on the skyline after close-range shrubs unload.
  const wall = parts.get('wall')!;
  const landscape = [surface(wall.position, wall.index)];
  for (const [x, z, h] of [[-6095.88, 932.75, 1.77], [-6096.32, 916.81, 1.63], [-6064.01, 923.59, 1.85]] as const)
    expect(cast(landscape, x, z)).toBeCloseTo(152.28 + h, 2);
  for (const [x, z] of [[-6153.5, 897], [-6111, 843.5]] as const) {
    for (const list of [seen, solids]) {
      for (let i = -3; i <= 3; i++) expect(cast(list, x + i, z + i, 0.1, 1)).toBeCloseTo(6.8, 2);
      expect(cast(list, x, z, 25)).toBeCloseTo(14, 2);
    }
    expect(cast(solids, x, z, 25, 1)).toBeCloseTo(36.65, 2);
  }
  expect(MIAMI_SITE_BUILDINGS.has('bk-w1179066271')).toBe(true);
  expect(MIAMI_SITE_BUILDINGS.has('bk-w637612898')).toBe(false);
  expect(cast(solids, -6030, 888)).toBeUndefined();
  expect(cast(seen, -6030, 888)).toBeUndefined();
  expect(cast(solids, -6101.43, 708.62)).toBeUndefined();
  expect(towers.some(e => e.key === 'brickell-city-centre-north-squared')).toBe(false);
});
