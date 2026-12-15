import { TICK_HZ } from '../constants';
import { CROSSING_VAN } from './crossing';
import { isArmoredTruckId, VEHICLE_HEALTH, type VehicleState } from '../vehicle';
import { SUPPLY_SITES } from './supply-sites';
import type { ZombiePhase } from './rules';

export const GUARD_HP = 60;
export const PLATE_HP = VEHICLE_HEALTH * 0.4;
export const CAR_REACH = 2;
export const GEN_RADIUS = 25;
export const GUARD_HIT = 15;
export const BODY_HIT = VEHICLE_HEALTH * 0.05;
export const FORT_COST = {
  guards: 60, refit: 30, plate: 100, board: 30, door: 50, generator: 120, refuel: 40,
  toggle: 0, dismantle: 0, repair: 15,
} as const;
export type FortAction = keyof typeof FORT_COST;
export const FORT_ACTIONS = Object.keys(FORT_COST) as FortAction[];
export const fortAction = (action: string): action is FortAction => Object.hasOwn(FORT_COST, action);
export const carAction = (action: string) => action === 'guards' || action === 'plate' || action === 'refit';
export function fortTicks(action: FortAction): number {
  return action === 'toggle' ? 0 : (carAction(action) || action === 'generator' || action === 'refuel' ? 3 : 2) * TICK_HZ;
}

export interface Socket {
  id: number;
  shop: number;
  kind: 'board' | 'door' | 'generator';
  x: number;
  z: number;
  yaw: number;
  half: number;
  /** Local wall chunk numbers, independent of the world's building ordering. */
  mounts: readonly number[];
}

export const SHOPS = [SUPPLY_SITES[1], SUPPLY_SITES[3], SUPPLY_SITES[2]] as const;
const east = Math.PI / 2;
// Doors span the actual clear gap between both jambs. Boards overlap the
// display frame on either side. Each generator bolts to its own wall bay.
export const SOCKETS: readonly Socket[] = [
  { id: 1, shop: 0, kind: 'door', x: 21.85, z: -182.55, yaw: east, half: 0.59, mounts: [11, 13] },
  { id: 2, shop: 0, kind: 'board', x: 21.85, z: -180.2, yaw: east, half: 1.52, mounts: [10] },
  { id: 3, shop: 0, kind: 'generator', x: 20.95, z: -171.4, yaw: east, half: 0.52, mounts: [5] },
  { id: 4, shop: 1, kind: 'door', x: 21.85, z: -247.75, yaw: east, half: 0.56, mounts: [10, 12] },
  { id: 5, shop: 1, kind: 'board', x: 21.85, z: -251.5, yaw: east, half: 1.43, mounts: [13] },
  { id: 6, shop: 1, kind: 'generator', x: 20.95, z: -255.55, yaw: east, half: 0.52, mounts: [14] },
  { id: 7, shop: 2, kind: 'door', x: 11.45, z: -226.15, yaw: 0, half: 0.53, mounts: [15, 17] },
  { id: 8, shop: 2, kind: 'board', x: 15, z: -226.15, yaw: 0, half: 1.34, mounts: [18] },
  { id: 9, shop: 2, kind: 'generator', x: 17.8, z: -227.05, yaw: 0, half: 0.52, mounts: [19] },
];
export function insideShop(shop: number, p: { x: number; y: number; z: number }): boolean {
  return p.y >= -0.3 && p.y < 4 && p.x > 8 && p.x < 22 &&
    (shop === 0 ? p.z > -185 && p.z < -169 : shop === 1 ? p.z > -262 && p.z < -244 : p.z > -240 && p.z < -226);
}
export const lastPowerWave = (wave: number, phase: ZombiePhase) => wave + (phase === 'breather' ? 2 : 1);
export const powered = (through: number, wave: number, phase: ZombiePhase) =>
  through > 0 && through >= wave + (phase === 'breather' ? 1 : 0);

export function streetCar(v: Pick<VehicleState, 'id' | 'model' | 'police' | 'wrecked' | 'health' | 'crushed'>, escort = false): boolean {
  return !v.model && !v.police && (!isArmoredTruckId(v.id) || (escort && v.id === CROSSING_VAN)) &&
    !v.wrecked && !v.crushed && (v.health ?? VEHICLE_HEALTH) > 0;
}
export interface CarFort {
  id: number;
  /** -1 means never installed. Zero means spent. */
  guard: number;
  buffer: number;
}
export interface FortState {
  cars: CarFort[];
  /** Per shop, zero means missing. An expired generator retains its last paid wave. */
  power: number[];
  missing: number;
  /** A personal quote for the closest eligible empty car. */
  offer?: { id: number; generation: number; health: number };
}
