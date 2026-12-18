/** #1282. pnpm --filter @game/miami exec tsx src/four-seasons.ts, then hero-footprints. */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { seasonsBox, seasonsRoof } from '../../../packages/shared/src/world/miami/four-seasons';
import { edgeFrames, type TowerEntry } from '../../../packages/shared/src/world/miami/tower-record';
import { MIAMI_DATA_DIR, readLocal, type MiamiBuilding, type MiamiBuildingPart } from './data';

export function fourSeasons(): FacadeRecord {
  const key = 'four-seasons';
  const row = readLocal<{ items: { key: string; buildingId: string; gameName: string; measuredRoofM: number;
    facade: { coloursHex: string[] }; photos: { url: string }[] }[] }>('landmarks.json').items.find(l => l.key === key)!;
  const { buildingId, gameName } = row;
  const { items, parts } = readLocal<{ items: MiamiBuilding[]; parts: MiamiBuildingPart[] }>('buildings.json');
  const building = items.find(b => b.id === buildingId)!;
  const part = (id: string) => {
    const p = parts.find(p => p.buildingId === buildingId && p.id === id);
    if (!p?.roofM) throw new Error('Missing Four Seasons part ' + id);
    return { part: id, outline: p.outline, y0: p.minHeightM ?? 0, y1: p.roofM, kind: 'mass' as const };
  };
  const podium = part('pt-w300241286'), shaft = part('pt-w51806483');
  const towerParts: FacadeRecord['towerParts'] = [
    podium, shaft, part('pt-w300241285'), part('pt-w933174535'), part('pt-w933174534'), part('pt-w933174533'),
  ];
  const entry = readLocal<{ towers: TowerEntry[] }>('tower-table.json').towers.find(e => e.id === buildingId)!;
  const { groundM, canopies } = entry.podium;
  const door = canopies.find(c => c.type === 'porte-cochere')!;
  const face = edgeFrames(building.outline)[door.edge]!;
  if (face.nx > -0.9 || !gameName || shaft.outline.length !== 5 || !building.roofTopM ||
    Math.abs(building.roofTopM - row.measuredRoofM) > 0.5) throw new Error('Check the Four Seasons controls');
  seasonsRoof(shaft.outline, shaft.y1, row.measuredRoofM).forEach(({ outline, y0, y1 }, i) => {
    towerParts.push({ part: 'screen-' + i, kind: 'crown', outline, y0, y1 });
  });
  // Match the sweep of the kit's porte-cochère with shallow landing strips.
  const lift = (o: number) => door.y + 0.18 * o * o / door.out;
  for (let i = 0; i < 6; i++) {
    const o = door.out * i / 6;
    const y0 = lift(o + door.out / 12);
    towerParts.push({ part: 'sweep-' + i, kind: 'canopy', outline: seasonsBox(face, door.u0, door.u1, o, o + door.out / 6), y0, y1: y0 + door.thick });
  }
  for (let i = 0; i < door.columns; i++) {
    const u = door.u0 + 1 + (door.u1 - door.u0 - 2) * i / (door.columns - 1);
    const o = door.out - 1.42;
    towerParts.push({ part: 'column-' + i, kind: 'column', outline: seasonsBox(face, u - 0.42, u + 0.42, o - 0.42, o + 0.42), y0: 0, y1: lift(o) });
  }
  const [glass, frame] = row.facade.coloursHex;
  return {
    key, buildingId, gameName, frame: 'packet-local', towerParts,
    floors: 7, groundM, floorToFloorM: (podium.y1 - groundM) / 6, parapetM: 0,
    groundUse: 'lobby', windowPattern: 'ribbon', rooftop: { units: 0, bulkhead: false },
    colours: { wall: entry.podium.colours.wall, trim: entry.podium.colours.trim, glass: glass!, frame: frame!, base: '#676864', accent: '#dce1df' },
    provenance: { heights: 'measured', podiumFloors: 'estimated', screen: 'photo', canopy: 'estimated' },
    refs: { photos: row.photos.map(p => p.url), notes: 'Tower kit facade and keyed solids. Six OSM parts, flat roof frame, Brickell porte-cochère. See #1282.' },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  writeFileSync(join(MIAMI_DATA_DIR, 'facades/four-seasons.json'), JSON.stringify(fourSeasons(), null, 2) + '\n');
