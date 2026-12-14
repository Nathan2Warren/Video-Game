import { ZOMBIE_LOOK, type ShotEvent } from '@game/shared';
import { MESS_PELLETS, MESS_RANGE } from './wounds';

interface Actor { id: number; health: number }
interface Frame {
  tick: number;
  shots: readonly ShotEvent[];
  players: readonly (Actor & { vehicle: number })[];
  peds: readonly (Actor & { look: number })[];
  dogs?: readonly Actor[];
}

export interface DamageGroup {
  index: number;
  shot: ShotEvent;
  big: boolean;
  seed: number;
}

export type Decay = 'fresh' | 'mottled' | 'heavy';

// A late join or a different ordering of the crowd must give the same base.
function decayFor(id: number, look: number): Decay {
  const hash = Math.imul(id ^ Math.imul(look, 0x85ebca6b), 0x9e3779b1) >>> 0;
  return hash < 0x55555555 ? 'fresh' : hash < 0xaaaaaaaa ? 'mottled' : 'heavy';
}

export interface DamageLife {
  key: string;
  id: number;
  source: string;
  kind: 'player' | 'ped' | 'infected' | 'dog';
  look: number;
  decay?: Decay;
  convertedFrom?: number;
  alive: boolean;
  witnessed: boolean;
  seated: boolean;
  model: number;
  cuts: Set<string>;
}

export interface DamageFrame {
  generation: number;
  tick: number;
  live: boolean;
  groups: (DamageGroup | null)[];
}

/** Array positions are the original wire indices. Null means consumed by a previous group. */
export function groupShots(tick: number, shots: readonly ShotEvent[]): (DamageGroup | null)[] {
  const torso = new Map<string, number[]>();
  const groups: (DamageGroup | null)[] = shots.map((shot, index) => {
    if (shot.target && !shot.head && !shot.zone) {
      const pair = shot.shooter + ':' + shot.target;
      let indices = torso.get(pair);
      if (!indices) torso.set(pair, indices = []);
      indices.push(index);
    }
    // No socket generation in the seed. Observers can join at different times.
    const seed = Math.imul(tick, 73856093) ^ Math.imul(index, 19349663) ^ Math.imul(shot.shooter, 83492791) ^ shot.target;
    return { index, shot, seed, big: false };
  });
  for (const indices of torso.values()) {
    if (indices.length < MESS_PELLETS) continue;
    const first = groups[indices[0]!]!;
    const { from } = first.shot;
    const to: ShotEvent['to'] = [0, 0, 0];
    for (const i of indices) {
      const p = shots[i]!.to;
      to[0] += p[0]; to[1] += p[1]; to[2] += p[2];
    }
    to[0] /= indices.length; to[1] /= indices.length; to[2] /= indices.length;
    if (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) > MESS_RANGE) continue;
    first.shot = { ...first.shot, to };
    first.big = true;
    for (const i of indices) if (i !== first.index) groups[i] = null;
  }
  return groups;
}

/** One coordinator per world. The tick cursor rejects the entire stale batch, so there is no unbounded event log. */
export class DamageEvents {
  private generation = 0;
  private lastTick = -1;
  private serial = 0;
  private lives = new Map<number, DamageLife>();
  private pending = new Map<DamageLife, { group: DamageGroup; remaining: number; model: number }>();

  constructor(
    private release: (life: DamageLife) => void = () => {},
    private stopReaction: (life: DamageLife, converted: boolean) => void = () => {},
  ) {}

  get counts() {
    return { generation: this.generation, tick: this.lastTick, lives: this.lives.size, pending: this.pending.size };
  }

  body(id: number): DamageLife | undefined {
    return this.lives.get(id);
  }

  residents() { return this.lives.values(); }

  find(key: string): DamageLife | undefined {
    const life = this.body(Number(key.slice(1)));
    return life?.key === key ? life : undefined;
  }

  private retire(id: number, life: DamageLife): void {
    this.lives.delete(id);
    this.pending.delete(life);
    this.release(life);
  }

  reset(): void {
    for (const [id, life] of this.lives) this.retire(id, life);
    this.pending.clear();
    this.generation++;
    this.lastTick = -1;
  }

  accept(frame: Frame, historical = false): DamageFrame | null {
    if (frame.tick <= this.lastTick) return null;
    const live = this.lastTick >= 0 && !historical;
    this.lastTick = frame.tick;
    const seen = new Set<number>();
    const observe = (actor: Actor, kind: DamageLife['kind'], look = 0, seated = false) => {
      const { id } = actor;
      const alive = actor.health > 0;
      seen.add(id);
      let life = this.body(id);
      const turn = life?.kind === 'ped' && kind === 'infected' && life.alive && alive;
      if (life && ((!life.alive && alive) || (!turn && (life.kind !== kind || life.look !== look)))) {
        this.retire(id, life);
        life = undefined;
      }
      if (!life) {
        const key = (kind === 'player' ? 'p' : kind === 'dog' ? 'd' : 'n') + id;
        const serial = ++this.serial;
        life = { key, id: serial, source: key + '@' + serial, kind, look, alive, witnessed: alive, seated, model: 0, cuts: new Set() };
        if (kind === 'infected') life.decay = decayFor(id, look);
        this.lives.set(id, life);
      }
      if (turn || (life.alive && !alive)) this.stopReaction(life, !!turn);
      if (turn || life.seated !== seated) this.pending.delete(life);
      if (turn) {
        life.convertedFrom = life.look;
        life.decay = 'fresh';
      }
      life.kind = kind;
      life.look = look;
      life.alive = alive;
      life.seated = seated;
    };
    for (const p of frame.players) observe(p, 'player', 0, !!p.vehicle);
    for (const p of frame.peds) observe(p, p.look >= ZOMBIE_LOOK ? 'infected' : 'ped', p.look);
    for (const d of frame.dogs ?? []) observe(d, 'dog');
    for (const [id, life] of this.lives) if (!seen.has(id)) this.retire(id, life);
    if (!live) this.pending.clear();
    return { generation: this.generation, tick: frame.tick, live, groups: live ? groupShots(frame.tick, frame.shots) : [] };
  }

  /** Retiring a rig invalidates pending world-space rays, not the life or its local-space stains. */
  detach(key: string): void {
    const life = this.find(key);
    if (!life) return;
    life.model++;
    this.pending.delete(life);
  }

  cut(life: DamageLife, part: string): boolean {
    if (life.cuts.has(part)) return false;
    life.cuts.add(part);
    this.pending.delete(life);
    return true;
  }

  defer(life: DamageLife, group: DamageGroup): void {
    this.pending.set(life, { group, remaining: 0.25, model: life.model });
  }

  /** Only an unloaded rig can wait. Both a successful placement and a definitive miss finish the attempt. */
  retry(dt: number, attach: (life: DamageLife, group: DamageGroup) => boolean | null): void {
    for (const [life, hit] of this.pending) {
      hit.remaining -= Math.max(0, dt);
      if (hit.remaining <= 0 || life.model !== hit.model || attach(life, hit.group) !== null) this.pending.delete(life);
    }
  }
}
