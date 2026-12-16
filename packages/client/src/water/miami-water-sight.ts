import { miamiCoastReady, miamiDistance, miamiGroundY, tileAt, tileKey, type MiamiGroundField } from '@game/shared';

/**
 * A sight ray can slip through a seam between ground colliders. Only reject
 * its endpoint when the real coast and loaded terrain both put it on dry land.
 * The temporary hull covers part of the bay and empty tiles read as height 0.
 */
export function dryMiamiGround(field: MiamiGroundField, x: number, z: number, level: number): boolean {
  if (!field.tiles.size || !miamiCoastReady()) return false;
  const { tx, tz } = tileAt(x, z);
  return field.tiles.has(tileKey(tx, tz)) && miamiGroundY(x, z, field) > level + 0.05 && miamiDistance(x, z, 1) === 0;
}
