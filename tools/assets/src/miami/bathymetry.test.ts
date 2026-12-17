import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readMiamiBathymetry, readMiamiTable, WHOLE_TABLE, type Inflate } from '../../../../packages/shared/src/world/miami/tables-entry';
import { miamiBankY } from '../../../../packages/shared/src/world/miami/bank';
import { miamiToWorld, MSL_NAVD88, navd88ToGameY } from '../../../../packages/shared/src/world/miami/frame';
import { writeMiamiTable, type TableIn } from './container';
import { MIAMI_TABLES } from './registry';

const inflate: Inflate = async (bytes) => inflateRawSync(bytes);
const nodata = -32768;

// Four 10 m cells, their north-west corner at packet-local (0, 0). Entries are centimetres NAVD88.
function fixture(values: number[] = [-100, -300, -500, -700]): TableIn {
  return {
    schemaVersion: 1,
    records: 4,
    sourceSha256: '0'.repeat(64),
    meta: { originLocal: [0, 0], cols: 2, rows: 2, cellM: 10, nodata },
    sections: [{ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: 0, bytes: new Uint8Array(Int16Array.from(values).buffer) }],
  };
}

const decode = (input: TableIn) => readMiamiBathymetry(readMiamiTable(writeMiamiTable(input)), inflate);

describe('Miami bathymetry sampling (#1344)', () => {
  it('samples the cell centres in world metres and blends both axes before converting datum', async () => {
    const grid = await decode(fixture());
    const { x, z } = miamiToWorld(0, 0);
    expect(grid.bedY(x + 5, z + 5)).toBeCloseTo(navd88ToGameY(-1));
    expect(grid.bedY(x + 15, z + 15)).toBeCloseTo(navd88ToGameY(-7));
    expect(grid.bedY(x + 10, z + 10)).toBeCloseTo(navd88ToGameY(-4));
    expect(grid.bedY(x + 7.5, z + 12.5)).toBeCloseTo(navd88ToGameY(-4.5));
  });

  it('holds the outer half cells to their centres and leaves the rest of the sea to the caller', async () => {
    const grid = await decode(fixture());
    const { x, z } = miamiToWorld(0, 0);
    expect(grid.bedY(x, z)).toBeCloseTo(navd88ToGameY(-1));
    expect(grid.bedY(x + 19.9, z + 19.9)).toBeCloseTo(navd88ToGameY(-7));
    expect(grid.bedY(x - 0.1, z)).toBeNull();
    expect(grid.bedY(x, z - 0.1)).toBeNull();
    expect(grid.bedY(x + 20, z)).toBeNull();
    expect(grid.bedY(x, z + 20)).toBeNull();
  });

  it('keeps the shoreline mask and ignores structure returns when weighting adjacent water', async () => {
    const grid = await decode(fixture([-200, nodata, 939, -600]));
    const { x, z } = miamiToWorld(0, 0);
    expect(grid.bedY(x + 11, z + 9)).toBeNull(); // CUSP land, even beside a water cell.
    expect(grid.bedY(x + 5, z + 15)).toBeNull(); // A roof return cannot create an island.
    expect(miamiBankY(x + 11, z + 9, grid)).toBe(miamiBankY(x + 11, z + 9));
    expect(miamiBankY(x + 5, z + 15, grid)).toBe(miamiBankY(x + 5, z + 15));
    expect(miamiBankY(x + 20, z, grid)).toBe(miamiBankY(x + 20, z));
    expect(grid.bedY(x + 9, z + 5)).toBeCloseTo(navd88ToGameY(-2));
    expect(grid.bedY(x + 10, z + 10)).toBeCloseTo(navd88ToGameY(-4));
  });

  it('rejects mismatched geometry, missing sections and truncated centimetre data', async () => {
    const bad = fixture();
    bad.meta.rows = 4;
    await expect(decode(bad)).rejects.toThrow(/bathymetry/);
    await expect(decode({ ...fixture(), sections: [] })).rejects.toThrow(/bathymetry/);
    await expect(decode(fixture([-200]))).rejects.toThrow(/bathymetry/);
  });

  it('keeps a metre under the waterline on the direct bay approach without deepening the surrounding flats', () => {
    const sea = navd88ToGameY(MSL_NAVD88);
    const bank = (z: number, depth: number) => {
      const p = miamiToWorld(-5250, z);
      return sea - miamiBankY(p.x, p.z, { bedY: () => sea - depth });
    };
    expect(bank(500, 0.608)).toBeCloseTo(1);
    expect(bank(535, 0.608)).toBeCloseTo(1);
    expect(bank(548, 0.608)).toBeGreaterThan(0.608);
    expect(bank(548, 0.608)).toBeLessThan(1);
    expect(bank(565, 0.608)).toBeCloseTo(0.608);
    expect(bank(500, 4)).toBeCloseTo(4);
  });

  it('records the interpolated depths on the 51 Atlantic profiles separately from the source cells (#1743)', async () => {
    const repo = resolve(import.meta.dirname, '../../../..');
    const { profiles } = JSON.parse(readFileSync(resolve(repo, 'assets/miami/water/beach.json'), 'utf8')) as {
      profiles: { waterlineX: number; z: number }[];
    };
    expect(profiles).toHaveLength(51);
    const grid = await decode(MIAMI_TABLES.find((s) => s.id === 'miami/bathymetry')!.build(repo));
    const sea = navd88ToGameY(MSL_NAVD88);
    const deep = [];
    for (let east = 10; east <= 200; east += 10) {
      const depths = profiles.map(({ waterlineX, z }) => {
        const p = miamiToWorld(waterlineX + east, z);
        const y = grid.bedY(p.x, p.z);
        expect(y).not.toBeNull();
        // The bank leaves the beach shallows alone and clears the two marina boats along the shelf.
        const bank = miamiBankY(p.x, p.z, grid);
        if (east >= 50) expect(sea - bank).toBeGreaterThanOrEqual(1 - 1e-9);
        if (east === 10 || sea - y! >= 1) expect(bank).toBe(y);
        return sea - y!;
      });
      deep.push(depths.filter((d) => d >= 4).length);
    }
    // Observations, not a new cutoff. tools/miami/src/water.test.ts measures the containing cells.
    expect(deep.slice(0, 14)).toEqual(Array(14).fill(0));
    expect(deep.slice(14)).toEqual([3, 21, 36, 40, 47, 48]);
  });

  it('reads the shipped flats, Government Cut, river banks and Atlantic shelf through the manifest table', async () => {
    const source = MIAMI_TABLES.find((s) => s.id === 'miami/bathymetry')!;
    const grid = await decode(source.build(resolve(import.meta.dirname, '../../../..')));
    const elevation = (east: number, south: number) => {
      const { x, z } = miamiToWorld(east, south);
      const y = grid.bedY(x, z);
      expect(y).not.toBeNull();
      return y!;
    };
    const sea = navd88ToGameY(MSL_NAVD88);
    const flats = sea - elevation(-2500, -450);
    expect(flats).toBeGreaterThan(1);
    expect(flats).toBeLessThan(4);
    const mllw = navd88ToGameY(-0.614); // Virginia Key station 8723214 (water/bathymetry.json).
    for (const [x, z] of [[-500, 1035], [-300, 1133], [-100, 1224], [100, 1316]] as const) {
      expect(mllw - elevation(x, z)).toBeGreaterThanOrEqual(12);
    }
    const river = elevation(-6195, 615);
    expect(river).toBeLessThan(elevation(-6195, 585));
    expect(river).toBeLessThan(elevation(-6195, 645));
    expect(sea - elevation(320, 0)).toBeLessThan(4); // ~74 m east of the 5th Street beach.
  });
});
