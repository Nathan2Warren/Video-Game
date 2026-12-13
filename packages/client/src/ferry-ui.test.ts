import { describe, it, expect } from 'vitest';
import { FERRY_DOCKS, MessageType, TICK_HZ } from '@game/shared';
import { atFerryDeck, ferryPrompt, FerryPassage } from './ferry-ui';

const ferry = { type: MessageType.FerryTrip, from: 0, to: 2, arriveTick: 90 } as const;
const onFoot = { vehicle: 0, y: 0, health: 100 };
const landing = { ...FERRY_DOCKS[2]!.arrival, ...onFoot };
const at = { ...FERRY_DOCKS[0]!.boarding[0], ...onFoot };

describe('water taxi', () => {
  it('keeps portrait controls available on all four arrival walkways and boarding circles only on foot', () => {
    for (const d of FERRY_DOCKS) {
      for (const pose of [d.arrival, ...d.boarding]) expect(atFerryDeck({ ...pose, ...onFoot })).toBe(true);
      expect(atFerryDeck({ ...d.arrival, ...onFoot, vehicle: 2 })).toBe(false);
      expect(atFerryDeck({ ...d.berth, ...onFoot })).toBe(false);
    }
  });

  it('offers each route for both inputs and counts down to the next departure', () => {
    for (const dock of FERRY_DOCKS) {
      const labels = dock.zone ? ['Ferry to Isla Larga', 'Ferry to the city'] : ['Ferry to Miami Beach', 'Ferry to Downtown Miami'];
      for (const [i, spot] of dock.boarding.entries()) {
        const p = { ...spot, ...onFoot };
        expect(ferryPrompt(p, false, 0)).toBe('Press E: ' + labels[i]);
        expect(ferryPrompt(p, true, -1)).toBe('Tap ENTER: ' + labels[i]);
        expect(ferryPrompt(p, true, 1)).toBe('Next water taxi in 1 s');
        expect(ferryPrompt({ ...p, vehicle: 7 }, true, 0)).toBeNull();
      }
    }
  });

  it('waits for an authoritative landing AND resident Miami physics, then resets prediction once', () => {
    const f = new FerryPassage();
    f.begin(ferry, 0);
    expect(f.snapshot(at, 89)).toBe(false);
    expect(f.update(600, true)).toBe(true);
    expect(f.snapshot(landing, 90)).toBe(true);
    expect(f.snapshot(landing, 91)).toBe(false);
    expect(f.next).toBe(90 + 60 * TICK_HZ);
    expect(f.update(850, false)).toBe(true);
    expect(f.update(900, true)).toBe(false);
  });

  it('resets prediction on a late landing even if the blackout timed out', () => {
    const f = new FerryPassage();
    f.begin(ferry, 0);
    expect(f.update(10000, false)).toBe(false);
    expect(f.snapshot(landing, 375)).toBe(true);
    expect(f.next).toBe(375 + 60 * TICK_HZ);
  });

  it('cancels when pulled away or dead, bounds the blackout and keeps the 400 ms fade', () => {
    const f = new FerryPassage();
    for (const p of [{ ...at, x: at.x + 3 }, { ...at, health: 0 }]) {
      f.begin(ferry, 0);
      f.snapshot(p, 80);
      expect(f.update(100, false)).toBe(false);
      expect(f.next).toBe(0);
    }
    f.begin(ferry, 0);
    f.snapshot(landing, 90);
    expect(f.update(399, true)).toBe(true);
    expect(f.update(9999, false)).toBe(true);
    expect(f.update(10000, false)).toBe(false);
  });
});
