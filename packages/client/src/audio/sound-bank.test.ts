import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundBank } from './sound-bank';

describe('damage recordings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('skips missing files and avoids repeating a take without changing gameplay variations', async () => {
    let id = 0;
    const decoder = { decodeAudioData: async () => ({ id: id++ }) };
    vi.stubGlobal('fetch', async (url: string) => new Response(null, { status: url.endsWith('lost.ogg') ? 404 : 200 }));
    const bank = new SoundBank(decoder as unknown as BaseAudioContext, { music: [], sounds: {
      hit: { gain: 1, files: ['first', 'lost', 'second', 'third'].map(name => ({ ogg: name + '.ogg' })) },
      lost: { gain: 1, files: [{ ogg: 'lost.ogg' }] },
    } }, true);
    await bank.load(['lost', 'absent', 'hit']);
    expect(bank.loaded).toEqual(['hit']);
    expect(bank.pick('lost', 1, 'damage/')).toBeNull();
    const first = bank.pick('hit', 71, 'damage/');
    expect(first).toBeTruthy();
    expect(bank.pick('hit', 71)).toBe(first);
    expect(bank.pick('hit', 71, 'damage/')).not.toBe(first);
    bank.dispose();
  });
});

describe('streamed district audio', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([44_100, 48_000, 96_000, 192_000])('keeps three 12.8 s loops under 12 MB at %i Hz without resampling other effects', async (rate) => {
    const created = vi.fn();
    class Decoder {
      constructor(_channels: number, _frames: number, readonly sampleRate: number) {
        created(sampleRate);
      }
      async decodeAudioData() {
        return { numberOfChannels: 1, sampleRate: this.sampleRate, length: this.sampleRate * 12.8 };
      }
    }
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([0])));
    vi.stubGlobal('OfflineAudioContext', Decoder);
    const output = new Decoder(2, 1, rate);
    const file = { gain: 1, files: [{ ogg: 'clip.ogg' }] };
    const bank = new SoundBank(output as unknown as BaseAudioContext, { music: [], sounds: { beach: file, drive: file, bay: file, bell: file } }, true);
    const loops = await Promise.all(['beach', 'drive', 'bay'].map(name => bank.decodeLoop(name)));
    expect(loops.map(b => b?.sampleRate)).toEqual(Array(3).fill(Math.min(rate, 48_000)));
    expect(loops.reduce((total, b) => total + b!.length * 4, 0)).toBeLessThanOrEqual(12_000_000);
    expect(created).toHaveBeenCalledTimes(rate > 48_000 ? 2 : 1);
    await bank.load(['bell']);
    expect(bank.loaded).toEqual(['bell']);
    expect(bank.loop('bell')?.sampleRate).toBe(rate);
    bank.dispose();
    expect(await bank.decodeLoop('beach')).toBeNull();
  });
});
