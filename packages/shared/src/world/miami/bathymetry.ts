import { miamiSegmentAtWorld, MSL_NAVD88, navd88ToGameY } from './frame';
import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiTableFile } from './tables';

/** A sampled seabed in game y. A null reading leaves the existing bank or open sea in charge. */
export interface MiamiBathymetry {
  bedY(worldX: number, worldZ: number): number | null;
}

/**
 * The miami/bathymetry table (#1344) stores centimetres NAVD88 at cell centres. The first centre is half a
 * cell east and south of originLocal. Keep just a view of the inflated grid, with no world-sized height copy.
 */
export async function readMiamiBathymetry(file: MiamiTableFile, inflate: Inflate): Promise<MiamiBathymetry> {
  const { originLocal, cols, rows, cellM, nodata } = file.meta;
  const section = findSection(file, WHOLE_TABLE, WHOLE_TABLE);
  if (
    file.schemaVersion !== 1 || !section || file.sections.length !== 1 ||
    typeof cols !== 'number' || !Number.isInteger(cols) || cols < 1 ||
    typeof rows !== 'number' || !Number.isInteger(rows) || rows < 1 ||
    cols * rows !== file.records || cellM !== 10 || nodata !== -32768 ||
    !Array.isArray(originLocal) || originLocal.length !== 2 || !originLocal.every(Number.isFinite)
  ) throw new Error('Miami bathymetry: unexpected grid layout');
  const data = await sectionData(file, section, inflate);
  if (data.byteLength !== file.records * 2) throw new Error('Miami bathymetry: wrong grid size');
  const heights = columnView('cm16', data, file.records) as Int16Array;
  const [west, north] = originLocal;
  const seaCm = MSL_NAVD88 * 100;

  return {
    bedY(worldX, worldZ) {
      const segment = miamiSegmentAtWorld(worldZ);
      if (!segment) return null;
      const u = (worldX - segment.origin.x - west) / cellM;
      const v = (worldZ - segment.origin.z - north) / cellM;
      if (!(u >= 0 && u < cols && v >= 0 && v < rows)) return null;

      // Don't borrow a bed across the CUSP land mask. Some water cells returned roofs or other features
      // above mean sea level. Leave the source intact and decline those readings too.
      const centre = heights[Math.floor(v) * cols + Math.floor(u)]!;
      if (centre === nodata || centre >= seaCm) return null;

      // Bilinear around the four nearest cell centres. Only water contributes to the average, so the
      // last half-cell at a coast or grid edge keeps its depth rather than sloping towards a missing value.
      const x0 = Math.floor(u - 0.5);
      const z0 = Math.floor(v - 0.5);
      const fx = u - 0.5 - x0;
      const fz = v - 0.5 - z0;
      let sum = 0;
      let weight = 0;
      for (let z = z0; z <= z0 + 1; z++) {
        if (z < 0 || z >= rows) continue;
        for (let x = x0; x <= x0 + 1; x++) {
          if (x < 0 || x >= cols) continue;
          const cm = heights[z * cols + x]!;
          if (cm === nodata || cm >= seaCm) continue;
          const w = (x === x0 ? 1 - fx : fx) * (z === z0 ? 1 - fz : fz);
          sum += cm * w;
          weight += w;
        }
      }
      // The containing cell always contributes.
      return navd88ToGameY(sum / weight / 100);
    },
  };
}
