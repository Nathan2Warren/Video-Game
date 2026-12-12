import { expect, it, vi } from 'vitest';
import { MessageType, type VoiceMessage } from '@game/shared';
import { RoomVoice } from './room-voice';

const control = (kind: 'join' | 'ready' | 'leave'): VoiceMessage => ({ type: MessageType.Voice, kind, peer: 0, data: '' });
const offer = (peer: number): VoiceMessage => ({ type: MessageType.Voice, kind: 'offer', peer, data: 'description' });

it('connects everyone in Free Roam regardless of sport or side', () => {
  const isPlaying = vi.fn(() => false);
  const room = {
    mode: 'free' as const,
    zombies: { isPlaying },
    basketball: { sideOf: vi.fn((id: number) => id < 3 ? id - 1 : -1) },
    volleyball: { slotOf: vi.fn((id: number) => id === 3 ? 0 : -1) },
  };
  const send = vi.fn();
  const voice = new RoomVoice(room, send);
  for (let id = 1; id <= 4; id++) {
    voice.receive(id, control('join'));
    voice.receive(id, control('ready'));
  }
  expect(send.mock.calls.filter(([, m]) => m.kind === 'peer')).toHaveLength(12);
  send.mockClear();
  voice.refresh();
  for (const id of [2, 3, 4]) voice.receive(1, offer(id));
  expect(send.mock.calls).toEqual([[2, offer(1)], [3, offer(1)], [4, offer(1)]]);
  expect(room.basketball.sideOf).not.toHaveBeenCalled();
  expect(room.volleyball.slotOf).not.toHaveBeenCalled();
  expect(isPlaying).not.toHaveBeenCalled();
});

it('limits pending and ready admissions together and does no eligibility checks while unused', () => {
  const isPlaying = vi.fn(() => true);
  const send = vi.fn();
  const voice = new RoomVoice({ mode: 'zombies', zombies: { isPlaying } }, send);
  voice.refresh();
  expect(isPlaying).not.toHaveBeenCalled();
  for (let id = 1; id <= 10; id++) voice.receive(id, control('join'));
  voice.receive(1, control('ready'));
  voice.receive(11, control('join'));
  expect(send).toHaveBeenLastCalledWith(11, expect.objectContaining({ kind: 'full', peer: 0 }));
  voice.receive(10, control('leave'));
  voice.receive(11, control('join'));
  expect(send).toHaveBeenLastCalledWith(11, expect.objectContaining({ kind: 'joined', peer: 11 }));
  for (let id = 1; id <= 11; id++) voice.leave(id);
  isPlaying.mockClear();
  voice.refresh();
  expect(isPlaying).not.toHaveBeenCalled();
});
