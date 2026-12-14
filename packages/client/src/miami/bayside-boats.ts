import { miamiToWorld } from '@game/shared';
import type { MarinaBoat } from '@game/shared/miami-crossings-code';

const basin = miamiToWorld(-5301.53, -412.34);
const nearLimit = 6;

/** Use the marina's existing two LODs. A 60 m radius can contain over
 * twenty full hulls among the fingers. Only the closest need that detail. */
export class BaysideBoats {
  private readonly berths = new Map<MarinaBoat, number>();
  private readonly order: MarinaBoat[] = [];
  private readonly detailed = new Set<MarinaBoat>();
  private distant = false;

  constructor(
    boats: readonly MarinaBoat[],
    private readonly low: boolean
  ) {
    for (const b of boats) {
      if (!/^w95882015[2468]:/.test(b.id)) continue;
      this.berths.set(b, this.order.length);
      this.order.push(b);
    }
  }

  pick(x: number, z: number): void {
    this.distant = Math.hypot(x - basin.x, z - basin.z) > 435;
    this.detailed.clear();
    if (this.distant) return;
    const d2 = (b: MarinaBoat) => (b.x - x) ** 2 + (b.z - z) ** 2;
    this.order.sort((a, b) => d2(a) - d2(b));
    for (let i = 0; i < Math.min(this.order.length, nearLimit); i++) this.detailed.add(this.order[i]!);
  }

  level(b: MarinaBoat, distance: number, near: number): 'near' | 'far' | 'skip' {
    const berth = this.berths.get(b);
    if (berth === undefined) return distance <= near ? 'near' : 'far';
    if (this.distant || (this.low && distance > 150 && berth % 2 === 1)) return 'skip';
    return distance <= near && this.detailed.has(b) ? 'near' : 'far';
  }
}
