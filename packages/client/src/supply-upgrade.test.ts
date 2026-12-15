import { describe, expect, it } from 'vitest';
import { SUPPLY_CHANNEL_TICKS, TICK_HZ } from '@game/shared';
import { UpgradeHold } from './supply-upgrade';

describe('Supply upgrade input', () => {
  it('renews a held button twice per second and releases immediately without sending client progress', () => {
    const commands: number[] = [];
    const control = new UpgradeHold((site) => commands.push(site));
    for (let tick = 0; tick < SUPPLY_CHANNEL_TICKS; tick++) control.sample(tick, true, 2, tick > 4);
    expect(commands).toEqual(Array(60).fill(2));
    control.sample(SUPPLY_CHANNEL_TICKS, false, 2, true);
    control.sample(SUPPLY_CHANNEL_TICKS + 1, false, 2, false);
    expect(commands.slice(60)).toEqual([-1]);
  });

  it('shares the renewal deadline with snapshots when draws stall, without starting or reviving a hold', () => {
    const commands: number[] = [];
    const control = new UpgradeHold((site) => commands.push(site));
    control.maintain(0, true, 2);
    expect(commands).toEqual([]);
    control.sample(1, true, 2, false);
    control.maintain(2, true, -1); // Still awaiting confirmation.
    for (let tick = 4; tick <= 2 * TICK_HZ + 4; tick += 2) control.maintain(tick, true, 2);
    control.sample(2 * TICK_HZ + 4, true, 2, true);
    expect(commands).toEqual([2, 2, 2, 2, 2]);
    control.maintain(66, true, -1);
    control.maintain(90, true, 2);
    control.sample(91, true, 2, false);
    expect(commands).toEqual([2, 2, 2, 2, 2, -1]);
    expect(control.needsRelease).toBe(true);
  });

  it('releases between frames even when a confirmation is late', () => {
    const commands: number[] = [];
    const control = new UpgradeHold((site) => commands.push(site));
    control.sample(1, true, 0, false);
    control.maintain(2, false, -1);
    control.maintain(20, false, 0);
    expect(commands).toEqual([0, -1]);
  });

  it('requires a fresh press after the server interrupts or the player leaves the console', () => {
    const commands: number[] = [];
    const control = new UpgradeHold((site) => commands.push(site));
    control.sample(0, true, -1, false);
    control.sample(1, true, 3, false);
    control.sample(2, true, 3, true);
    control.sample(3, true, 3, false);
    control.sample(TICK_HZ, true, 3, false);
    expect(commands).toEqual([3, -1]);
    control.sample(40, false, 3, false);
    control.sample(41, true, 3, false);
    control.sample(42, true, -1, false);
    control.sample(43, true, 4, false);
    expect(commands).toEqual([3, -1, 3, -1]);
  });
});

it('maintains a confirmed rescue across slow frames but never starts one on a snapshot', () => {
  const sent: number[] = [];
  const hold = new UpgradeHold((id) => sent.push(id));
  hold.maintain(0, true, 3);
  expect(sent).toEqual([]);
  hold.sample(1, true, 3, false);
  for (let tick = 2; tick <= 62; tick += 2) hold.maintain(tick, true, 3);
  expect(sent).toEqual([3, 3, 3, 3]);
  hold.maintain(63, false, 3);
  hold.maintain(100, true, 3);
  expect(sent).toEqual([3, 3, 3, 3, -1]);
});
