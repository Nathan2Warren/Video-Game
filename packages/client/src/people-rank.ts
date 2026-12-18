import { PartyAct, ZOMBIE_BRUTE_LOOK, ZOMBIE_BRUTE_SCALE, ZOMBIE_LOOK, type PedSnapshot } from '@game/shared';

/** Dancers are drawn ahead of other partiers this much further away (m). */
export const DANCER_PRIORITY = 6;
/**
 * The infected are drawn ahead of everyone else this much further away (m). Only the nearest few people are drawn (a
 * quality setting), and in an outbreak the officers and pedestrians round a player used to fill those places, so a
 * zombie coming at you from 30 m wasn't drawn at all until it was nearly on you. A threat you can't see is worse than
 * a bystander popping out at the edge of the crowd.
 */
export const INFECTED_PRIORITY = 35;

/** How far off someone counts when choosing who to draw: their distance, less any priority. Lowest drawn first. */
export function drawRank(p: Pick<PedSnapshot, 'look' | 'act'>, d: number): number {
  // A Brute at twice the distance still covers as much screen as a nearby walker.
  if (p.look === ZOMBIE_BRUTE_LOOK) return d / ZOMBIE_BRUTE_SCALE - INFECTED_PRIORITY;
  if (p.look >= ZOMBIE_LOOK) return d - INFECTED_PRIORITY;
  return p.act === PartyAct.Dance || p.act === PartyAct.Cheer ? d - DANCER_PRIORITY : d;
}
