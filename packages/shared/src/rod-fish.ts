import { FISH, FishKind, fishWeightKg, type FishSpecies } from './spearfish';

/** Wire IDs for the rod and market. Keep the original school IDs, append rod-only catches here. */
export const RodKind = { ...FishKind, Snook: 11, Tarpon: 12 } as const;
export type RodKind = (typeof RodKind)[keyof typeof RodKind];

type CatchSpecies = Pick<FishSpecies, 'id' | 'name' | 'model' | 'length' | 'width' | 'height' | 'rarity' | 'sizeCm' | 'pricePerKg'>;

/**
 * The two Sawgrass catches reuse existing silhouettes at their own size. They have no school, bounty, diver score
 * or saved best. Only rod fights, landings and the market (including its demand bytes) use this longer list.
 */
export const ROD_FISH: readonly CatchSpecies[] = [
  ...FISH,
  { id: 'snook', name: 'Snook', model: FISH[FishKind.SpanishMackerel]!.model, length: 0.72, height: 0.17, width: 0.105, rarity: 'uncommon', sizeCm: [40, 110], pricePerKg: 13 },
  { id: 'tarpon', name: 'Tarpon', model: FISH[FishKind.Amberjack]!.model, length: 1.4, height: 0.38, width: 0.24, rarity: 'rare', sizeCm: [68, 195], pricePerKg: 7 },
];

/** Game weights at one metre, scaled by volume and rounded to the same tenth of a kilo as school fish. */
export function rodWeightKg(kind: RodKind, lengthCm: number): number {
  if (kind !== RodKind.Snook && kind !== RodKind.Tarpon) return fishWeightKg(kind, lengthCm);
  const kg = kind === RodKind.Snook ? 9 : 11.5;
  return Math.round(kg * (lengthCm / 100) ** 3 * 10) / 10;
}
