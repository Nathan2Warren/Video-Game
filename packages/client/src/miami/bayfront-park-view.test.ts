import { describe, expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { Matrix4, PerspectiveCamera, Ray, Triangle, Vector3 } from 'three/webgpu';
import { inflateRawSync } from 'node:zlib';
import { resolve } from 'node:path';
import { aimHeight, CITY_WITH_BASE, DOWNTOWN_MIAMI, miamiBaseY, miamiCoastReady, miamiGroundY, miamiToWorld, polygonDistance, resolvePlace, SHOULDER_OFFSET } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { blockoutBuildingAt, decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_LAMP_SPECS, MIAMI_MAP_USES, PointGrid, readMiamiFurniture, readMiamiLamps, readMiamiMap, readMiamiTable, readMiamiTrees, SegGrid } from '@game/shared/miami-tables';
import { BASIN_RADIUS, BayfrontBuilder, buildPark, PEPPER, PEPPER_APRON_RADIUS, TORCH, TORCH_FLAME_HEIGHT } from '@game/shared/miami-bayfront';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { bayfrontGeometry, baywalkPools, parkPaving } from './bayfront-park-view';
import { baywalkLightCentres, baywalkLightGeometry, baywalkLights } from './baywalk-lights';
import { pepperColours, pepperFans } from './pepper-fountain';
import { curvedRows } from './smooth-outline';
import { ZOOM_RANGES } from '../camera-zoom';
import { orbitPosition } from '../orbit-camera';

let cachedObstacles: PointGrid | undefined;
async function streetObstacles() {
  if (cachedObstacles) return cachedObstacles;
  const obstacles = new PointGrid(4);
  for (const [id, read] of [['miami/trees', readMiamiTrees], ['miami/lamps', readMiamiLamps], ['miami/furniture', readMiamiFurniture]] as const) {
    const source = MIAMI_TABLES.find((table) => table.id === id)!;
    const file = readMiamiTable(writeMiamiTable(source.build(resolve(import.meta.dirname, '../../../..'))));
    const records = await read(file, async (bytes) => inflateRawSync(bytes));
    for (let i = 0; i < records.count; i++) obstacles.add(records.x[i]!, records.z[i]!);
  }
  cachedObstacles = obstacles;
  return obstacles;
}

/** Centre of the rendered paving, including the curves between the source points. */
function* pathSamples(street: number, spacing: number) {
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const first = d.streetStart[street]!, last = d.streetStart[street + 1]! - 1;
  for (let p = first; p < last; p++) {
    const rows = curvedRows(d.streetXz, p, first, last, d.streetWidth[street]! / 2);
    const centres = rows.map(([[x, z], [u, v]]) => [(x + u) / 2, (z + v) / 2] as const);
    for (let i = 1; i < centres.length; i++) {
      const [x, z] = centres[i - 1]!, [u, v] = centres[i]!;
      const length = Math.hypot(u - x, v - z);
      const n = Math.max(1, Math.ceil(length / spacing));
      for (let j = 0; j < n; j++) yield { x: x + (u - x) * j / n, z: z + (v - z) * j / n, step: length / n };
    }
  }
  yield { x: d.streetXz[last * 2]!, z: d.streetXz[last * 2 + 1]!, step: 0 };
}

describe('Bayfront drawing', () => {
  it('keeps the Chopin Plaza path clear of the hotel and street furniture and crosses service lanes briefly', async () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    // Identify w1225121659 by the two retained points either side of the
    // hotel. Test the rendered curves, including the long runs between bends.
    const at = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      return d.streetXz.findIndex((u, i) => i % 2 === 0 && Math.hypot(u - p.x, d.streetXz[i + 1]! - p.z) < 0.08) / 2;
    };
    const west = at(-5467.87, 265.36), east = at(-5378.97, 252.04);
    const s = d.streetStart.findIndex((i) => i > west) - 1;
    expect(west).toBeGreaterThanOrEqual(0);
    expect(east).toBeGreaterThan(west);
    expect(east).toBeLessThan(d.streetStart[s + 1]!);
    expect(d.streetKind[s]).toBe(1);
    expect(d.streetWidth[s]).toBe(2.5);
    const half = d.streetWidth[s]! / 2;
    const obstacles = await streetObstacles();
    const roads = new SegGrid(16);
    d.streetKind.forEach((kind, street) => {
      if (kind !== 0) return;
      const w = d.streetWidth[street]! / 2;
      for (let i = d.streetStart[street]! * 2; i < (d.streetStart[street + 1]! - 1) * 2; i += 2) {
        roads.add(d.streetXz[i]!, d.streetXz[i + 1]!, d.streetXz[i + 2]!, d.streetXz[i + 3]!, w, w);
      }
    });
    let crossing = 0, longest = 0;
    for (const { x, z, step } of pathSamples(s, 0.5)) {
      const b = blockoutBuildingAt(d, x, z, half + 0.5);
      expect(b, d.ids[b]).toBe(-1);
      expect(obstacles.any(x, z, half + 0.5), `street furniture near ${x}, ${z}`).toBe(false);
      crossing = roads.near(x, z).some((k) => roads.clearance(k, x, z) < 0) ? crossing + step : 0;
      longest = Math.max(longest, crossing);
    }
    // A driveway crossing is about 4 m. The old bend ran along the asphalt for 47 m.
    expect(longest).toBeLessThan(8);
  });

  it('keeps the Riverwalk on land between the Bayfront approach and the path west of Brickell Avenue Bridge', async () => {
    expect(miamiCoastReady()).toBe(true);
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const at = (i: number, p: { x: number; z: number }) => Math.hypot(d.streetXz[2 * i]! - p.x, d.streetXz[2 * i + 1]! - p.z) < 0.08;
    const west = miamiToWorld(-5931.12, 507.01), east = miamiToWorld(-5700.69, 516.28);
    const street = d.streetKind.findIndex((kind, i) => kind === 1 && at(d.streetStart[i]!, west) && at(d.streetStart[i + 1]! - 1, east));
    expect(street, 'w387368664 was split at the seawall').toBeGreaterThanOrEqual(0);
    const half = d.streetWidth[street]! / 2;
    expect(half).toBeCloseTo(0.8);
    const obstacles = await streetObstacles();
    for (const { x, z } of pathSamples(street, 0.25)) {
      const where = `Riverwalk near ${x}, ${z}`;
      expect(polygonDistance(DOWNTOWN_MIAMI.outline!, x, z), where).toBeLessThan(-half);
      expect(blockoutBuildingAt(d, x, z, half), where).toBe(-1);
      expect(obstacles.any(x, z, half), where).toBe(false);
    }
  });

  function checkSkyline(place: string, buildings: string[], width: number, height: number) {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const { x, z, yaw, pitch } = resolvePlace(CITY_WITH_BASE, place)!;
    const target = { x: x + Math.cos(yaw) * SHOULDER_OFFSET, y: miamiGroundY(x, z, field) + aimHeight({}), z: z - Math.sin(yaw) * SHOULDER_OFFSET };
    const eye = orbitPosition(target, yaw, pitch!, ZOOM_RANGES.foot.base, 0.3);
    const camera = new PerspectiveCamera(60, width / height, 0.1, 2000);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(pitch!, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const screen = (u: number, y: number, v: number) => new Vector3(u, y, v).project(camera);
    for (const id of buildings) {
      const b = d.ids.indexOf(id);
      expect(b).toBeGreaterThanOrEqual(0);
      const base = miamiBaseY(d, b, field);
      for (let k = d.buildingPrism[b]!; k < d.buildingPrism[b + 1]!; k++) {
        for (const [u, v] of prismRings(d, k)[0]!) {
          const roof = screen(u, base + d.prismTop[k]!, v);
          // The 112 px map and its border sit 12 px in from the corner (map-ui.ts).
          const dx = (1 + roof.x) * width / 2 - 70, dy = (1 - roof.y) * height / 2 - 70;
          expect(Math.hypot(dx, dy), id).toBeGreaterThan(58);
          expect(Math.abs(roof.x), id).toBeLessThan(0.95);
          expect(Math.abs(roof.y), id).toBeLessThan(0.95);
          expect(roof.z, id).toBeGreaterThan(-1);
          expect(roof.z, id).toBeLessThan(1);
        }
      }
    }
    return { screen, eye, field };
  }

  it.each([[1024, 576], [640, 480]])('frames the fountain and keeps the five roofs clear of the minimap at %i × %i', (width, height) => {
    const { screen } = checkSkyline('bayfront-skyline', ['dt-w375937493', 'dt-w587693106', 'dt-w463472254', 'dt-w1105389913'], width, height);
    const fountain = miamiToWorld(...PEPPER);
    expect(Math.abs(screen(fountain.x, 1.6, fountain.z).x)).toBeLessThan(0.03);
  });

  it.each([[1024, 576], [768, 432], [640, 480]])('frames the Brickell roofs from the north bank with the camera above the paving at %i × %i', (width, height) => {
    const { eye, field } = checkSkyline('bayfront-riverwalk', ['bk-w296968436', 'bk-w296968437', 'bk-w296968438', 'bk-w300491451'], width, height);
    // Looking up brings the camera close to the pavement behind the player.
    expect(eye.y - miamiGroundY(eye.x, eye.z, field)).toBeGreaterThan(0.08);
    expect(blockoutBuildingAt(decodeBlockout(MIAMI_BLOCKOUT_DATA), eye.x, eye.z, 0.3)).toBe(-1);
  });

  it('seats the flame in a flared cup and keeps the empty place in the curved row of plaques', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const { x, z } = miamiToWorld(...TORCH);
    const base = builder.ground(...TORCH);
    const faces: Triangle[] = [];
    for (const { xyz, indices } of builder.batches.values()) {
      const point = (i: number) => new Vector3().fromArray(xyz, indices[i]! * 3);
      for (let i = 0; i < indices.length; i += 3) {
        const k = indices[i]! * 3;
        if (Math.hypot(xyz[k]! - x, xyz[k + 2]! - z) < 8) faces.push(new Triangle(point(i), point(i + 1), point(i + 2)));
      }
    }
    const firstHit = (ray: Ray) => {
      const p = new Vector3();
      let distance = Infinity;
      for (const { a, b, c } of faces) {
        if (ray.intersectTriangle(a, b, c, false, p)) distance = Math.min(distance, ray.origin.distanceTo(p));
      }
      return distance;
    };
    const front = (u: number, h: number, start = 1) =>
      firstHit(new Ray(new Vector3(x + start, base + h, z + u), new Vector3(1, 0, 0)));
    const top = firstHit(new Ray(new Vector3(x, base + 8, z), new Vector3(0, -1, 0)));
    expect(8 - top).toBeCloseTo(TORCH_FLAME_HEIGHT, 3);
    expect(front(0, 5.6, -1) - front(0, TORCH_FLAME_HEIGHT - 0.04, -1)).toBeGreaterThan(0.2);
    // Sight along the two heights from behind the column. The wall curves
    // away, so compare the relief to the bare stone at each position.
    for (let i = -10; i <= 10; i++) {
      const u = i * 0.535;
      const depth = front(u, 1.4) - front(u, 1.08);
      if (i === -4) expect(depth).toBeCloseTo(0, 3);
      else expect(depth).toBeGreaterThan(0.05);
    }
  });

  it.each([true, false])('keeps all three banks of fan jets over the pool in one mesh (low=%s)', (low) => {
    const mesh = pepperFans(low, uniform(1), pepperColours());
    const g = mesh.geometry;
    expect(g.groups).toHaveLength(0);
    expect(g.index!.count / 3).toBeLessThanOrEqual(low ? 6500 : 17500);
    expect(Object.keys(g.attributes)).toHaveLength(2);
    const p = g.getAttribute('position'), stream = g.getAttribute('stream');
    let maxRadius = 0;
    const bases = [0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      maxRadius = Math.max(maxRadius, Math.hypot(p.getX(i), p.getZ(i)));
      if (p.getY(i) === 0) bases[stream.getZ(i) * 2]!++;
    }
    expect(maxRadius).toBeLessThan(23.44);
    expect(bases.map((vertices) => vertices / (low ? 3 : 4))).toEqual(low ? [72, 120, 168] : [144, 240, 336]);
    g.dispose();
    if (!Array.isArray(mesh.material)) mesh.material.dispose();
  });
  it('fades the fountain light across all 96 paving sectors to zero at the plaza', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const center = miamiToWorld(...PEPPER);
    const courses = Array.from({ length: 4 }, (): number[] => []);
    const paving = new Set([0xd7c6ac, 0xcab89f, 0xe0d1ba, 0xd3c3a9]);
    const width = (PEPPER_APRON_RADIUS - BASIN_RADIUS) / 3;
    let coping = 0;
    for (const batch of builder.batches.values()) {
      const g = bayfrontGeometry(batch);
      const p = g.getAttribute('position'), glow = g.getAttribute('glow');
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i) - center.x, p.getZ(i) - center.z);
        if (r < BASIN_RADIUS - 1 || r > PEPPER_APRON_RADIUS + 0.001) continue;
        if (batch.colors[i] === 0xe2d4b9 && glow.getX(i) > 0) coping++;
        if (!paving.has(batch.colors[i]!)) continue;
        const course = Math.round((r - BASIN_RADIUS) / width);
        courses[course]!.push(glow.getX(i));
      }
      g.dispose();
    }
    expect(coping).toBe(96 * 4);
    const values = courses.map((ring, i) => {
      expect(ring).toHaveLength(96 * (i === 0 || i === 3 ? 2 : 4));
      expect(new Set(ring).size).toBe(1);
      return ring[0]!;
    });
    expect(values[0]).toBeGreaterThan(values[1]!);
    expect(values[1]).toBeGreaterThan(values[2]!);
    expect(values[2]).toBeGreaterThan(0);
    expect(values[3]).toBe(0);
  });

  it('draws the three mapped plazas and leaves all lawn islands open', async () => {
    const map = MIAMI_TABLES.find((s) => s.id === 'miami/brickell-downtown-map')!;
    const file = readMiamiTable(writeMiamiTable(map.build(resolve(import.meta.dirname, '../../../..'))));
    const { landuse } = await readMiamiMap(file, async (bytes) => inflateRawSync(bytes));
    expect([...landuse.kind].filter((i) => MIAMI_MAP_USES[i] === 'pedestrian')).toHaveLength(3);
    const g = parkPaving(landuse, null);
    const p = g.getAttribute('position'),
      index = g.index!;
    let area = 0;
    // The offset plaza used to show through this stretch of the raised
    // brown border when viewed from above the south pier.
    const border = miamiToWorld(-5325.9, 240);
    const rays = Array.from({ length: 15 }, (_, i) => new Ray(
      new Vector3(border.x, 5, border.z - 8 + i), new Vector3(0, -1, 0)
    ));
    const hit = new Vector3();
    const west = miamiToWorld(-5680, -547),
      east = miamiToWorld(-5190, 258);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2);
      const x = p.getX(a),
        z = p.getZ(a);
      expect(x >= west.x && x <= east.x && z >= west.z && z <= east.z).toBe(true);
      const twice = (p.getZ(b) - z) * (p.getX(c) - x) - (p.getX(b) - x) * (p.getZ(c) - z);
      expect(twice).toBeGreaterThanOrEqual(0);
      area += twice / 2;
      const tri = new Triangle().setFromAttributeAndIndices(p, a, b, c);
      expect(rays.some((ray) => ray.intersectTriangle(tri.a, tri.b, tri.c, false, hit))).toBe(false);
    }
    // r10091151 exterior less 18 holes, plus w730272244 and w730272243.
    // The overlap with the south deck measures 272.378 m² on the source polygons.
    expect(Math.abs(area + 272.378 - (67662.885 - 41473.044 + 141.518 + 60.214))).toBeLessThan(1);
    g.dispose();
  });

  it.each([true, false])('turns all 36 curved Baywalk posts inland and keeps the seven dock gates clear (low=%s)', (low) => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const lights = baywalkLights(builder, uniform(1), low);
    expect(lights.count).toBe(36);
    const geometry = lights.geometry;
    expect(geometry.index!.count / 3).toBeLessThanOrEqual(low ? 160 : 260);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeCloseTo(205 * 0.0254, 5);
    const glow = geometry.getAttribute('glow'), positions = geometry.getAttribute('position');
    const lens = new Vector3();
    let count = 0, stripBase = Infinity, stripTop = 0;
    for (let i = 0; i < glow.count; i++) {
      if (glow.getX(i)) {
        lens.add(new Vector3().fromBufferAttribute(positions, i));
        count++;
      }
      if (glow.getY(i)) {
        stripBase = Math.min(stripBase, positions.getY(i));
        stripTop = Math.max(stripTop, positions.getY(i));
      }
    }
    expect(count).toBeGreaterThan(0);
    lens.divideScalar(count);
    expect(stripBase).toBeCloseTo(24 * 0.0254, 5);
    expect(stripTop).toBeGreaterThan(4);
    const centres = baywalkLightCentres(builder);
    const matrix = new Matrix4();
    for (const [i, [x, , z]] of builder.lamps.entries()) {
      lights.getMatrixAt(i, matrix);
      const actual = lens.clone().applyMatrix4(matrix);
      expect(actual.x).toBeLessThan(x - 1.5);
      expect(actual.x).toBeCloseTo(centres[i]!.x, 3);
      expect(actual.z).toBeCloseTo(centres[i]!.z, 3);
      for (const gate of [-161, -150, -129, -118, 218, 229, 240]) {
        expect(Math.abs(z - miamiToWorld(0, gate).z)).toBeGreaterThan(3.5);
      }
    }
    geometry.dispose();
    lights.dispose();
    if (!Array.isArray(lights.material)) lights.material.dispose();
  });

  it('places the peak of every light pool under its lens on the sloping walk', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const centres = baywalkLightCentres(builder);
    const g = baywalkPools(builder);
    expect(g.groups).toHaveLength(0);
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    const diameter = 2 * MIAMI_LAMP_SPECS['park-lantern'].pool;
    const lit = new Set<number>();
    const peak = new Vector3(0.5, 0.5, 0);
    const point = (i: number) => new Vector3(uv.getX(i), uv.getY(i), 0);
    for (let i = 0; i < p.count; i += 4) {
      const lamp = centres.findIndex(({ x, z }) => Math.hypot(p.getX(i) - x - (uv.getX(i) - 0.5) * diameter, p.getZ(i) - z - (uv.getY(i) - 0.5) * diameter) < 0.001);
      expect(lamp).toBeGreaterThanOrEqual(0);
      const { x, z } = centres[lamp]!;
      for (let j = i; j < i + 4; j++) {
        expect(Math.abs(p.getX(j) - x - (uv.getX(j) - 0.5) * diameter)).toBeLessThan(0.001);
        expect(Math.abs(p.getZ(j) - z - (uv.getY(j) - 0.5) * diameter)).toBeLessThan(0.001);
      }
      // The peak is now well inside a broad slab. Test the actual two
      // triangles under the lens, independent of the distance to a corner.
      const a = point(i), c = point(i + 2);
      if (new Triangle(a, point(i + 1), c).containsPoint(peak) || new Triangle(a, c, point(i + 3)).containsPoint(peak)) lit.add(lamp);
    }
    expect(lit.size).toBe(builder.lamps.length);
    g.computeVertexNormals();
    const normal = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) expect(normal.getY(i)).toBeGreaterThan(0);
    g.dispose();
  });

  it('keeps a surface under every pier plank even when its neighbouring tile is culled', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const planks = new Set([0xbe9f7d, 0xc6a27e, 0xb79573]);
    let tops = 0, sides = 0, bottoms = 0;
    for (const batch of builder.batches.values()) {
      if (batch.finish !== 'timber') continue;
      const g = bayfrontGeometry(batch);
      const p = g.getAttribute('position'), normal = g.getAttribute('normal');
      const point = (i: number) => new Vector3().fromBufferAttribute(p, i);
      const support: Triangle[] = [];
      const corners: Vector3[] = [];
      for (let i = 0; i < batch.indices.length; i += 3) {
        const a = batch.indices[i]!, b = batch.indices[i + 1]!, c = batch.indices[i + 2]!;
        const color = batch.colors[a]!, y = normal.getY(a);
        if (color === 0x9c7d62 && y > 0) support.push(new Triangle(point(a), point(b), point(c)));
        if (!planks.has(color)) continue;
        if (y > 0) {
          tops++;
          corners.push(point(a), point(b), point(c));
        } else if (y < 0) {
          bottoms++;
          support.push(new Triangle(point(a), point(b), point(c)));
        } else sides++;
      }
      // A beam or a retained underside must meet the foot of each 22 mm board in this same draw.
      expect(corners.every((v) => support.some((t) => Math.abs(t.a.y + 0.022 - v.y) < 0.0001 && t.containsPoint(v)))).toBe(true);
      g.dispose();
    }
    expect(tops).toBe(679 * 2);
    expect(sides).toBe(4 * tops);
    expect(bottoms).toBeLessThan(tops / 4);
  });

  it('keeps the tile batches within WebGPU and phone geometry limits', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    const pools = baywalkPools(builder);
    const light = baywalkLightGeometry(false);
    let total = pools.index!.count / 3 + builder.lamps.length * light.index!.count / 3;
    light.dispose();
    pools.dispose();
    for (const batch of builder.batches.values()) {
      const g = bayfrontGeometry(batch);
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
      total += g.index!.count / 3;
      g.dispose();
    }
    expect(total).toBeLessThan(60000);
  });
});
