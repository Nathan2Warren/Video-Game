/** Rebuild with pnpm --filter @game/miami exec tsx src/arsht.ts, then blockout.py and pnpm miami:hash. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARSHT_PODIUM, arshtParts, KNIGHT, ZIFF } from '../../../packages/shared/src/world/miami/arsht';

const file = new URL('../../../assets/miami/arsht.json', import.meta.url);

export function arshtJson(): string {
  const buildings = [ZIFF, KNIGHT].map((id) => ({ id, podium: ARSHT_PODIUM, prisms: arshtParts(id) }));
  const meta = { frame: 'packet-local', generator: 'pnpm --filter @game/miami exec tsx src/arsht.ts', description: 'Appended Arsht Center prisms, metres over each building base. Original OSM outlines retained at podium height.' };
  return JSON.stringify({ meta, buildings }, (_, v: unknown) => typeof v === 'number' ? Math.round(v * 100) / 100 : v).replaceAll('{"role"', '\n{"role"') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const json = arshtJson();
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== json) throw new Error('Rebuild arsht.json');
  } else writeFileSync(file, json);
}
