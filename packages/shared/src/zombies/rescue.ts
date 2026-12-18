import { FORT_ACTIONS } from './fortifications';
import { TICK_HZ } from '../constants';
import { Buttons } from '../movement';
import type { InputCommand } from '../input';

export const BLEED_TICKS = 2 * 60 * TICK_HZ;
export const REVIVE_TICKS = 4 * TICK_HZ;
export const RECALL_INTERVAL = 3;
export const RECALL_TICKS = 10 * TICK_HZ;
export const RECALL_SITES = 2;
export const REVIVE_HP = 35;
export const IMMUNITY_TICKS = 2 * TICK_HZ;
export const CARE_REACH = 1.6;
export const CARE_TIMEOUT = 1.5 * TICK_HZ;

export const CARE_ACTIONS = ['revive', 'drag', 'release', 'ping', ...FORT_ACTIONS, 'open', 'recall'] as const;
export type CareAction = typeof CARE_ACTIONS[number];
export type CareTask = Exclude<CareAction, 'release' | 'ping'>;
export const helping = (action: CareAction): boolean => action === 'revive' || action === 'drag';

export interface CareOrder {
  care: CareAction;
  runId: number;
  purchases: number;
  /** Patient id and bleed deadline for rescues. Recalls quote the site ID and wave. Fortifications quote a vehicle, panel or socket and its generation. */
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

export interface RecallSite {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Fallen teammate offered or reserved at this point. Zero while nobody is eligible. */
  player: number;
}

export interface CareState {
  recalls?: RecallSite[];
  patients: Patient[];
  holds: CareHold[];
  protectedUntil: number;
}

/** The walk gait with half stick travel. Apply exactly once, after input quantization on both ends. */
export function dragInput(input: InputCommand): InputCommand {
  const scale = 0.5 / Math.max(1, Math.hypot(input.moveX, input.moveZ));
  return { seq: input.seq, yaw: input.yaw, moveX: input.moveX * scale, moveZ: input.moveZ * scale, buttons: Buttons.Walk };
}

/** Helpers secure the patient while reviving. A drag controls both bodies. */
export function patientInput(input: InputCommand, aid?: CareTask): InputCommand {
  const { seq, yaw, pitch, view, moveX, moveZ, buttons } = input;
  return { seq, yaw, ...(pitch !== undefined ? { pitch } : {}), ...(view !== undefined ? { view } : {}),
    moveX: aid ? 0 : moveX, moveZ: aid ? 0 : moveZ,
    buttons: aid === 'drag' ? 0 : buttons & (Buttons.Fire | Buttons.Reload | Buttons.Aim) };
}
