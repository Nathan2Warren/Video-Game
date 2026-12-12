import { MessageType, type VoiceMessage } from '@game/shared';
import { MessageBudget } from './net-limits';
import type { Room } from './room';

// A full standard room, with at most nine peer connections per participant even on larger servers.
const VOICE_LIMIT = 10;

type VoiceRoom = { mode: Room['mode']; zombies: Pick<Room['zombies'], 'isPlaying'> };

/** Per socket, across toggles. Budget for negotiating with nine peers at once, but only occasional
 * changes of membership (each notifies the room). A leave must always get through. */
export class VoiceBudget {
  private readonly joins: MessageBudget;
  private readonly signals: MessageBudget;

  constructor(now: number) {
    this.joins = new MessageBudget(1, 4, now);
    this.signals = new MessageBudget(12, 96, now);
  }

  allow(kind: VoiceMessage['kind'], now: number): boolean {
    if (kind === 'leave' || kind === 'ready') return true;
    return (kind === 'join' ? this.joins : this.signals).spend(now);
  }
}

/** One per room. Only the signaling handshake travels here. A player holds a place while
 * granting microphone access but no peer learns about them until both ends are ready. */
export class RoomVoice {
  private readonly admitted = new Set<number>();
  private readonly ready = new Set<number>();

  constructor(private readonly room: VoiceRoom, private readonly send: (id: number, message: VoiceMessage) => void) {}

  private notify(id: number, kind: VoiceMessage['kind'], peer = 0): void {
    this.send(id, { type: MessageType.Voice, kind, peer, data: '' });
  }

  leave(id: number): void {
    this.admitted.delete(id);
    if (this.ready.delete(id)) {
      for (const other of this.ready) this.notify(other, 'leave', id);
    }
  }

  unavailable(id: number): void {
    this.leave(id);
    this.notify(id, 'unavailable');
  }

  /** Free Roam shares one channel regardless of sports or location. In Survival, a player
   * who is out loses access immediately, even if negotiation has already finished. */
  refresh(): void {
    if (!this.admitted.size || this.room.mode !== 'zombies') return;
    for (const id of this.admitted) {
      if (!this.room.zombies.isPlaying(id)) this.unavailable(id);
    }
  }

  receive(id: number, message: VoiceMessage): void {
    const { kind, peer, data } = message;
    if (kind === 'leave') {
      if (peer === 0) this.leave(id);
      return;
    }
    if (kind !== 'join' && kind !== 'ready' && kind !== 'offer' && kind !== 'answer' && kind !== 'ice') return;
    const admitted = this.admitted.has(id);
    if (!admitted && kind !== 'join') return;
    this.refresh();
    if (admitted && !this.admitted.has(id)) return; // refresh already sent unavailable
    if (kind === 'join') {
      if (!admitted) {
        if (this.room.mode === 'zombies' && !this.room.zombies.isPlaying(id)) return this.notify(id, 'unavailable');
        if (this.admitted.size >= VOICE_LIMIT) return this.notify(id, 'full');
        this.admitted.add(id);
      }
      return this.notify(id, 'joined', id);
    }
    if (kind === 'ready') {
      if (this.ready.has(id)) return;
      for (const other of this.ready) {
        this.notify(id, 'peer', other);
        this.notify(other, 'peer', id);
      }
      this.ready.add(id);
      return;
    }
    if (!this.ready.has(id) || !this.ready.has(peer) || peer === id) return;
    this.send(peer, { type: MessageType.Voice, kind, peer: id, data });
  }
}
