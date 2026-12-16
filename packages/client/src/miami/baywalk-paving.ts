import { miamiToWorld } from '@game/shared';
import { BAYWALK, walkWidth } from '@game/shared/miami-bayfront';
import { clipToBox } from '@game/shared/miami-ground';

type Plan = readonly (readonly [number, number])[];

// Both the plaza and the two footways use a depth bias that can put them
// above the south ramp. Only omit the rectangle covered by the last straight
// span, leaving 10 cm of overlap inside the 4 m inland apron.
const last = BAYWALK.at(-1)!;
const { x: east, z: north } = miamiToWorld(...BAYWALK.at(-2)!);
const { x, z: south } = miamiToWorld(...last);
const west = x - walkWidth(last[1]) - 3.9;

export function meetsSouthRamp(plan: Plan): boolean {
  return !plan.every(([x]) => x <= west) && !plan.every(([x]) => x >= east)
    && !plan.every(([, z]) => z <= north) && !plan.every(([, z]) => z >= south);
}

/** Cut a convex paving polygon into the four disjoint strips outside the deck. */
export function paveOutsideRamp(plan: Plan, pave: (piece: Plan) => void): void {
  if (!meetsSouthRamp(plan)) return pave(plan);
  pave(clipToBox(plan, -Infinity, Infinity, -Infinity, north));
  pave(clipToBox(plan, -Infinity, Infinity, south, Infinity));
  pave(clipToBox(plan, -Infinity, west, north, south));
  pave(clipToBox(plan, east, Infinity, north, south));
}
