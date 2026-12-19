import type { Vector4 } from 'three/webgpu';
import {
  BARRICADE_HALF_DEPTH, BARRICADE_HALF_SPAN, GEAR_USES, gearHalfDepth, gearHalfSpan,
  type Barricade, type FieldGear, type gearSite,
} from '@game/shared';
import { needsPower, utilityPowered, type ZombieStateMessage } from '@game/shared';
import { drawUtility } from './safehouse-models';
import { powerAt } from './harbor-lighting';

export type GearSite = ReturnType<typeof gearSite>;
type Unit = GearSite & { level: number };
type Box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number,
  roll?: number, glow?: boolean, pitch?: number) => void;

/** Cache visible poses, including the three-step charge gauges. New packets with identical
 * art (e.g. a single turret shot) leave the fort's shared instance buffers untouched. */
export class FieldGearView {
  readonly shown: Unit[] = [];
  preview: GearSite | undefined;

  update(gear: readonly FieldGear[] | undefined, panels: readonly Barricade[],
    at: { x: number; z: number }, banks: Vector4, preview?: GearSite, state?: ZombieStateMessage): boolean {
    let n = 0, changed = false;
    const prev = this.preview;
    if (prev?.kind !== preview?.kind || prev?.x !== preview?.x || prev?.y !== preview?.y ||
      prev?.z !== preview?.z || prev?.yaw !== preview?.yaw) {
      this.preview = preview && { ...preview };
      changed = true;
    }
    if (gear) for (const g of gear) {
      if (g.packed) continue;
      const p = g.kind === 'electric' ? panels.find(b => b.id === g.panel && !b.socket && b.hp > 0) : g;
      if (!p || (p.x - at.x) ** 2 + (p.z - at.z) ** 2 > 65 ** 2) continue;
      let level = 1;
      if (needsPower(g.kind) && (!state?.fort || !utilityPowered(g, gear, state.fort.power, state.wave, state.phase))) level = -1;
      else if (g.kind === 'sensor' || g.kind === 'alarm' || g.kind === 'locker' || g.kind === 'genset') level = Number(g.remaining > 0);
      else if (g.kind === 'medStation' || g.kind === 'repairStation') level = Math.ceil(g.remaining * 3 / GEAR_USES[g.kind]);
      else if (g.kind === 'ammoPress') level = 3;
      else if (g.kind === 'spotlight') level = Number(powerAt(banks, p) < 0.5);
      else if (g.kind === 'electric') level = g.remaining % 2 ? -1 : 1; // Snap to a new arc after each shock.
      else if (g.kind === 'ammoBox' || g.kind === 'turret' || g.kind === 'speaker') {
        level = Math.ceil(g.remaining * 3 / GEAR_USES[g.kind]);
      }
      const old = this.shown[n++];
      if (old && old.kind === g.kind && old.x === p.x && old.y === p.y && old.z === p.z &&
        old.yaw === p.yaw && old.level === level) continue;
      this.shown[n - 1] = { kind: g.kind, x: p.x, y: p.y, z: p.z, yaw: p.yaw, level };
      changed = true;
    }
    if (this.shown.length === n) return changed;
    this.shown.length = n;
    return true;
  }
}

const sides = [-1, 1];
const rubber = 0x152029, slate = 0x354954, steel = 0x98aeb5, amber = 0xffa52b;
const ice = 0x5cecff, pink = 0xff5ca3, mint = 0x70ffca, red = 0xff563d;

/** Amber open corners show the proposed footprint. Only a server-confirmed unit gets a model. */
export function drawFootprint({ kind }: GearSite, box: Box): void {
  const w = kind === 'electric' ? BARRICADE_HALF_SPAN : gearHalfSpan(kind);
  const d = kind === 'electric' ? BARRICADE_HALF_DEPTH : gearHalfDepth(kind);
  const y = kind === 'electric' ? 1.51 : 0.06;
  for (const side of sides) for (const end of sides) {
    box(side * (w - 0.093), y, end * (d - 0.018), 0.186, 0.032, 0.036, amber, 0, true);
    box(side * (w - 0.018), y, end * (d - 0.098), 0.036, 0.032, 0.124, amber, 0, true);
  }
  if (kind === 'camera' || kind === 'floodlight' || kind === 'turret' || kind === 'spotlight' || kind === 'speaker') {
    for (let i = 0; i < 3; i++) box(0, y, -d - 0.064 * i, 0.275 - 0.098 * i, 0.032, 0.058, amber, 0, true);
  }
}

/** Shared box batches, local forward -Z. The different silhouettes and colours are readable
 * from above, from either approach on foot, and with the street lights out. */
export function drawFieldGear({ kind, level }: Unit, box: Box): void {
  switch (kind) {
    default: return drawUtility(kind, level, box);
    case 'electric': {
      // Clip onto the portable posts, above the existing two-sided health gauge.
      const x = BARRICADE_HALF_SPAN - 0.24;
      for (const sign of sides) {
        box(sign * x, 1.48, 0, 0.19, 0.19, 0.23, slate);
        box(sign * x, 1.58, 0, 0.135, 0.065, 0.16, ice, 0, true);
        box(sign * x, 1.64, 0, 0.1, 0.06, 0.12, steel);
      }
      const heights = [0, 0.08, -0.03, 0, -0.09, 0.06, 0.01, 0.09, -0.05, 0];
      const dx = x * 2 / (heights.length - 1);
      for (let i = 1; i < heights.length; i++) {
        const a = heights[i - 1]! * level, b = heights[i]! * level;
        box(-x + dx * (i - 0.5), 1.58 + (a + b) / 2, 0, Math.hypot(dx, b - a) + 0.01, 0.031, 0.035,
          i % 3 ? ice : 0xe3ffff, Math.atan2(b - a, dx), true);
      }
      break;
    }
    case 'turret': {
      // Low, splayed stand and a single bright tracking eye under a striped hood.
      for (const sign of sides) for (const end of sides) {
        box(sign * 0.22, 0.21, end * 0.19, 0.079, 0.47, 0.095, slate, sign * 0.48);
        box(sign * 0.315, 0.046, end * 0.19, 0.135, 0.092, 0.15, rubber);
      }
      box(0, 0.46, 0, 0.41, 0.15, 0.5, steel);
      box(0, 0.58, 0, 0.27, 0.12, 0.27, rubber);
      box(0, 0.795, 0, 0.49, 0.33, 0.45, slate);
      box(0, 0.968, -0.03, 0.53, 0.073, 0.54, 0x2a8477);
      box(0, 0.85, -0.239, 0.37, 0.113, 0.05, rubber);
      box(0, 0.85, -0.27, 0.17, 0.049, 0.02, red, 0, true);
      box(0, 0.707, -0.32, 0.17, 0.11, 0.25, rubber);
      box(0, 0.707, -0.404, 0.185, 0.125, 0.022, amber);
      for (const side of sides) {
        box(side * 0.171, 0.999, -0.031, 0.037, 0.022, 0.542, amber);
        box(side * 0.265, 0.72, 0, 0.062, 0.26, 0.36, 0x2a8477);
        box(side * 0.3, 0.74, 0, 0.026, 0.087, 0.12, steel);
      }
      for (let i = 0; i < 3; i++) box((i - 1) * 0.097, 0.8, 0.231, 0.064, 0.07, 0.02, i < level ? mint : rubber, 0, i < level);
      break;
    }
    case 'wire': {
      for (const sign of sides) {
        box(sign * 1.09, 0.06, 0, 0.17, 0.12, 0.5, rubber);
        box(sign * 1.09, 0.33, 0, 0.084, 0.62, 0.085, steel);
        box(sign * 1.09, 0.6, 0, 0.125, 0.09, 0.125, amber, 0, true);
      }
      for (const y of [0.18, 0.49]) box(0, y, 0, 2.23, 0.023, 0.038, steel);
      for (let i = -2; i <= 2; i++) for (const sign of sides) {
        box(i * 0.436, 0.337, sign * 0.037, 0.61, 0.027, 0.027, 0xb1c4c9, sign * 0.67);
        box(i * 0.436, 0.49, 0, 0.035, 0.164, 0.035, slate, sign * 0.6);
      }
      break;
    }
    case 'ammoBox': {
      box(0, 0.055, 0, 0.69, 0.11, 0.43, rubber);
      box(0, 0.23, 0, 0.66, 0.27, 0.4, 0xbc691e);
      box(0, 0.373, 0, 0.69, 0.032, 0.43, rubber);
      box(0, 0.436, 0, 0.7, 0.095, 0.44, amber);
      for (const sign of sides) {
        box(sign * 0.238, 0.26, 0, 0.063, 0.458, 0.45, slate);
        for (const end of sides) box(sign * 0.238, 0.359, end * 0.23, 0.086, 0.09, 0.026, steel);
        box(0, 0.23, sign * 0.202, 0.328, 0.202, 0.017, rubber);
        for (let i = 0; i < 3; i++) box((i - 1) * 0.087, 0.23, sign * 0.214, 0.047, 0.133, 0.01,
          i < level ? 0xffedc2 : slate, -0.25, i < level);
      }
      box(0, 0.532, 0, 0.25, 0.04, 0.053, rubber);
      for (const sign of sides) box(sign * 0.111, 0.505, 0, 0.034, 0.064, 0.048, rubber);
      break;
    }
    case 'proximity':
    case 'remote': {
      // Different footprints and symbols distinguish the two traps even without colour.
      const remote = kind === 'remote';
      const size = remote ? 0.475 : 0.36;
      const color = remote ? pink : amber;
      box(0, 0.051, 0, size, 0.102, 0.35, rubber);
      box(0, 0.11, 0, size - 0.03, 0.05, 0.325, color, 0, true);
      box(0, 0.151, 0, size - 0.06, 0.059, 0.295, slate);
      for (const sign of sides) {
        box(sign * (size / 2 - 0.049), 0.125, 0, 0.061, 0.137, 0.363, rubber);
        if (remote) box(sign * 0.051, 0.192, 0, 0.041, 0.022, 0.179, color, 0, true);
      }
      if (remote) {
        box(0.184, 0.3, 0, 0.025, 0.25, 0.025, steel);
        box(0.184, 0.423, 0, 0.048, 0.055, 0.048, pink, 0, true);
      } else {
        box(0, 0.192, -0.041, 0.063, 0.022, 0.124, color, 0, true);
        box(0, 0.192, 0.078, 0.053, 0.022, 0.051, color, 0, true);
      }
      break;
    }
    case 'speaker': {
      box(0, 0.05, 0, 0.48, 0.1, 0.36, rubber);
      box(0, 0.434, 0, 0.46, 0.7, 0.32, 0x55416e);
      box(0, 0.447, -0.16, 0.407, 0.62, 0.035, rubber);
      for (const sign of sides) {
        box(sign * 0.19, 0.45, 0, 0.05, 0.72, 0.36, slate);
        box(sign * 0.12, 0.824, 0, 0.042, 0.095, 0.048, steel);
      }
      box(0, 0.867, 0, 0.282, 0.043, 0.052, rubber);
      for (const y of [0.324, 0.61]) for (const roll of [0, Math.PI / 4]) {
        const dz = roll ? -0.002 : 0;
        box(0, y, -0.182 + dz, 0.195, 0.195, 0.023, pink, roll, true);
        box(0, y, -0.201 + dz, 0.158, 0.158, 0.024, slate, roll);
        box(0, y, -0.221 + dz, 0.062, 0.062, 0.022, steel, roll);
      }
      for (let i = 0; i < 3; i++) box((i - 1) * 0.08, 0.6, 0.166, 0.044, 0.055 + 0.045 * i, 0.027,
        i < level ? pink : rubber, 0, i < level);
      break;
    }
    case 'spotlight': {
      box(0, 0.05, 0, 0.62, 0.1, 0.41, rubber);
      box(0, 0.166, 0, 0.4, 0.17, 0.33, amber);
      box(0, 0.878, 0, 0.068, 1.31, 0.068, steel);
      box(0, 0.552, 0, 0.113, 0.61, 0.113, slate);
      box(0, 0.853, 0, 0.131, 0.061, 0.131, amber);
      box(0, 1.554, 0, 0.77, 0.064, 0.08, slate);
      for (const sign of sides) {
        const x = sign * 0.212;
        box(sign * 0.15, 0.327, 0, 0.042, 0.535, 0.058, steel, sign * 0.55);
        box(x, 1.71, 0, 0.367, 0.265, 0.172, amber, 0, false, -0.27);
        box(x, 1.688, -0.074, 0.335, 0.225, 0.073, rubber, 0, false, -0.27);
        box(x, 1.676, -0.116, 0.287, 0.166, 0.019, level ? 0xfff6c4 : steel, 0, !!level, -0.27);
        box(x, 1.73, 0.086, 0.2, 0.092, 0.052, slate, 0, false, -0.27);
      }
    }
  }
}
