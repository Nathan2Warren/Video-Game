import { PILE_BRACE, PILE_CLIMB, TICK_DT, TICK_HZ, type FieldGear, type PhysicsWorld } from '@game/shared';
import { climbGuarded } from './safehouse-traps';
import type { Barricades } from './barricades';
import type { Prey, Zombie } from './zombies';

type Feet = Pick<Prey, 'x' | 'y' | 'z'>;
const MAX_RISE = 7;
const SEARCH = 9;
const WAIT = 2 * TICK_HZ;
const upright = (z: Zombie) => z.strain === 'ordinary' && z.health > 0 && !z.downUntil && !z.crawling && !z.falling;
const distance = (a: Feet, b: Feet) => Math.hypot(a.x - b.x, a.z - b.z);

// Give stairs and slopes priority. Each gain in height restarts the wait.
export function trackClimb(z: Zombie, p: Prey | undefined, range: number, tick: number): void {
  if (!upright(z) || p?.kind !== 'player' || p.vehicle || range > SEARCH || p.y - z.y < 1.65 || p.y - z.y > MAX_RISE) {
    z.stranded = undefined;
  } else if (z.stranded?.target !== p.id || Math.abs(z.y - z.stranded.y) > 0.2 || range < z.stranded.range - 0.6) {
    z.stranded = { target: p.id, y: z.y, range, since: tick };
  }
}

interface Pile {
  base: Feet;
  entry: Feet;
  landing: Feet;
  levels: number;
  supports: Zombie[];
  next?: Zombie | undefined;
  phase: 'approach' | 'rise' | 'cross';
  deadline: number;
}

function clear(a: Feet, b: Feet, physics: PhysicsWorld, walls: Barricades): boolean {
  return !walls.blocked(a, b) && physics.npcClimbClear(a, b);
}

function supported(p: Feet, physics: PhysicsWorld): boolean {
  return physics.npcGap(p.x, p.y, p.z, 0.2) < 0.1;
}

// Sample outwards from the survivor to the first drop, starting on the horde's side.
// Check both the ascent beside the shoulders and the step onto a real upper floor.
function findEdge(p: Prey, first: Zombie, group: Zombie[], physics: PhysicsWorld, walls: Barricades, tick: number, gear: readonly FieldGear[]): Pile | undefined {
  const levels = Math.ceil((p.y - first.y - 0.2) / 1.7);
  if (levels < 1 || group.length <= levels || !supported(p, physics)) return;
  const angle = Math.atan2(first.z - p.z, first.x - p.x);
  for (let i = 0; i < 8; i++) {
    const a = angle + i * Math.PI / 4;
    const at = (r: number, y: number) => ({ x: p.x + Math.cos(a) * r, y, z: p.z + Math.sin(a) * r });
    let r = 0.5;
    while (r <= SEARCH && supported(at(r, p.y), physics)) r += 0.5;
    if (r > SEARCH) continue;
    const landing = at(Math.max(0, r - 1), p.y);
    const base = at(r + 0.42, first.y);
    const entry = at(r + 1.14, first.y);
    const top = at(r + 1.14, p.y);
    if (climbGuarded(gear, entry, landing) || !supported(landing, physics) || !supported(base, physics) || !supported(entry, physics)) continue;
    if (!clear(base, { ...base, y: p.y }, physics, walls) || !clear(entry, top, physics, walls) ||
        !clear(top, landing, physics, walls) || !clear(landing, p, physics, walls)) continue;
    let nearby = 0;
    for (const z of group) {
      if (distance(z, entry) <= SEARCH && clear(z, entry, physics, walls) && ++nearby > levels) {
        return { base, entry, landing, levels, supports: [], phase: 'approach', deadline: tick + 5 * TICK_HZ };
      }
    }
  }
}

/** A pile belongs to one survivor. Only the planted supports and one arriving climber
 * leave normal pursuit. Each remains an ordinary damageable member of the wave. */
export class InfectedPiles {
  private readonly active = new Map<number, Pile>();
  readonly held = new Map<Zombie, number>();

  clear(): void {
    this.active.clear();
    this.held.clear();
  }

  step(tick: number, living: Zombie[], prey: readonly Prey[], physics: PhysicsWorld, walls: Barricades, gear: readonly FieldGear[]): void {
    if (!living.length) {
      if (this.active.size || this.held.size) this.clear();
      return;
    }
    if (this.held.size) this.held.clear();
    // Limit the edge search to one survivor per interval, even in a full wave.
    if (tick % (TICK_HZ / 2) === 0) {
      // The longest wait wins, so an enclosed room cannot starve a second survivor's pile.
      let first: Zombie | undefined;
      let oldest = tick - WAIT;
      for (const z of living) {
        if (!z.stranded || z.stranded.since > oldest || !upright(z) || this.active.has(z.stranded.target)) continue;
        first = z;
        oldest = z.stranded.since;
      }
      const target = first?.stranded?.target;
      const p = first && prey.find(t => t.kind === 'player' && t.id === target);
      if (first && p && !p.vehicle && p.y - first.y >= 1.65 && p.y - first.y <= MAX_RISE) {
        const group = living.filter(z => z.stranded?.target === p.id && upright(z) && Math.abs(z.y - first.y) < 0.1);
        const pile = findEdge(p, first, group, physics, walls, tick, gear);
        if (pile) this.active.set(p.id, pile);
        else for (const z of group) z.stranded = undefined;
      }
    }
    for (const [id, pile] of this.active) {
      const p = prey.find(t => t.kind === 'player' && t.id === id);
      if (!p || p.vehicle || Math.abs(p.y - pile.landing.y) > 0.45 || distance(p, pile.landing) > SEARCH ||
          tick > pile.deadline || pile.supports.some(z => !upright(z) || !living.includes(z)) ||
          climbGuarded(gear, pile.entry, pile.landing) || !supported(pile.base, physics) || !supported(pile.landing, physics) ||
          !this.advance(pile, id, tick, living, physics, walls)) {
        this.active.delete(id);
        for (const z of pile.supports) z.stranded = undefined;
        if (pile.next) pile.next.stranded = undefined;
        continue;
      }
      for (const z of pile.supports) this.held.set(z, PILE_BRACE);
    }
  }

  private advance(pile: Pile, id: number, tick: number, living: Zombie[], physics: PhysicsWorld, walls: Barricades): boolean {
    const { base, entry, landing, supports, levels } = pile;
    const n = supports.length;
    const start = n === 0 ? base : entry;
    if (!pile.next) {
      let best = SEARCH;
      for (const z of living) {
        if (z.stranded?.target !== id || !upright(z) || supports.includes(z) || Math.abs(z.y - base.y) > 0.1) continue;
        const d = distance(z, start);
        if (d < best && clear(z, start, physics, walls)) {
          pile.next = z;
          best = d;
        }
      }
      if (!pile.next) return true;
      pile.next.biteAt = 0;
      pile.deadline = tick + 9 * TICK_HZ;
    }
    const z = pile.next;
    if (!upright(z) || !living.includes(z)) return false;
    const y = base.y + (landing.y - base.y) * n / levels;
    const goal = pile.phase === 'approach' ? start : pile.phase === 'rise' ? { ...entry, y } : n === levels ? landing : { ...base, y };
    const dx = goal.x - z.x, dy = goal.y - z.y, dz = goal.z - z.z;
    const length = Math.hypot(dx, dy, dz);
    const speed = pile.phase === 'rise' ? 1.8 : 2.5;
    const t = length <= speed * TICK_DT ? 1 : speed * TICK_DT / length;
    const next = { x: z.x + dx * t, y: z.y + dy * t, z: z.z + dz * t };
    if (!clear(z, next, physics, walls) || (pile.phase === 'approach' && !supported(next, physics))) return false;
    z.x = next.x;
    z.y = next.y;
    z.z = next.z;
    z.yaw = pile.phase === 'approach' && length > 0.1 ? Math.atan2(-dx, -dz) : Math.atan2(entry.x - landing.x, entry.z - landing.z);
    this.held.set(z, pile.phase === 'approach' ? 0 : PILE_CLIMB);
    if (t < 1) return true;
    if (n && pile.phase === 'approach') pile.phase = 'rise';
    else if (pile.phase === 'rise') pile.phase = 'cross';
    else {
      if (n < levels) supports.push(z);
      else z.stranded = undefined;
      pile.deadline = tick + 2 * TICK_HZ;
      pile.next = undefined;
      pile.phase = 'approach';
    }
    return true;
  }
}
