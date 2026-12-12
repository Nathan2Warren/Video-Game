import { MarinePhase, marineScale, SPECIES, Species, WATER_LEVEL, type MarineSnapshot } from '@game/shared';

// The straight reach of Station Creek between (1720, -1100) and (1660, -1220). Stay near
// the middle of its 18 m channel, turning in the deep water well before either bend.
const X = 1690, Z = -1160;
const RUN = 56, RADIUS = 3.5;
const HALF_LAP = RUN + Math.PI * RADIUS;
const SPEED = SPECIES[Species.Manatee].speed;

/** Two local views in the existing herd. IDs above the wire's byte range can never
 * displace a server animal in the view cache. Neither pose enters a game snapshot. */
export class CreekManatees {
  private readonly pair: MarineSnapshot[] = [Species.Manatee, Species.ManateeCalf].map((species, i) => ({
    id: 256 + i, species, phase: MarinePhase.Cruise, x: X, y: WATER_LEVEL, z: Z, yaw: 0, pitch: 0, target: 0,
  }));

  /** Sample the server clock directly so a distant pair costs no updates and a late joiner sees the same swim. */
  sample(x: number, z: number, range: number, seconds: number): readonly MarineSnapshot[] | null {
    if (Math.abs(x - X) > range + 34 || Math.abs(z - Z) > range + 34) return null;
    for (const a of this.pair) {
      const calf = a.species === Species.ManateeCalf;
      // A straight and a semicircle, mirrored for the return. The calf follows just
      // behind the outside flipper, swimming a little faster through the turns.
      const distance = RUN / 2 + seconds * SPEED - (calf ? 1.3 : 0);
      const side = Math.floor(distance / HALF_LAP) % 2 ? -1 : 1;
      const s = distance % HALF_LAP;
      const angle = Math.max(0, s - RUN) / RADIUS;
      const radius = calf ? RADIUS + 1.1 : RADIUS;
      const along = side * (Math.min(s, RUN) - RUN / 2 + radius * Math.sin(angle));
      const across = -side * radius * Math.cos(angle);
      a.x = X + (along + 2 * across) / Math.sqrt(5);
      a.z = Z + (2 * along - across) / Math.sqrt(5);
      a.yaw = Math.atan2(1, 2) + angle + (side > 0 ? Math.PI : 0);

      // Surface independently. Match the nose height used by SeaLife's breath splash.
      const t = (seconds + (calf ? 12 : 0)) % (calf ? 27 : 53);
      const lift = t < 9 ? Math.sin(t * Math.PI / 9) ** 2 : 0;
      const half = SPECIES[a.species].length * marineScale(a.id) / 2;
      const surface = (Math.sin(0.34) + 0.12) * half - 0.02;
      const depth = calf ? 0.8 : 1.15;
      a.y = WATER_LEVEL - depth + lift * (depth - surface);
      a.pitch = 0.34 * lift;
      a.phase = lift > 0 ? MarinePhase.Breathe : MarinePhase.Cruise;
    }
    return this.pair;
  }
}
