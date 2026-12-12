import { STRIP_BLOCKS, STRIP_ESTATES, STRIP_FLATS, STRIP_TOWERS, type BlockLayout } from '@game/shared';

/**
 * Benchmark only (#1181). The Strip's towers, estates and flats together overflow a single chunk table.
 * Group them by the existing cross streets, leaving podiums, motels and the shipped layout alone.
 */
export function withStripDistricts(layout: BlockLayout): BlockLayout {
  const ids = new Set([...STRIP_TOWERS, ...STRIP_ESTATES, ...STRIP_FLATS].map((b) => b.id));
  const buildings = layout.buildings.map((b) => {
    if (!ids.delete(b.id)) return b;
    const block = STRIP_BLOCKS.findIndex((land) => land.north <= b.z && b.z <= land.south);
    if (block < 0) throw new Error(`No Strip block for ${b.id}`);
    return { ...b, destructible: true, district: `strip-block-${block + 1}` };
  });
  if (ids.size) throw new Error(`Missing Strip buildings: ${[...ids].join(', ')}`);
  return { ...layout, buildings };
}
