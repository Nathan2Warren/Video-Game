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
export const EXPOSURE_TICKS = 2 * TICK_HZ;
export const FIRST_BITE = 15;
export const REPEAT_BITE = 10;
export const CARE_TIMEOUT = 1.5 * TICK_HZ;
export const PHARMACY = { x: 21.15, y: 0, z: -249.35 };
export const PLAZA_MEDIC = { x: 19.25, y: 0, z: -208.15 };

export const CARE_ACTIONS = ['revive', 'drag', 'cabinet', 'backup', 'emergency', 'release', 'ping', ...FORT_ACTIONS, 'open'] as const;
export type CareAction = typeof CARE_ACTIONS[number];
export type CareTask = Exclude<CareAction, 'release' | 'ping'>;
export const helping = (action: CareAction): boolean => action === 'revive' || action === 'drag';

export interface CareOrder {
  care: CareAction;
  runId: number;
  purchases: number;
  /** Patient id and bleed deadline for rescues. Zero and the quoted wave for medicine. Fortifications quote a vehicle, panel or socket and its generation. */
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
  /** Only the recipient's health details travel with the squad state. */
  infection: number;
  terminalAt: number;
  used: boolean;
  protectedUntil: number;
}

/** The walk gait with half stick travel. Apply exactly once, after input quantization on both ends. */
export function dragInput(input: InputCommand): InputCommand {
  const scale = 0.5 / Math.max(1, Math.hypot(input.moveX, input.moveZ));
  return { seq: input.seq, yaw: input.yaw, moveX: input.moveX * scale, moveZ: input.moveZ * scale, buttons: Buttons.Walk };
}
