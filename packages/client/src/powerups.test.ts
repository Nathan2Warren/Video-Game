import { expect, it } from 'vitest';
import { POWER_KINDS, POWER_LABELS, POWER_LIFETIME, TICK_HZ, type PowerPickup } from '@game/shared';
import { pickupHint } from './powerups';

const player = { x: 0, y: 0, z: 0, vehicle: 0 };
const now = 9413;
const drop: PowerPickup = { id: 1, kind: 'infinite', x: 0, y: 0, z: -5, expiresAt: now + POWER_LIFETIME };

it('names each power and shows the time left using the server deadline', () => {
  for (const kind of POWER_KINDS) {
    expect(pickupHint({ ...drop, kind }, player, now, 0)).toBe('↑ ' + POWER_LABELS[kind] + ' · Walk over · 5 m · 15s');
  }
  expect(pickupHint(drop, player, drop.expiresAt - TICK_HZ, Math.PI)).toMatch(/^↓ .*1s$/);
  expect(pickupHint(drop, player, drop.expiresAt - 0.1, 0)).toMatch(/1s$/);
  expect(pickupHint(drop, player, drop.expiresAt, 0)).toBe('');
  expect(pickupHint(drop, player, drop.expiresAt + 100, 0)).toBe('');
});

it('guides nearby players on foot, across floors and out of a vehicle', () => {
  expect(pickupHint(drop, { ...player, vehicle: 13 }, now, 0)).toContain('Exit to collect');
  expect(pickupHint(drop, { ...player, y: 3 }, now, 0)).toContain('Below');
  expect(pickupHint(drop, { ...player, y: -4 }, now, 0)).toContain('Above');
  expect(pickupHint(drop, { ...player, z: 20 }, now, 0)).toContain('25 m');
  expect(pickupHint(drop, { ...player, z: 20.1 }, now, 0)).toBe('');
});
