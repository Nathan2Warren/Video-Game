import { describe, expect, it, vi } from 'vitest';
import type { InstancedMesh } from 'three/webgpu';
import { carCabin, SOCKETS, TICK_HZ, type Barricade, type ZombieStateMessage } from '@game/shared';
import { buildChoices, buildPrompt } from './fort-choices';
import { firstScrape, FortSound } from './fort-sound';
import { careChoices } from './rescue-ui';
import { shopPower, ZombieForts } from './zombie-forts';

const at = (i: number) => ({ x: SOCKETS[i]!.x - 1, z: SOCKETS[i]!.z, y: 0, yaw: 0, vehicle: 0, vx: 0, vz: 0 });
const piece: Barricade = { ...SOCKETS[4]!, y: 0, socket: 5, id: 11, hp: 90 };
const hit: Barricade = { ...piece, hp: 75, hit: true };
const s = () => ({ phase: 'wave', joined: true, wave: 4, scrap: 120, squad: { runId: 1 },
  fort: { cars: [], missing: 0, power: [0, 0, 0] } } as unknown as ZombieStateMessage);

describe('Harbor fittings', () => {
  it('keeps revive and drag first when a patient and a door share a number', () => {
    const state = s();
    const p = at(3);
    state.care = { patients: [{ id: 11, bleedAt: 900, pingUntil: 0 }], holds: [{ player: 3, target: 11, action: 'repair', endsAt: 88 }],
      backup: false, used: false, protectedUntil: 0, infection: 0, terminalAt: 0 };
    const door = { ...piece, ...SOCKETS[3]!, socket: 4, id: 11, open: true };
    const choices = careChoices(state, 1, p, [{ ...p, id: 11 }], [door]);
    expect(choices.map(q => q.action)).toEqual(['revive', 'drag', 'toggle', 'repair', 'dismantle']);
    expect(buildPrompt({ action: 'toggle', target: 11, generation: 23 }, state, [door]).verb).toBe('close');
  });

  it('quotes the final powered wave, tracks expiry and never offers missing mounts', () => {
    const state = s();
    state.phase = 'breather';
    const list = () => buildChoices(state, at(5), []);
    expect(buildPrompt(list()[0]!, state, [])).toMatchObject({ detail: 'Through wave 6 · 120 scrap · 120 available' });
    state.fort!.power[1] = 6;
    expect(list()).toEqual([]);
    expect(shopPower(state)).toBe(2);
    state.wave = 6;
    expect(shopPower(state)).toBe(0);
    expect(list()).toMatchObject([{ action: 'refuel', generation: 8 }]);
    state.fort!.missing = 1 << 5;
    expect(list()).toEqual([]);
  });

  it('shows a single refit quote after depletion, independent of the spent body buffer', () => {
    const state = s();
    state.fort!.offer = { id: 11, generation: 42, health: 55 };
    state.fort!.cars.push({ id: 11, guard: 0, buffer: 0 });
    const list = buildChoices(state, { ...at(5), x: 30 }, []);
    expect(list).toEqual([{ action: 'refit', target: 11, generation: 42 }]);
    expect(buildPrompt(list[0]!, state, [hit]).detail).toContain('Car 55 HP · 30 scrap');
  });

  it('requires a live first loss, matching identity and an indoor listener within 12 m', () => {
    const l = at(4);
    expect(firstScrape(piece, hit, l)).toBe(true);
    expect(firstScrape(undefined, hit, l)).toBe(false);
    expect(firstScrape(piece, hit, { ...l, x: 22.1 })).toBe(false);
    expect(firstScrape(piece, hit, { ...l, x: 8.5 })).toBe(false);
    expect(firstScrape({ ...piece, id: 10 }, hit, l)).toBe(false);
    expect(firstScrape({ ...piece, hit: true }, hit, l)).toBe(false);
    expect(firstScrape(hit, { ...hit, hp: 90 }, l)).toBe(false);
    expect(firstScrape({ ...piece, id: 12 }, { ...hit, id: 12 }, l)).toBe(true);
  });

  it('keeps the first hit when construction and damage arrive before the next frame', () => {
    const sound = new FortSound();
    const impact = vi.fn();
    const l = at(4);
    sound.update(undefined, 0, 30, l);
    sound.observe(undefined, [], [piece], 31, l, impact);
    sound.observe(undefined, [piece], [hit], 32, l, impact);
    sound.update(undefined, 0, 34, l);
    expect(sound.caption).toContain('Scraping');
    expect(sound.age(hit, 34)).toBeCloseTo(2 / TICK_HZ);
    expect(impact).not.toHaveBeenCalled();
    sound.update(undefined, 0, 32 + 2 * TICK_HZ, l);
    expect(sound.caption).toBe('');
    sound.reset();
    sound.observe(undefined, [], [hit], 110, l, impact);
    sound.update(undefined, 0, 111, l);
    expect(sound.caption).toBe('');
  });

  it('never replays on resume, calls the ordinary impact after repair, and clears captions', () => {
    const sound = new FortSound();
    const impact = vi.fn();
    let previous: Barricade[] = [];
    const show = (p: Barricade, n: number) => {
      sound.observe(undefined, previous, [p], n * TICK_HZ, at(4), impact);
      sound.update(undefined, 0, n * TICK_HZ, at(4));
      previous = [p];
    };
    show(piece, 1);
    show(hit, 2);
    expect(sound.caption).toContain('Scraping');
    expect(sound.age(hit, 2 * TICK_HZ)).toBe(0);
    show({ ...hit, hp: 90 }, 3);
    show(hit, 4);
    expect(sound.caption).toContain('Barrier struck');
    expect(impact).toHaveBeenCalledOnce();
    sound.reset();
    previous = [];
    show(hit, 5);
    expect(sound.caption).toBe('');
    expect(sound.age(hit, 5 * TICK_HZ)).toBe(Infinity);
    sound.update(undefined, 2, 6 * TICK_HZ, at(5));
    expect(sound.caption).toContain('Generator');
    sound.reset();
    expect(sound.caption).toBe('');
  });

  it('batches both shops and moving fittings, then drops all run state', () => {
    const state = s();
    const view = new ZombieForts((car, m) => m.makeTranslation(car.x, car.y, car.z), c => carCabin(c));
    const car = { id: 1555, x: 28, y: 0, z: -250, yaw: 0, wrecked: false };
    state.fort!.power = [5, 6, 5];
    state.fort!.cars.push({ id: car.id, guard: 60, buffer: 40 });
    expect(view.begin(state)).toBe(true);
    view.draw(state, [piece], [car], undefined, at(4), 1);
    expect(view.mask).toBe(7);
    expect(view.group.children).toHaveLength(3);
    const batch = view.group.getObjectByName('Harbor fittings') as InstancedMesh;
    const full = batch.count;
    expect(full).toBeGreaterThan(100);
    state.fort!.cars[0]!.guard = 0;
    view.draw(state, [hit], [car], undefined, at(4), 2);
    expect(batch.count).toBeLessThan(full);
    expect(view.begin({ ...state, phase: 'over' })).toBe(false);
    expect(view.group.visible).toBe(false);
    expect(view.mask).toBe(0);
    view.dispose();
  });
});
