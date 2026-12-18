import { expect, it } from 'vitest';
import { CHAT_LIMIT, cleanChat, decode, encode, MessageType } from './codec';

const chat = { type: MessageType.Chat, team: true, name: 'Player', text: 'Café 🌊 <img>' } as const;

it('round trips both channels and keeps user content as plain text', () => {
  for (const team of [true, false]) expect(decode(encode({ ...chat, team }))).toEqual({ ...chat, team });
  expect(cleanChat('   hello\n\u202eworld\t')).toBe('hello world');
});

it('rejects invalid channels, lengths and malformed UTF-8', () => {
  expect(() => encode({ ...chat, text: 'a'.repeat(CHAT_LIMIT + 1) })).toThrow();
  for (const offset of [2, 3, 4]) {
    const bytes = new Uint8Array(encode(chat));
    bytes[offset] = 255;
    expect(() => decode(bytes)).toThrow();
  }
});
