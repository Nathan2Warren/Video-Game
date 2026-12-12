import { MessageType, TICK_HZ, type RosterMessage, type RosterRow } from '@game/shared';
import type { Room } from './room';

/** Per-room standings. Membership changes force an update, even a resume with identical stats.
 * Check scores at most twice per second, regardless of the number of clients watching. */
export class Roster {
  private last: RosterRow[] | null = null;
  private next = 0;

  changed(): void {
    this.last = null;
  }

  update(room: Room, connected: Iterable<number>, names: ReadonlyMap<number, string>): RosterMessage | null {
    if (this.last && room.tick < this.next) return null;
    this.next = room.tick + TICK_HZ / 2;
    const players: RosterRow[] = [];
    const coop = room.mode === 'zombies';
    let changed = !this.last;
    for (const id of connected) {
      const name = names.get(id) ?? '';
      const kills = coop ? room.zombies.kills(id) : room.tallyOf(id).kills;
      const deaths = coop ? 0 : room.tallyOf(id).deaths;
      const points = coop ? room.zombies.points(id) : 0;
      const survivor = coop && room.zombies.isPlaying(id);
      const prev = this.last?.[players.length];
      if (prev && prev.id === id && prev.name === name && prev.kills === kills && prev.deaths === deaths && prev.points === points && prev.survivor === survivor) {
        players.push(prev);
      } else {
        changed = true;
        players.push({ id, name, kills, deaths, points, survivor });
      }
    }
    if (!changed && players.length === this.last?.length) return null;
    this.last = players;
    return { type: MessageType.Roster, players };
  }
}
