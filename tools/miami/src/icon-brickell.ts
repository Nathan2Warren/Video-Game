/** #1285. Run with pnpm --filter @game/miami exec tsx src/icon-brickell.ts, then hero-footprints.
 * The surveyed parking polygon stays with the tower kit, including its covered arrival and pool. */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { faceFrames, type Bay, type FacadeRecord, type Volume } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_FACADE_HEROES } from '../../../packages/shared/src/world/miami/hero-list';
import { MIAMI_DATA_DIR, readLocal, type MiamiBuilding, type Pt } from './data';

const photos = [
  'Icon_Brickell.jpg', 'Icon_Brickell_North_Tower_from_Wachovia_Financial_Center_parking_garage.jpg',
  'Icon_Brickell_South_Tower_from_the_west.JPG', 'Viceroy_Hotel_%26_Spa_Tower_from_Brickell_Ave.JPG',
  'Icon_Brickell_3.jpg', 'Icon_Brickell_4.jpg',
].map(name => 'https://commons.wikimedia.org/wiki/File:' + name);

interface Landmark {
  key: string;
  buildingId: string;
  gameName: string;
  facade: { floors: number; coloursHex: string[] };
}

export function iconBrickell(): FacadeRecord[] {
  const { items } = readLocal<{ items: MiamiBuilding[] }>('buildings.json');
  const buildings = new Map(items.map(b => [b.id, b]));
  const rows = readLocal<{ items: Landmark[] }>('landmarks.json').items;
  const hotel = rows.find(l => l.key === 'icon-brickell-viceroy')!;
  const podium = buildings.get('bk-w300220079')!;
  const rooftop = { bulkhead: false, units: 0 };
  return MIAMI_FACADE_HEROES.filter(h => h.key.startsWith('icon-brickell-')).map(({ key, buildingId }) => {
    const b = buildings.get(buildingId)!;
    const row = rows.find(l => l.key === key);
    const isHotel = row === hotel;
    const pavilion = key === 'icon-brickell-pavilion';
    const floors = row?.facade.floors ?? b.levels ?? 2;
    if ((row && (!row.gameName || row.buildingId !== b.id || b.levels !== floors)) || !podium.roofTopM)
      throw new Error('Recheck Idol Brickell landmark joins and heights');
    const [glass, wall] = (row ?? hotel).facade.coloursHex;
    // Visible full-width penthouse screens on the river slab and the broad southern gable.
    // The coping projects another 7 cm. Counts include the street level.
    const groundM = pavilion ? 3.9 : 5.55;
    const parapetM = !row ? 0.6 : isHotel ? 1.1 : key.endsWith('north-tower') ? 5.2 : 3.45;
    const floorToFloorM = (b.roofM - 0.07 - parapetM - groundM) / (floors - 1);
    const volumes: Volume[] = [];
    if (isHotel) {
      // Keep the hotel's own P90 plate. Attribute the complex's high return to a
      // small estimated lift head, not to a second tower inside the garage.
      const p = b.outline;
      const point = (u: number, v: number): Pt => {
        const mix = (a: number, b: number, t: number) => a + (b - a) * t;
        return ([0, 1] as const).map(i => +mix(mix(p[1]![i], p[7]![i], u), mix(p[2]![i], p[5]![i], u), v).toFixed(2)) as Pt;
      };
      volumes.push({
        outline: [point(0.34, 0.41), point(0.34, 0.59), point(0.66, 0.59), point(0.66, 0.41)],
        floors: floors + 1, tower: true, parapetM: podium.roofTopM - b.roofM + parapetM - floorToFloorM,
        colour: 'base', windows: 'none', rooftop,
      });
    }
    const entry = isHotel ? 1 : key.endsWith('north-tower') ? 5 : 1;
    const bays = (w: number): Bay => ({ w, windows: ['shopfront', 'none'] });
    const faces = faceFrames(b.outline).flatMap(f => {
      if (row && f.edge === entry) {
        const count = Math.floor((f.length - 3) / 7);
        const side = Array.from({ length: count }, () => bays(0));
        return [{ edge: f.edge, bays: [...side, { w: 3, windows: ['door', 'none'] } satisfies Bay, ...side] }];
      }
      return [];
    });
    return {
      frame: 'packet-local', key, buildingId, gameName: (row ?? hotel).gameName,
      floors, groundM, floorToFloorM, parapetM, volumes, rooftop,
      windowPattern: 'ribbon', groundUse: 'lobby', wash: { strength: 0 },
      colours: { wall: wall!, frame: wall!, trim: '#eceeea', glass: glass!, accent: '#d1c0a6', base: '#465563' },
      defaultFace: row ? { bays: [bays(0)] } : { bays: [{ w: 0, windows: 'ribbon' }] },
      faces,
      provenance: { floors: row ? 'published' : 'estimated', roof: pavilion ? 'published' : 'measured',
        pitch: 'estimated', lobby: 'estimated', screen: 'estimated', glass: 'estimated', night: 'photo' },
      refs: { photos, notes: 'See #1285 in approximations.md. Separate surveyed walls and podium. The district adds the framed balcony stacks.' },
    };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  for (const r of iconBrickell())
    writeFileSync(join(MIAMI_DATA_DIR, 'facades', r.key + '.json'), JSON.stringify(r, null, 2) + '\n');
