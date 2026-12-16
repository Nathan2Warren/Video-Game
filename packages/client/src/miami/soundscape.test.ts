import { readFileSync } from 'node:fs';
import { insideRing, segDistance } from '../../../shared/src/world/miami/street-lights';
import { expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { miamiToLocal } from '@game/shared';
import { soundScape, SOUND_SCAPE_TRELLISES } from './soundscape';

it('anchors the original screen loop and trellises to the park terrain without lights', () => {
  const night = uniform(0);
  const site = soundScape(night, [[1, 1], [10, 1], [10, 8]], (x, z) => x + z < 4 ? 1.3 : 1.9);
  const [screen, canopy] = site;
  expect(site).toHaveLength(2);
  const p = screen!.position;
  const centre = miamiToLocal(p.x, p.z);
  expect(centre.x).toBeCloseTo(-144.23, 1);
  expect(centre.z).toBeCloseTo(-1913.5, 1);
  expect(p.y).toBeCloseTo(15.83);
  expect(screen!.material.emissiveNode).toBeTruthy();
  night.value = 1;
  expect(canopy!.geometry.index!.count / 3).toBe(2272);
  for (const mesh of site) {
    expect(mesh.isMesh).toBe(true);
    expect(mesh.geometry.index!.count).toBeGreaterThan(0);
    expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});


type Pt = [number, number];
function read(file: string) {
  return readFileSync(new URL('../../../../assets/miami/' + file, import.meta.url), 'utf8');
}

it('keeps the SoundScape trellises in the mapped park and out of the paths', () => {
  const land = JSON.parse(read('landuse.json')) as { items: { class: string; osm: string; outline: Pt[] }[] };
  const lawn = land.items.find((item) => item.osm === 'w425041205')!;
  expect(lawn.class).toBe('park');
  const streets = JSON.parse(read('streets.json')) as { items: { osm: string; points: Pt[] }[] };
  const entrances = streets.items.filter((s) => ['w589989775', 'w589989782', 'w475940165'].includes(s.osm));
  expect(entrances).toHaveLength(3);
  for (const [x, z] of SOUND_SCAPE_TRELLISES) {
    expect(insideRing(new Float64Array(lawn.outline.flat()), 0, lawn.outline.length, x, z)).toBe(true);
    for (const { points } of entrances) {
      for (let j = 1; j < points.length; j++) {
        expect(segDistance(x, z, ...points[j - 1]!, ...points[j]!)).toBeGreaterThan(1.45);
      }
    }
  }
});
