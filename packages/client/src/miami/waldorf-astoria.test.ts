import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { Ray, Vector3 } from 'three';
import { Group, Mesh, type BufferGeometry, type MeshBasicMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { describe, expect, it, vi } from 'vitest';
import { miamiBaseY, miamiToWorld, tileAt, tileKey, WALDORF_ID } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { blockoutTileMesh } from '@game/shared/miami-blockout-physics';
import { makeGroundField } from '@game/shared/miami-ground';
import { decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '@game/shared/miami-tables';
import { pointInRing, type TowerEntry } from '@game/shared/miami-towers';
import { PodiumBuilder } from './podium-kit';
import { PodiumSigns } from './podium-view';
import { ShaftBuilder, ShaftStyle } from './shaft-kit';
import { ShaftLayer } from './shaft-view';
import { lummusMassing } from './lummus-massing';
import { waldorfGlass } from './waldorf-glass';

const read = (file: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami', file), 'utf8'));
const entry = (read('tower-table.json').towers as TowerEntry[]).find(e => e.id === WALDORF_ID)!;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(WALDORF_ID);
const first = d.buildingPrism[b]!;
const tile = d.buildingTile[b]!;
const ring = (i: number) => prismRings(d, first + i)[0]!;
function centre(i: number) {
  const corners = ring(i);
  const a = corners[0]!, c = corners[2]!;
  return { x: (a[0] + c[0]) / 2, z: (a[1] + c[1]) / 2 };
}
// The parcel straddles two DEM tiles. Test the actual grade on both sides.
const needed = new Set(ring(0).map(([x, z]) => {
  const { tx, tz } = tileAt(x, z);
  return tileKey(tx, tz);
}));
const { meta, tiles } = read('ground/ground.json') as { meta: GroundPackMeta; tiles: GroundPackTile[] };
const bin = readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/ground/ground.bin'));
const field = makeGroundField(meta.stepM, new Map(tiles.filter(t => needed.has(groundPackTileKey(t))).map(t => [
  groundPackTileKey(t), decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), meta),
])));
const base = miamiBaseY(d, b, field);

function distance(pos: Float32Array, idx: Uint32Array, ox = 0, oz = 0) {
  const at = (i: number) => new Vector3().fromArray(pos, idx[i]! * 3).add(new Vector3(ox, 0, oz));
  const tris = Array.from({ length: idx.length / 3 }, (_, i) => [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)] as const);
  return (ray: Ray) => {
    let nearest = Infinity;
    const hit = new Vector3();
    for (const tri of tris) {
      if (ray.intersectTriangle(...tri, false, hit)) nearest = Math.min(nearest, hit.distanceTo(ray.origin));
    }
    return nearest;
  };
}

describe('Downtown Waldorf (#1288)', () => {
  it('fits the completed stack to its one surveyed parcel and carries the ninth cube to the planned roof', () => {
    expect(read('towers/waldorf-astoria.json')).not.toHaveProperty('stage');
    expect(d.destructible[b]).toBe(0);
    expect(entry.podium.tiers).toHaveLength(1);
    expect(entry.podium.tiers[0]).toMatchObject({ prism: 0, y1: 10, kind: 'hotel' });
    expect(entry.podium.colours).toMatchObject({ glass: '#293642', trim: '#30343a', canopy: '#967956' });
    expect(entry.shafts).toHaveLength(9);
    expect(entry.shafts!.map(s => s.floors)).toEqual([13, 12, 12, 10, 10, 9, 10, 9, 11]);
    expect(entry.shafts!.reduce((n, s) => n + s.floors, 2)).toBe(98);
    expect(d.prismTop[first + 9]).toBeCloseTo(317.3, 2);
    entry.shafts!.forEach((shaft, i) => {
      const k = first + i + 1;
      expect(d.prismBottom[k]).toBe(d.prismTop[k - 1]);
      expect(shaft.prisms).toEqual([[i + 1, shaft.fromM]]);
      expect(shaft.fromM).toBeCloseTo(d.prismBottom[k]!, 2);
      expect(shaft.roofM).toBeCloseTo(d.prismTop[k]!, 2);
      expect(shaft).toMatchObject({
        skin: 'curtain', faces: ['PPPP'], use: i < 3 ? 'hotel' : 'residential',
        mullionM: 0.65, bandM: 0.1,
        colours: { glass: '#742922', frame: '#382627', spandrel: '#30282a' },
      });
      const corners = ring(i + 1);
      expect(corners).toHaveLength(4);
      expect(corners.every(([x, z]) => pointInRing(ring(0), x, z))).toBe(true);
      if (i) {
        // Distinct but restrained centre shifts in the Bayfront Park reference.
        const here = centre(i + 1), below = centre(i);
        const step = Math.hypot(here.x - below.x, here.z - below.z);
        expect(step).toBeGreaterThan(2);
        expect(step).toBeLessThan(4.3);
        expect(corners.some(([x, z]) => !pointInRing(ring(i), x, z))).toBe(true);
        expect(ring(i).some(([x, z]) => !pointInRing(corners, x, z))).toBe(true);
      }
    });
  });

  it('coats just the nine cubes’ glass faces and keeps their flat normals', () => {
    const build = (id: string) => {
      const skin = new ShaftBuilder();
      skin.add(d, b, { ...entry, id }, base);
      return skin.finish()!;
    };
    const glass = build(WALDORF_ID);
    const plain = build('uncoated-control');
    expect(glass.normal).toEqual(plain.normal);
    let coated = 0;
    for (let i = 0; i < glass.look.length; i += 4) {
      const curtain = glass.look[i] === ShaftStyle.Curtain;
      expect(glass.look2[i + 2]! < 0).toBe(curtain);
      expect(plain.look2[i + 2]!).toBe(0);
      if (curtain) coated++;
    }
    expect(coated).toBe(9 * 4 * 4); // four vertices per face
  });

  it('filters only the glazed walls by day and frees the film with either the tile or district', () => {
    const root = new Group(), district = new Group(), night = uniform(0);
    const layer = new ShaftLayer(d, night, 'low');
    root.add(layer.group, district);
    lummusMassing.set(root, { data: d, view: { massingRun: () => undefined, isCut: () => false } });
    const show = () => {
      expect(layer.add(tile, b, entry, base)).toBe(true);
      layer.finish(tile);
      layer.show(tile);
    };
    const film = () => layer.group.getObjectByName('waldorf-astoria:charcoal') as Mesh<BufferGeometry, MeshBasicMaterial> | undefined;
    show();
    waldorfGlass(root, district, night);
    const glass = film()!;
    expect(glass).toBeInstanceOf(Mesh);
    expect(glass.material).toMatchObject({ transparent: true, depthTest: true, depthWrite: false, polygonOffset: true });
    expect(glass.material.color.getHex()).toBe(0x4f3912);
    expect(glass.material.polygonOffsetUnits).toBeLessThan(0);
    const count = 9 * 4 * 6;
    expect(glass.geometry.getAttribute('position').count).toBe(count);
    for (const amount of [0, 0.5, 1, 0]) {
      night.value = amount;
      glass.onBeforeRender(null!, null!, null!, glass.geometry, glass.material, null!);
      expect(glass.geometry.drawRange.count).toBe(amount === 1 ? 0 : count);
      expect(glass.material.opacity).toBeCloseTo(0.57 * (1 - amount));
    }
    const geometry = vi.spyOn(glass.geometry, 'dispose');
    const material = vi.spyOn(glass.material, 'dispose');
    layer.free(tile);
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    show();
    const rebuilt = film()!;
    expect(rebuilt).not.toBe(glass);
    const release = vi.spyOn(rebuilt.material, 'dispose');
    district.removeFromParent();
    expect(release).toHaveBeenCalledOnce();
    expect(film()).toBeUndefined();
    layer.free(tile);
    show();
    expect(film()).toBeUndefined();
    layer.dispose();
  });

  it('matches the glass and exposed overhangs to solid collision from the Torch, bay and above', () => {
    const skin = new ShaftBuilder();
    skin.add(d, b, entry, base);
    const part = skin.finish()!;
    const mesh = blockoutTileMesh(d, tile, [b], undefined, field, 'resolved');
    const drawn = distance(part.position, part.index);
    const solid = distance(mesh.vertices, mesh.indices, mesh.x, mesh.z);
    const check = (ray: Ray) => expect(Math.abs(drawn(ray) - solid(ray))).toBeLessThan(0.01);
    expect(base).toBeGreaterThan(0);
    const site = miamiToWorld(-5705, -275);
    for (const s of entry.shafts!) {
      const y = base + (s.fromM + s.roofM) / 2;
      for (const p of [miamiToWorld(-5589.08, -295.8), miamiToWorld(-5210, -134)]) {
        check(new Ray(new Vector3(p.x, y, p.z), new Vector3(site.x - p.x, 0, site.z - p.z).normalize()));
      }
    }
    for (let i = 1; i <= 9; i++) {
      for (const [x, z] of ring(i)) {
        // Probe just inside each corner from the open air, above a terrace or below a cantilever.
        const u = x * 0.97 + site.x * 0.03, v = z * 0.97 + site.z * 0.03;
        if (i === 9 || !pointInRing(ring(i + 1), u, v)) check(new Ray(new Vector3(u, base + d.prismTop[first + i]! + 1, v), new Vector3(0, -1, 0)));
        if (i > 1 && !pointInRing(ring(i - 1), u, v)) check(new Ray(new Vector3(u, base + d.prismBottom[first + i]! - 1, v), new Vector3(0, 1, 0)));
      }
    }
  });

  it.each(['low', 'medium'])('batches the lobby, two entries and nine skins within the %s budget', tier => {
    const atlas = new PodiumSigns();
    atlas.ensure(entry.podium.canopies.map(c => c.text!));
    const podium = new PodiumBuilder({ coarse: tier === 'low', atlas });
    const stats = podium.add(d, b, entry, base);
    expect(entry.podium.tiers[0]!.faces).toMatch(/^LL/);
    // The builder reports both the first bay and the door bay on each lobby face.
    const glazing = stats.lobbyGlass.filter(g => g.role === 'L');
    expect(glazing).toHaveLength(4);
    expect(glazing.every(g => g.y1 - g.y0 >= 6)).toBe(true);
    expect(stats.canopyTops).toHaveLength(2);
    const skin = new ShaftBuilder();
    const { triangles } = skin.add(d, b, entry, base);
    const parts = [skin.finish()!, ...podium.finish().values()];
    const total = parts.reduce((n, p) => n + p.index.length / 3, 0);
    expect(triangles).toBe(9 * 12); // four glazed faces, roof and underside per cube
    const daytimeGlass = 9 * 4 * 2;
    expect(parts.length + 1).toBeLessThanOrEqual(12);
    expect(total + daytimeGlass).toBeLessThanOrEqual(tier === 'low' ? 80000 : 180000);
  });
});
