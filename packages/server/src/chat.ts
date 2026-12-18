import type { Room } from './room';

type Teams = Pick<Room, 'mode'> & {
  basketball: Pick<NonNullable<Room['basketball']>, 'sideOf'> | null;
  volleyball: Pick<NonNullable<Room['volleyball']>, 'slotOf'> | null;
};

/** Co-op rooms share a squad, including eliminated survivors. Never widen an unassigned team to public. */
export function chatTeam(room: Teams, id: number): string | undefined {
  if (room.mode === 'zombies' || room.mode === 'crossing') return 'squad';
  const basket = room.basketball?.sideOf(id) ?? -1;
  if (basket >= 0) return 'basket' + basket;
  const volley = room.volleyball?.slotOf(id) ?? -1;
  if (volley >= 0) return 'volley' + Math.floor(volley / 2);
  return undefined;
}
