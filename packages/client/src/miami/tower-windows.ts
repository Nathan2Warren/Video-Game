import * as THREE from 'three/webgpu';
import { TowerUse } from '../skyline-towers';
import { RAIL_M, ShaftStyle } from './shaft-kit';

/** activityFor gets two 16-bit rolls from shaft-kit. Quantise the packed activity only after float32 rounding. */
export const ACTIVITY_STEPS = 2 ** 16;
const towerSeed = (use: number) => Math.round(Math.fround(use) * ACTIVITY_STEPS) * 4;

// Same PCG sequence as three/tsl hash(). As in shaft-view.ts, keep the preferences
// constant over the tower, including where a different seed is used on each face.
function roll(seed: number): number {
  const state = (Math.imul(seed, 747796405) + 2891336453) >>> 0;
  const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737);
  return Math.fround(((word ^ (word >>> 22)) >>> 0) / 4294967296);
}

export function windowGroup(use: number, mull: number) {
  const kind = Math.floor(use);
  const width = kind === TowerUse.Office ? 16 : kind === TowerUse.Hotel ? 3.9 : 7.5;
  return Math.max(1, Math.round(width / mull)) * mull;
}

export function windowMean(use: number, mull: number) {
  const seed = towerSeed(use);
  const office = Math.floor(use) === TowerUse.Office, hotel = Math.floor(use) === TowerUse.Hotel;
  const panes = Math.max(1, Math.round(7.5 / mull));
  const living = Math.min(Math.max(1, panes - 1), Math.max(2, panes * (0.4 + roll(seed) * 0.34)));
  const shade = (0.08 + roll(seed + 1) * 0.46) * (office ? 0.42 : 1);
  const neutral = (0.08 + roll(seed + 2) * 0.72) * (hotel ? 0.45 : 1);
  const tint = office ? new THREE.Color(0xfff2dc).lerp(new THREE.Color(0xd4e7ff), roll(seed + 2))
    : new THREE.Color(0xffc580).lerp(new THREE.Color(0xe0ebff), neutral);
  const activity = use - Math.floor(use);
  const area = office ? 0.975 : hotel ? 1 : living / panes;
  return { tint, activity, office, brightness: activity * area * (1 - shade * 0.8) * 0.17 };
}

export const CELL = 16;
// Pack four leases on each of 64 storeys into the same space as a residential patch.
export const LEASES = 4;
export const LIGHT_SCALE = 0.25;
const write = (out: number[], c: THREE.Color, k: number) => {
  for (const v of [c.r, c.g, c.b]) out.push(Math.round(255 * Math.min(1, v * k)));
  out.push(255);
};

/** A district's two linear RGBA atlases. One patch per different shaft finish.
 * Reserve texel zero of each patch for its unresolved mean, never mip across buildings. */
export class WindowAtlas {
  private readonly patches = new Map<string, number>();
  private readonly day: number[] = [];
  private readonly night: number[] = [];

  add(key: string, use: number, mull: number, style: number, band: number, floor: number, rail: number,
      glass: THREE.Color, trim: THREE.Color): number {
    const hit = this.patches.get(key);
    if (hit !== undefined) return hit;
    const index = this.patches.size;
    this.patches.set(key, index);
    const { tint, brightness, activity, office } = windowMean(use, mull);
    const ribbon = style === ShaftStyle.Ribbon;
    const opaque = style === ShaftStyle.Punched ? 0.64 :
      Math.min(0.9, (band + (ribbon && rail ? RAIL_M * (rail === 2 ? 1 : 0.55) : 0)) / floor);
    const paint = glass.multiplyScalar(0.52).lerp(trim, opaque);
    const mean = brightness * (1 - opaque);
    // Group offices by floor, homes by flat. Normalise the chosen lit area to
    // the shader mean so the far transition doesn't brighten a dark building.
    const weights = [1];
    let sum = 0;
    const seed = towerSeed(use);
    const floorSeed = Math.floor(roll(seed) * ACTIVITY_STEPS);
    for (let j = 1; j < CELL * CELL; j++) {
      const storey = Math.floor(j / LEASES);
      const on = office ? roll(floorSeed + (storey + 64) * 1021) <= activity * 1.25 && roll(seed + j) < 0.78
        : roll(seed + j) < activity;
      const w = on ? 0.14 + 0.6 * roll(seed + j + 1024) ** 2 : 0;
      weights.push(w);
      sum += w;
    }
    for (let j = 0; j < weights.length; j++) {
      write(this.day, paint, j ? 0.89 + 0.22 * roll(seed + j + 512) : 1);
      write(this.night, tint, mean / LIGHT_SCALE * (j && sum ? weights[j]! * (weights.length - 1) / sum : 1));
    }
    return index;
  }

  finish(name: string) {
    const side = Math.max(1, Math.ceil(Math.sqrt(this.patches.size)));
    const size = side * CELL;
    const atlas = (data: number[], channel: string) => {
      const pixels = new Uint8Array(size * size * 4);
      for (let i = 0; i < this.patches.size; i++) for (let y = 0; y < CELL; y++) {
        const src = (i * CELL + y) * CELL * 4;
        pixels.set(data.slice(src, src + CELL * 4), ((Math.floor(i / side) * CELL + y) * size + (i % side) * CELL) * 4);
      }
      const t = new THREE.DataTexture(pixels, size, size);
      t.name = 'miami-towers-' + name + '-' + channel;
      t.needsUpdate = true;
      return t;
    };
    return { day: atlas(this.day, 'day'), night: atlas(this.night, 'night'), side };
  }
}
