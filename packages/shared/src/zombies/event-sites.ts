/** Stable wire IDs. Each marker sits on a sidewalk facing its street (+z at yaw 0). */
export const CITY_EVENT_SITES = [
  { id: 1, name: 'Pelican Fuel', x: -46.5, y: 0, z: -262, yaw: -Math.PI / 2 },
  { id: 2, name: 'Biscayne Mutual Bank', x: -23, y: 0, z: -166.5, yaw: 0 },
  { id: 3, name: 'West Harbor', x: -46.5, y: 0, z: -180, yaw: -Math.PI / 2 },
  { id: 4, name: 'Harbor Key Market', x: 23.5, y: 0, z: -194, yaw: Math.PI / 2 },
  { id: 5, name: 'Hotel Maravela', x: -19, y: 0, z: -38.5, yaw: Math.PI },
  { id: 6, name: 'Club Lucero', x: -62, y: 0, z: 20.5, yaw: 0 },
  { id: 7, name: 'Mangle Café', x: 25.5, y: 0, z: 13, yaw: Math.PI / 2 },
  { id: 8, name: 'Bayfront Motor Works', x: 21, y: 0, z: 67.5, yaw: Math.PI },
  { id: 9, name: 'Casa Luma', x: -28, y: 0, z: -430.5, yaw: Math.PI },
  { id: 10, name: 'Caffè Lanterna', x: 42.5, y: 0, z: -407, yaw: Math.PI / 2 },
  { id: 11, name: 'Palazzo Mare', x: 6.5, y: 0, z: -462, yaw: -Math.PI / 2 },
  { id: 12, name: 'Lantern Yacht Club', x: 55.5, y: 0, z: -415, yaw: -Math.PI / 2 },
] as const;

export type CityEventSite = typeof CITY_EVENT_SITES[number];
export const cityEventSite = (id: number): CityEventSite | undefined => CITY_EVENT_SITES[id - 1];
