import { describe, expect, it } from 'vitest';
import { decode, encode, MAX_VOICE_DATA, MessageType, ProtocolError, type VoiceMessage } from './codec';

const voice = (kind: VoiceMessage['kind'], peer = 0, data = ''): VoiceMessage => ({ type: MessageType.Voice, kind, peer, data });

describe('voice signalling', () => {
  it('round-trips controls, both forms of leave, SDP and ICE from a slice of a socket buffer', () => {
    const messages = [
      voice('join'), voice('ready'), voice('joined', 1), voice('peer', 65535),
      voice('leave'), voice('leave', 42), voice('unavailable'), voice('full'),
      voice('offer', 12, 'v=0\r\ns=🎤\r\n'), voice('answer', 13, 'v=0\r\ns=Réponse\r\n'),
      voice('ice', 14, JSON.stringify({ candidate: 'candidate:1 1 udp', sdpMid: '0' })),
    ];
    for (const message of messages) {
      const bytes = new Uint8Array(encode(message));
      const socket = new Uint8Array(bytes.length + 4);
      socket.set(bytes, 2);
      expect(decode(socket.subarray(2, -2))).toEqual(message);
    }
  });

  it('bounds signalling in UTF-8 bytes on send and receive', () => {
    const data = '🎤'.repeat(MAX_VOICE_DATA / 4);
    const bytes = new Uint8Array(encode(voice('offer', 1, data)));
    expect(bytes.byteLength).toBe(MAX_VOICE_DATA + 7);
    expect(bytes.byteLength).toBeLessThanOrEqual(4096);
    expect(decode(bytes)).toEqual(voice('offer', 1, data));
    expect(() => encode(voice('offer', 1, data + 'a'))).toThrow();
    const longer = new Uint8Array([...bytes, 97]);
    new DataView(longer.buffer).setUint16(5, MAX_VOICE_DATA + 1);
    expect(() => decode(longer)).toThrow(ProtocolError);
  });

  it('rejects unknown kinds, any truncation, trailing bytes and invalid UTF-8', () => {
    const bytes = new Uint8Array(encode(voice('answer', 2, 'v=0')));
    for (let n = 0; n < bytes.length; n++) expect(() => decode(bytes.slice(0, n))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([...bytes, 0]))).toThrow(ProtocolError);
    expect(() => decode(bytes.with(2, 255))).toThrow(ProtocolError);
    expect(() => decode(bytes.with(-1, 255))).toThrow(ProtocolError);
  });

  it('requires the right peer and data for each kind on both sides', () => {
    for (const message of [
      voice('ready', 1), voice('joined'), voice('peer'), voice('leave', -1), voice('leave', 65536),
      voice('peer', 1.5), voice('join', 0, 'abc'), voice('offer', 0, 'abc'), voice('ice', 2), voice('answer', 2),
    ]) expect(() => encode(message)).toThrow();
    const join = new Uint8Array(encode(voice('join')));
    const peer = new Uint8Array(encode(voice('peer', 1)));
    const offer = new Uint8Array(encode(voice('offer', 1, 'abc')));
    for (const bytes of [join.with(4, 1), peer.with(4, 0), offer.with(4, 0), offer.with(2, peer[2]!), peer.with(2, offer[2]!)]) {
      expect(() => decode(bytes)).toThrow(ProtocolError);
    }
  });
});
