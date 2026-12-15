import { expect, it, vi } from 'vitest';
import { Buttons, SELECT_TOSS_BASE, Weapon } from '@game/shared';

it('G sends a single toss instead of detonating, and keeps the detonator when no toss is available', async () => {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', target);
  try {
    const { InputSampler } = await import('./input');
    const input = new InputSampler(target as unknown as HTMLElement);
    input.tossPrimary = () => SELECT_TOSS_BASE + Weapon.Carbine;
    input.press('KeyG', true);
    const cmd = input.sample();
    expect(cmd.select).toBe(SELECT_TOSS_BASE + Weapon.Carbine);
    expect(cmd.buttons & Buttons.Detonate).toBe(0);
    input.press('KeyG', true);
    expect(input.sample().select).toBeUndefined();
    input.press('KeyG', false);
    input.tossPrimary = () => undefined;
    input.press('KeyG', true);
    const ordinary = input.sample();
    expect(ordinary.select).toBeUndefined();
    expect(ordinary.buttons & Buttons.Detonate).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});
