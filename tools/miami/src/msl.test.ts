/**
 * #1338 criterion 1: Miami's sea level is one constant. shared/world/miami/frame.ts MSL_NAVD88 comes from NOAA Virginia Key
 * (8723214) datums recorded in tools/miami/py/msl.json; no other Miami source holds a sea-level number.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MSL_NAVD88 } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_DATA_DIR } from './data';

const REPO = join(MIAMI_DATA_DIR, '../..');
const msl = JSON.parse(readFileSync(join(REPO, 'tools/miami/py/msl.json'), 'utf8')) as {
  station: number;
  epoch: string;
  MSL_m: number;
  NAVD88_m: number;
  MSL_NAVD88_m: number;
  MHW_NAVD88: number;
  MLLW_NAVD88: number;
  source_url: string;
};

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== '__pycache__') yield* sources(p);
    } else if (/\.(ts|py)$/.test(name) && !/-data\.ts$/.test(name)) yield p;
  }
}

describe('Miami sea level (#1338)', () => {
  it('is MSL - NAVD88 over MLLW from the station datum record', () => {
    expect(msl.station).toBe(8723214);
    expect(msl.epoch).toMatch(/1983-2001/);
    expect(msl.source_url).toMatch(/tidesandcurrents\.noaa\.gov.*8723214.*datums/);
    expect(msl.MSL_m).toBe(0.342);
    expect(msl.NAVD88_m).toBe(0.614);
    expect(MSL_NAVD88).toBe(Math.round((msl.MSL_m - msl.NAVD88_m) * 1000) / 1000);
    expect(MSL_NAVD88).toBe(msl.MSL_NAVD88_m);
    expect(msl.MHW_NAVD88).toBe(0.047);
    expect(msl.MLLW_NAVD88).toBe(-0.614);
  });

  it('is what the shipped data says: meta.json and the bathymetry and ground tables', () => {
    const meta = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'meta.json'), 'utf8')) as { mslNavd88: { MSL_NAVD88_m: number } | null };
    expect(meta.mslNavd88?.MSL_NAVD88_m).toBe(MSL_NAVD88);
    const bathy = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'water/bathymetry.json'), 'utf8')) as { tidal: { mslNavd88: number } };
    expect(bathy.tidal.mslNavd88).toBe(MSL_NAVD88);
    const ground = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'ground/ground.json'), 'utf8')) as { meta: { mslNavd88: number } };
    expect(ground.meta.mslNavd88).toBe(MSL_NAVD88);
  });

  it('lives nowhere else in Miami code: no sea-level number outside frame.ts and msl.json', () => {
    const roots = ['packages/shared/src/world/miami', 'packages/client/src/miami', 'tools/miami/src', 'tools/miami/py'].map((d) => join(REPO, d));
    const server = readdirSync(join(REPO, 'packages/server/src')).filter((f) => f.startsWith('miami')).map((f) => join(REPO, 'packages/server/src', f));
    const offenders: string[] = [];
    for (const file of [...roots.flatMap((r) => [...sources(r)]), ...server]) {
      const rel = relative(REPO, file);
      if (rel === 'packages/shared/src/world/miami/frame.ts' || rel === 'tools/miami/src/msl.test.ts') continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          // The old estimate or the measured value as a literal, or any MSL constant given a number.
          if (/(^|[^\d.])-0\.(25|272)(?![\d])/.test(line) && /msl|sea.?level|mean sea/i.test(line)) offenders.push(`${rel}:${i + 1}`);
          if (/-0\.272(?![\d])/.test(line)) offenders.push(`${rel}:${i + 1}`);
          if (/\bMSL_NAVD88\s*[:=]\s*-?\d/.test(line)) offenders.push(`${rel}:${i + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
