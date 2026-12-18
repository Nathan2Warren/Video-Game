import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameAudio, MUTE_KEY_CODE, readMuted, saveMuted } from './game-audio';
import { MixChannel } from './mix-channel';
import { MenuMusic } from '../menu-music';

afterEach(() => vi.unstubAllGlobals());

function mockStorage(): Map<string, string> {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
  return saved;
}

describe('game sound setting', () => {
  it('uses the saved menu preference even before unlock and persists changes to the master gain', () => {
    mockStorage();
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

describe('Music and Game FX', () => {
  it('restores each channel independently across rooms, even when the master is off', () => {
    mockStorage();
    const music = new MixChannel('music');
    const fx = new MixChannel('fx');
    expect([music.percent, fx.percent]).toEqual([100, 100]);
    music.setVolume(27);
    fx.setVolume(64);
    music.setMuted(true);
    saveMuted(true);
    const restored = new MixChannel('music');
    expect(restored.percent).toBe(0);
    restored.setMuted(false);
    expect(restored.percent).toBe(27);
    expect(readMuted()).toBe(true);
    expect(new MixChannel('fx').percent).toBe(64);
    fx.setVolume(0);
    expect(fx.muted).toBe(true);
    fx.setVolume(38);
    expect(fx.percent).toBe(38);
    expect(fx.muted).toBe(false);
  });

  it('attenuates the dry path and the outdoor echo without changing the other channel', () => {
    mockStorage();
    const node = () => ({
      gain: { value: 1, setTargetAtTime: vi.fn() }, context: { currentTime: 2 },
      connect: vi.fn(), disconnect: vi.fn(),
    });
    const ctx = { createGain: node } as unknown as AudioContext;
    const master = {} as AudioNode;
    const echo = {} as AudioNode;
    const music = new MixChannel('music');
    const fx = new MixChannel('fx');
    music.setVolume(32);
    const bus = music.connect(ctx, master, echo);
    const other = fx.connect(ctx, master, echo);
    expect(bus.dry.connect).toHaveBeenCalledWith(master);
    expect(bus.reverb!.connect).toHaveBeenCalledWith(echo);
    music.setMuted(true);
    music.setMuted(false);
    music.dispose();
    for (const n of [bus.dry, bus.reverb] as GainNode[]) {
      expect(n.gain.value).toBe(0.32);
      expect(n.gain.setTargetAtTime).toHaveBeenNthCalledWith(1, 0, 2, 0.02);
      expect(n.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.32, 2, 0.02);
      expect(n.disconnect).toHaveBeenCalledOnce();
    }
    for (const n of [other.dry, other.reverb] as GainNode[]) expect(n.gain.setTargetAtTime).not.toHaveBeenCalled();
    expect(music.available).toBe(false);
  });

  it('ducks both music paths without changing saved settings, even across slider or mute changes', () => {
    const saved = mockStorage();
    const music = new MixChannel('music');
    music.setVolume(80);
    const initial = saved.get('audio.music');
    const createGain = () => ({
      gain: { value: 0, setTargetAtTime: vi.fn() }, context: { currentTime: 1 }, connect: vi.fn(),
    });
    const bus = music.connect({ createGain } as unknown as AudioContext, {} as AudioNode, {} as AudioNode);
    music.setDucked(true);
    expect(saved.get('audio.music')).toBe(initial);
    expect(music.percent).toBe(80);
    music.setVolume(60);
    music.setMuted(true);
    music.setDucked(false);
    music.setMuted(false);
    for (const n of [bus.dry, bus.reverb] as GainNode[]) {
      const targets = vi.mocked(n.gain.setTargetAtTime).mock.calls.map(args => args[0]);
      expect(targets).toEqual([0.4, 0.3, 0, 0, 0.6]);
    }
    expect(new MixChannel('music').percent).toBe(60);
  });

  it('keeps the lobby theme at the chosen level when starting muted and resuming', () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('Audio', class {
      paused = true;
      play = vi.fn(async () => { this.paused = false; });
    });
    const music = new MenuMusic('theme', true, 0.4);
    expect(music.audio.play).not.toHaveBeenCalled();
    music.setMuted(false);
    expect(music.playing).toBe(true);
    expect(music.audio.volume).toBeCloseTo(0.55 * 0.4);
  });

  it('ignores corrupt saved levels and keeps the live controls working if storage is blocked', () => {
    const saved = mockStorage();
    saved.set('audio.music', '{"level":900}');
    expect(new MixChannel('music').percent).toBe(100);
    vi.stubGlobal('localStorage', undefined);
    const fx = new MixChannel('fx');
    fx.setVolume(19);
    expect(fx.percent).toBe(19);
  });
});
