/**
 * The street cast: everyday Rocketbox bodies (not the police, staff or sports casts), with the clip
 * set for their skeleton. The server's `look` indexes this list, so keep its length in step with
 * PED_LOOKS on the server.
 */
export const PED_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-1', clips: 'rocketbox/female' },
  { model: 'characters/civilian-2', clips: 'rocketbox/male' },
  { model: 'characters/civilian-3', clips: 'rocketbox/female' },
  { model: 'characters/civilian-4', clips: 'rocketbox/male' },
  { model: 'characters/civilian-5', clips: 'rocketbox/female' },
  { model: 'characters/civilian-9', clips: 'rocketbox/male' },
  { model: 'characters/civilian-10', clips: 'rocketbox/female' },
  { model: 'characters/civilian-11', clips: 'rocketbox/female' },
  { model: 'characters/civilian-12', clips: 'rocketbox/female' },
  { model: 'characters/civilian-13', clips: 'rocketbox/male' },
  { model: 'characters/civilian-14', clips: 'rocketbox/female' },
  { model: 'characters/civilian-15', clips: 'rocketbox/female' },
  { model: 'characters/civilian-16', clips: 'rocketbox/female' },
  { model: 'characters/civilian-17', clips: 'rocketbox/male' },
  { model: 'characters/civilian-18', clips: 'rocketbox/male' },
  // Added 2026-12-06 for a crowd that looks like Miami's: more men, and more than one darker skin tone.
  // 15: was civilian-36 (a full-length hooded cloak that read as a grey shroud on the beach, with a hat over the hood); the slot keeps its index so server looks still map
  { model: 'characters/civilian-21', clips: 'rocketbox/female' }, // 15
  { model: 'characters/civilian-37', clips: 'rocketbox/male' }, // 16
  { model: 'characters/civilian-38', clips: 'rocketbox/male' }, // 17
  { model: 'characters/civilian-39', clips: 'rocketbox/male' }, // 18
  { model: 'characters/civilian-31', clips: 'rocketbox/male' }, // 19
  { model: 'characters/civilian-30', clips: 'rocketbox/male' }, // 20
  { model: 'characters/civilian-27', clips: 'rocketbox/female' }, // 21
  { model: 'characters/civilian-28', clips: 'rocketbox/female' }, // 22
  { model: 'characters/civilian-29', clips: 'rocketbox/female' }, // 23
  { model: 'characters/civilian-32', clips: 'rocketbox/male' }, // 24
];

/**
 * The order tiers take bodies from PED_CAST: a tier holding `n` bodies holds the first `n` of these, so Low (5) and
 * Medium (10) each get an even mix of women and men and of skin tones, and leave out civilian-1 (every new player's
 * default body, so a passer-by is never taken for a player). Append-only like PED_CAST.
 */
export const CAST_ORDER: readonly number[] = [15, 16, 4, 17, 2, 1, 6, 18, 8, 5, 0, 3, 7, 9, 10, 11, 12, 13, 14, 19, 20, 21, 22, 23, 24];

/** The street body a tier holding `size` bodies draws for `look`: that look's own body if the tier holds it, else one it does. */
export function streetCast(look: number, size: number): (typeof PED_CAST)[number] {
  const n = Math.max(1, Math.min(CAST_ORDER.length, size));
  const at = CAST_ORDER.indexOf(look % PED_CAST.length);
  return PED_CAST[at >= 0 && at < n ? CAST_ORDER[at]! : CAST_ORDER[look % n]!]!;
}

/** The bodies a tier holding `size` bodies loads. */
export const tierCast = (size: number): (typeof PED_CAST)[number][] => CAST_ORDER.slice(0, Math.max(1, size)).map((i) => PED_CAST[i]!);
