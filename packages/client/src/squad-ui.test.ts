import { afterEach, expect, it, vi } from 'vitest';
import { BARRICADE_COST, type Barricade, type ZombieStateMessage } from '@game/shared';
import { SquadUi } from './squad-ui';

afterEach(() => vi.unstubAllGlobals());

const state = (patch: Partial<ZombieStateMessage> = {}) => ({
  joined: true, phase: 'wave', wave: 1, scrap: 120, squad: {
    runId: 7, purchases: 3, searched: 0, upgraded: 0, guard: 0, recovery: 0, salvage: 0, injured: true,
  }, ...patch,
} as ZombieStateMessage);

/** Keep the real shop listeners, live price updates and button handlers. */
function shop() {
  class Element {
    open = false;
    hidden = false;
    disabled = false;
    textContent = '';
    label = '';
    onclick?: () => void;
    constructor(readonly tag: string) {}
    append() {}
    focus() {}
    replaceChildren() {}
    contains() { return false; }
    matches() { return this.tag === 'input'; }
    setAttribute(k: string, v: string) { if (k === 'aria-label') this.label = v; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const nodes: Element[] = [];
  const create = (tag: string) => {
    const el = new Element(tag);
    nodes.push(el);
    return el;
  };
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('document', {
    head: create('head'), body: create('body'), createElement: create,
    createTextNode: () => ({ data: '' }), querySelector: () => null,
  });
  let key: (e: KeyboardEvent) => void;
  vi.stubGlobal('window', { addEventListener: (_: string, cb: typeof key) => { key = cb; } });
  const send = vi.fn(), build = vi.fn(), gear = vi.fn(), busy = vi.fn(() => false);
  const ui = new SquadUi(false, 'Shop', 'Build', send, () => {}, busy, vi.fn());
  ui.onBarricade = build;
  ui.onGear = gear;
  ui.update(state());
  const press = (code: string, props: object = {}) => key({ code, preventDefault() {}, stopImmediatePropagation() {}, ...props } as KeyboardEvent);
  const button = (name: string) => nodes.find(el => el.tag === 'button' && (el.label || el.textContent).startsWith(name))!;
  const active = () => nodes.filter(el => el.tag === 'section' && !el.hidden).map(el => el.label);
  return { ui, send, build, gear, busy, press, button, active, input: create('input') };
}

it('leaves standings, typing, modified keys and other overlays alone, then toggles and navigates the shop', () => {
  const { ui, press, busy, input, active } = shop();
  press('F2');
  press('Tab');
  press('KeyB', { target: input });
  press('KeyB', { ctrlKey: true });
  press('KeyB', { repeat: true });
  busy.mockReturnValueOnce(true);
  press('KeyB');
  expect(ui.isOpen).toBe(false);
  press('KeyB');
  expect(ui.isOpen).toBe(true);
  expect(active()).toEqual(['Supplies']);
  press('ArrowRight');
  expect(active()).toEqual(['Structures']);
  press('ArrowRight');
  expect(active()).toEqual(['Equipment']);
  press('KeyB');
  expect(ui.isOpen).toBe(false);
});

it('arms placements without spending, but repairs the targeted barricade directly', () => {
  const { ui, send, build, gear, press, button } = shop();
  press('KeyB');
  button('Structures').onclick!();
  const panel = button('Wooden barricade');
  ui.update(state({ scrap: BARRICADE_COST - 1 }));
  expect(panel.disabled).toBe(true);
  ui.update(state({ scrap: BARRICADE_COST }));
  expect(panel.disabled).toBe(false);
  panel.onclick!();
  expect(ui.isOpen).toBe(false);
  press('F4');
  expect(build).toHaveBeenCalledTimes(2);
  ui.update(state());
  press('KeyB');
  button('Auto turret').onclick!();
  expect(gear).toHaveBeenCalledWith({ action: 'turret', kind: 'turret', runId: 7, target: 1 });
  expect(send).not.toHaveBeenCalled();
  ui.repairTarget = { id: 42, hp: 60 } as Barricade;
  press('F4');
  expect(send).toHaveBeenCalledWith({ supply: 'build', runId: 7, purchases: 3, repairId: 42 });
});
