import {
  BACKUP_PICKUP, CARE_REACH, CROSSING_HOLD, CROSSING_RADIUS, DROP_EXPIRY, DROP_OPEN, LIFT_BOOTH, MECHANIC,
  PICKUP, POWER_LIFETIME, POWER_REACH, REVIVE_TICKS, SUPPLY_CHANNEL_TICKS, SUPPLY_REACH, SUPPLY_SITES,
  dropSite, fortAction, fortTicks, type PlayerSnapshot, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';
import type { ObjectiveBeacons } from './objective-beacons';
import { careTone } from './survival-hold';

type Projector = Pick<ObjectiveBeacons, 'mark'>;
const pads = SUPPLY_SITES.map(site => ({ ...site, y: 0 }));
const progress = (end: number, tick: number, duration: number) =>
  Math.min(1, Math.max(0, 1 - (end - tick) / duration));

/** Derive every marker from the same snapshot as its prop. A cancelled hold,
 * restock, late join or changed drop site never needs a local timer reset. */
export function projectObjectives(out: Projector, state: ZombieStateMessage, tick: number, id: number,
  me: SimPlayer | undefined, peers: readonly PlayerSnapshot[]): void {
  if (state.phase === 'idle' || state.phase === 'over') return;
  const c = state.crossing;
  if (c && c.route !== 'gone' && c.route !== 'evacuated') {
    const held = c.endsAt ? progress(c.endsAt, tick, CROSSING_HOLD) : undefined;
    out.mark('ferry', c.route === 'plaza' ? BACKUP_PICKUP : PICKUP, CROSSING_RADIUS, 0.08, 2.85,
      c.action === 'leave' ? held : undefined);
    if (c.booth) out.mark('build', LIFT_BOOTH, CARE_REACH, 0.08, 1.95, c.action === 'delay' ? held : undefined);
    if (c.job === 'waiting') out.mark('mechanic', MECHANIC, CARE_REACH, 1.64, 1.18, c.action === 'help' ? held : undefined);
    // Escort orders travel with the survivor. Only their own timer is in the snapshot.
    if (me && held !== undefined && (c.action === 'follow' || c.action === 'wait' || c.action === 'board' || c.action === 'exit')) {
      out.mark('mechanic', me, 0, me.vehicle ? 3.2 : 2.15, 0.62, held);
    }
  }
  const holds = state.care?.holds;
  const drop = state.drop;
  if (drop?.landed && !drop.opened && tick < drop.landsAt + DROP_EXPIRY) {
    const site = dropSite(drop.site);
    const opening = holds?.find(h => h.action === 'open' && h.target === drop.site);
    if (site) out.mark('drop', site, CARE_REACH, 0.84, 1.72,
      opening && progress(opening.endsAt, tick, DROP_OPEN));
  }
  if (!state.joined) return;

  const { channel, searched, upgraded } = state.squad;
  for (let i = 0; i < pads.length; i++) {
    const at = pads[i]!, bit = 1 << i;
    if (!(searched & bit)) out.mark(at.kind, at, SUPPLY_REACH, 0.49, 1.25);
    else if (!(upgraded & bit)) out.mark('upgrade', at, SUPPLY_REACH, 0.92, 1.42,
      channel?.site === i ? progress(channel.endsAt, tick, SUPPLY_CHANNEL_TICKS) : undefined);
  }
  if (state.powers && (state.phase === 'wave' || state.phase === 'breather')) {
    for (const d of state.powers.pickups) {
      if (d.expiresAt > tick) out.mark(d.kind, d, POWER_REACH, 0.07, 1.66, (d.expiresAt - tick) / POWER_LIFETIME);
    }
  }

  // Only mark active work. No permanent icons over teammates, walls or parked cars.
  if (holds) for (const h of holds) {
    if (!h.endsAt || h.action === 'open' || h.action === 'recall') continue;
    const actor = h.player === id ? me : peers.find(p => p.id === h.player);
    if (!actor) continue;
    const duration = fortAction(h.action) ? fortTicks(h.action) : REVIVE_TICKS;
    if (!duration) continue;
    const kind = careTone(h.action, h.target, state.fort?.gear);
    out.mark(kind === 'revive' || kind === 'ammo' ? kind : 'build', actor, 0, h.action === 'revive' ? 1.75 : 2.15,
      0.62, progress(h.endsAt, tick, duration));
  }
}
