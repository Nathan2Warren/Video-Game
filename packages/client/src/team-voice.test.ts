import { afterEach, expect, it, vi } from 'vitest';
import { MessageType, type VoiceMessage } from '@game/shared';
import { TeamVoice } from './team-voice';

const event = (kind: VoiceMessage['kind'], peer = 0): VoiceMessage => ({ type: MessageType.Voice, kind, peer, data: '' });

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const track = { enabled: true, readyState: 'live', stop: vi.fn(), onended: () => {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const capture = vi.fn(async () => stream);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: capture } });
  const messages: VoiceMessage[] = [];
  const stop = vi.fn(() => voice.close());
  const voice: TeamVoice = new TeamVoice((message) => messages.push(message), vi.fn(), stop);
  voice.start();
  return { voice, track, stream, capture, messages, stop };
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
