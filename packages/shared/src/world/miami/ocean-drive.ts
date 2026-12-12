/**
 * Ocean Drive, south to north (#1220 AC11). Identify overrides by OSM way and cross-street range.
 * The segment id joins the current streets.json directly. Traffic, markings and parked cars can share the
 * dated baseline without importing the road graph into the game's entry chunk.
 *
 * The city section describes the west parking band, not where a space is legal. Check loading
 * zones, driveways and junctions separately. Null means the section doesn't cover this block.
 * Event closures and proposed changes aren't permanent restrictions in this table.
 */
const citySection = {
  carAccess: 'southbound',
  protectedCycleSide: 'east',
  curbParking: 'west-typical',
  source: 'Miami Beach LTC 409-2025 / LTC 141-2025',
  sourceDate: '2025-09',
} as const;

export const OCEAN_DRIVE_BLOCKS = [
  { south: '5th Street', north: '6th Street', osm: 'w293376005', streetId: 'ff55d782-2f6c-4403-9e40-62117fe0fec0', ...citySection },
  { south: '6th Street', north: '7th Street', osm: 'w293376005', streetId: 'c3e3b2b0-f3f0-4c98-aad8-0240c5d80e55', ...citySection },
  { south: '7th Street', north: '8th Street', osm: 'w293376005', streetId: '081a0ea9-ee56-4bf4-9a0e-40a77b0857a2', ...citySection },
  { south: '8th Street', north: '9th Street', osm: 'w293376005', streetId: 'a6883936-a62e-486b-91ce-a2f495b48333', ...citySection },
  { south: '9th Street', north: '10th Street', osm: 'w543667480', streetId: '53e7fdd8-1eda-4219-a91a-a50fa7304714', ...citySection },
  { south: '10th Street', north: '11th Street', osm: 'w534809511', streetId: 'e30579b4-c015-4724-a512-007044f833ce', ...citySection },
  { south: '11th Street', north: '12th Street', osm: 'w534809511', streetId: '11602f51-5041-4786-8d16-77d972de7b26', ...citySection },
  { south: '12th Street', north: '13th Street', osm: 'w581123789', streetId: 'ba7cb532-2e4a-42e4-861f-49c233406ede', ...citySection },
  { south: '13th Street', north: '14th Street', osm: 'w534801564', streetId: '3b802dc6-34cc-4d34-8766-306c1081bdee', ...citySection },
  { south: '14th Street', north: '14th Place', osm: 'w534801564', streetId: '388ae012-0d1a-4ddc-b954-8a7036bddd47', ...citySection },
  // North of the city project's limits. The mapped road is bidirectional, unlike the ten blocks below it.
  {
    south: '14th Place', north: '15th Street', osm: 'w535444898', streetId: '2d9d04b5-e5c6-4c5c-b1d9-4acd1ba4a1f3',
    carAccess: 'both', protectedCycleSide: null, curbParking: null, source: 'OSM via Overture', sourceDate: '2026-11-18',
  },
] as const;
