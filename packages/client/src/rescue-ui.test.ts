import { TICK_HZ } from '@game/shared';
import { expect, it } from 'vitest';
import { infectionWarning } from './rescue-ui';

it('warns from the first bite and tracks the authoritative deadline, pauses and treatment', () => {
  const now = 10 * TICK_HZ;
  expect(infectionWarning(15, 0, now)).toBe('INFECTED 15%  ·  Stable until 50%');
  expect(infectionWarning(45, 0, now)).toContain('Stable');
  expect(infectionWarning(55, now + 90 * TICK_HZ, now)).toContain('1:30');
  expect(infectionWarning(80, 0, now)).toContain('Timer paused');
  expect(infectionWarning(99, now + 1, now)).toContain('0:01');
  expect(infectionWarning(99, now - 1, now)).toContain('0:00');
  expect(infectionWarning(0, 0, now)).toBe('');
});
