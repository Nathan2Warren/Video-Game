/** Bake the keyed collider volumes for #1283. The tower tile draws the two corresponding prisms.
 * pnpm --filter @game/miami exec tsx src/panorama-tower.ts && pnpm --filter @game/miami hero-footprints
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_DATA_DIR, readLocal, type MiamiBuilding, type MiamiBuildingPart } from './data';

export function panoramaTower(): FacadeRecord {
  const key = 'panorama-tower';
  const { items, parts } = readLocal<{ items: MiamiBuilding[]; parts: MiamiBuildingPart[] }>('buildings.json');
  const { buildingId, gameName, measuredRoofM, facade } = readLocal<{ items: {
    key: string; buildingId: string; gameName: string; measuredRoofM: number;
    facade: { floors: number; coloursHex: [string, string] };
  }[] }>('landmarks.json').items.find(l => l.key === key)!;
  const building = items.find(b => b.id === buildingId)!;
  const part = (id: string) => parts.find(p => p.buildingId === buildingId && p.id === id)!;
  const podium = part('pt-r13333747'), shaft = part('pt-w918579004');
  if (!podium.roofM || !podium.levels || !shaft.roofM || Math.abs(shaft.roofM - measuredRoofM) > 0.5 ||
      !gameName || building.id !== 'bk-w676817045' || facade.floors !== 81)
    throw new Error('Recheck Panorama survey and published count before baking');
  const [glass, frame] = facade.coloursHex;
  const rooftop = { units: 0, bulkhead: false };
  // The facade solver shares a pitch. Solve backwards from the deck and roof,
  // allowing 7 cm for the collider coping. No extra Deco plant on the landing surface.
  const floorToFloorM = (measuredRoofM - podium.roofM) / (facade.floors - podium.levels);
  const parapetM = 0.18;
  return {
    key, buildingId, gameName, frame: 'packet-local',
    floors: podium.levels, groundM: podium.roofM - parapetM - 0.07 - (podium.levels - 1) * floorToFloorM,
    floorToFloorM, parapetM, rooftop,
    volumes: [{ outline: shaft.outline, floors: facade.floors, windows: 'none', rooftop }],
    groundUse: 'lobby', windowPattern: 'ribbon',
    colours: { wall: '#ebe9e2', trim: frame, frame, glass, base: '#5f7d8c', accent: '#c9cdcb' },
    defaultFace: { bays: [{ w: 0, windows: ['shopfront', 'none'] }] },
    provenance: { roof: 'measured', floors: 'published', pitch: 'estimated' },
    refs: { photos: Object.values(readLocal<{ refs: Record<string, string> }>('towers/panorama-tower.json').refs), notes: 'Collision only. See towers/panorama-tower.json for the elevations and references.' },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  writeFileSync(join(MIAMI_DATA_DIR, 'facades', 'panorama-tower.json'), JSON.stringify(panoramaTower(), null, 2) + '\n');
