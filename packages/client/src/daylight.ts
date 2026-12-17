import { smooth } from '@game/shared/sunlight';
export { nightOf, sunAngles, sunHeight } from '@game/shared/sunlight';

/** The storm diffuses moonlight. Ramp to zero before suspending shadow map updates. */
export const moonContrast = (cloud: number, night: number): number =>
  1 - smooth(0.68, 0.95, cloud) * smooth(0.6, 0.98, night);

/** The afterglow (0..1): strongest just after sunset (before sunrise), gone by full night and by golden hour. */
export const duskOf = (sunY: number): number => smooth(-0.22, -0.05, sunY) * (1 - smooth(0, 0.14, sunY));

/** The golden hour (0..1): the sun low but up, warm light and long shadows; full at about 15 degrees and under. */
export const goldenOf = (sunY: number): number => smooth(-0.04, 0.04, sunY) * (1 - smooth(0.2, 0.5, sunY));
