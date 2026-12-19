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
export const UTILITIES = [
  'genset', 'ammoPress', 'medStation', 'locker', 'sensor', 'alarm', 'camera', 'floodlight', 'repairStation', 'bench',
] as const;
export type Utility = typeof UTILITIES[number];
export const GEAR_KINDS = ['electric', 'turret', 'wire', 'ammoBox', 'proximity', 'remote', 'speaker', 'spotlight', ...UTILITIES] as const;
export type GearKind = typeof GEAR_KINDS[number];
export const GEAR_LIMIT = 12;
export const GEAR_REACH = 1.8;
export const gearHalfSpan = (kind: GearKind) => kind === 'wire' ? 1.2 : 0.45;
export const gearHalfDepth = (kind: GearKind) => kind === 'wire' ? 0.25 : 0.45;
export function gearSite(kind: GearKind, p: { x: number; y: number; z: number }, yaw: number) {
  return { kind, x: Math.fround(p.x - Math.sin(yaw) * GEAR_REACH), y: p.y,
    z: Math.fround(p.z - Math.cos(yaw) * GEAR_REACH), yaw: Math.fround(yaw) };
}
export const PACKABLE: readonly GearKind[] = ['turret', 'wire', 'ammoBox', 'speaker', 'spotlight', ...UTILITIES];
export const GEAR_CAP: Record<GearKind, number> = {
  electric: 4, turret: 2, wire: 4, ammoBox: 3, proximity: 4, remote: 3, speaker: 2, spotlight: 3,
  genset: 2, ammoPress: 2, medStation: 2, locker: 3, sensor: 3, alarm: 2, camera: 4, floodlight: 3, repairStation: 2, bench: 2,
};
/** Shocks, shots, snags, refills or seconds of sound. Single-use traps and lamps have no counter. */
export const GEAR_USES: Record<GearKind, number> = {
  electric: 8, turret: 60, wire: 30, ammoBox: 3, proximity: 0, remote: 0, speaker: 45, spotlight: 0,
  // Max fuel seconds, healing HP, primary slot (zero for empty), alert signal and banked scrap.
  genset: 120, ammoPress: 0, medStation: 120, locker: 5, sensor: 1, alarm: 1, camera: 0, floodlight: 0, repairStation: 20, bench: 0,
};
export interface FieldGear {
  /** A fresh id for each pack or deployment invalidates every outstanding quote for the old item. */
  id: number;
  kind: GearKind;
  owner: number;
  panel: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  remaining: number;
  packed: boolean;
}
export const FORT_COST = {
  guards: 60, refit: 30, plate: 100, board: 30, door: 50, generator: 120, refuel: 40,
  toggle: 0, dismantle: 0, repair: 15,
  electric: 45, turret: 120, wire: 35, ammoBox: 60, proximity: 35, remote: 50, speaker: 40, spotlight: 25,
  pack: 0, deploy: 0, resupply: 0, detonate: 0,
  genset: 120, ammoPress: 85, medStation: 95, locker: 45, sensor: 40, alarm: 35, camera: 50, floodlight: 30, repairStation: 110, bench: 90,
  fuelKit: 40, pressAmmo: 10, stow: 0, retrieve: 0, loadScrap: 20, stockMed: 50,
} as const;
export type FortAction = keyof typeof FORT_COST;
export const FORT_ACTIONS = Object.keys(FORT_COST) as FortAction[];
export const fortAction = (action: string): action is FortAction => Object.hasOwn(FORT_COST, action);
export const gearKind = (action: string): action is GearKind => Object.hasOwn(GEAR_CAP, action);
export const UTILITY_ACTIONS = ['fuelKit', 'pressAmmo', 'stow', 'retrieve', 'loadScrap', 'stockMed'] as const;
export type UtilityAction = typeof UTILITY_ACTIONS[number];
export const utilityAction = (action: string): action is UtilityAction => (UTILITY_ACTIONS as readonly string[]).includes(action);
export type GearAction = GearKind | UtilityAction | 'pack' | 'deploy' | 'resupply' | 'detonate';
export const gearAction = (action: string): action is GearAction => gearKind(action) || action === 'pack' || action === 'deploy' ||
  action === 'resupply' || action === 'detonate' || utilityAction(action);
export const carAction = (action: string) => action === 'guards' || action === 'plate' || action === 'refit';
export function fortTicks(action: FortAction): number {
  if (action === 'resupply' || action === 'detonate') return TICK_HZ;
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
  gear?: FieldGear[];
  /** Per shop, zero means missing. An expired generator retains its last paid wave. */
  power: number[];
  missing: number;
  /** A personal quote for the closest eligible empty car. */
  offer?: { id: number; generation: number; health: number };
}
