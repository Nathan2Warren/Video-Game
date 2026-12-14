/** Hero hotel ids (hero-list.ts), left out of the blockout. */
export const MIAMI_HERO_IDS: ReadonlySet<string> = new Set(['sb-w435587753', 'sb-w380875541', 'sb-w688392280', 'sb-w380861903', 'sb-w255394411', 'sb-w255394287', 'sb-w380861898', 'sb-w380861901']);

export const isMiamiHero = (id: string): boolean => MIAMI_HERO_IDS.has(id);
