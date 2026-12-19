import { describe, expect, it, vi } from 'vitest';
import { Matrix4, Vector3, Vector4, type InstancedMesh } from 'three/webgpu';
import {
  BARRICADE_HEIGHT, carCabin, GEAR_KINDS, GEAR_LIMIT, GEAR_USES, gearSite, SOCKETS, TICK_HZ,
  type Barricade, type FieldGear, type GearKind, type ZombieStateMessage,
} from '@game/shared';
import { buildChoices, buildPrompt } from './fort-choices';
import { firstScrape, FortSound } from './fort-sound';
import { careChoices } from './rescue-ui';
import { shopPower, ZombieForts } from './zombie-forts';

const at = (i: number) => ({ x: SOCKETS[i]!.x - 1, z: SOCKETS[i]!.z, y: 0, yaw: 0, vehicle: 0, vx: 0, vz: 0 });
const piece: Barricade = { ...SOCKETS[4]!, y: 0, socket: 5, id: 11, hp: 90 };
const hit: Barricade = { ...piece, hp: 75, hit: true };
const s = () => ({ phase: 'wave', joined: true, wave: 4, scrap: 120, squad: { runId: 1 },
  fort: { cars: [], missing: 0, power: [0, 0, 0] } } as unknown as ZombieStateMessage);

describe('Installed field gear', () => {
  const item = (kind: GearKind, id = 1): FieldGear => ({
    kind, id, x: 5, y: 0, z: 5, yaw: 0, owner: 1, panel: kind === 'electric' ? 1 : 0,
    remaining: GEAR_USES[kind], packed: false,
  });
  it('only signals an unpacked decoy while the listener is in range', () => {
    const sound = new FortSound();
    const speaker = item('speaker');
    const l = { ...at(0), x: 6, z: 5 };
    sound.update(undefined, 0, 1, l, [speaker]);
    expect(sound.caption).toContain('Decoy');
    sound.update(undefined, 0, 2, l, [{ ...speaker, packed: true }]);
    expect(sound.caption).toBe('');
    sound.update(undefined, 0, 3, { ...l, x: 35 }, [speaker]);
    expect(sound.caption).toBe('');
    sound.reset();
  });
  const position = (mesh: InstancedMesh, i: number) => {
    const pose = new Matrix4();
    mesh.getMatrixAt(i, pose);
    return new Vector3().setFromMatrixPosition(pose);
  };
  const setup = (...gear: FieldGear[]) => {
    const state = s();
    state.fort!.gear = gear;
    const view = new ZombieForts((car, m) => m.makeTranslation(car.x, car.y, car.z), c => carCabin(c));
    view.begin(state);
    const panels: Barricade[] = [];
    const at = { x: 0, z: 0 };
    const banks = new Vector4(1, 1, 1, 1);
    const draw = (site?: ReturnType<typeof gearSite>) => view.draw(state, panels, [], undefined, at, 1, banks, site);
    const lamps = () => view.group.getObjectByName('Refuge lamps') as InstancedMesh;
    return { view, draw, panels, gear, at, banks, lamps };
  };

  it('warns of the nearest tripped wire with distance and a bearing, even with audio off', () => {
    const sound = new FortSound();
    const wire = item('tripwire', 21);
    const listener = { ...at(0), x: 8, z: 5 };
    sound.update(undefined, 0, 1, listener, [wire]);
    expect(sound.caption).toBe('');
    wire.remaining = 1;
    sound.update(undefined, 0, 2, listener, [wire]);
    expect(sound.caption).toContain(' Tripwire #21 · 3 m');
    sound.update(undefined, 0, 3, listener, []);
    expect(sound.caption).toBe('');
    sound.reset();
  });

  it.each(['spikeWall', 'shockBars', 'flameTrap', 'ceilingTurret', 'tripwire', 'oil', 'climbSpikes'] as const)(
    'renders %s in the existing batches and clears it on removal', kind => {
      const mounted = kind === 'shockBars' || kind === 'spikeWall';
      const trap = { ...item(kind), panel: mounted ? 11 : 0 };
      const { view, draw, gear, panels } = setup(trap);
      // The actual window is out of view, so the local panel mock cannot draw the wall itself.
      if (mounted) panels.push({ ...piece, x: 5, z: 5 });
      draw();
      expect(view.group.visible).toBe(true);
      expect(view.group.children.length).toBeLessThanOrEqual(2);
      for (const child of view.group.children) {
        const batch = child as InstancedMesh;
        expect(batch.count).toBeLessThanOrEqual(batch.name === 'Refuge lamps' ? 11 : 28);
        for (let i = 0; i < batch.count; i++) {
          const p = position(batch, i);
          expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
          if (kind === 'ceilingTurret') expect(p.y).toBeLessThan(0);
        }
      }
      if (mounted) panels.length = 0;
      else gear.length = 0;
      draw();
      expect(view.group.visible).toBe(false);
      view.dispose();
    });

  it('caches poses and gauge levels but removes packed or distant units immediately', () => {
    const { view, draw, gear, at, lamps } = setup(item('turret'));
    draw();
    const batch = lamps();
    const original = batch.instanceMatrix.version;
    const n = batch.count;
    gear[0] = { ...gear[0]!, remaining: GEAR_USES.turret - 1 };
    draw();
    expect(batch.instanceMatrix.version).toBe(original);
    gear[0].remaining = 1;
    draw();
    expect(batch.count).toBeLessThan(n);
    gear[0].packed = true;
    draw();
    expect(view.group.visible).toBe(false);
    gear[0] = { ...item('turret', 2), x: 80 };
    draw();
    expect(view.group.visible).toBe(false);
    at.x = 80;
    draw();
    expect(position(batch, 0).x).toBeCloseTo(80);
    view.dispose();
  });

  it('attaches the arc above its matching live portable panel only', () => {
    const { view, draw, panels, lamps } = setup(item('electric'));
    const panel = { id: 1, x: 3, y: 2, z: 5, yaw: Math.PI / 2, hp: 100 };
    for (const invalid of [{ ...panel, id: 2 }, { ...panel, socket: 1 }, { ...panel, hp: 0 }]) {
      panels[0] = invalid;
      draw();
      expect(view.group.visible).toBe(false);
    }
    panels[0] = panel;
    draw();
    const batch = lamps();
    expect(batch.count).toBeGreaterThan(2);
    for (let i = 0; i < batch.count; i++) {
      const p = position(batch, i);
      expect(p.y).toBeGreaterThan(panel.y + BARRICADE_HEIGHT);
      expect(p.x).toBeCloseTo(panel.x);
    }
    panels.length = 0;
    draw();
    expect(view.group.visible).toBe(false);
    view.dispose();
  });

  it('lights only unpowered districts, projecting forward with no extra lights, even with a full squad kit', () => {
    const { view, draw, banks, gear, panels } = setup(...GEAR_KINDS.slice(0, GEAR_LIMIT - 4).map((k, i) => item(k, i + 1)),
      { ...item('spotlight', 9), x: -3, yaw: Math.PI / 2 }, item('spotlight', 10), item('wire', 11), item('wire', 12));
    expect(gear).toHaveLength(GEAR_LIMIT);
    panels.push({ id: 1, x: 3, y: 0, z: 2, yaw: 0, hp: 120 });
    draw();
    expect(view.group.children).toHaveLength(2);
    banks.z = 0;
    draw();
    const pool = view.group.children[2] as InstancedMesh;
    expect(pool.count).toBe(2);
    const p = position(pool, 0);
    expect(p.x).toBeLessThan(-3);
    expect(p.z).toBeCloseTo(5);
    banks.w = 0;
    draw();
    expect(pool.count).toBe(6);
    expect(position(pool, 0).z).toBeLessThan(5);
    expect(view.group.children).toHaveLength(3);
    expect(view.group.children.every(c => c.type === 'Mesh')).toBe(true);
    banks.set(1, 1, 1, 1);
    draw();
    expect(pool.visible).toBe(false);
    view.dispose();
  });

  it('previews a moving footprint without installing a model or lighting the ground', () => {
    const { view, draw, banks, lamps } = setup();
    banks.set(0, 0, 0, 0);
    const site = gearSite('spotlight', item('spotlight'), 0);
    draw(site);
    expect(view.group.children).toHaveLength(1);
    const batch = lamps();
    const before = position(batch, 0);
    site.x += 2;
    draw(site);
    expect(position(batch, 0).x - before.x).toBeCloseTo(2);
    draw();
    expect(view.group.visible).toBe(false);
    view.dispose();
  });
});

describe('Harbor fittings', () => {
  it('keeps revive and drag first when a patient and a door share a number', () => {
    const state = s();
    const p = at(3);
    state.care = { patients: [{ id: 11, bleedAt: 900, pingUntil: 0 }], holds: [{ player: 3, target: 11, action: 'repair', endsAt: 88 }],
      protectedUntil: 0 };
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
