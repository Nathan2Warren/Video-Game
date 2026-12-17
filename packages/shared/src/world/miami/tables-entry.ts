/**
 * `@game/shared/miami-tables`: Miami's data-table readers (#1551), kept out of the package's eager index so the client
 * pulls them only into its lazy Miami chunk (the entry-chunk guard, F10). The server imports it the same way.
 */
export * from './tables';
export * from './district-index';
export * from './bathymetry';
export * from './ground-pack';
export * from './ground-store';
export * from './places';
export * from './kit';
export * from './furniture';
export * from './waterfront';
export * from './street-lights';
export { compassOf, segDistance } from './street-lights';
export * from './lamps-table';
export * from './street-trees';
export * from './trees-table';
export * from './street-furniture';
export * from './furniture-table';
export * from './map-table';
export { placeLincolnPosts } from './lincoln-route';
