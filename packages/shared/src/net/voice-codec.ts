/** Voice signalling travels as separate events. No audio or signalling in snapshots. */
export const VOICE_TYPE = 75;
/** UTF-8 bytes. The largest packet, with the seven bytes of headers, fits the 4096-byte socket limit. */
export const MAX_VOICE_DATA = 3800;

// Wire order. Body: kind u8, peer u16, byte count u16, then the UTF-8 bytes.
const KINDS = ['join', 'ready', 'joined', 'peer', 'leave', 'unavailable', 'full', 'offer', 'answer', 'ice'] as const;
const FIXED = 5;

export interface VoiceMessage {
  type: typeof VOICE_TYPE;
  kind: (typeof KINDS)[number];
  /** Destination on send, sender on relay. Zero for room controls and leaving on your own behalf. */
  peer: number;
  /** SDP for offers and answers, a JSON candidate for ICE, otherwise empty. */
  data: string;
}

// Node and browsers both supply these codecs. Keep their types local so shared needs no DOM or Node library.
declare const TextEncoder: new () => { encode(text: string): Uint8Array };
declare const TextDecoder: new (encoding: string, options: { fatal: boolean; ignoreBOM: boolean }) => { decode(bytes: Uint8Array): string };
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function validate(kind: VoiceMessage['kind'], peer: number, bytes: number): void {
  const room = kind === 'join' || kind === 'ready' || kind === 'unavailable' || kind === 'full';
  if (!Number.isInteger(peer) || peer < 0 || peer > 0xffff || (kind !== 'leave' && room !== (peer === 0))) {
    throw new Error('invalid voice peer');
  }
  const signal = kind === 'offer' || kind === 'answer' || kind === 'ice';
  if (bytes > MAX_VOICE_DATA || signal !== (bytes > 0)) throw new Error('invalid voice data length');
}

export function voiceSize(m: VoiceMessage): number {
  if (!KINDS.includes(m.kind)) throw new Error('invalid voice kind');
  if (m.data.length > MAX_VOICE_DATA) throw new Error('voice data too long');
  const length = m.data ? encoder.encode(m.data).byteLength : 0;
  validate(m.kind, m.peer, length);
  return FIXED + length;
}

export function writeVoice(m: VoiceMessage, view: DataView, o: number): void {
  view.setUint8(o, KINDS.indexOf(m.kind));
  view.setUint16(o + 1, m.peer);
  const length = view.byteLength - o - FIXED;
  view.setUint16(o + 3, length);
  if (length) new Uint8Array(view.buffer, view.byteOffset + o + FIXED, length).set(encoder.encode(m.data));
}

export function readVoice(view: DataView, o: number): VoiceMessage {
  if (view.byteLength < o + FIXED) throw new Error('truncated voice message');
  const kind = KINDS[view.getUint8(o)];
  if (!kind) throw new Error('invalid voice kind');
  const peer = view.getUint16(o + 1);
  const length = view.getUint16(o + 3);
  if (view.byteLength !== o + FIXED + length) throw new Error('incorrect voice message length');
  validate(kind, peer, length);
  const data = length ? decoder.decode(new Uint8Array(view.buffer, view.byteOffset + o + FIXED, length)) : '';
  return { type: VOICE_TYPE, kind, peer, data };
}
