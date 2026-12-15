import {
  arenaInput, Buttons, CASA_UPPER_FLOOR, createRng, GUN_GAME_TYPE, GUN_TIME, inArena, inWater, isDead, LADDER, MARE_LEVELS, MAX_HEALTH,
  SELECT_PREVIOUS, stageItem, stageMask, TICK_DT, TICK_HZ, Weapon, WEAPONS, type GunGameMessage, type GunPhase,
  type GunRow, type InputCommand, type SimPlayer,
} from '@game/shared';
import type { Room } from './room';

// Streets face the intersection. Inside, face a clear aisle, the next room or the way out.
type Start = readonly [x: number, z: number, floor?: number, yaw?: number];
const north = 0, east = -Math.PI / 2, south = Math.PI, west = Math.PI / 2;
export const ARENA_STARTS: readonly Start[] = [
  [-49, -484], [-29, -484], [-10, -484], [0, -471], [0, -454], [-49, -465], [-49, -448], [-34, -437], [-16, -437],
  [49, -388], [29, -388], [10, -388], [0, -400], [0, -420], [49, -407], [49, -425], [34, -437], [16, -437],

  // Palazzo Mare, from the library through the hall to the pavilion, plus both upstairs suites.
  [13, -466, 0, east], [30, -462, 0, south], [49, -466, 0, west],
  [21, -465, MARE_LEVELS.upper, south], [37, -468, MARE_LEVELS.upper, south],
  // Casa Luma, from the foyer to the great room and dining area, plus the two ends of the upper floor.
  [-28, -409.7, 0, west], [-42, -410, 0, south], [-50, -403, 0, east],
  [-30, -417, CASA_UPPER_FLOOR, south], [-35, -402, CASA_UPPER_FLOOR, north],
  // The motor courts, garden paths, terraces, park and café.
  [26.4, -450], [49, -478], [13, -478], [-17, -423], [-58, -421], [-46, -395],
  [-23, -452], [25, -412, 0, south],
];

type Spot = { x: number; y: number; z: number; yaw: number };
export type Assignment = { round: number; life: number; version: number; item: number };
interface Runner extends GunRow {
  life: number;
  version: number;
  body: SimPlayer | null;
  blocked: number;
  lastStart: Spot | undefined;
  attack: Assignment | undefined;
}

function row(p: Runner): GunRow {
  const { id, name, stage, kills, deaths, away, winner, shield, respawn, setback } = p;
  return { id, name, stage, kills, deaths, away, winner, shield, respawn, setback };
}

/** One controller per arena. Commit score changes after all actions of a tick, including delayed ones. */
export class GunGame {
  readonly runners = new Map<number, Runner>();
  readonly starts: Spot[];
  phase: GunPhase = 'waiting';
  round = 0;
  private revision = 0;
  private sent = -1;
  private remaining = 0;
  private live: number = GUN_TIME.live;
  private pause: number = GUN_TIME.paused;
  private outcome: GunGameMessage['outcome'] = 'none';
  private results: GunRow[] | null = null;
  private readonly advances = new Set<Runner>();
  private readonly setbacks = new Map<Runner, Runner>();
  private readonly finishers = new Set<Runner>();
  private readonly rng;

  constructor(private readonly room: Room, seed: number) {
    this.rng = createRng(seed);
    room.sim.movementBounds = inArena;
    this.starts = ARENA_STARTS.flatMap(([x, z, floor, yaw]) => {
      const { feet, clear } = room.sim.physics.standingAt(x, z, floor === undefined ? undefined : floor + 1);
      if (!clear || feet === null || !inArena(x, z)) return [];
      if (floor === undefined ? Math.abs(feet) > 0.5 : Math.abs(feet - floor) > 0.12) return [];
      return [{ x, z, y: feet, yaw: yaw ?? Math.atan2(x, z + 437) }];
    });
    if (this.starts.length < 16) throw new Error('Gun Game needs at least 16 clear starts');
  }

  state(): GunGameMessage {
    return { type: GUN_GAME_TYPE, tick: this.room.tick, round: this.round, revision: this.revision,
      phase: this.phase, outcome: this.outcome, left: this.phase === 'live' ? this.live : this.phase === 'paused' ? this.pause : this.remaining,
      live: this.live, pause: this.pause, rows: this.results ?? Array.from(this.runners.values(), row) };
  }

  flush(send: (state: GunGameMessage) => void): void {
    if (this.revision === this.sent) return;
    send(this.state());
    this.sent = this.revision;
    for (const p of this.runners.values()) p.setback = 0;
  }

  join(id: number): void {
    const p: Runner = { id, name: '', away: false, stage: 1, kills: 0, deaths: 0, winner: false, shield: 0,
      respawn: 0, setback: 0, life: 0, version: 0, body: null, blocked: 0, lastStart: undefined, attack: undefined };
    this.runners.set(id, p);
    this.spawn(p, this.phase === 'live' || this.phase === 'paused');
    this.revision++;
  }

  leave(id: number): void {
    this.runners.delete(id);
    if (!this.runners.size) this.reset();
    this.revision++;
  }

  away(id: number): void {
    const p = this.runners.get(id)!;
    p.away = true;
    p.body = this.room.sim.players.get(id) ?? null;
    this.room.sim.removePlayer(id);
    p.attack = undefined;
    this.room.combat.arms.get(id)!.swing = null;
    this.clearQueue(id);
    this.revision++;
  }

  attach(id: number, name: string): void {
    const p = this.runners.get(id)!;
    p.name = name;
    if (p.away) {
      p.away = false;
      const body = p.body;
      if (!body || (isDead(body) && !p.respawn)) this.spawn(p, this.phase === 'live' || this.phase === 'paused');
      else {
        if (this.occupied(body, id)) Object.assign(body, this.choose(id));
        this.room.sim.setPlayer(id, body);
      }
      p.body = null;
    }
    this.revision++;
  }

  private clearQueue(id: number): void {
    const player = this.room.players.get(id);
    if (!player) return;
    player.ack = player.queue.at(-1)?.seq ?? player.ack;
    player.queue.length = 0;
  }

  private occupied(at: Spot, id: number): boolean {
    for (const [other, p] of this.room.sim.players) {
      if (id !== other && !isDead(p) && Math.hypot(at.x - p.x, at.z - p.z) < 2) return true;
    }
    return false;
  }

  private choose(id: number): Spot | undefined {
    const sim = this.room.sim;
    let best: Spot | undefined;
    let score = -1;
    // Traverse the round's shuffle from the next start. Always choosing the farthest point
    // sends two-player games back to the same few street corners, never inside the houses.
    const last = this.runners.get(id)?.lastStart;
    const offset = last ? this.starts.indexOf(last) + 1 : 0;
    for (let i = 0; i < this.starts.length; i++) {
      const at = this.starts[(offset + i) % this.starts.length]!;
      if (this.occupied(at, id)) continue;
      let hidden = true;
      let nearest = Infinity;
      for (const [other, p] of sim.players) {
        if (other === id || isDead(p)) continue;
        const dx = at.x - p.x, dy = at.y - p.y, dz = at.z - p.z;
        const d = Math.hypot(dx, dy, dz);
        nearest = Math.min(nearest, d);
        if (hidden && !sim.physics.raycast(p.x, p.y + 1.5, p.z, dx / d, dy / d, dz / d, d)) hidden = false;
      }
      // Beyond one block, rotate among equally good spots. In a crowded room maximize separation.
      const rank = Math.min(nearest, 40) + (hidden ? 1000 : 0);
      if (rank > score) { score = rank; best = at; }
    }
    return best;
  }

  private equip(p: Runner, refill: boolean): void {
    const a = this.room.combat.arms.get(p.id)!;
    a.weapon = stageItem(p.stage);
    a.owned = stageMask(p.stage);
    if (refill) a.ammo[a.weapon] = WEAPONS[a.weapon]!.magazine;
    a.swing = null;
    a.reloadUntil = 0;
    a.nextShot = a.nextShotClock = 0;
    a.sights = false;
    p.attack = undefined;
    p.version++;
    this.clearQueue(p.id);
  }

  private spawn(p: Runner, shield: boolean, at = this.choose(p.id)): void {
    if (!at) {
      p.respawn = 1;
      if (++p.blocked >= TICK_HZ) {
        console.warn('Gun Game starts blocked', this.starts);
        this.end('abandoned');
      }
      return;
    }
    p.lastStart = at;
    p.blocked = p.respawn = 0;
    p.life++;
    p.shield = shield ? GUN_TIME.shield : 0;
    this.room.sim.setPlayer(p.id, { ...at, vx: 0, vz: 0, vehicle: 0, down: false, health: MAX_HEALTH });
    this.room.combat.add(p.id);
    this.equip(p, true);
    this.revision++;
  }

  private reset(): void {
    this.room.combat.clearArenaEffects();
    this.phase = 'waiting';
    this.remaining = 0;
    this.outcome = 'none';
    this.results = null;
    this.finishers.clear();
    this.advances.clear();
    this.setbacks.clear();
    this.live = GUN_TIME.live;
    this.pause = GUN_TIME.paused;
    for (const p of this.runners.values()) {
      p.stage = 1;
      p.winner = false;
      p.kills = p.deaths = p.setback = p.respawn = p.shield = 0;
      p.body = null;
      if (!p.away) this.spawn(p, false);
    }
    this.revision++;
  }

  private countdown(): void {
    this.round++;
    this.phase = 'countdown';
    this.remaining = GUN_TIME.countdown;
    for (let i = this.starts.length - 1; i > 0; i--) {
      const j = this.rng.int(0, i + 1);
      [this.starts[i], this.starts[j]] = [this.starts[j]!, this.starts[i]!];
    }
    let i = 0;
    for (const p of this.runners.values()) if (!p.away) this.spawn(p, false, this.starts[i++]);
    this.revision++;
  }

  private end(outcome: GunGameMessage['outcome']): void {
    this.room.combat.clearArenaEffects();
    this.phase = 'results';
    this.remaining = GUN_TIME.results;
    this.outcome = outcome;
    this.results = Array.from(this.runners.values(), row);
    this.revision++;
  }

  begin(): void {
    if (this.phase === 'results') {
      if (--this.remaining > 0) return;
      this.reset();
    }
    let count = 0;
    for (const p of this.runners.values()) if (!p.away) count++;
    if (this.phase === 'waiting') {
      if (count >= 2) this.countdown();
      return;
    }
    if (this.phase === 'countdown') {
      if (count < 2) return this.reset();
      if (--this.remaining > 0) return;
      this.phase = 'live';
      this.revision++;
    }
    if (count < 2) {
      if (this.phase !== 'paused') { this.phase = 'paused'; this.revision++; }
      // These combat deadlines use the room clock. Timers owned here already stop during a pause.
      this.room.combat.pauseArenaEffects();
      for (const arms of this.room.combat.arms.values()) {
        if (arms.reloadUntil) arms.reloadUntil++;
        if (arms.swing) arms.swing.at++;
        if (arms.nextShot) arms.nextShot++;
        arms.lastHit++;
      }
      if (--this.pause <= 0) this.end('abandoned');
      return;
    }
    if (this.phase === 'paused') { this.phase = 'live'; this.revision++; }
    for (const p of this.runners.values()) {
      if (p.shield && --p.shield === 0) this.revision++;
      if (p.respawn && --p.respawn === 0 && !p.away) this.spawn(p, true);
    }
  }

  input(id: number, raw: InputCommand): void {
    const p = this.runners.get(id)!;
    if (p.away || p.respawn || (this.phase !== 'live' && this.phase !== 'waiting')) return;
    const input = arenaInput(raw, p.stage, this.phase === 'live');
    if (input.select === SELECT_PREVIOUS) {
      const held = this.room.combat.arms.get(id)!.weapon;
      input.select = held === Weapon.Knife ? stageItem(p.stage) : Weapon.Knife;
    }
    this.room.sim.applyInput(id, input, TICK_DT);
    // Both estates have swimmable pools. Match the city's hands-busy rule there.
    if (inWater(this.room.sim.players.get(id)!)) input.buttons &= ~Buttons.Fire;
    this.room.combat.input(id, input, this.room.tick);
  }

  vulnerable(id: number): boolean {
    const p = this.runners.get(id);
    return !!p && !p.away && !p.shield && !p.respawn && this.phase === 'live';
  }

  attack(id: number, item: number): void {
    const p = this.runners.get(id)!;
    if (p.shield) { p.shield = 0; this.revision++; }
    p.attack = { round: this.round, life: p.life, version: p.version, item };
  }

  source(id: number): Assignment | undefined { return this.runners.get(id)?.attack; }

  current(id: number, source?: Assignment): boolean {
    const p = this.runners.get(id);
    // Resolve trades on the same tick. A later tick cannot score for a previous life or assignment.
    return !!p && !!source && !p.away && (!p.respawn || p.respawn === GUN_TIME.respawn) &&
      source.round === this.round && source.life === p.life && source.version === p.version;
  }

  death(id: number, attacker: number, source?: Assignment): boolean {
    const victim = this.runners.get(id);
    if (!victim || !this.vulnerable(id)) return false;
    victim.deaths++;
    victim.respawn = GUN_TIME.respawn;
    this.revision++;
    const p = this.runners.get(attacker);
    if (!p || !source || p === victim || !this.current(attacker, source)) return false;
    if (source.item === Weapon.Knife && p.stage < LADDER.length) this.setbacks.set(victim, p);
    else if (source.item !== stageItem(p.stage)) return false;
    else if (p.stage === LADDER.length) this.finishers.add(p);
    else this.advances.add(p);
    p.kills++;
    return true;
  }

  finishTick(): void {
    if (this.phase !== 'live') return;
    this.live--;
    if (this.finishers.size) {
      for (const p of this.finishers) p.winner = true;
      this.end('win');
    } else {
      for (const p of this.advances) { p.stage++; this.equip(p, true); }
      for (const [victim, attacker] of this.setbacks) {
        if (victim.stage > 1) {
          victim.stage--;
          victim.setback = attacker.id;
          this.equip(victim, true);
        }
        this.equip(attacker, false);
      }
      if (!this.live) this.end('draw');
    }
    this.finishers.clear();
    this.advances.clear();
    this.setbacks.clear();
  }
}
