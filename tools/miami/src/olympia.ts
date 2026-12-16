/** pnpm --filter @game/miami exec tsx src/olympia.ts, then blockout.py and pnpm miami:hash. */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OLYMPIA_MARQUEE, OLYMPIA_OFFICE, OLYMPIA_SOFFIT, OLYMPIA_SOLIDS } from '../../../packages/shared/src/world/miami/olympia';
import { MIAMI_DATA_DIR, MIAMI_DATA_FRAME } from './data';

export function olympiaJson(): string {
  return JSON.stringify({ frame: MIAMI_DATA_FRAME, id: OLYMPIA_OFFICE, marquee: OLYMPIA_MARQUEE, soffit: OLYMPIA_SOFFIT, prisms: OLYMPIA_SOLIDS }, null, 2) + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(join(MIAMI_DATA_DIR, 'olympia.json'), olympiaJson());
}
