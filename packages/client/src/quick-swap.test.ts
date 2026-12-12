import { expect, it, vi } from 'vitest';
import { Buttons, decode, encode, MessageType, SELECT_PREVIOUS } from '@game/shared';
import { InputSampler } from './input';

it('sends a single previous-item request for Q, preserving touch and seat controls', () => {
  const target = { addEventListener() {}, removeEventListener() {} } as unknown as HTMLElement;
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', target);
  const input = new InputSampler(target);
  try {
    input.press('KeyQ', true);
    const cmd = input.sample();
    const msg = decode(encode({ type: MessageType.Input, inputs: [cmd] }));
    if (msg.type !== MessageType.Input) throw new Error('expected input');
    expect(msg.inputs[0]!.select).toBe(SELECT_PREVIOUS);
    expect(cmd.buttons & Buttons.Switch).toBe(0);
    input.press('KeyQ', true);
    expect(input.sample().select).toBeUndefined();
    input.press('KeyQ', false);
    input.touch.switchPressed = true;
    expect(input.sample().buttons & Buttons.Switch).toBeTruthy();
    input.touch.driving = true;
    input.press('KeyQ', true);
    const seated = input.sample();
    expect(seated.buttons & Buttons.Switch).toBeTruthy();
    expect(seated.select).toBeUndefined();
  } finally {
    input.dispose();
    vi.unstubAllGlobals();
  }
});
