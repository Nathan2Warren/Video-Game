import { TICK_HZ } from '../constants';
import { ARMORED_TRUCK_ID_BASE, ARMORED_TRUCK_IDS } from '../vehicle';

export const CROSSING_VAN = ARMORED_TRUCK_ID_BASE + ARMORED_TRUCK_IDS - 1;
export const MECHANIC = { x: -30, y: 0, z: -264 };
export const VAN_START = { x: -28, y: 0, z: -264 };
export const PICKUP = { x: 0, y: 0, z: -50 };
export const BACKUP_PICKUP = { x: 30, y: 0, z: -216 };
export const LIFT_BOOTH = { x: 7, y: 0, z: -156 };
export const CROSSING_RADIUS = 6;
export const CROSSING_HOLD = 2 * TICK_HZ;
export const DELAY_COST = 100;
export const JOBS = ['quiet', 'waiting', 'follow', 'stay', 'riding', 'safe', 'lost', 'missed'] as const;
export const ROUTES = ['south', 'plaza', 'gone', 'evacuated'] as const;
export const CROSSING_COMMANDS = ['help', 'follow', 'wait', 'board', 'exit', 'delay', 'leave', 'cancel', 'release'] as const;

export type CrossingCommand = typeof CROSSING_COMMANDS[number];
export interface CrossingOrder {
  crossing: CrossingCommand;
  renew: boolean;
  runId: number;
  wave: number;
  purchases: number;
}
export interface CrossingMember {
  id: number;
  inside: boolean;
  patient: boolean;
  away: boolean;
  vote: boolean;
}
export interface CrossingState {
  job: typeof JOBS[number];
  route: typeof ROUTES[number];
  leader: number;
  seat: number;
  van: boolean;
  booth: boolean;
  delayed: boolean;
  roadblock: number;
  impact: number;
  action: CrossingCommand | null;
  endsAt: number;
  members: CrossingMember[];
}
