import type { ZonePiece } from '../../physics';
import { gymLocal, gymPoint, LUMMUS_GYM as gym, WEIGHT_STATIONS } from './lummus-gym';
import { beachColliderPieces } from './stations';

/** One terrain lift per fixture. Keep the open bays under the pull-ups and ladder
 * walkable, with only the steel and cast supports solid. Soft straps can swing aside. */
export function gymPieces(): ZonePiece[] {
  return beachColliderPieces(gym.equipment.map(({ part, u, v }) => {
    const boxes: number[] = [];
    const box = (du: number, dv: number, bottom: number, top: number, hx: number, hz: number, floor = false) => {
      const p = gymPoint(u + du, v + dv);
      boxes.push(p.x, gym.surface + (bottom + top) / 2, p.z, hx, (top - bottom) / 2, hz,
        0, Math.sin(gym.yaw / 2), 0, Math.cos(gym.yaw / 2), floor ? 1 : 0);
    };
    switch (part) {
      case 'tree':
        box(0, 0, -0.08, 2.13, 0.37, 0.37);
        for (const sign of [-1, 1]) {
          box(0, sign * 1.05, 2.13, 3.53, 0.13, 1.05);
          box(sign * 1.05, 0, 2.13, 3.53, 1.05, 0.13);
        }
        break;
      case 'arch':
        for (const sign of [-1, 1]) {
          for (const end of [-1, 1]) {
            box(sign * gym.archHalfWidth, end * (gym.archSpan - 0.11), -0.08, 1.25, 0.1, 0.22);
            box(sign * gym.archHalfWidth, end * (gym.archSpan - 0.39), 1.25, 2.23, 0.1, 0.29);
          }
          box(sign * gym.archHalfWidth, 0, 2.23, gym.archHeight + 0.13, 0.1, 1.65);
        }
        box(0, 0, gym.archHeight - 0.025, gym.archHeight + 0.025, gym.archHalfWidth, 1.15);
        break;
      case 'bars':
        for (const side of [-1, 0, 1]) box(0, side * gym.barSpan, -0.08, (side < 0 ? gym.barHeights[0] : gym.barHeights[1]) + 0.14, 0.06, 0.06);
        gym.barHeights.forEach((h, i) => box(0, (i - 0.5) * gym.barSpan, h - 0.022, h + 0.022, 0.022, gym.barSpan / 2));
        break;
      case 'dip':
        for (const side of [-1, 1]) box(0, side * 0.305, -0.08, gym.dipHeight + 0.025, 0.84, 0.033);
        break;
      case 'bench':
        box(0, 0, -0.08, gym.benchTop, 0.24, 0.92, true);
        break;
    }
    return { ...gymLocal(u, v), boxes };
  }));
}

/** A separate lift per station. Boxes follow the cage sides and suspended
 * bar so a player can enter the front of the bay. Loose hand weights, battle
 * ropes and stacks of spare plates stay passable. */
export function weightPieces(): ZonePiece[] {
  return beachColliderPieces(WEIGHT_STATIONS.flatMap(([part, u, v, angle]) => {
    const boxes: number[] = [];
    const yaw = gym.yaw + angle;
    const box = (du: number, dv: number, bottom: number, top: number, hw: number, hd: number, floor = false) => {
      const p = gymPoint(u + du * Math.cos(angle) + dv * Math.sin(angle), v + dv * Math.cos(angle) - du * Math.sin(angle));
      boxes.push(p.x, (bottom + top) / 2, p.z, hw, (top - bottom) / 2, hd,
        0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), floor ? 1 : 0);
    };
    switch (part) {
      case 'locker':
        box(0, 0, -0.14, 2.6, 3.03, 1.22, true);
        box(0, 1.57, 2.37, 2.88, 2.95, 0.35);
        break;
      case 'rack':
      case 'press': {
        const drop = part === 'press' ? 0.39 : 0;
        for (const side of [-1, 1]) {
          box(side * 0.6, 0, -0.03, 2.32, 0.07, 0.67);
          box(side * 0.78, 0.57, 1.22 - drop, 1.67 - drop, 0.09, 0.225);
        }
        box(0, 0.57, 1.405 - drop, 1.49 - drop, 1.02, 0.045);
        box(0, 0, 2.19, 2.32, 0.65, 0.65);
        break;
      }
      case 'bench':
        box(0, 0, -0.03, 0.46, 0.22, 0.62, true);
        break;
      case 'incline':
        box(0, 0.06, -0.03, 0.45, 0.22, 0.51, true);
        box(0, 0.43, 0.45, 0.74, 0.18, 0.16);
        break;
      case 'dumbbells': box(0, 0.02, -0.03, 1.14, 0.97, 0.51); break;
      case 'kettles': box(0, 0.03, -0.03, 0.93, 0.56, 0.34); break;
      case 'balls': box(0, 0.06, -0.03, 1.05, 0.51, 0.36); break;
      case 'tree': box(-0.09, 0, -0.03, 1.46, 0.35, 0.36); break;
      case 'barbell':
        for (const side of [-1, 1]) box(0.8 * side, 0, -0.03, 0.45, 0.15, 0.225, true);
        break;
      default: return [];
    }
    return [{ ...gymLocal(u, v), boxes }];
  }));
}
