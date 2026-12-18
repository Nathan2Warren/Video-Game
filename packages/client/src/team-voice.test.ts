import { afterEach, expect, it, vi } from 'vitest';
import { MessageType, type VoiceMessage } from '@game/shared';
import { TeamVoice } from './team-voice';

const event = (kind: VoiceMessage['kind'], peer = 0): VoiceMessage => ({ type: MessageType.Voice, kind, peer, data: '' });

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const track = { contentHint: '', enabled: true, readyState: 'live', stop: vi.fn(), onended: () => {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const capture = vi.fn(async () => stream);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: capture } });
  const messages: VoiceMessage[] = [];
  const stop = vi.fn(() => voice.close());
  const playback = vi.fn();
  const voice: TeamVoice = new TeamVoice((message) => messages.push(message), vi.fn(), stop, new Set(), playback);
  voice.start();
  return { voice, track, stream, capture, messages, stop, playback };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('never opens the mic before admission or if the server refuses the request', () => {
  const { voice, messages, capture, stop } = setup();
  expect(messages).toEqual([event('join')]);
  voice.receive(event('unavailable'));
  voice.receive(event('joined', 1));
  expect(capture).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledOnce();
});

it('captures once, mutes locally and releases the mic on loss of membership', async () => {
  const { voice, messages, track, capture } = setup();
  voice.receive(event('joined', 1));
  voice.receive(event('joined', 1));
  await vi.advanceTimersByTimeAsync(0);
  expect(capture).toHaveBeenCalledOnce();
  expect(track.contentHint).toBe('speech');
  expect(messages).toEqual([event('join'), event('ready')]);
  voice.setMuted(true);
  expect(track.enabled).toBe(false);
  voice.setMuted(false);
  expect(track.enabled).toBe(true);
  voice.receive(event('unavailable'));
  voice.close();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(messages).toEqual([event('join'), event('ready'), event('leave')]);
});

it('stops a late microphone grant after the permission timeout without joining the call', async () => {
  const { voice, messages, capture, stream, track } = setup();
  let allow!: () => void;
  capture.mockImplementation(() => new Promise((resolve) => { allow = () => resolve(stream); }));
  voice.receive(event('joined', 1));
  await vi.advanceTimersByTimeAsync(30_000);
  allow();
  await vi.advanceTimersByTimeAsync(0);
  expect(track.stop).toHaveBeenCalledOnce();
  expect(messages).toEqual([event('join'), event('leave')]);
});

it('leaves cleanly if the microphone is blocked', async () => {
  const { voice, capture, stop, messages } = setup();
  capture.mockRejectedValue(new DOMException('Blocked', 'NotAllowedError'));
  voice.receive(event('joined', 1));
  await vi.advanceTimersByTimeAsync(0);
  expect(stop).toHaveBeenCalledWith(expect.stringContaining('blocked'));
  expect(messages).toEqual([event('join'), event('leave')]);
});

it('still joins when the browser rejects the optional speech hint', async () => {
  const { voice, track, messages } = setup();
  Object.defineProperty(track, 'contentHint', { set() { throw new Error('unsupported'); } });
  voice.receive(event('joined', 3));
  await vi.advanceTimersByTimeAsync(0);
  expect(messages).toContainEqual(event('ready'));
  voice.close();
});

it('lowers background audio only for playing, unmuted peers and restores it after the last one leaves', async () => {
  const { voice, playback, track } = setup();
  const links: RTCPeerConnection[] = [];
  const players: HTMLAudioElement[] = [];
  vi.stubGlobal('location', { hostname: 'localhost' });
  vi.stubGlobal('MediaStream', class {});
  vi.stubGlobal('RTCPeerConnection', class {
    constructor() { links.push(this as unknown as RTCPeerConnection); }
    addTrack() { return {}; }
    close() {}
  });
  vi.stubGlobal('Audio', class {
    constructor() { players.push(this as unknown as HTMLAudioElement); }
    paused = false;
    volume = 1;
    readyState = 0;
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
  });
  voice.receive(event('joined', 3));
  await vi.advanceTimersByTimeAsync(0);
  for (const id of [1, 2]) {
    voice.receive(event('peer', id));
    links[id - 1]!.ontrack!({ track: { kind: 'audio' } } as RTCTrackEvent);
  }
  expect(playback).not.toHaveBeenCalled();
  const [first, second] = players as [HTMLAudioElement, HTMLAudioElement];
  for (const audio of [first, second]) {
    Object.assign(audio, { readyState: 4 });
    audio.onplaying!(new Event('playing'));
  }
  voice.setMuted(true);
  expect(track.enabled).toBe(false);
  first.muted = true;
  first.onvolumechange!(new Event('volumechange'));
  expect(playback.mock.calls).toEqual([[true]]);
  second.volume = 0;
  second.onvolumechange!(new Event('volumechange'));
  expect(playback.mock.calls).toEqual([[true], [false]]);
  second.volume = 0.5;
  second.onvolumechange!(new Event('volumechange'));
  voice.receive(event('leave', 2));
  expect(playback.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(second.onvolumechange).toBeNull();
  first.muted = false;
  first.onvolumechange!(new Event('volumechange'));
  voice.close();
  expect(playback.mock.calls.slice(-2)).toEqual([[true], [false]]);
  expect(first.onplaying).toBeNull();
});
