import { BARRICADE_HALF_SPAN, CHEETAH, HARBOR_KEY, insideLand, SUPPLY_SITES, ZOMBIE_SHOP, type ZombieCityStage } from '@game/shared';
import type { Room } from './room';

type Point = { x: number; z: number };
interface Curb extends Point { yaw: number; roadblock?: boolean }

// Harbor Key's roads are 10 m wide. The crosswise cruiser stays entirely in the
// outer half of West Avenue. Both sidewalks and the opposite lane remain open.
export const CURBS: Partial<Record<ZombieCityStage, readonly Curb[]>> = {
  evacuation: [
    { x: -56.4, z: -182, yaw: 0.08 },
    { x: -21, z: -275.5, yaw: 1.62 },
    { x: -55.5, z: -244, yaw: Math.PI / 2 - 0.1, roadblock: true },
  ],
  'rolling-blackouts': [
    { x: -30, z: -156.55, yaw: -1.59 },
    { x: 33.45, z: -248, yaw: 3.09 },
  ],
  'grid-failure': [
    { x: -56.45, z: -258, yaw: -0.06 },
    { x: 33.45, z: -180, yaw: 3.19 },
  ],
};

function clear(room: Room, { x, z, yaw }: Curb): boolean {
  const { sim } = room;
  if (!insideLand(HARBOR_KEY, x, z) || !sim.layout.lands.some((l) => l.name === HARBOR_KEY.name)) return false;
  const near = (p: Point, r: number) => Math.hypot(x - p.x, z - p.z) < r;
  for (const p of sim.players.values()) if (near(p, 60)) return false;
  for (const car of sim.vehicles.values()) if (near(car, 6)) return false;
  for (const site of SUPPLY_SITES) if (near(site, 8)) return false;
  for (const shop of ZOMBIE_SHOP) if (near(shop, 6)) return false;
  for (const pickup of room.pickups.list()) if (near(pickup, 5)) return false;
  for (const node of room.peds.nodes) if (Math.abs(node.x - x) < 3 && near(node, 3)) return false;
  for (const p of room.snapshotPeds()) if (near(p, 4)) return false;
  for (const panel of room.zombies.barricades.panels) if (near(panel, BARRICADE_HALF_SPAN + 3)) return false;
  return !sim.physics.airBlocked(-1, { x: CHEETAH.halfWidth, y: 0.65, z: CHEETAH.halfLength }, x, 0.85, z,
    { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
}

/** Test against the nearest edge, not just the building centre. Fire spread, damage and burnout stay with BuildingFire. */
function ignite(room: Room, site: string): void {
  const { sim, buildingFire } = room;
  const b = sim.destruction.buildings.find((building) => building.id === site);
  if (!b || sim.destruction.downIn(b) || buildingFire.buildingBurning(b.index)) return;
  const f = b.footprint;
  const distance = (p: Point) => Math.hypot(Math.max(0, Math.abs(p.x - f.x) - f.w / 2), Math.max(0, Math.abs(p.z - f.z) - f.d / 2));
  for (const p of sim.players.values()) if (distance(p) <= 30) return;
  for (const panel of room.zombies.barricades.panels) if (distance(panel) <= 30 + BARRICADE_HALF_SPAN) return;
  for (const p of room.snapshotPeds()) if (distance(p) < 1) return;
  for (const car of sim.vehicles.values()) if (distance(car) < 3) return;
  const cell = buildingFire.cells.inBuilding(b.index)[0];
  if (cell !== undefined) buildingFire.light(cell, room.tick);
}

/** Called only by a live city transition. No timer, late-join replay or retry of an unsafe site. */
export class Evacuation {
  private readonly parked = new Set<number>();

  enter(room: Room, stage: ZombieCityStage): void {
    for (const curb of CURBS[stage] ?? []) {
      if (!clear(room, curb)) continue;
      this.parked.add(room.traffic.parkForRun(curb.x, curb.z, curb.yaw, !!curb.roadblock));
    }
    if (stage === 'evacuation') ignite(room, 'house-1');
    if (stage === 'rolling-blackouts') ignite(room, 'house-4');
  }

  reset(room: Room): void {
    for (const id of this.parked) {
      const car = room.sim.vehicles.get(id);
      if (car?.driver || [...room.sim.players.values()].some((p) => p.vehicle === id)) room.traffic.owned.delete(id);
      else room.traffic.drop(id);
    }
    this.parked.clear();
  }
}
