/** #1223 AC7 records the difference at the survey point, even if it exceeds the roof tolerance. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { insidePolygon } from '../../../packages/shared/src/world/regions';
import { loadLandmarks } from './data';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const landmarks = loadLandmarks().items;
const docs = new URL('../../../docs/', import.meta.url);
const register = readFileSync(new URL('miami/approximations.md', docs), 'utf8');
const csv = readFileSync(new URL('miami-recreation/data/tower-roof-controls.csv', docs), 'utf8');
const controls = csv.trim().split(/\r?\n/).map((line) => line.split(','));

/** A vertical ray at the LiDAR sample can miss a taller part on the same footprint. */
function roofAt(id: string, localX: number, localZ: number): number {
  const { x, z } = miamiToWorld(localX, localZ);
  const b = data.ids.indexOf(id);
  expect(b, id).toBeGreaterThanOrEqual(0);
  let top = 0;
  for (let p = data.buildingPrism[b]!; p < data.buildingPrism[b + 1]!; p++) {
    const [outline, ...holes] = prismRings(data, p);
    if (insidePolygon(outline!, x, z) && !holes.some((h) => insidePolygon(h, x, z))) {
      top = Math.max(top, data.prismTop[p]!);
    }
  }
  expect(top, id).toBeGreaterThan(0);
  return top;
}

it.each([
  ['Flatiron', 'brickell-flatiron'],
  ['Echo', 'echo-brickell'],
  ['1450 Brickell', '1450-brickell'],
  ['Jade', 'jade-at-brickell-bay'],
] as const)('reports %s at its LiDAR window separately from its published top', (name, key) => {
  const landmark = landmarks.find((m) => m.key === key)!;
  const row = controls.find((r) => r[0] === name)!;
  const value = (column: string) => Number(row[controls[0]!.indexOf(column)]);
  const localX = value('local_x_m');
  const localZ = value('local_z_m');
  const measured = value('height_above_ground_m');
  expect(landmark.measuredRoofM).toBe(measured);
  const built = Number(roofAt(landmark.buildingId!, localX, localZ).toFixed(1));
  const delta = Number((built - measured).toFixed(2));
  const review = Math.abs(delta) > 0.5 ? '#1295, #1284' : '—';
  const cells = [name, localX.toFixed(2), localZ.toFixed(2), measured.toFixed(2), built.toFixed(1),
    delta.toFixed(2), landmark.publishedHeightM!.toFixed(2), review];
  expect(register.includes(`| ${cells.join(' | ')} |`), cells.join(' | ')).toBe(true);
});
