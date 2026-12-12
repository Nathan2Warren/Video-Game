import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameAudio, MUTE_KEY_CODE, readMuted, saveMuted } from './game-audio';

afterEach(() => vi.unstubAllGlobals());

describe('game sound setting', () => {
  it('uses the saved menu preference even before unlock and persists changes to the master gain', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
    expect(readMuted()).toBe(false);
    saveMuted(true);
    // Exercise the settings binding without starting the audio graph or fetching assets.
    const audio = Object.create(GameAudio.prototype) as GameAudio;
    const ctx = { state: 'suspended', currentTime: 0 };
    const gain = { setTargetAtTime: vi.fn() };
    Object.assign(audio, { ctx, master: { gain }, muted: readMuted() });
    const toggle = { set: vi.fn(), lock: vi.fn() };
    audio.bindSoundSwitch(toggle);
    expect(toggle.set).toHaveBeenLastCalledWith(false);
    expect(toggle.lock).not.toHaveBeenCalled();
    ctx.state = 'running';
    audio.setMuted(false);
    expect(toggle.set).toHaveBeenLastCalledWith(true);
    expect(gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, 0.05);
    expect(readMuted()).toBe(false);
    audio.setMuted(true);
    expect(toggle.set).toHaveBeenLastCalledWith(false);
    expect(gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, 0.05);
    expect(readMuted()).toBe(true);
  });

  it('disables the switch if Web Audio is unavailable', () => {
    const audio = Object.create(GameAudio.prototype) as GameAudio;
    const toggle = { set: vi.fn(), lock: vi.fn() };
    audio.bindSoundSwitch(toggle);
    expect(toggle.lock).toHaveBeenCalledWith(expect.stringContaining('Web Audio'));
    expect(toggle.set).not.toHaveBeenCalled();
  });

  it('keeps mute on N, separate from the map shortcut', () => {
    expect(MUTE_KEY_CODE).toBe('KeyN');
  });
});
