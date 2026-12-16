import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURTHOUSE_CROSS, COURTHOUSE_ID, COURTHOUSE_SHAFT, courthousePlan } from '../../../packages/shared/src/world/miami/courthouse';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data';

export const COURTHOUSE_PATH = join(MIAMI_DATA_DIR, 'courthouse.json');

/** pnpm --filter @game/miami exec tsx src/courthouse.ts, then py/blockout.py. */
export function courthouseData() {
  type Item = { id: string; outline: Pt[] };
  const buildings = readLocal<{ items: Item[]; parts: Item[] }>('buildings.json');
  const base = buildings.items.find(b => b.id === COURTHOUSE_ID)!;
  const cross = buildings.parts.find(b => b.id === COURTHOUSE_CROSS)!;
  const shaft = buildings.parts.find(b => b.id === COURTHOUSE_SHAFT)!;
  if (base.outline.length !== 4 || cross.outline.length !== 12 || shaft.outline.length !== 4
    || base.outline[2]![0] >= base.outline[3]![0] || base.outline[2]![1] < base.outline[1]![1]
    || shaft.outline[0]![1] >= shaft.outline[1]![1]) throw new Error('Check the revised Courthouse survey and portico facing');
  const prisms = courthousePlan(base.outline, cross.outline, shaft.outline);
  // Round computed points before they cross the Python/TS frame boundary.
  // This keeps both decimal-sum implementations bit-identical on the placed coordinates.
  for (const p of prisms) {
    p.top = Number(p.top.toFixed(3));
    p.bottom = Number(p.bottom.toFixed(3));
    p.ring = p.ring.map(([x, z]) => [Number(x.toFixed(6)), Number(z.toFixed(6))]);
  }
  return { frame: 'packet-local', id: COURTHOUSE_ID, prisms };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(COURTHOUSE_PATH, JSON.stringify(courthouseData()) + '\n');
}
