import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { HeroEntry } from '@game/shared/miami-hero-records';
import { faceFrames, insetLayoutRing, outlineArea, placeFacade, placeFootprint, recordRoofM } from '@game/shared/miami-heroes';
import type { TowerShaft } from '@game/shared/miami-towers';
import type { DecoContext } from './deco-heroes-view';
import { ShaftBuilder, ShaftDetailBuilder, type ShaftDetailStats, type ShaftPrism } from './shaft-kit';
import { DETAIL_RANGE, shaftDetailGeometry, shaftDetailMaterial, shaftSkinGeometry, shaftSkinMaterial } from './shaft-view';

type Point = [number, number];

// Edge order follows the surveyed outlines. Long balcony runs turn the elbow of the
// north tower. The short ends are flush window walls inside the same pale lattice.
const PROFILES = new Map([
  ['bk-w296968438', { faces: 'FFFPPFFP', breaks: [20, 39] }],
  ['bk-w296968436', { faces: 'PFPPFPP', breaks: [20, 39] }],
  ['bk-w296968437', { faces: 'PFPPPPFP', breaks: [12, 25, 38] }],
]);

/** Wrap the hero solids in the kit's ribbon glass, rails and projected room interiors.
 * Whole-storey reveals separate the three or four stacks of framed bays in the photographs. */
export function iconSkin(entry: HeroEntry, base: number, skin: ShaftBuilder, detail: ShaftDetailBuilder) {
  const r = placeFacade(entry.record);
  const { id, outline } = placeFootprint(entry.footprint);
  const profile = PROFILES.get(id)!;
  const roof = recordRoofM(r);
  const deck = roof - r.parapetM;
  const hotel = id === 'bk-w296968437';
  const shaft: TowerShaft = {
    type: 'stadium-condo', skin: 'ribbon', use: hotel ? 'hotel' : 'residential', rail: 'glass', depthM: 0.82, finM: 0,
    floors: r.floors - 1, floorBasis: 'floors', floorM: r.floorToFloorM, fromM: r.groundM, roofM: deck,
    mullionM: hotel ? 1.38 : 1.57, bandM: 0.24,
    colours: { glass: r.colours.glass, frame: r.colours.frame, spandrel: r.colours.wall },
    prisms: [[0, r.groundM]], faces: [profile.faces], prov: 'hphpeeeeeeeeee',
  };
  const offset = (out: number) => insetLayoutRing(outline, -out, Math.sign(outlineArea(outline)));
  const prisms: ShaftPrism[] = [];
  const frames = faceFrames(outline);
  const solid = (points: Point[], from: number, top: number, finish: string) =>
    prisms.push({ rings: [points], faces: 'S'.repeat(points.length), from, top, finish, raised: true });
  const level = (i: number) => r.groundM + (i - 1) * shaft.floorM;
  const rim = offset(0.076);
  const faces = profile.faces;
  let first = 1;
  for (const end of [...profile.breaks, r.floors]) {
    const from = level(first), top = level(end);
    const levels = Array.from({ length: end - first }, (_, i) => level(first + i));
    prisms.push({ rings: [rim], faces, levels, openTop: true, from, top, raised: false, parapetAt: roof });
    if (end < r.floors) {
      prisms.push({ rings: [rim], faces: 'P'.repeat(rim.length), openTop: true,
        from: top, top: level(end + 1), raised: false, parapetAt: roof });
    }
    for (const f of frames) {
      const deep = faces[f.edge] === 'F';
      const out = deep ? 0.94 : 0.34;
      const n = Math.max(1, Math.round(f.length / (hotel ? 7.6 : 9.4)));
      const pt = (u: number, d: number): Point => [f.x + f.ux * u + f.nx * d, f.z + f.uz * u + f.nz * d];
      const bar = (u0: number, u1: number, y0: number, y1: number, depth: number) => {
        solid([pt(u0, 0), pt(u0, depth), pt(u1, depth), pt(u1, 0)], y0, y1, r.colours.wall);
      };
      const head = end === r.floors ? roof : top;
      bar(0, f.length, from - 0.31, from, out);
      bar(0, f.length, head - 0.44, head, out);
      for (let j = 0; j <= n; j++) {
        const u = j * f.length / n;
        bar(Math.max(0, u - 0.21), Math.min(f.length, u + 0.21), from, head - 0.44, out);
      }
    }
    first = end + 1;
  }
  // The screened plant at the top is dark even at night. Keep the pale coping
  // and piers in front of it, and the solid roof deck clear for landings.
  prisms.push({ rings: [rim], faces: 'S'.repeat(rim.length), from: deck, top: roof - 0.44, raised: false, openTop: true });
  const seed = id + ':0';
  const stats = skin.shaft(prisms, shaft, base, seed);
  const trim: ShaftDetailStats = { triangles: 0, slabs: 0, slabDepthM: 0, slabEdgeM: 0, fins: 0, finDepthM: 0, finPitches: [] };
  detail.shaft(prisms, shaft, base, trim, seed);
  return { stats, slabs: trim.slabs };
}

/** One skin and one balcony draw per occupied tile. The lobby and roofs are already
 * in the district's facade batch. Unload together, including on a rapid return. */
export function iconBrickell(group: THREE.Group, entries: readonly HeroEntry[], ctx: DecoContext, ground: (x: number, z: number) => number) {
  const towers = entries.filter(e => PROFILES.has(e.record.buildingId));
  if (!towers.length) return;
  const range = DETAIL_RANGE[ctx.tier];
  const skinMaterial = shaftSkinMaterial(ctx.kit.night, uniform(range));
  const trimMaterial = shaftDetailMaterial(ctx.kit.night);
  const meshes: THREE.Mesh[] = [];
  for (const tile of new Set(towers.map(e => e.tile))) {
    const skin = new ShaftBuilder();
    const detail = new ShaftDetailBuilder({ coarse: ctx.tier === 'low' });
    for (const e of towers) {
      if (e.tile !== tile) continue;
      const base = Math.min(...placeFootprint(e.footprint).outline.map(([x, z]) => ground(x, z)));
      iconSkin(e, base, skin, detail);
    }
    const glass = new THREE.Mesh(shaftSkinGeometry(skin.finish()!), skinMaterial);
    const slabs = new THREE.Mesh(shaftDetailGeometry(detail.finish()!), trimMaterial);
    glass.name = 'icon-brickell:ribbons';
    slabs.name = 'icon-brickell:balconies';
    slabs.onBeforeRender = (_renderer, _scene, camera) => {
      const g = slabs.geometry;
      g.setDrawRange(0, g.boundingBox!.distanceToPoint(camera.position) < range ? g.index!.count : 0);
    };
    for (const mesh of [glass, slabs]) {
      mesh.userData.miamiTile = tile;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      meshes.push(mesh);
      group.add(mesh);
    }
  }
  const release = () => {
    group.removeEventListener('removed', release);
    for (const mesh of meshes) mesh.geometry.dispose();
    skinMaterial.dispose();
    trimMaterial.dispose();
  };
  group.addEventListener('removed', release);
}
