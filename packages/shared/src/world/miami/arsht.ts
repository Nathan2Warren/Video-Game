/**
 * Adrienne Arsht Center, #1478. Packet-local metres, heights over the Ziff/Knight base.
 * blockout.py keeps both OSM plans and Knight's high part, then appends the solids
 * below in order. The view reads the resulting quantised rings; no second set of stairs.
 */
export const ZIFF = 'dt-w314061996';
export const KNIGHT = 'dt-w316752905';
export const ARSHT_PODIUM = 6.8;
export const ARSHT_RISER = 0.2;
type Point = [number, number];
export interface ArshtPart {
  role: 'shell' | 'fly' | 'lobby' | 'sears' | 'parapet' | 'deck' | 'landing' | 'tread' | 'cheek' | 'pier';
  ring: Point[];
  bottom: number;
  top: number;
}

// Carnival Arts Bridge, OSM way 199543159 (streets.json), Ziff to Knight.
export const CARNIVAL_AXIS: Point[] = [
  [-5767.8, -1426.54], [-5757.07, -1430.26], [-5748.79, -1432.19],
  [-5739.64, -1432.9], [-5733.69, -1432.65], [-5725.53, -1430.46],
];

function bridge(out: ArshtPart[]): void {
  const section = (i: number, offset: number): Point => {
    const a = CARNIVAL_AXIS[Math.max(i - 1, 0)]!, b = CARNIVAL_AXIS[Math.min(i + 1, CARNIVAL_AXIS.length - 1)]!;
    const [x, z] = CARNIVAL_AXIS[i]!;
    const s = offset / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x - (b[1] - a[1]) * s, z + (b[0] - a[0]) * s];
  };
  for (let i = 0; i < CARNIVAL_AXIS.length - 1; i++) {
    const strip = (left: number, right: number) => [section(i, left), section(i, right), section(i + 1, right), section(i + 1, left)];
    out.push({ role: 'deck', ring: strip(-2, 2), bottom: [6, 6.2, 6.3, 6.2, 6][i]!, top: ARSHT_PODIUM });
    for (const sign of [-1, 1]) {
      // Leave the south parapet out over the landings. Each opening is four metres wide.
      const ring = strip(2 * sign, 1.75 * sign);
      if (sign === 1 && (i === 0 || i === 4)) {
        const k = i === 0 ? 0 : 2;
        ring[k] = [i ? -5730.6 : -5763.1, i ? -1429.7 : -1426];
        ring[k + 1] = [i ? -5730.6 : -5763.1, i ? -1429.4 : -1426.3];
      }
      out.push({ role: 'parapet', ring, bottom: ARSHT_PODIUM, top: 8 });
    }
  }
  // Two open approaches from the forecourts, both owned by Ziff so no seam
  // between heights over different buildings' bases. Start below the local DEM.
  for (const [x, z] of [[-5765.3, -1424.1], [-5728.4, -1428]] as const) {
    function box(role: ArshtPart['role'], u: number, v: number, a: number, b: number, bottom: number, top: number) {
      out.push({ role, bottom, top, ring: [[x + u, z + a], [x + u, z + b], [x + v, z + b], [x + v, z + a]] });
    }
    box('landing', -2.2, 2.2, -3, 0, 6, ARSHT_PODIUM);
    for (const sign of [-1, 1]) {
      box('pier', 1.6 * sign, 2 * sign, -1, -0.6, 0, 6);
    }
    const count = Math.round(ARSHT_PODIUM / ARSHT_RISER);
    for (let j = 0; j < count; j++) {
      const top = (count - j - 1) * ARSHT_RISER;
      if (top <= 0) break;
      box('tread', -2, 2, j * 0.4, (j + 1) * 0.4, 0, top);
      if (j % 3 === 0) for (const sign of [-1, 1]) {
        box('cheek', 2 * sign, 2.2 * sign, j * 0.4, (j + 3) * 0.4, 0, top + 0.6);
      }
    }
  }
}

/** Theatre roof shells, scaled from the Knight and Ziff views. The OSM part is
 * the first prism after Knight's base so its part-to-kit mapping is unchanged. */
export function arshtParts(id: string): ArshtPart[] {
  const parts: ArshtPart[] = [];
  function tier(role: ArshtPart['role'], bottom: number, top: number, ring: Point[]) {
    parts.push({ role, bottom, top, ring });
  }
  if (id === ZIFF) {
    tier('shell', ARSHT_PODIUM, 15, [
      [-5802, -1384], [-5800, -1391], [-5794, -1402], [-5785, -1412], [-5775, -1420], [-5768, -1425],
      [-5769, -1456], [-5850, -1450], [-5879, -1431], [-5881, -1384], [-5866, -1352], [-5852, -1353], [-5846, -1345], [-5790, -1347], [-5795, -1376],
    ]);
    tier('shell', 15, 23.4, [
      [-5802, -1384], [-5799, -1393], [-5790, -1406], [-5774, -1421], [-5776, -1449], [-5847, -1447], [-5875, -1429],
      [-5876, -1385], [-5861, -1357], [-5796, -1353],
    ]);
    tier('lobby', ARSHT_PODIUM, 28.2, [
      [-5795, -1377], [-5794, -1369.4], [-5809, -1355], [-5815, -1360], [-5817, -1383], [-5807, -1390],
    ]);
    tier('shell', 23.4, 32.5, [
      [-5807, -1384], [-5795, -1404], [-5780, -1420], [-5781, -1442], [-5840, -1440], [-5869, -1419], [-5868, -1386], [-5849, -1361], [-5810, -1360],
    ]);
    tier('shell', 32.5, 38, [
      [-5816, -1384], [-5793, -1421], [-5816, -1432], [-5838, -1431], [-5862, -1415], [-5861, -1390], [-5846, -1371], [-5823, -1372],
    ]);
    tier('fly', 38, 44.73, [[-5824, -1387], [-5807, -1416], [-5835, -1427], [-5852, -1398]]);
    // Former Sears tower, octagonal NOAA roof centred on civic.json's control.
    const octagon = (r: number): Point[] => Array.from({ length: 8 }, (_, i) => {
      const a = (i + 0.5) * Math.PI / 4;
      return [-5781 + r * Math.cos(a), -1359 + r * Math.sin(a)];
    });
    tier('sears', ARSHT_PODIUM, 20.9, octagon(5.35));
    tier('sears', 20.9, 22.2, octagon(4.85));
    bridge(parts);
  } else if (id === KNIGHT) {
    tier('shell', ARSHT_PODIUM, 15, [
      [-5647, -1370], [-5650, -1436], [-5667, -1453], [-5702, -1452], [-5727, -1446], [-5711, -1414],
      [-5725, -1389], [-5724, -1366], [-5714, -1350], [-5685, -1351],
    ]);
    tier('shell', 15, 24, [
      [-5652, -1373], [-5654, -1432], [-5669, -1450], [-5701, -1449], [-5727, -1446], [-5711, -1414],
      [-5720, -1386], [-5721, -1367], [-5713, -1354], [-5687, -1355],
    ]);
    tier('shell', 24, 31, [
      [-5657, -1375], [-5662, -1427], [-5677, -1448], [-5727, -1446], [-5711, -1414], [-5718, -1380], [-5709, -1359], [-5689, -1361],
    ]);
    tier('fly', 31, 37.88, [
      [-5660, -1379], [-5662, -1393], [-5673, -1434], [-5682, -1447], [-5727, -1446], [-5711, -1413], [-5709, -1381], [-5692, -1367], [-5674, -1371],
    ]);
    tier('lobby', ARSHT_PODIUM, 32.4, [[-5704, -1452.9], [-5704, -1441.5], [-5669, -1442.6], [-5668, -1454]]);
    tier('lobby', ARSHT_PODIUM, 30, [
      [-5727, -1446], [-5722, -1434], [-5717, -1410], [-5724, -1393], [-5713, -1386], [-5705, -1411], [-5711, -1443],
    ]);
  }
  return parts;
}
