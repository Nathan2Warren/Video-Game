import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Buttons } from '@game/shared';

const target = { addEventListener: () => {} };
let mouseMove: (event: { movementX: number; movementY: number }) => void;
const g = globalThis as Record<string, unknown>;
const had = { window: g.window, document: g.document };
beforeAll(() => {
  g.window = { addEventListener: () => {}, removeEventListener: () => {} };
  g.document = {
    pointerLockElement: target,
    addEventListener(type: string, listener: typeof mouseMove) {
      if (type === 'mousemove') mouseMove = listener;
    },
    removeEventListener: () => {},
  };
});
afterAll(() => {
  g.window = had.window;
  g.document = had.document;
});

describe('jet free-look', () => {
  it('reveals the floor without sending a look or stick command, then resets on release, blur and mode change', async () => {
    const { InputSampler } = await import('./input');
    const input = new InputSampler(target as unknown as HTMLElement);
    input.stickMode = 'jet';
    input.pitch = -0.08;
    input.setCockpit(41, false);
    input.press('KeyB', true);
    input.updateJetLook(0.25);
    expect(input.visorBlend).toBe(1);
    expect(input.viewPitch).toBeCloseTo(-1.23);
    mouseMove({ movementX: 50, movementY: 32 });
    expect(input.sample()).toMatchObject({ yaw: 0, pitch: -0.08, buttons: 0 });
    expect(input.stick).toBe(0);
    input.press('KeyB', false);
    input.updateJetLook(0.25);
    expect(input.visorBlend).toBe(0);
    expect(input.viewPitch).toBeCloseTo(-0.08, 2);
    input.press('KeyB', true);
    input.updateJetLook(0.2);
    input.setCockpit(-41, false);
    input.stickMode = null;
    input.updateJetLook(0.3);
    expect(input.viewPitch).toBe(input.pitch);
    expect(input.visorBlend).toBe(0);
    input.press('AltLeft', true);
    mouseMove({ movementX: 300, movementY: 50 });
    expect(input.viewYaw).toBeCloseTo(-0.75);
    expect(input.sample()).toMatchObject({ yaw: 0, pitch: -0.08, buttons: 0 });
    input.press('KeyB', true);
    input.updateJetLook(0.3);
    expect(input.viewPitch).toBeCloseTo(-0.205);
    input.releaseAll();
    expect(input.visorBlend).toBe(0);
    expect(input.viewYaw).toBe(0);
  });

  it('supports a touch drag without auto-pitch when reduced motion is requested', async () => {
    const { InputSampler } = await import('./input');
    const input = new InputSampler(target as unknown as HTMLElement);
    input.setCockpit(13, true);
    input.press('KeyB', true);
    input.updateJetLook(0.25);
    expect(input.viewPitch).toBe(input.pitch);
    input.dragCockpit(0.1, 0.4);
    expect(input.viewPitch).toBeCloseTo(input.pitch - 0.4);
    input.setCockpit(0, false);
    expect(input.visorBlend).toBe(0);
    expect(input.viewYaw).toBe(input.yaw);
  });

  it('moves only the view, centres a previous pull and returns to the same angle as the jet turns', async () => {
    const { InputSampler } = await import('./input');
    const input = new InputSampler(target as unknown as HTMLElement);
    input.stickMode = 'jet';
    input.yaw = 0.4;
    input.pitch = -0.1;
    mouseMove({ movementX: 0, movementY: -100 });
    expect(input.sample().stick).toBe(1);

    input.press('AltLeft', true);
    mouseMove({ movementX: 600, movementY: 200 });
    const cmd = input.sample();
    expect(cmd.stick).toBeUndefined();
    expect(cmd.buttons & (Buttons.Walk | Buttons.Dive)).toBe(0);
    expect(cmd.yaw).toBe(0.4);
    expect(cmd.pitch).toBe(-0.1);
    expect(input.viewYaw).toBeCloseTo(-1.1);
    expect(input.viewPitch).toBeCloseTo(-0.6);
    input.yaw += 0.3;
    input.updateJetLook(1);
    expect(input.viewYaw).toBeCloseTo(-0.8);

    input.press('AltLeft', false);
    input.updateJetLook(1 / 60);
    expect(input.viewYaw).toBeGreaterThan(-0.8);
    expect(input.viewYaw).toBeLessThan(0.7);
    for (let i = 0; i < 60; i++) input.updateJetLook(1 / 60);
    expect(input.viewYaw).toBe(input.yaw);
    expect(input.viewPitch).toBe(input.pitch);
    mouseMove({ movementX: 40, movementY: 50 });
    expect(input.sample().stick).toBeCloseTo(-0.5);
    expect(input.yaw).toBeCloseTo(0.6);
  });

  it('keeps the keyboard controls and drops the offset on entering hover, even with Alt held', async () => {
    const { InputSampler, PITCH_LIMIT } = await import('./input');
    const input = new InputSampler(target as unknown as HTMLElement);
    input.stickMode = 'jet';
    input.touch.driving = true;
    input.press('AltRight', true);
    input.press('ShiftLeft', true);
    input.press('KeyQ', true);
    mouseMove({ movementX: 200, movementY: -800 });
    const cmd = input.sample();
    expect(input.viewPitch).toBe(PITCH_LIMIT);
    expect(cmd.buttons & Buttons.Dive).toBeTruthy();
    expect(cmd.buttons & Buttons.Switch).toBeTruthy();
    expect(cmd.yaw).toBe(0);

    input.stickMode = null;
    input.updateJetLook(1 / 60);
    expect(input.viewYaw).toBe(0);
    expect(input.viewPitch).toBe(input.pitch);
    mouseMove({ movementX: 120, movementY: 100 });
    expect(input.sample().yaw).toBeCloseTo(-0.3);
    expect(input.viewPitch).toBeCloseTo(-0.5);

    input.stickMode = 'wing';
    mouseMove({ movementX: 0, movementY: -100 });
    expect(input.sample().stick).toBe(1);
  });
});

describe('swimming free-look', () => {
  it('under water, holding Shift turns the camera but sends the heading it had; Shift is not a dive then', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.submerged = true;
    input.yaw = 1;
    input.pitch = -0.5;
    input.press('ShiftLeft', true);
    input.sample();
    input.yaw = 2.5;
    input.pitch = 0.4;
    const cmd = input.sample();
    expect(cmd.yaw).toBe(1);
    expect(cmd.pitch).toBe(-0.5);
    expect(cmd.buttons & (Buttons.Dive | Buttons.Sprint)).toBe(0);
    input.press('KeyC', true);
    expect(input.sample().buttons & Buttons.Dive).toBeTruthy();
    input.press('KeyC', false);
    // Released: the camera eases back to the heading rather than the heading jumping to the camera.
    input.press('ShiftLeft', false);
    const after = input.sample();
    expect(after.yaw).toBe(1);
    for (let i = 0; i < 12; i++) input.sample();
    expect(input.yaw).toBeCloseTo(1, 5);
  });

  it('at the surface Shift still dives, and stays a dive once pressed there', async () => {
    const { InputSampler: Input } = await import('./input');
    const input = new Input(target as unknown as HTMLElement);
    input.submerged = false;
    input.yaw = 1;
    input.press('ShiftLeft', true);
    expect(input.sample().buttons & Buttons.Dive).toBeTruthy();
    input.submerged = true;
    input.yaw = 2;
    const cmd = input.sample();
    expect(cmd.buttons & Buttons.Dive).toBeTruthy();
    expect(cmd.yaw).toBe(2);
  });
});
