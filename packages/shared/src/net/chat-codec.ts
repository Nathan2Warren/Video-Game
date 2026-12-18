import { MAX_PLAYER_NAME } from '../accounts';

export const CHAT_TYPE = 81;
export const CHAT_LIMIT = 160;
export interface ChatMessage {
  type: typeof CHAT_TYPE;
  team: boolean;
  /** Blank on requests. The server supplies the player name from the room roster on delivery. */
  name: string;
  text: string;
}

// Shared code has no DOM dependency. Use the same fatal UTF-8 decoding as voice signaling.
declare const TextEncoder: new () => { encode(text: string): Uint8Array };
declare const TextDecoder: new (encoding: string, options: { fatal: boolean }) => { decode(bytes: Uint8Array): string };
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function cleanChat(text: string): string {
  return text.replace(/[\p{Cc}\p{Bidi_Control}\u200b\ufeff\s]+/gu, ' ').trim();
}

function check(name: string, text: string): void {
  if (name.length > MAX_PLAYER_NAME || !text.length || text.length > CHAT_LIMIT) throw new Error('invalid chat length');
}

// One channel byte, name byte count, name, then the remainder of this frame is text.
export function chatSize(m: ChatMessage): number {
  check(m.name, m.text);
  return 2 + encoder.encode(m.name).length + encoder.encode(m.text).length;
}

export function writeChat(m: ChatMessage, view: DataView, o: number): void {
  const name = encoder.encode(m.name);
  view.setUint8(o++, Number(m.team));
  view.setUint8(o++, name.length);
  const bytes = new Uint8Array(view.buffer, view.byteOffset + o);
  bytes.set(name);
  bytes.set(encoder.encode(m.text), name.length);
}

export function readChat(view: DataView, o: number): ChatMessage {
  const channel = view.getUint8(o++), n = view.getUint8(o++);
  const bytes = new Uint8Array(view.buffer, view.byteOffset + o, view.byteLength - o);
  if (channel > 1 || n >= bytes.length || bytes.length > 3 * (MAX_PLAYER_NAME + CHAT_LIMIT)) throw new Error('invalid chat frame');
  const name = decoder.decode(bytes.subarray(0, n)), text = decoder.decode(bytes.subarray(n));
  check(name, text);
  return { type: CHAT_TYPE, name, team: !!channel, text };
}
