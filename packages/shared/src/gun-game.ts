import { Weapon, weaponBit } from './combat';
import { TICK_HZ } from './constants';
import { Buttons } from './movement';
import { SELECT_PREVIOUS, type InputCommand } from './input';

export const LADDER = [Weapon.Sidearm, Weapon.Smg, Weapon.Shotgun, Weapon.Carbine, Weapon.Lmg, Weapon.Rifle, Weapon.Launcher, Weapon.Flamethrower, Weapon.Knife] as const;
export const STAGE_NAMES = ['Sidearm', 'SMG', 'Shotgun', 'Carbine', 'LMG', 'Sniper', 'RPG', 'Flamethrower', 'Knife'] as const;
export const GUN_TIME = {
  countdown: 5 * TICK_HZ, live: 360 * TICK_HZ, paused: 30 * TICK_HZ, results: 10 * TICK_HZ,
  respawn: 2 * TICK_HZ, shield: 1.5 * TICK_HZ,
} as const;

export const stageItem = (stage: number): number => LADDER[stage - 1]!;
export const stageMask = (stage: number): number => weaponBit(stageItem(stage)) | weaponBit(Weapon.Knife);

// Keep all four Lantern Point blocks inside, including both estates and their courts.
// Stop on dry land before the docks and bridge. The barriers and minimap use the same limits as movement.
const west = -68, east = 66, north = -490, south = -378;
export const ARENA_EDGE = [[west, north], [east, north], [east, south], [west, south]] as const;
export const inArena = (x: number, z: number): boolean => x >= west && x <= east && z >= north && z <= south;

const ARENA_BUTTONS = Buttons.Sprint | Buttons.Walk | Buttons.Jump | Buttons.Crouch | Buttons.Prone |
  Buttons.Aim | Buttons.Sights | Buttons.Fire | Buttons.Reload | Buttons.Switch;

export function arenaInput(input: InputCommand, stage: number, live: boolean): InputCommand {
  const { select, ...rest } = input;
  const out: InputCommand = { ...rest, buttons: input.buttons & ARENA_BUTTONS };
  if (!live) out.buttons &= ~Buttons.Fire;
  const item = stageItem(stage);
  if (select === SELECT_PREVIOUS || (input.buttons & Buttons.Switch)) {
    // Keep the toggle relative until the server applies it. Two presses can precede the next snapshot.
    out.select = SELECT_PREVIOUS;
  } else if (select === item || select === Weapon.Knife) out.select = select;
  out.buttons &= ~Buttons.Switch;
  return out;
}
