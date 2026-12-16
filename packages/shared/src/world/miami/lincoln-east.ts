import type { MiamiBlockout } from './blockout';
import { lincolnGardens, lincolnShops, lincolnStrip, lincolnTerrace, type LincolnMall } from './lincoln-road';

export const LINCOLN_EAST_BLOCKS = [-476, -248, -132, -7] as const;

/** These seven roof footprints have open sides. The follies replace their full-height prisms. */
export const LINCOLN_EAST_CANOPIES = [
  'sb-w764980769', 'sb-w764980775', 'sb-w764980774', 'sb-w435844925',
  'sb-w765503773', 'sb-w589648566', 'sb-w589648565',
];

export function lincolnEast(data: MiamiBlockout): LincolnMall {
  const shade = (x: number, z: number, w: number, d: number) => ({ x, z, w, d, yaw: 0.034 });
  const bench = (x: number, z: number, yaw = 0.034) => ({ x, z, yaw });
  // Split the stepped north wall into convex paving panels for the ground triangulator.
  const apron = [
    [-243.98, -1780.01], [-243.81, -1779.14], [-243.36, -1778.4], [-242.72, -1777.77], [-241.69, -1777.52],
    [-229.2, -1777.92], [-228.16, -1778.13], [-227.36, -1778.54], [-226.83, -1779.68],
    [-226.68, -1780.72], [-199.68, -1781.5], [-198.92, -1781.95], [-198.63, -1782.94], [-135.8, -1784.8],
  ] as const;
  const south = (x: number) => -1751.2 - (x + 244) * 0.0314;
  return {
    paving: [
      lincolnStrip([-471, -1758.6], [-253, -1765.7], 16.2),
      ...apron.slice(1).map(([x, z], i): [number, number][] => {
        const [a, b] = apron[i]!;
        return [[a, south(a)], [x, south(x)], [x, z], [a, b]];
      }),
      lincolnStrip([-125, -1770.4], [-17, -1773.4], 16.1),
      // Washington to Collins. Keep both 4.5 m lanes and the James Avenue crossing open.
      // The OSM footways are 2.5 m wide and stop at the west kerb of Collins.
      lincolnStrip([8.9, -1788.2], [99.9, -1791.35], 1.25),
      lincolnStrip([8.26, -1765], [12.49, -1766.38], 1.25),
      lincolnStrip([12.49, -1766.38], [100.31, -1769.17], 1.25),
      lincolnStrip([119.5, -1791], [169.1, -1792.3], 1.25),
      lincolnStrip([119.43, -1769.75], [125.2, -1767.4], 1.25),
      lincolnStrip([125.2, -1767.4], [164.6, -1768.5], 1.25),
      lincolnStrip([164.6, -1768.5], [169.94, -1770.51], 1.25),
    ],
    // The blockout folds grass and gardens together and rotates some rings. Keep the two
    // south pocket gardens near x -363, excluding the church lawn and north verge strips.
    planters: lincolnGardens(data, -476, -7, -1780, -1710).filter((ring) =>
      ring.every(([x, z]) => z >= -1780 && (z < -1750 || (x > -375 && x < -350)))),
    fountains: [
      // w564772306, w564772305 and w765322244 retain the mapped perimeters.
      [[-407.88, -1757.96], [-406.35, -1757.05], [-404.58, -1756.98], [-402.98, -1757.78],
        [-401.98, -1759.24], [-401.8, -1761.04], [-402.55, -1762.7], [-404.02, -1763.78],
        [-405.84, -1764], [-407.62, -1763.21], [-408.73, -1761.61], [-408.83, -1759.66]],
      [[-326.45, -1766.83], [-335.75, -1763.17], [-335.73, -1761.84], [-326.02, -1758.59], [-328.65, -1762.53]],
      [[-320.33, -1722.11], [-320.14, -1717.36], [-317.8, -1717.45], [-317.99, -1722.2]],
      // n5647537226 has only a centre point. Estimate a 1 m radius.
      Array.from({ length: 12 }, (_, i) => [
        -187.74 + Math.cos(i * Math.PI / 6), -1722.36 - Math.sin(i * Math.PI / 6),
      ]),
    ],
    lamps: [
      [-387.2, -1756.6], [-372.4, -1761.4], [-362.8, -1734.4], [-340.8, -1767],
      [-337.8, -1758.2], [-314.6, -1761.4], [-291.8, -1758.6], [-275.4, -1759.8],
    ],
    benches: [
      bench(-458, -1765, Math.PI), bench(-436, -1761, Math.PI), bench(-416, -1752),
      bench(-383, -1756), bench(-348, -1758), bench(-337, -1755), bench(-316, -1771, Math.PI),
      bench(-285, -1758), bench(-264, -1773, Math.PI), bench(-237, -1760), bench(-216, -1766, Math.PI),
      bench(-186, -1761), bench(-150, -1762), bench(-121, -1762), bench(-99, -1764),
      bench(-86, -1764), bench(-67, -1764), bench(-39, -1780, Math.PI),
    ],
    bins: [[-448, -1761], [-383, -1764], [-348, -1765], [-306, -1760], [-228, -1760],
      [-201, -1765], [-173, -1774], [-111, -1764], [-76, -1764], [-30, -1772]],
    shades: [
      shade(-446, -1754.75, 5.6, 3), shade(-438.5, -1755, 5.6, 3), shade(-431, -1755.25, 5.6, 3),
      shade(-341.4, -1762.3, 7.8, 7.5), shade(-286, -1766, 10, 4), shade(-273, -1767, 10, 4),
      shade(-159, -1768, 4, 8), shade(-27.2, -1777, 13, 4),
    ],
    tables: [
      ...lincolnTerrace('meridian', -363, -1754, 4),
      ...lincolnTerrace('pennsylvania', -225, -1771, 5),
      ...lincolnTerrace('drexel', -43, -1772.8, 4),
    ],
    // Ground-floor #1342 names on the actual wall segments. The theatre supplies its own frontage.
    shops: lincolnShops(data, [
      ['sb-w589648527', -455, ['Sweet Bougainvillea Coffee']],
      ['sb-w589648530', -440, ['Sunset Jetty Club']],
      ['sb-w589648532', -416, ['Sunlit Spoonbill & Co.', 'Moonlit Parrotfish Outfitters']],
      ['sb-w589648534', -390, ['Pelican Bistro', 'Maison Hibiscus']],
      ['sb-w589648537', -365, ['Blue Bean']],
      ['sb-w589648543', -342, ['Terrazzo Bistro', 'Key Lime Bakery']],
      ['sb-w589648544', -320, ['Maison Palmetto']],
      ['sb-w589648545', -300, ['Tarpon Bistro']],
      ['sb-w589648546', -290, ['Frigatebird & Starfish']],
      ['sb-w589648547', -266, ['Sailfish Creamery']],
      ['sb-w765276882', -440, ['Pastel Gold', 'Palmetto Supply']],
      ['sb-w589648548', -420, ['Heron Grill']],
      ['sb-w589648549', -410, ['Sunlit Cocina']],
      ['sb-w589648550', -389, ['Turquoise Jasmine & Co.', 'Riverwalk Beach Rentals']],
      ['sb-w589648551', -320, ['Mellow Veranda Outfitters', 'Breezy Key Lime Barbershop', 'Turquoise Moonfish Kitchen']],
      ['sb-w589648563', -280, ['Sea Fan & Heron LLP', 'Tidal Driftwood Group']],
      ['sb-w120106698', -190, ['Casa Pelican']],
      ['sb-w120105958', -177, ['Papaya & Tamarind']],
      ['sb-w120106687', -160, ['Anhinga Supply']],
      ['sb-w301241456', -148, ['Maison Lagoon']],
      ['sb-w1180991366', -231, ['Breezy Souvenirs']],
      ['sb-w1180991366', -224, ['Sweet Gold']],
      ['sb-w1180991365', -217, ['Seaside Bites']],
      ['sb-w1180991365', -210, ['Cypress Fitness']],
      ['sb-w591571018', -199, ['Saltwater Lantern Surf Shop']],
      ['sb-w564987068', -120, ['Club Saltwater']],
      ['sb-w564987070', -100, ['Saltwater Iguana Shop', 'Terrazzo & Egret']],
      ['sb-w564987069', -70, ['Hibiscus Salon', 'Golden Sandbar & Co.']],
      ['sb-w397181085', -46, ['Easterly Nails']],
      ['sb-w397181085', -35, ['Papaya Supply']],
      ['sb-w301241461', -110, ['Moonfish Atelier', 'Grouper & Pier', 'Cabana Wellness']],
      ['sb-w301241461', -40, ['Wild Bites', 'Manatee & Hibiscus', 'Snapper Supply']],
    ]),
  };
}
