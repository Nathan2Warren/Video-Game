import { Buttons } from '../movement';
import type { InputCommand } from '../input';
import type { InfectedRole } from '../net/infected-codec';
import { bruteWave } from './rules';

/** Order is also the network id. Both the field guide and wave simulation use this roster. */
export const INFECTED_TYPES = {
  ordinary: { name: 'Infected', tip: 'Closes on the nearest survivor.' },
  reeler: { name: 'Reeler', tip: 'A taut cord pulls you out of position.' },
  vault: { name: 'Vault', tip: 'Crouches briefly before leaping and pinning.' },
  bloom: { name: 'Bloom', tip: 'A burst marks you for the horde.' },
  seep: { name: 'Seep', tip: 'Step out of the warning circle before the pool forms.' },
  hitch: { name: 'Hitch', tip: 'Latches on and steers a survivor.' },
  ram: { name: 'Ram', tip: 'Sidestep its straight rush or get carried away.' },
  sleeper: { name: 'Sleeper', tip: 'Dormant until disturbed. Its rage is short and fast.' },
  drifter: { name: 'Drifter', tip: 'Roams before a sudden sprint.' },
  brute: { name: 'Brute', tip: 'The heavy wave leader stomps in a wide circle.' },
  cinder: { name: 'Cinder', tip: 'Sealed gear keeps it from burning.' },
  rattle: { name: 'Rattle', tip: 'Its calls rally the nearby horde.' },
  mire: { name: 'Mire', tip: 'Crawls and splashes mud at close range.' },
  muffler: { name: 'Muffler', tip: 'Ignores calls and marks, pursuing the nearest survivor.' },
  guard: { name: 'Guard', tip: 'Front plating absorbs most direct hits.' },
  courier: { name: 'Courier', tip: 'Flees at first and carries 25 extra scrap.' },
  collector: { name: 'Collector', tip: 'Rare carrier with 50 extra scrap under its plating.' },
} as const;

export type InfectedStrain = keyof typeof INFECTED_TYPES;
export const INFECTED_STRAINS = Object.keys(INFECTED_TYPES) as InfectedStrain[];
const SPECIALISTS = ['vault', 'bloom', 'reeler', 'seep', 'hitch', 'ram', 'sleeper', 'drifter'] as const;
const UNCOMMON = ['rattle', 'mire', 'cinder', 'courier', 'muffler', 'guard'] as const;

/** Slot counts successful street spawns only. No extra bodies or extra turns. */
export function infectedStrain(wave: number, slot: number): InfectedStrain {
  if (wave < 2) return 'ordinary';
  if (slot === 0 && bruteWave(wave)) return 'brute';
  if (wave % 6 === 0 && slot === 1) return 'collector';
  const index = (wave - 2) * 2 + Math.floor(slot / 5);
  if (slot % 5 === 0) return SPECIALISTS[index % SPECIALISTS.length]!;
  if (slot % 5 === 2) return UNCOMMON[index % UNCOMMON.length]!;
  return 'ordinary';
}

/** A hold changes movement only. Players can still aim and act, including to escape on their own. */
export function infectedInput(input: InputCommand, role: InfectedRole, tick: number): InputCommand {
  const { action, until, aim } = role;
  if (tick >= until || !(action === 'pin' || action === 'pull' || action === 'ride' || action === 'carry')) return input;
  const direction = aim - input.yaw + (action === 'ride' ? 1.1 * Math.sin((until - tick) * 0.16) : 0);
  const buttons = input.buttons & ~(Buttons.Sprint | Buttons.Walk | Buttons.Jump);
  return {
    ...input,
    moveX: action === 'pin' ? 0 : -Math.sin(direction),
    moveZ: action === 'pin' ? 0 : -Math.cos(direction),
    buttons: action === 'carry' ? buttons | Buttons.Sprint : buttons,
  };
}
