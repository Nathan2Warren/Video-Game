import { afterEach, expect, it, vi } from 'vitest';
import {
  Buttons, CARE_REACH, FORT_COST, GEAR_KINDS, GEAR_LIMIT, GEAR_USES, TICK_HZ, ZombieNotice,
  type CareOrder, type FieldGear, type GearKind, type ZombieStateMessage,
} from '@game/shared';
import { gearChoice, gearPrompt, kitOffer } from './field-equipment';
import { careChoices, RescueUi } from './rescue-ui';

const p = { x: 40, y: 0, z: -190, yaw: 0, vx: 0, vz: 0, vehicle: 0 };
const item = (kind: GearKind, id: number, packed = false): FieldGear => ({
  ...p, id, kind, owner: 7, panel: 0, remaining: GEAR_USES[kind], packed,
});
const state = (...gear: FieldGear[]) => ({
  phase: 'wave', wave: 2, joined: true, scrap: 120, squad: { runId: 4, purchases: 8 }, noticeSeq: 0,
  fort: { cars: [], missing: 0, power: [0, 0, 0], gear },
} as unknown as ZombieStateMessage);

it('quotes every kit, counts packed items toward both limits and redeploys the quoted id for free', () => {
  for (const kind of GEAR_KINDS) {
    const cost = FORT_COST[kind];
    expect(kitOffer({ ...state(), scrap: cost - 1 }, kind).disabled).toBe(true);
    expect(kitOffer({ ...state(), scrap: cost }, kind)).toMatchObject({ price: cost, disabled: false });
    expect(gearPrompt(kind, 1, state()).detail).toContain(cost + ' scrap');
  }
  const s = state({ ...item('turret', 2, true), remaining: 13 }, item('turret', 3));
  expect(kitOffer(s, 'turret').disabled).toBe(true);
  expect(kitOffer(state(...Array.from({ length: GEAR_LIMIT }, (_, i) => item('wire', i + 1, true))), 'speaker').disabled).toBe(true);
  const deploy = { action: 'deploy', kind: 'turret', target: 2, runId: 4 } as const;
  expect(gearChoice(deploy, { ...s, scrap: 0 }, p, [])).toEqual({ action: 'deploy', target: 2, generation: 2 });
  expect(gearPrompt('deploy', 2, s).detail).toContain('13/60 left · Free');
  expect(gearChoice({ ...deploy, target: 3 }, s, p, [])).toBeUndefined();
});

it('leaves normal Use and existing actions first, offering only nearby unpacked gear outside Last Crossing', () => {
  const s = state(item('ammoBox', 4), item('turret', 5, true), item('remote', 6), { ...item('wire', 7), y: CARE_REACH + 1 });
  const actions = () => careChoices(s, 1, p, []).map(c => c.action);
  expect(actions()).toEqual(['site', 'resupply', 'pack']);
  s.care = { patients: [{ id: 4, bleedAt: 600, pingUntil: 0 }], holds: [], infection: 0, terminalAt: 0, used: false, backup: false, protectedUntil: 0 };
  expect(careChoices(s, 1, p, [{ ...p, id: 4 }]).map(c => c.action)).toEqual(['revive', 'drag', 'resupply', 'pack']);
  s.crossing = { job: 'waiting' } as NonNullable<ZombieStateMessage['crossing']>;
  expect(actions()).toEqual([]);
  expect(kitOffer(s, 'turret').disabled).toBe(true);
});

afterEach(() => vi.unstubAllGlobals());

/** Exercise the real hold and renewal code with keyboard and captured touch input. */
function controls(s: ZombieStateMessage, touch = false) {
  const buttons: HTMLButtonElement[] = [];
  const element = (name = '') => {
    const el = { append() {}, remove() {}, setPointerCapture() {}, classList: { toggle() {} } } as unknown as HTMLButtonElement;
    if (name === 'button') buttons.push(el);
    return el;
  };
  vi.stubGlobal('document', { head: element(), body: element(), createElement: element, createTextNode: () => ({ data: '' }) });
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  const sent: CareOrder[] = [];
  const ui = new RescueUi(touch, { next: 'Next', build: {} } as ConstructorParameters<typeof RescueUi>[1], q => sent.push(q));
  const sample = (held = false) => {
    const input = { seq: 1, yaw: 0, moveX: 0, moveZ: 0, buttons: held ? Buttons.Use : 0 };
    ui.sample(s, 1, p, 1, input, held, false);
    return input.buttons;
  };
  const event = { pointerId: 2, preventDefault() {}, stopPropagation() {} } as PointerEvent;
  return { ui, sent, sample, touchStart: () => buttons[0]!.onpointerdown!(event),
    touchEnd: () => buttons[0]!.onpointerup!(event), cycle: () => buttons[1]!.onclick!({} as PointerEvent) };
}

it('never spends on selection, requires a fresh press, renews once and disarms after confirmation', () => {
  const s = state();
  const { ui, sample, sent } = controls(s);
  ui.armGear({ action: 'turret', kind: 'turret', target: 1, runId: 4 });
  expect(ui.placement).toBe('turret');
  expect(sample(true)).toBe(0);
  expect(sent).toEqual([]);
  sample();
  sample(true);
  expect(sent).toEqual([{ care: 'turret', target: 1, generation: 1, renew: false, runId: 4, purchases: 8 }]);
  s.care = { patients: [], holds: [{ player: 1, action: 'turret', target: 1, endsAt: 61 }],
    infection: 0, terminalAt: 0, used: false, backup: false, protectedUntil: 0 };
  ui.renew(s, 1, TICK_HZ, true, false);
  expect(sent[1]).toEqual({ ...sent[0], renew: true });
  s.care.holds = [];
  s.notice = ZombieNotice.Deployed;
  s.noticeSeq++;
  sample(true);
  expect(ui.placement).toBeUndefined();
  sample();
  expect(sample(true)).toBe(Buttons.Use);
  expect(sent.filter(q => q.care === 'turret')).toHaveLength(2);
  ui.dispose();
});

it('requires touch confirmation for a teammate’s remote and never retargets a stale or cancelled selection', () => {
  const s = state({ ...item('remote', 9), x: 500 }, item('remote', 10));
  const { ui, sent, sample, touchStart, touchEnd, cycle } = controls(s, true);
  const remote = { action: 'detonate', kind: 'remote', target: 9, runId: 4 } as const;
  expect(gearChoice(remote, { ...s, phase: 'breather' }, p, [])).toBeUndefined();
  ui.armGear(remote);
  sample();
  cycle();
  sample();
  expect(sample(true)).toBe(Buttons.Use);
  ui.armGear(remote);
  sample();
  expect(sent).toEqual([]);
  touchStart();
  sample();
  expect(sent[0]).toMatchObject({ care: 'detonate', target: 9, generation: 9, renew: false });
  touchEnd();
  sample();
  expect(sent[1]?.care).toBe('release');
  s.fort!.gear!.shift();
  sample();
  sample(true);
  expect(sent).toHaveLength(2);
  ui.dispose();
});

it('highlights only an eligible portable panel and cancels a selection on a new run', () => {
  const s = state({ ...item('electric', 1), panel: 3 });
  const { ui, sample, sent } = controls(s);
  const panel = { ...p, hp: 100, id: 8, z: p.z - 1 };
  ui.armGear({ action: 'electric', kind: 'electric', target: 1, runId: 4 });
  ui.setPanels([{ ...panel, id: 3 }, { ...panel, id: 4, socket: 1 }, { ...panel, z: p.z - 3 }]);
  sample();
  expect(ui.electricTarget).toBeUndefined();
  ui.setPanels([panel]);
  sample();
  expect(ui.electricTarget).toBe(8);
  sample(true);
  expect(sent[0]).toMatchObject({ care: 'electric', target: 8, generation: 8 });
  s.squad.runId++;
  sample(true);
  expect(ui.electricTarget).toBeUndefined();
  expect(sent).toHaveLength(1);
  ui.dispose();
});
