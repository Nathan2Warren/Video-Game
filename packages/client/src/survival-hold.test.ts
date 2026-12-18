import { describe, expect, it } from 'vitest';
import { CARE_ACTIONS, CROSSING_COMMANDS, DROP_OPEN, RECALL_TICKS, REVIVE_TICKS, SUPPLY_CHANNEL_TICKS, TICK_HZ } from '@game/shared';
import { careTone, CROSSING_HOLD, crossingTone, drawHold, setHoldTone } from './survival-hold';

describe('Survival action prompts', () => {
  it('only colors timed actions and clears the old color when cycling to a tap or drag', () => {
    const button = { dataset: {} } as HTMLButtonElement;
    expect(CARE_ACTIONS.filter(a => !careTone(a))).toEqual(['drag', 'release', 'ping', 'toggle']);
    for (const task of ['blocked', 'site', 'barricade']) expect(careTone(task)).toBeUndefined();
    for (const [action, tone] of [
      ['revive', 'revive'], ['recall', 'recall'], ['open', 'drop'], ['generator', 'build'], ['guards', 'build'],
      ['ammoBox', 'ammo'], ['resupply', 'ammo'], ['detonate', 'detonate'],
    ] as const) {
      setHoldTone(button, careTone(action));
      expect(button.dataset.hold).toBe(tone);
      setHoldTone(button, careTone('drag'));
      expect(button.dataset.hold).toBeUndefined();
    }
  });

  it('separates the ferry vote from the mechanic and lift, leaving cancel instant', () => {
    expect(CROSSING_HOLD).toBe(2 * TICK_HZ);
    expect(CROSSING_COMMANDS.filter(a => !crossingTone(a))).toEqual(['cancel', 'release']);
    expect(crossingTone('delay')).toBe('mechanic');
    expect(crossingTone('help')).toBe('mechanic');
    expect(crossingTone('leave')).toBe('ferry');
  });

  it('shows acknowledged progress in server ticks and hides it after interruption', () => {
    const meter = { hidden: false, position: -1 } as HTMLProgressElement;
    for (const duration of [TICK_HZ, CROSSING_HOLD, REVIVE_TICKS, RECALL_TICKS, DROP_OPEN, SUPPLY_CHANNEL_TICKS]) {
      const end = 4000;
      drawHold(meter, 'Action', end, end - duration - 2, duration);
      expect(meter).toMatchObject({ hidden: false, ariaLabel: 'Action', value: 0, max: duration });
      drawHold(meter, 'Action', end, end - duration / 2, duration);
      expect(meter.value).toBe(duration / 2);
      drawHold(meter, 'Action', end, end + 2, duration);
      expect(meter.value).toBe(duration);
      drawHold(meter, 'Action', undefined, end, duration);
      expect(meter.hidden).toBe(true);
      drawHold(meter, 'Action', 0, end, duration);
      expect(meter.hidden).toBe(true);
    }
  });
});
