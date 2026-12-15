import { PLAYER_RADIUS, TICK_HZ, ZOMBIE_CAP, type PhysicsWorld } from '@game/shared';

interface Point { x: number; z: number }
interface Walker extends Point { y: number }
interface Progress {
  target: number;
  last: number;
  since: number;
  retried: boolean;
  y: number;
  aim: Point;
  detour: boolean;
  distance: number;
}
interface Detour {
  target: number;
  goal: Point;
  turns: Point[];
  checkAt: number;
  retryAt: number;
}

// A half-metre lattice resolves shop doors. Leave a blocked border around the search
// so a neighbour can never wrap around a row. One scratch grid per active room.
const CELL = 0.5;
const RANGE = 20;
const HALF = RANGE / CELL + 1;
const WIDTH = 2 * HALF + 1;
const MID = HALF * WIDTH + HALF;
const BLOCKED = -2;
const UNSEEN = -1;
const DIRECTIONS = [1, -1, WIDTH, -WIDTH, WIDTH + 1, WIDTH - 1, -WIDTH + 1, -WIDTH - 1];

const distance2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** Pursue the actual target, using a local detour only when a live body sweep is obstructed. */
export class ZombiePursuit {
  private readonly detours = new WeakMap<Walker, Detour>();
  private readonly progress = new WeakMap<Walker, Progress>();
  private readonly parent = new Int16Array(WIDTH * WIDTH);
  private readonly queue = new Int16Array(WIDTH * WIDTH);
  private plannedAt = -1;

  constructor(private readonly physics: PhysicsWorld) {}

  /** A change to supporting geometry can open the direct route immediately. */
  invalidate(walker: Walker): void {
    this.detours.delete(walker);
  }

  reset(walker: Walker): void {
    this.invalidate(walker);
    this.progress.delete(walker);
  }

  /** Measure progress towards the next turn, not just straight-line range to the survivor.
   * Missing ticks mean an attack, climb, fall or other action took over. */
  track(walker: Walker, target: Point & { id: number; y: number }, aim: Point, tick: number, closing: boolean): void {
    const p = this.progress.get(walker);
    const distance = Math.sqrt(distance2(walker, aim));
    if (!p || p.last !== tick - 1 || p.target !== target.id) {
      this.progress.set(walker, { target: target.id, since: tick, last: tick, y: walker.y, aim, detour: aim !== target, distance, retried: false });
      return;
    }
    p.last = tick;
    if ((p.detour || aim !== target) && p.aim !== aim && distance2(p.aim, aim) > 0.25) {
      // A reached waypoint is progress. A replan oscillating between two blocked turns isn't.
      if (distance2(walker, p.aim) < 0.5 ** 2) {
        p.since = tick;
        p.retried = false;
      }
      p.aim = aim;
      p.detour = aim !== target;
      p.distance = distance;
    }
    if (distance <= p.distance - 1 || walker.y > p.y + 0.3) {
      p.since = tick;
      p.distance = distance;
      p.y = walker.y;
      p.retried = false;
    }
    if (tick - p.since >= 6 * TICK_HZ && !p.retried) {
      p.retried = true;
      this.invalidate(walker);
      if (Math.abs(target.y - walker.y) < 1) this.blocked(walker, target, tick);
    } else if (closing && tick - p.since < 8 && distance > 5 && distance <= RANGE && Math.abs(target.y - walker.y) < 1 &&
        !this.detours.has(walker) && this.plannedAt !== tick &&
        !this.physics.walkerClear(walker.x, walker.y, walker.z, target.x, target.z)) {
      // Pick the open doorway before reaching the wall. At close range keep the existing
      // contact response so a newly broken panel immediately becomes a rubble shortcut.
      this.blocked(walker, target, tick);
    }
  }

  stalled(walker: Walker, tick: number): boolean {
    const p = this.progress.get(walker);
    return !!p && p.last === tick - 1 && tick - p.since >= 12 * TICK_HZ;
  }

  /** Limit searches to one per tick. Give the rest of a full horde a chance before retrying a stuck route. */
  blocked(walker: Walker, target: Point & { id: number }, tick: number): void {
    const old = this.detours.get(walker);
    if (this.plannedAt === tick || (old && tick < old.retryAt)) return;
    this.plannedAt = tick;
    this.detours.set(walker, {
      target: target.id,
      goal: { x: target.x, z: target.z },
      turns: this.route(walker, target),
      checkAt: tick,
      retryAt: tick + ZOMBIE_CAP,
    });
  }

  aim(walker: Walker, target: Point & { id: number }, tick: number): Point {
    const path = this.detours.get(walker);
    if (!path) return target;
    const { turns } = path;
    while (turns.length && distance2(walker, turns[turns.length - 1]!) < 0.12 ** 2) turns.pop();
    if (path.target !== target.id || distance2(path.goal, target) > 4 ** 2 || (!turns.length && tick >= path.retryAt)) {
      this.detours.delete(walker);
      return target;
    }
    if (turns.length && tick >= path.checkAt) {
      path.checkAt = tick + TICK_HZ / 3;
      // A door, a hole in a damaged wall, or a moving target can shorten the route mid-chase.
      const clear = (p: Point) => this.physics.walkerClear(walker.x, walker.y, walker.z, p.x, p.z);
      if (clear(target)) {
        this.detours.delete(walker);
        return target;
      }
      while (turns.length > 1 && clear(turns[turns.length - 2]!)) turns.pop();
    }
    return turns[turns.length - 1] ?? target;
  }

  /** Walk the reachable cells from the infected to the closest one to its prey. Keep only turns, in reverse. */
  private route(start: Walker, goal: Point): Point[] {
    const { parent, queue } = this;
    parent.fill(UNSEEN);
    for (let i = 0; i < WIDTH; i++) {
      parent[i] = parent[parent.length - 1 - i] = BLOCKED;
      parent[i * WIDTH] = parent[(i + 1) * WIDTH - 1] = BLOCKED;
    }
    this.physics.walkerObstacles(start.x, start.y, start.z, RANGE + PLAYER_RADIUS, (x, z, hx, hz) => {
      const left = Math.max(1, HALF + Math.ceil((x - start.x - hx - PLAYER_RADIUS) / CELL));
      const right = Math.min(WIDTH - 2, HALF + Math.floor((x - start.x + hx + PLAYER_RADIUS) / CELL));
      const top = Math.max(1, HALF + Math.ceil((z - start.z - hz - PLAYER_RADIUS) / CELL));
      const bottom = Math.min(WIDTH - 2, HALF + Math.floor((z - start.z + hz + PLAYER_RADIUS) / CELL));
      if (left > right) return;
      for (let row = top; row <= bottom; row++) parent.fill(BLOCKED, row * WIDTH + left, row * WIDTH + right + 1);
    });

    const gx = (goal.x - start.x) / CELL + HALF;
    const gz = (goal.z - start.z) / CELL + HALF;
    let best = MID;
    let gap = Infinity;
    let end = 1;
    queue[0] = parent[MID] = MID;
    for (let i = 0; i < end; i++) {
      const at = queue[i]!;
      const d = (at % WIDTH - gx) ** 2 + (Math.floor(at / WIDTH) - gz) ** 2;
      if (d < gap) {
        best = at;
        gap = d;
        if (d <= 0.5) break;
      }
      for (const offset of DIRECTIONS) {
        const to = at + offset;
        if (parent[to] !== UNSEEN) continue;
        // A diagonal must fit between both jambs. Never cut the corner of a solid cell.
        if (Math.abs(offset) !== 1 && Math.abs(offset) !== WIDTH) {
          const row = Math.sign(offset) * WIDTH;
          if (parent[at + row] === BLOCKED || parent[to - row] === BLOCKED) continue;
        }
        parent[to] = at;
        queue[end++] = to;
      }
    }
    const turns: Point[] = [];
    let previous = 0;
    for (let at = best; at !== MID; at = parent[at]!) {
      const offset = at - parent[at]!;
      if (offset !== previous) turns.push({ x: start.x + (at % WIDTH - HALF) * CELL, z: start.z + (Math.floor(at / WIDTH) - HALF) * CELL });
      previous = offset;
    }
    return turns;
  }
}
