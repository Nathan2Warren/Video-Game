import {
  BARRICADE_HALF_DEPTH, panelSpan, PHARMACY, SHOPS, SOCKETS, type Barricade,
} from '@game/shared';

/** Keep the entrance lane, interaction points and the path between them free,
 * including on the outside approach. Closed team doors remain operable. */
export function blocksShop<T extends Pick<Barricade, 'x' | 'y' | 'z' | 'yaw' | 'socket'>>(panel: T,
  half = panelSpan(panel), depth = BARRICADE_HALF_DEPTH): boolean {
  if (Math.abs(panel.y) > 1.6) return false;
  const cos = Math.cos(panel.yaw), sin = Math.sin(panel.yaw);
  const near = (x: number, z: number, radius: number) => {
    const dx = x - panel.x, dz = z - panel.z;
    return Math.abs(dx * cos - dz * sin) < half + radius &&
      Math.abs(dx * sin + dz * cos) < depth + radius;
  };
  for (const s of SOCKETS) {
    if (near(s.x, s.z, s.half + 0.6)) return true;
    if (s.kind !== 'door') continue;
    const site = SHOPS[s.shop]!;
    if (near(site.x, site.z, 1.4)) return true;
    for (let n = -8; n <= 16; n++) {
      if (near(s.x + (site.x - s.x) * n / 16, s.z + (site.z - s.z) * n / 16, 0.65)) return true;
    }
  }
  return near(PHARMACY.x, PHARMACY.z, 1.6);
}
