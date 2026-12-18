import { FORT_ACTIONS } from './fortifications';
import { TICK_HZ } from '../constants';
import { Buttons } from '../movement';
import type { InputCommand } from '../input';

export const BLEED_TICKS = 30 * TICK_HZ;
export const REVIVE_TICKS = 4 * TICK_HZ;
export const REVIVE_HP = 35;
export const IMMUNITY_TICKS = 2 * TICK_HZ;
export const CARE_REACH = 1.6;
export const TREAT_TICKS = 2 * TICK_HZ;
export const TREAT_COST = 60;
export const PASSIVE_INFECTION_THRESHOLD = 50;
export const EXPOSURE_TICKS = 2 * TICK_HZ;
export const FIRST_BITE = 15;
export const REPEAT_BITE = 10;
export const CARE_TIMEOUT = 1.5 * TICK_HZ;
export const PHARMACY = { x: 21.15, y: 0, z: -249.35 };
export const PLAZA_MEDIC = { x: 19.25, y: 0, z: -208.15 };

export const CARE_ACTIONS = ['revive', 'drag', 'cabinet', 'backup', 'emergency', 'release', 'ping', ...FORT_ACTIONS, 'open', 'inject'] as const;
export type CareAction = typeof CARE_ACTIONS[number];
export type CareTask = Exclude<CareAction, 'release' | 'ping'>;
export const helping = (action: CareAction): boolean => action === 'revive' || action === 'drag';

export interface CareOrder {
  care: CareAction;
  runId: number;
  purchases: number;
  /** Patient id and bleed deadline for rescues. Injections quote the recipient and wave. Fixed medicine uses zero and the wave. Fortifications quote a vehicle, panel or socket and its generation. */
  target: number;
  generation: number;
  renew: boolean;
}

export interface Patient {
  id: number;
  bleedAt: number;
  pingUntil: number;
}
export interface CareHold {
  player: number;
  action: CareTask;
  target: number;
  endsAt: number;
}

export interface CareState {
  patients: Patient[];
  holds: CareHold[];
  backup: boolean;
  /** Standing infected teammates who can receive a dose. Percentages remain private. */
  infectedPeers?: number[];
  /** True after using the free cabinet or fallback treatment this wave. */
  cabinetUsed?: boolean;
  infection: number;
  terminalAt: number;
  /** Whether this player spent their portable antidote this wave. */
  used: boolean;
  protectedUntil: number;
}

/** The walk gait with half stick travel. Apply exactly once, after input quantization on both ends. */
export function dragInput(input: InputCommand): InputCommand {
  const scale = 0.5 / Math.max(1, Math.hypot(input.moveX, input.moveZ));
  return { seq: input.seq, yaw: input.yaw, moveX: input.moveX * scale, moveZ: input.moveZ * scale, buttons: Buttons.Walk };
}
