import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createRng, miamiToWorld } from '@game/shared';
import {
  SHAFT_MULLION_M, SHAFT_PROV_FIELDS, TOWER_TYPE_IDS, TOWER_USES, type ShaftSkin, type TowerEntry, type TowerShaft,
} from '@game/shared/miami-towers';
import { squeezePastFar } from '../far-layers';
import { rect, towerType } from '../skyline-towers';
import { PodiumBuilder } from './podium-kit';
import { podiumGeometry, podiumGlassMaterial, podiumWallMaterial, type PodiumContext } from './podium-view';
import { ShaftBuilder, ShaftDetailBuilder, type ShaftDetailStats, type ShaftPrism } from './shaft-kit';
import { shaftDetailGeometry, shaftDetailMaterial, shaftSkinGeometry, shaftSkinMaterial } from './shaft-view';

export { crownRow } from './crown-demo';

// Review lot in open water, left to right looking southeast from Brickell Key. These are sample
// dimensions, never substitutes for the measured outlines, heights or records in the city.
const samples: Record<TowerShaft['type'], [number, ShaftSkin, string]> = {
  'arc-crown': [185, 'curtain', '#65818c'],
  sawtooth: [225, 'curtain', '#364c62'],
  needle: [238, 'curtain', '#658999'],
  'stadium-condo': [153, 'ribbon', '#639594'],
  'taper-frame': [205, 'curtain', '#446578'],
  round: [167, 'ribbon', '#638994'],
  'podium-setback': [198, 'punched', '#415967'],
  sail: [214, 'ribbon', '#699395'],
  'octa-pyramid': [179, 'curtain', '#476477'],
  'blade-slab': [149, 'fins', '#436979'],
  'stepped-box': [202, 'punched', '#536877'],
  'chamfer-slab': [136, 'ribbon', '#64888d'],
  'soft-block': [160, 'fins', '#4b6c78'],
};

const platformM = 1.35;
const styles = { glass: 1, condo: 2, crown: 3, plant: 4, beacon: 5 };

export function demoTower(id: TowerShaft['type'], coarse: boolean) {
  const index = TOWER_TYPE_IDS.indexOf(id);
  // A 5:12 bearing from the seawall clears the mainland at the west end.
  const { x, z } = miamiToWorld(-5086, 1767);
  function place(u: number, v: number): [number, number] {
    const across = (6 - index) * 84 + u;
    return [x + (12 * across + 5 * v) / 13, z + (12 * v - 5 * across) / 13];
  }
  const [h, skin, glass] = samples[id];
  const type = towerType(id);
  const use = TOWER_USES[type.use]!;
  const fromM = 15 + (index % 3) * 3;
  const pieces = type.build({ w: 62, d: 40, h, y0: fromM, front: 2, coarse, rng: createRng(7 + index), styles });
  const ribbon = skin === 'ribbon', fins = skin === 'fins', punched = skin === 'punched';
  const prisms = pieces.map((p): ShaftPrism => {
    const solid = p.style === styles.plant;
    const face = solid ? 'S' : ribbon || fins ? 'F' : 'P';
    return {
      rings: [p.outline.map(([u, v]) => place(u, v))],
      ...(p.taper ? { topRing: p.outline.map(([u, v]) => place(u * p.taper!, v * p.taper!)) } : {}),
      faces: face.repeat(p.outline.length), from: p.y0, top: p.y0 + p.h, raised: false,
    };
  });
  const roofM = Math.max(...prisms.map(p => p.top));
  // A low plinth joins the samples at the waterline. The side walls and cap share the skin draw.
  prisms.push({
    rings: [rect(84, 70).map(([u, v]) => place(u, v))], faces: 'SSSS', raised: false,
    from: -platformM - 1, top: 0, finish: '#afa99f',
  });
  const floors = Math.round((roofM - fromM) / (use === 'office' ? 4 : 3.2));
  const frame = ribbon || fins ? '#e5e3db' : punched ? '#cfbfab' : '#a5b3ba';
  const shaft: TowerShaft = {
    prisms: prisms.map((p, i) => [i + 1, p.from]), faces: prisms.map(p => p.faces),
    type: id, skin, use, fromM, roofM, floors, floorM: (roofM - fromM) / floors, floorBasis: 'default',
    mullionM: punched ? 3.3 : ribbon ? 2.1 : SHAFT_MULLION_M, bandM: ribbon ? 0.24 : 1,
    depthM: ribbon ? 1.8 : fins ? 0.8 : punched ? 0.3 : 0, rail: ribbon ? 'glass' : 'none', finM: fins ? 3 : 0,
    colours: { glass, frame, spandrel: punched || ribbon ? frame : '#405868' }, prov: 'e'.repeat(SHAFT_PROV_FIELDS.length),
  };
  const entry: TowerEntry = {
    id, shafts: [shaft], crown: { profile: { kind: 'flat' } },
    podium: {
      kind: 'retail', groundM: 5, levelM: 3.2, shaftM: fromM, screen: 'louvres',
      colours: { wall: '#dedbd3', trim: frame, glass, screen: '#79878b', canopy: '#d7d6ce' },
      tiers: [{ prism: 0, y0: 0, y1: fromM, basis: 'levels', kind: 'retail', upper: index % 2 ? 'glazed' : 'screen', roof: 'plain', faces: 'RLRR' }],
      canopies: [], signs: [],
    },
  };
  const footprint = {
    buildingPrism: Uint32Array.of(0, 1), prismBottom: Float32Array.of(0),
    prismRing: Uint32Array.of(0, 1), ringStart: Uint32Array.of(0, 4),
    xz: Float64Array.from(rect(72, 50).flatMap(([u, v]) => place(u, v))),
  };
  return { entry, footprint, shaft, prisms };
}

/** A fixed near-detail exhibit. One batch per surface across the entire row. Keep the type's
 * own roofline and fit the crown kit's mechanical well inside the highest piece. */
export function towerRow(kit: PodiumContext['kit'], tier: PodiumContext['tier']) {
  const coarse = tier === 'low';
  const podiums = new PodiumBuilder({ coarse });
  const skins = new ShaftBuilder();
  const details = new ShaftDetailBuilder({ coarse });
  const stats: ShaftDetailStats = { triangles: 0, slabs: 0, slabDepthM: 0, slabEdgeM: 0, fins: 0, finDepthM: 0, finPitches: [] };
  for (const id of TOWER_TYPE_IDS) {
    const { entry, footprint, shaft, prisms } = demoTower(id, coarse);
    podiums.add(footprint, 0, entry, platformM);
    skins.crowned(prisms, shaft, platformM, id, entry.crown!.profile);
    details.shaft(prisms, shaft, platformM, stats, id);
  }
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.NodeMaterial>[] = [];
  function add(name: string, geometry: THREE.BufferGeometry, material: THREE.NodeMaterial) {
    squeezePastFar(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'miami-tower-demo:' + name;
    mesh.frustumCulled = false;
    meshes.push(mesh);
  }
  const base = podiums.finish();
  add('wall', podiumGeometry(base.get('wall')!), podiumWallMaterial(kit.material('concrete'), kit.night));
  add('glass', podiumGeometry(base.get('glass')!), podiumGlassMaterial(kit.night));
  // The gallery keeps physical rails and fins throughout. Suppress the distant painted duplicates.
  add('skin', shaftSkinGeometry(skins.finish()!), shaftSkinMaterial(kit.night, uniform(10000)));
  add('detail', shaftDetailGeometry(details.finish()!), shaftDetailMaterial(kit.night));
  return meshes;
}
