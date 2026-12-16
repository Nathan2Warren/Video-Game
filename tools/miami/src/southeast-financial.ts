/** MI8 #1281. Generate the one facade, then hero-footprints. No traced or hand-copied coordinates.
 * pnpm --filter @game/miami exec tsx src/southeast-financial.ts
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { faceFrames, insetLayoutRing, outlineArea, type Bay, type FacadeRecord, type Volume } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_DATA_DIR, readLocal, type MiamiBuilding, type MiamiBuildingPart, type Pt } from './data';

const key = 'southeast-financial-center';
const buildingId = 'dt-w398246359';
const rooftop = { units: 0, bulkhead: false };

export function southeastFinancial(): FacadeRecord {
  const { items, parts } = readLocal<{ items: MiamiBuilding[]; parts: MiamiBuildingPart[] }>('buildings.json');
  const tower = items.find(b => b.id === buildingId)!;
  const part = (id: string) => parts.find(p => p.id === id && p.buildingId === buildingId)!;
  const top = part('pt-w1105085923');
  const plant = part('pt-w1105085924');
  const { gameName, facade } = readLocal<{ items: { key: string; gameName: string; facade: { floors: number; coloursHex: string[] } }[] }>('landmarks.json').items.find(l => l.key === key)!;
  const [glass, frame] = facade.coloursHex;
  const t = top.outline, p = tower.outline;
  if (p.length !== 20 || t.length !== 28 || plant.outline.length !== 4 || !top.roofM || !plant.roofM ||
      p[3]![0] !== t[2]![0] || t[14]![1] !== p[7]![1] || !gameName || facade.floors !== 55)
    throw new Error('Check the Fiscal Center survey, step indices and landmark before baking');

  // The six returns on the SOUTH of the roof plate delimit the missing triangle of
  // the lower floors. Extend each surveyed bay to the south and east perimeter.
  // Cell (5,0) is outside even the ground footprint. Each pair of neighbours has
  // a different roof, so a player can land on the individual treads.
  const mix = (a: Pt, b: Pt, k: number): Pt => [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])];
  function node(x: number, z: number): Pt {
    if (x === z) return t[2 + x * 2]!;
    if (z === x + 1) return t[3 + x * 2]!;
    if (x === 6) return mix(p[6]!, p[7]!, (z - 1) / 5);
    if (x === 5 && z === 1) return p[5]!;
    return mix(mix(p[3]!, p[4]!, x / 5), t[2 + x * 2]!, z / x);
  }
  const groundM = 7.7;
  const pitch = (plant.roofM - groundM) / (facade.floors - 1);
  // The kit's coping ends 7 cm above parapetM. Keep a small reveal around
  // each block so returned walls do not coincide with adjacent parapets.
  const block = (ring: Pt[], floors: number, cap: number): Volume => ({
    outline: insetLayoutRing(ring, 0.09, Math.sign(outlineArea(ring))).map(([x, z]) => [+x.toFixed(3), +z.toFixed(3)]),
    floors, parapetM: +(cap - 0.07).toFixed(3), windows: 'none', rooftop,
  });
  const volumes = [block(t, 55, top.roofM - plant.roofM), block(plant.outline, 55, tower.roofM - plant.roofM)];
  const levels = [53, 50, 48, 45, 43];
  for (let i = 0; i < 6; i++) for (let j = 0; j <= i; j++) {
    const floors = levels[i - j];
    if (!floors || floors === 43) continue;
    volumes.push(block([node(i, j), node(i, j + 1), node(i + 1, j + 1), node(i + 1, j)], floors, 0.36));
  }
  const glazing = (w = 0): Bay => ({ w, windows: ['shopfront', 'none'] });
  const door: Bay = { w: 2.8, windows: ['door', 'none'] };
  const width = faceFrames(p)[6]!.length;
  const mid = width / 2;
  return {
    key, buildingId, gameName, frame: 'packet-local',
    floors: 43, groundM, floorToFloorM: pitch, parapetM: 0.29, volumes, rooftop,
    windowPattern: 'ribbon', groundUse: 'lobby', wash: { strength: 0 },
    colours: { wall: '#626970', trim: '#343f4b', frame: frame!, glass: glass!, base: '#303841', accent: '#ddd5c7' },
    defaultFace: { bays: [glazing()] },
    faces: [
      { edge: 6, bays: [glazing(), door, glazing(3.4), door, glazing()], features: [
        { type: 'band', y0: 6.9, y1: groundM, colour: 'trim', out: 0.16 },
        { type: 'porch', u0: mid - 7, u1: mid + 7, out: 2.65, h: 0.26, colour: '#b0ac9e', steps: true, rail: false },
        { type: 'canopy', u0: mid - 7, u1: mid + 7, y: 3.7, thick: 0.45, out: 2.8, colour: 'trim' },
        { type: 'band', y0: 4.61, y1: 5.76, u0: mid - 5.12, u1: mid + 5.12, colour: 'trim', out: 0.12 },
        { type: 'sign', u: mid, y: 4.78, w: 9.42, h: 0.81, out: 0.16, sign: { text: gameName.toUpperCase(), colour: 'accent', glow: 0 } },
        ...[-5.5, 5.5].map(x => ({ type: 'fin' as const, u: mid + x, w: 0.78, out: 0.36, y0: 0, y1: groundM, colour: 'wall' })),
      ] },
      { edge: [1, 3], bays: [glazing(), door, glazing()] },
    ],
    provenance: { floors: 'published', roof: 'measured', shoulder: 'photo', pitch: 'estimated', lobby: 'estimated', glass: 'estimated', night: 'photo' },
    refs: {
      photos: [
        'https://commons.wikimedia.org/wiki/File:Wachovia_tower_closeup_front.jpg',
        'https://commons.wikimedia.org/wiki/File:Wachovia_Financial_Center,_Downtown_Miami,_viewed_from_the_northeast,_March_2011.jpg',
        'https://commons.wikimedia.org/wiki/File:Southeast_Financial_Center.jpg',
        'https://commons.wikimedia.org/wiki/File:Southeast_Financial_Center_2.jpg',
        'https://commons.wikimedia.org/wiki/File:Miami_Sunset_(45863661094).jpg',
      ],
      notes: 'Bake with tools/miami/src/southeast-financial.ts. Six folded bays at the northeast and terraced southeast returns. Upper glazing by the district finish. See #1281 in approximations.md.',
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  writeFileSync(join(MIAMI_DATA_DIR, 'facades', key + '.json'), JSON.stringify(southeastFinancial(), null, 2) + '\n');
