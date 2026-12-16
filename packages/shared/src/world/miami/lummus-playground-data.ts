/** OSM w595296289 from assets/miami/landuse.json. All positions in packet-local metres.
 * The equipment positions are estimates inside the footprint, between the two paths. */
export const LUMMUS_PLAYGROUND = {
  osm: 'w595296289',
  towerHeight: 3.65, // 2.1 m of headroom above the deck.
  outline: [[230.67, -984.86], [230.12, -965.07], [227.36, -957.56], [238.8, -955.09], [250.84, -965.07], [241.41, -986.54]],
  equipment: [
    { part: 'slide', x: 236, z: -980 },
    { part: 'swings', x: 241, z: -969.5 },
    { part: 'climber', x: 234.5, z: -963 },
  ],
} as const;
