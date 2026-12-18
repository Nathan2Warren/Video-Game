import { LINCOLN_OPEN } from './lincoln-site';
import { BAYFRONT_BUILDINGS } from './bayfront-ids';
import { MIAMI_STATION_BUILDINGS } from './stations';

/**
 * These ways stay in the survey and keep their building indices. The site models provide the visible geometry
 * and collision instead of a solid prism. Use the same selection when looking up destructible buildings.
 * Hero hotels have their own list because each hero also needs a matching set of facade colliders.
 */
export const MIAMI_SITE_BUILDINGS: ReadonlySet<string> = new Set([
  // Fully inside City Centre. Its two street edges carry the shops on the shared retail shell.
  'bk-w1179066271',
  ...LINCOLN_OPEN,
  ...BAYFRONT_BUILDINGS,
  ...MIAMI_STATION_BUILDINGS,
  'sb-w435737146', // 1020 Ocean Drive, the Brooklyner's open south bar (clevelander.json).
  'sb-w436122659', // 740 Ocean Drive, the Boulevarde's open sidewalk café (ocean-drive-cafes-data.ts).
]);
