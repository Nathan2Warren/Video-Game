import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiGroundY } from '@game/shared';
import { HERO_DISTRICTS, type HeroEntry } from '@game/shared/miami-hero-records';
import { faceFrames, insetLayoutRing, outlineArea, placeFacade, placeFootprint, recordRoofM, volumeRoofM } from '@game/shared/miami-heroes';
import type { TowerShaft } from '@game/shared/miami-towers';
import type { District } from './district';
import { iconBrickell } from './icon-brickell';
import { HeroDistricts } from './hero-districts';
import { ShaftBuilder, type ShaftPrism } from './shaft-kit';
import { DETAIL_RANGE, shaftSkinGeometry, shaftSkinMaterial } from './shaft-view';

const ID = 'dt-w398246359';
type Point = [number, number];

/** One office skin over the same stepped volumes the hero bake makes solid.
 * The district already owns the lobby, core, parapets, landable decks and coping.
 * No second set of caps or illuminated trim on the glass. */
export function fiscalSkin(entry: HeroEntry, base: number) {
  const r = placeFacade(entry.record);
  const { outline, roofM } = placeFootprint(entry.footprint);
  const fromM = r.groundM;
  const shaft: TowerShaft = {
    type: 'sawtooth', skin: 'curtain', use: 'office', rail: 'none', depthM: 0, finM: 0,
    floors: 54, floorBasis: 'floors', floorM: r.floorToFloorM, fromM, roofM,
    mullionM: 2.27, bandM: 1.18, colours: { glass: r.colours.glass, frame: r.colours.frame, spandrel: r.colours.wall },
    prisms: [], faces: [], prov: 'hphpeemeeeeeee',
  };
  const prisms: ShaftPrism[] = [], transoms: ShaftPrism[] = [];
  const shoulder = recordRoofM(r);
  function wrap(ring: Point[], from: number, top: number) {
    // The coping is 50 mm proud. Stop the glazing below it. Two lites per
    // folded bay, with a projecting pier at every bay joint, as on Biscayne.
    const skin = insetLayoutRing(ring, -0.064, Math.sign(outlineArea(ring)));
    prisms.push({ rings: [skin], faces: 'P'.repeat(skin.length), openTop: true, from, top, raised: false });
    // The 2008 close-up shows a cross in each bay. The curtain already
    // has its upright. Keep the fine horizontal member for close views.
    const bars = insetLayoutRing(ring, -0.094, Math.sign(outlineArea(ring)));
    for (let y = fromM + shaft.floorM / 2; y < top; y += shaft.floorM) {
      if (y > from) transoms.push({ rings: [bars], faces: 'S'.repeat(bars.length), finish: r.colours.frame,
        openTop: true, raised: false, from: y - 0.035, top: y + 0.035 });
    }
    for (const f of faceFrames(ring)) {
      const bays = Math.max(1, Math.round(f.length / 4.55));
      const point = (u: number, o: number): Point => [f.x + f.ux * u + f.nx * o, f.z + f.uz * u + f.nz * o];
      for (let i = 0; i <= bays; i++) {
        const u = f.length * i / bays;
        const left = Math.max(-0.06, u - 0.26), right = Math.min(f.length + 0.06, u + 0.26);
        const pier = [point(left, 0), point(right, 0), point(right, 0.17), point(left, 0.17)];
        prisms.push({ rings: [pier], faces: 'SSSS', finish: '#747d86', from, top, raised: false });
      }
    }
  }
  wrap(outline, fromM, shoulder);
  // Bake order is upper plate, central mechanical cover, then the individual
  // treads. The cover is solid, inside the upper plate, with no glazing.
  for (const [index, v] of r.volumes!.entries()) {
    if (index !== 1 && v.outline) wrap(v.outline, shoulder, volumeRoofM(r, v));
  }
  const builder = new ShaftBuilder();
  const stats = builder.shaft([...prisms, ...transoms], shaft, base, ID + ':0');
  const geometry = shaftSkinGeometry(builder.finish()!);
  const farCount = geometry.index!.count - transoms.reduce((sum, t) => sum + t.faces.length * 6, 0);
  return { geometry, stats, farCount };
}

/** Building-specific HeroDistricts finish. The resident group is removed before
 * it is cleared, including a rapid departure while the district is warming. */
export function fiscalCenter(d: District): void {
  const ctx = d.options.kit.deco;
  if (!ctx) return;
  const field = d.options.field;
  const ground = (x: number, z: number) => field ? miamiGroundY(x, z, field) : 0;
  const sources = HERO_DISTRICTS.filter(s => s.id === 'downtown' || s.id === 'brickell');
  d.heroes = new HeroDistricts(ctx, sources, work => d.track(work), undefined, ground, (group, entries) => {
    iconBrickell(group, entries, ctx, ground);
    const entry = entries.find(e => e.record.buildingId === ID);
    if (!entry) return;
    const base = Math.min(...placeFootprint(entry.footprint).outline.map(([x, z]) => ground(x, z)));
    const { geometry, farCount } = fiscalSkin(entry, base);
    const material = shaftSkinMaterial(ctx.kit.night, uniform(DETAIL_RANGE[ctx.tier]));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.miamiTile = entry.tile;
    mesh.name = 'southeast-financial:office';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      const near = geometry.boundingBox!.distanceToPoint(camera.position) < 150;
      geometry.setDrawRange(0, near ? geometry.index!.count : farCount);
    };
    group.add(mesh);
    const release = () => {
      group.removeEventListener('removed', release);
      geometry.dispose();
      material.dispose();
    };
    group.addEventListener('removed', release);
    return undefined;
  });
  d.group.add(d.heroes.group);
}
