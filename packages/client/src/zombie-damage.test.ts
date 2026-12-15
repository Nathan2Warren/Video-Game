import { expect, it, vi } from 'vitest';
import { ZombieDamage } from './zombie-damage';

function setup() {
  const element = () => {
    const cancel = vi.fn();
    const node = { classList: { toggle: vi.fn(), remove: vi.fn() }, textContent: '', animate: vi.fn(() => ({ cancel })) };
    return { node, cancel };
  };
  const wash = element(), loss = element();
  const damage = new ZombieDamage(wash.node as unknown as HTMLElement, loss.node as unknown as HTMLElement);
  return { wash, loss, damage };
}

it('combines split armor and health updates and restarts for another bite', () => {
  const { damage, loss, wash } = setup();
  expect(damage.update(0, 1, 100, 8, false)).toBeUndefined();
  expect(damage.update(50, 1, 100, 0, false)).toBe('armor');
  expect(loss.node.textContent).toBe('−8 ARMOR');
  expect(damage.update(100, 1, 96, 0, false)).toBeUndefined();
  expect(loss.node.textContent).toBe('−4 HP  ·  −8 ARMOR');
  expect(wash.node.classList.toggle).toHaveBeenLastCalledWith('shield', false);
  expect(damage.update(800, 1, 84, 0, false)).toBe('health');
  expect(loss.node.textContent).toBe('−12 HP');
  expect(loss.cancel).toHaveBeenCalledTimes(2);
});

it('does not report damage on join, healing, restock, death, spectating, revival or a new run', () => {
  const { damage, loss } = setup();
  damage.update(0, 1, 25, 0, false);
  damage.update(100, 1, 80, 50, false);
  damage.update(200, undefined, 1, 0, false);
  damage.update(300, 1, 40, 0, false);
  damage.update(400, 1, 0, 0, false);
  damage.update(500, 1, 40, 10, false);
  damage.update(600, 2, 35, 0, false);
  expect(loss.node.animate).not.toHaveBeenCalled();
});

it('retains the number and critical edge with flashes reduced and clears them on disconnect', () => {
  const { damage, wash, loss } = setup();
  damage.update(0, 1, 40, 0, true);
  expect(damage.update(100, 1, 28, 0, true)).toBe('health');
  expect(wash.node.animate).not.toHaveBeenCalled();
  expect(wash.node.classList.toggle).toHaveBeenCalledWith('critical', true);
  expect(loss.node.textContent).toBe('−12 HP');
  damage.reset();
  expect(loss.cancel).toHaveBeenCalledOnce();
  expect(wash.node.classList.remove).toHaveBeenCalledWith('critical');
});
