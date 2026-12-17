import { VOLLEY_COURT as C } from './volleyball';
import { courtPoint, LUMMUS_COURTS } from '../world/miami/lummus-courts';

interface Point { x: number; z: number }

/** Games use the regulation court's coordinates internally, including flights on the wire.
 * At the beach boundary rotate with the tape and shorten the depth to the measured baseline.
 * Y in a game is height above the sand at the player's (or ball's) feet. */
export class VolleyFrame {
  readonly court;
  constructor(readonly number: number) {
    this.court = LUMMUS_COURTS[number - 1]!;
  }

  local(x: number, z: number): Point {
    const c = this.court, cos = Math.cos(c.yaw), sin = Math.sin(c.yaw);
    const dx = x - c.x, dz = z - c.z;
    return { x: C.x + dx * cos - dz * sin, z: C.z + (dx * sin + dz * cos) * C.halfLength / c.halfLength };
  }

  world(p: Point): Point {
    return courtPoint(this.court, p.x - C.x, (p.z - C.z) * this.court.halfLength / C.halfLength);
  }

  aim(yaw: number): number {
    const angle = yaw - this.court.yaw;
    return Math.atan2(Math.sin(angle), Math.cos(angle) * C.halfLength / this.court.halfLength);
  }
}
