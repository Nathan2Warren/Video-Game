import type { SupplyProgress } from './supply-sites';

/** Prices and labels are shared so the server and the live squad panel quote the same next rank. */
export const SUPPLIES = [
  { id: 'guard', name: 'Guard', prices: [80, 160, 280], detail: 'Take 10% less damage per rank.' },
  { id: 'recovery', name: 'Recovery', prices: [60, 100, 150], detail: 'Regenerate after 3s, 1s, then immediately.' },
  { id: 'salvage', name: 'Salvage', prices: [100, 180, 300], detail: 'Earn 3 more scrap per defeat per rank.' },
  { id: 'aid', name: 'First aid', prices: [45], detail: 'Restore up to 40 HP for every standing survivor.' },
  { id: 'shelter', name: 'Safe passage', prices: [90], detail: 'Shield everyone for 5s. Once per wave.' },
] as const;
export type Supply = (typeof SUPPLIES)[number]['id'];

export interface SquadStatus extends SupplyProgress {
  runId: number;
  purchases: number;
  guard: number;
  recovery: number;
  salvage: number;
  injured: boolean;
  shelterUsed: boolean;
  shelterUntil: number;
}

export function supplyOffer(s: SquadStatus, item: typeof SUPPLIES[number]) {
  const rank = item.id === 'aid' || item.id === 'shelter' ? 0 : s[item.id];
  const cost = item.prices[rank];
  const reason = cost === undefined ? 'Max rank' : item.id === 'aid' && !s.injured ? 'Full health'
    : item.id === 'shelter' && s.shelterUsed ? 'Used this wave' : '';
  return { rank, cost, reason };
}
