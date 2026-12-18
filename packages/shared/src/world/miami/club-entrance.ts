import { faceFrames, placeFootprint, type FacadeShape, type HeroFootprint } from './deco-facade';
import { miamiGroundY, type MiamiGroundField } from './ground';

/** Static attachment points for the venue and its future sidewalk queue. Facing is clockwise from north, outward. */
export function clubEntrance(
  record: FacadeShape,
  footprint: HeroFootprint,
  field?: MiamiGroundField,
) {
  const entry = record.entrance;
  if (!entry || record.buildingId !== footprint.id) return undefined;
  const face = faceFrames(placeFootprint(footprint).outline)[entry.edge]!;
  const point = (u: number, out: number) => {
    const x = face.x + u * face.ux + out * face.nx;
    const z = face.z + u * face.uz + out * face.nz;
    return { x, y: miamiGroundY(x, z, field), z };
  };
  return {
    door: { ...point(entry.u, 0), facing: face.facing, width: entry.width },
    queue: Array.from({ length: 12 }, (_, i) => point(entry.u + i * 0.8, entry.queueOffset)),
  };
}
