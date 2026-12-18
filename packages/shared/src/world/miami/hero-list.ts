/**
 * Real Miami's hero hotels (MI5 on, docs/miami/facades.md): drawn and made solid from their facade records
 * (hero-solids.ts), not the blockout. Not in the first download: the barrel has only their ids (heroes.ts, kept equal by
 * hero-colliders.test.ts). Add one in both, then `pnpm --filter @game/miami hero-footprints`.
 */
export interface MiamiHero {
  /** Landmark key (assets/miami/landmarks.json) and facade record name. */
  key: string;
  /** Footprint id (assets/miami/buildings.json). */
  buildingId: string;
  /** `?at=` place that shows it, if any. */
  place?: string;
}

import { OCEAN_DRIVE_FRONTAGE } from './frontage-list';

/** The west side of Ocean Drive from 5th to 15th, including the generated frontage between landmarks. */
export const OCEAN_DRIVE_HEROES: readonly MiamiHero[] = [
  { key: 'colony', buildingId: 'sb-w435587753', place: 'coloni' },
  { key: 'breakwater', buildingId: 'sb-w380875541', place: 'breakwaiter' },
  { key: 'clevelander', buildingId: 'sb-w688392280', place: 'brooklyner' },
  { key: 'cardozo', buildingId: 'sb-w380861903', place: 'cardoza' },
  { key: 'park-central', buildingId: 'sb-w255394411', place: 'park-centrale' },
  { key: 'majestic', buildingId: 'sb-w255394287', place: 'majestique' },
  { key: 'avalon', buildingId: 'sb-w380861898', place: 'avalone' },
  { key: 'beacon', buildingId: 'sb-w380861901', place: 'deacon' },
  { key: 'casa-casuarina', buildingId: 'sb-w380875533', place: 'casa-casualina' },
  { key: 'carlyle', buildingId: 'sb-w380861944', place: 'carlysle' },
  // The rest of Ocean Drive's west side: generic Deco records (tools/miami/src/frontage.ts) until each gets a photo-first one.
  // Retain the original frontage order in MIAMI_HERO_IDS when a hotel becomes hand-built.
  ...[
  ...OCEAN_DRIVE_FRONTAGE,
  { key: 'tides', buildingId: 'sb-w435564762', place: 'tydes' },
  { key: 'victor', buildingId: 'sb-w301712972', place: 'hotel-vector' },
  { key: 'leslie', buildingId: 'sb-w380861927', place: 'lesley' },
  { key: 'pelican', buildingId: 'sb-w380861917', place: 'pelicano' },
  { key: 'news-cafe', buildingId: 'sb-w380861924', place: 'views-cafe' },
  { key: 'mangos', buildingId: 'sb-w255402204', place: 'mangles' },
  { key: 'edison', buildingId: 'sb-w380875540', place: 'addison' },
  { key: 'congress', buildingId: 'sb-w380875534', place: 'congrats' },
  { key: 'palace', buildingId: 'sb-w380875535', place: 'palais' },
  { key: 'waldorf-towers', buildingId: 'sb-w380861939', place: 'wallsdorf' },
  { key: 'netherland', buildingId: 'sb-w380861921', place: 'netherland-condominium' },
  { key: 'winter-haven', buildingId: 'sb-w380861954', place: 'winter-heaven' },
  { key: 'crescent', buildingId: 'sb-w380861934', place: 'cressent' },
  ].sort((a, b) => a.buildingId.localeCompare(b.buildingId)),
];

const lincoln: MiamiHero = { key: 'lincoln-theatre', buildingId: 'sb-w120105957' };
export const MIAMI_HEROES: readonly MiamiHero[] = [...OCEAN_DRIVE_HEROES, lincoln];

// The kit has already reserved these landmarks. Include them in the hero
// bake and collisions without claiming the same footprint twice in the classifier.
export const MIAMI_FACADE_HEROES: readonly MiamiHero[] = [
  ...OCEAN_DRIVE_HEROES,
  { key: 'colonie-theatre', buildingId: 'sb-w589360337' },
  lincoln,
  { key: 'delano', buildingId: 'sb-w263592326', place: 'delano' },
  { key: 'national', buildingId: 'sb-w263592327', place: 'nationale' },
  { key: 'sagamore', buildingId: 'sb-w263592328', place: 'sagamoor' },
  { key: 'raleigh', buildingId: 'sb-w263592316', place: 'rally' },
  { key: 'shelborne', buildingId: 'sb-w917311823', place: 'shellborne' },
  { key: 'espanola-drexel-north', buildingId: 'sb-w435736930' },
  { key: 'espanola-arcade', buildingId: 'sb-w435738067' },
  { key: 'espanola-way', buildingId: 'sb-w640953833' },
  { key: 'espanola-drexel-south', buildingId: 'sb-w827412352' },
  { key: 'espanola-cafes', buildingId: 'sb-w827412351' },
  { key: 'espanola-esme', buildingId: 'sb-w827412350' },
  { key: 'kill-your-idol', buildingId: 'sb-w381111127' },
  { key: 'hispaniola', buildingId: 'sb-w435740177', place: 'hispaniola-apartments' },
  { key: 'wolfsonian', buildingId: 'sb-w449002308', place: 'wolfsonia' },
  { key: 'm2', buildingId: 'sb-w381111126' },
  { key: 'twist', buildingId: 'sb-w827412345' },
  { key: 'fillmore', buildingId: 'sb-w590186837', place: 'fillmoor' },
  { key: 'new-world-center', buildingId: 'sb-w277037894', place: 'new-world-center' },
  { key: 'miami-beach-post-office', buildingId: 'sb-w316984493', place: 'miami-beach-main-post-office' },
  { key: 'miami-beach-police-hq', buildingId: 'sb-w435512779', place: 'miami-beach-police-hq' },
  { key: 'old-city-hall', buildingId: 'sb-w436108380', place: 'old-city-hall' },
  { key: 'miami-beach-city-hall', buildingId: 'sb-w296949744', place: 'miami-beach-city-hall' },
  { key: 'tiffany', buildingId: 'sb-w435578344', place: 'tiffeny' },
  { key: 'essex-house', buildingId: 'sb-w435747736', place: 'essix-house' },
  { key: 'kent', buildingId: 'sb-w640953799', place: 'kant' },
  { key: 'webster', buildingId: 'sb-w255402013', place: 'wobster' },
  { key: 'marlin', buildingId: 'sb-w255402268', place: 'marlon' },
  { key: 'deco-welcome-center', buildingId: 'sb-w380875536', place: 'deco-welcome' },
  { key: 'southeast-financial-center', buildingId: 'dt-w398246359', place: 'southeast-financial' },
  { key: 'four-seasons', buildingId: 'bk-w933174532', place: 'four-seasons' },
  { key: 'icon-brickell-north-tower', buildingId: 'bk-w296968438' },
  { key: 'icon-brickell-south-tower', buildingId: 'bk-w296968436' },
  { key: 'icon-brickell-viceroy', buildingId: 'bk-w296968437' },
  { key: 'icon-brickell-annex', buildingId: 'bk-w300220078' },
  { key: 'icon-brickell-pavilion', buildingId: 'bk-w436125027' },
  { key: 'panorama-tower', buildingId: 'bk-w676817045', place: 'panorama' },
];
