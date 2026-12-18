import { expect, it, vi } from 'vitest';
import { MessageType, type VoiceMessage } from '@game/shared';
import { RoomVoice } from './room-voice';

const control = (kind: 'join' | 'ready' | 'leave'): VoiceMessage => ({ type: MessageType.Voice, kind, peer: 0, data: '' });
const offer = (peer: number): VoiceMessage => ({ type: MessageType.Voice, kind: 'offer', peer, data: 'description' });

it('connects every ready member of a room', () => {
  const send = vi.fn();
  const voice = new RoomVoice(send);
  for (let id = 1; id <= 4; id++) {
    voice.receive(id, control('join'));
    voice.receive(id, control('ready'));
  }
  expect(send.mock.calls.filter(([, m]) => m.kind === 'peer')).toHaveLength(12);
  send.mockClear();
  for (const id of [2, 3, 4]) voice.receive(1, offer(id));
  expect(send.mock.calls).toEqual([[2, offer(1)], [3, offer(1)], [4, offer(1)]]);
});

it('limits pending and ready admissions together', () => {
  const send = vi.fn();
  const voice = new RoomVoice(send);
  for (let id = 1; id <= 10; id++) voice.receive(id, control('join'));
  voice.receive(1, control('ready'));
  voice.receive(11, control('join'));
  expect(send).toHaveBeenLastCalledWith(11, expect.objectContaining({ kind: 'full', peer: 0 }));
  voice.receive(10, control('leave'));
  voice.receive(11, control('join'));
  expect(send).toHaveBeenLastCalledWith(11, expect.objectContaining({ kind: 'joined', peer: 11 }));
});
