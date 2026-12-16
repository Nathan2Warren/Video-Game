/** pnpm --filter @game/miami kasaya [--check], then py/blockout.py and pnpm miami:hash. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kasayaPrisms, KASAYA_BOWL, KASAYA_CANOPY } from '../../../packages/shared/src/world/miami/kasaya';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data';

const file = resolve(MIAMI_DATA_DIR, 'kasaya.json');
export function kasayaJson(): string {
  const { items } = readLocal<{ items: { id: string; outline: Pt[] }[] }>('buildings.json');
  const buildings = [KASAYA_BOWL, KASAYA_CANOPY].map((id) => {
    const b = items.find((item) => item.id === id)!;
    const { soffit, prisms } = kasayaPrisms(id, b.outline)!;
    return { id, soffit, prisms };
  });
  const meta = { frame: 'packet-local', generator: 'pnpm --filter @game/miami kasaya', description: 'Kasaya Center (#1474). The OSM prism starts at soffit. Append these in order, heights relative to miamiBaseY.' };
  return JSON.stringify({ meta, buildings }, (_, v: unknown) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v, 1) + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = kasayaJson();
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== data) throw new Error('Stale kasaya.json. Run pnpm --filter @game/miami kasaya');
  } else writeFileSync(file, data);
}
