import { polygonDistance, type Land } from '../block';
import { coastGrid, coastSigned } from '../coast-grid';
import { BRICKELL_AREA, MIAMI_SEA, miamiToWorld } from './frame';
import { BRICKELL, DOWNTOWN_MIAMI, MIAMI_BEACH, MIAMI_BEACH_SAND, MIAMI_LANDS } from './lands';
import { MARINAS, OCEAN_DRIVE } from './ambience-data';

export { diningReach, surfReach } from './ambience-reach';

const drive = OCEAN_DRIVE.map(([x, z]) => miamiToWorld(x, z));
const marinas = MARINAS.map((ring) => ring.map(([x, z]): [number, number] => {
  const p = miamiToWorld(x, z);
  return [p.x, p.z];
}));

/** A 60 m fade centred on each boundary. Positive inside. */
const blend = (metres: number) => Math.min(1, Math.max(0, 0.5 + metres / 60));
function landWeight(land: Land, x: number, z: number): number {
  if (x < land.west - 30 || x > land.east + 30 || z < land.north - 30 || z > land.south + 30) return 0;
  return blend(-coastSigned(coastGrid(land.outline!), x, z, 30));
}

/** Reused at listener updates. Only the changing footprint is sampled, independent of the renderer and the street graph. */
export class MiamiZones {
  beach = 0;
  drive = 0;
  towers = 0;
  marina = 0;
  islands = 0;
  bay = 0;

  sample(x: number, z: number): void {
    this.beach = this.drive = this.towers = this.marina = this.islands = this.bay = 0;
    const sea = MIAMI_SEA;
    let left = blend(Math.min(x - sea.west, sea.east - x, z - sea.north, sea.south - z));
    if (!left) return;

    // Halyards carry onto the dock and promenade, including the island marinas.
    let distance = Infinity;
    for (const ring of marinas) distance = Math.min(distance, polygonDistance(ring, x, z));
    this.marina = left * blend(40 - distance);
    left -= this.marina;
    if (!left) return;

    const town = landWeight(MIAMI_BEACH, x, z);
    const sand = landWeight(MIAMI_BEACH_SAND, x, z);
    let street = 0;
    let lawn = 0;
    if (town || sand) {
      // The lawn between Ocean Drive's east kerb and the dune line carries the surf inland.
      const along = blend(Math.min(z - drive[0]!.z, drive[drive.length - 1]!.z - z));
      if (along) {
        let i = 1;
        while (i < drive.length - 1 && z > drive[i]!.z) i++;
        const a = drive[i - 1]!;
        const b = drive[i]!;
        const east = x - (a.x + (b.x - a.x) * Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z))));
        street = along * blend(60 - Math.abs(east));
        lawn = along * blend(east - 35);
      }
    }
    // Leave inland streets to the existing city bed. Only open water receives the bay loop.
    const inland = Math.min(town, 1 - sand);
    this.beach = left * (sand + inland * lawn);
    this.drive = left * inland * Math.min(1 - lawn, street);
    let land = sand + inland;
    let towers = 0;
    let islands = 0;
    for (const l of MIAMI_LANDS) {
      if (l === MIAMI_BEACH || l === MIAMI_BEACH_SAND) continue;
      const weight = landWeight(l, x, z);
      if (!weight) continue;
      land += weight;
      if (l === BRICKELL || l === DOWNTOWN_MIAMI) {
        const area = BRICKELL_AREA;
        const city = blend(Math.min(x - area.west, area.east - x, z - area.north, area.south - z));
        towers += weight * city;
      } else if (l.name.endsWith('Island') || l.name === 'Belle Isle') islands += weight;
    }
    this.towers = Math.min(left - this.beach - this.drive, left * towers);
    this.islands = Math.min(left - this.beach - this.drive - this.towers, left * islands);
    this.bay = left * Math.max(0, 1 - land);
  }
}
