/** A reserved range below vehicle and police ids, outside the rotating pedestrian pool. */
export const OCEAN_ID = 0xdc00;
export const OCEAN_END = 0xe000;
export const isOceanPed = (id: number) => id >= OCEAN_ID && id < OCEAN_END;
