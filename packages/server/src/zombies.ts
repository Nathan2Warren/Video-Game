import { InfectedPiles, trackClimb } from './infected-piles';
import { PowerUps } from './powerups';
import { CityEvents } from './city-events';
import { SupplyDrops } from './supply-drops';
import { FieldEquipment } from './field-equipment';
import { MerchantVisits } from './merchant-visits';
import { reachable } from './rescue-ground';
import { Fortifications } from './fortifications';
import { RecallSites } from './recall-sites';
import { SurvivorRecalls } from './survivor-recalls';
import { SurvivorCare } from './survivor-care';
import { POPULATION, populationLimit } from './city-population';
import { SquadFund } from './squad-fund';
import { Barricades } from './barricades';
import {
  DeathCause, type DeathCauseId, type DropSite,
  CITY_MEDICINE, CITY_SPARE_SCRAP, CITY_TRUCK_SCRAP, cityEventWeapon, type CityEventKind, type CityEventSite,
  fallDistance, STEP_DOWN, MAX_HEALTH, unset,
  SUPPLY_HEAL,
  SUPPLY_CHANNEL_TICKS,
  atSupplyFloor,
  breaksUpgrade,
  supplyAt,
  merchantContact, merchantInReach, merchantOffers, type MerchantOrder,
  type SquadOrder,
  aimedZone,
  HitZone,
  HEAD_RADIUS,
  PLAYER_RADIUS,
  PRONE_HEAD,
  PRONE_HEAD_Y,
  severs,
  targetHeight,
  zonePoint,
  isDead,
  MessageType,
  POLICE_LOOK,
  ZOMBIE_ALLIES,
  ZOMBIE_ALLY_ACCURACY,
  ZOMBIE_ALLY_DAMAGE,
  ZOMBIE_ALLY_HEALTH,
  ZOMBIE_ALLY_ID_BASE,
  ZOMBIE_ALLY_ID_END,
  ZOMBIE_ALLY_RANGE,
  ZOMBIE_ALLY_SHOT_TICKS,
  infectedStrain,
  type InfectedStrain,
  type InfectedStateMessage,
  type InputCommand,
  ZOMBIE_BRUTE_BODY,
  ZOMBIE_BRUTE_HEALTH,
  ZOMBIE_BRUTE_SIZE,
  ZOMBIE_STOMP_RADIUS,
  ZOMBIE_STOMP_TICKS,
  ZOMBIE_CRAWL_BELOW,
  ZOMBIE_CRAWL_SPEED,
  ZOMBIE_HIT_TICKS,
  ZOMBIE_ID_BASE,
  ZOMBIE_ID_END,
  ZOMBIE_LUNGE_TICKS,
  zombieLook,
  bodyFromLook,
  ZOMBIE_REACH,
  zombieRunSpeed,
  ZOMBIE_RUNNER_HEALTH,
  ZOMBIE_SPAWN_FAR,
  ZOMBIE_SPAWN_NEAR,
  ZOMBIE_WALKER_HEALTH,
  ZOMBIE_ARMOR_MAX,
  ZOMBIE_HIT_POINTS,
  ZOMBIE_KILL_POINTS,
  ZOMBIE_WAVE_POINTS,
  ZOMBIE_SHOP,
  ZombieNotice,
  CRATE_ROLL_TICKS,
  catchUpPoints,
  createRng,
  crateRoll,
  dropSite,
  RARE_CHANCE,
  RARE_WEAPONS,
  rareWeapon,
  reserveFull,
  shopOffer,
  SHOP_REACH,
  hasWeapon,
  weaponBit,
  type KillHow,
  type ZombieReserve,
  HORDE_CAP,
  zombieTurnBudget,
  ZOMBIE_DESPAWN_FAR,
  ZOMBIE_PLAYER_RISE_TICKS,
  ZOMBIE_PREY_SENSE,
  ZOMBIE_SCARE_RANGE,
  ZOMBIE_TURN_TICKS,
  runnerShare,
  zombieBite,
  zombieHealthScale,
  zombieWalkSpeed,
  ZOMBIE_AMMO_DROP,
  ZOMBIE_HEAR_RANGE,
  ZOMBIE_LURE_TICKS,
  TICK_DT,
  TICK_HZ,
  ZombieWaves, READY_WARNING_TICKS, type PrepVote,
  panelHP, type PowerKind,
  type PedSnapshot,
  type Rng,
  type ShotEvent,
  type Simulation,
  type Target,
  type WalkNode,
  type ZombieCityState,
  type ZombieStateMessage,
} from '@game/shared';
import { PED_LOOKS } from './pedestrians';
import { ZombiePursuit } from './zombie-pursuit';
import { ZombieReturns } from './zombie-returns';
import { LastCrossing } from './last-crossing';
import { MECHANIC_ID } from './mechanic-escort';
import { InfectedAbilities, infectedHealth } from './infected-abilities';
import type { Feet } from './rescue-ground';

/** What the zombies need from the rest of the room. */
export interface ZombieHost {
  /** Live transitions only. Join and resume read waves.city without firing this hook. */
  cityChanged?(city: ZombieCityState): void;
  /** The result screen is over. Restore the city's population for the next game. */
  resetPopulation?(): void;
  /** The result screen is over. Stand the whole map up again (buildings, fires, glass, walls, props) for the next game. */
  resetWorld?(): void;
  /** Damage to a player (credited to nobody); the room's combat applies it. */
  hurt(id: number, amount: number, tick: number): void;
  blast?(x: number, y: number, z: number): void;
  death?(id: number, tick: number, attacker: number, cause: DeathCauseId): void;
  revive?(id: number, tick: number): void;
  returnSurvivor?(id: number, at: Feet, tick: number): boolean;
  burning?(id: number): boolean;
  carImpact?(id: number, amount: number, tick: number): void;
  unsafeLanding?(site: { x: number; z: number }, tick: number): boolean;
  /** Camera heading from the last applied input. Standing still does not turn the body. */
  lookYaw?(id: number): number | undefined;
  /** Newest accepted but unapplied camera heading for a placement order. */
  placementYaw?(id: number): number | undefined;
  /** What a player carries, the weapon in hand, and their spare rounds (null where reloads are free). */
  kit?(id: number): { owned: number; rare?: number; weapon: number; reserve: readonly number[] | null } | null;
  /** Purchases draw the gun. Walking over loot should leave a held weapon in hand. */
  arm?(id: number, weapon: number, tick: number, options?: { draw?: boolean; rare?: boolean }): boolean;
  /** Leave a rare primary in the world so the squad can decide who takes it. */
  rareDrop?(weapon: number, at: Feet, tick: number): void;
  /** Fills a carried gun's magazine and spare rounds; false if it was full. */
  refill?(id: number, weapon: number): boolean;
  /** An outbreak officer's shot, for everyone to see (the zombies apply its damage themselves). */
  shot(shot: ShotEvent): void;
  /** Pedestrians and police officers on foot, as prey (the room's; none in tests that don't wire them). */
  people?(out: Prey[]): void;
  /**
   * Takes a bitten pedestrian or officer off the street for good, returning where they stood and the look they wore,
   * or null if they're gone. One of the infected rises in their place, with their id.
   */
  take?(id: number): Turned | null;
  /** Damage to a pedestrian or officer (a bite at the cap mauls instead of turning). */
  maul?(id: number, amount: number, tick: number): void;
  /** A bite connected with a bystander or officer. Pair the bodies for the visible contact. */
  bitten?(attacker: number, victim: number): void;
  /** Pedestrians within `radius` of (x, z) run from it. */
  scare?(x: number, z: number, radius: number, tick: number): void;
  maxAmmo?(id: number): void;
  /** Add spare rounds to a carried gun, capped at its usual reserve. */
  scavenge?(id: number, source?: 'drop' | 'case'): void;
}

/** Someone the infected bit, as they stood when they fell. */
export interface Turned {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The snapshot look they wore (a street body, or an officer's), shown while they lie there turning. */
  look: number;
}

type Send = (id: number, message: ZombieStateMessage) => void;

/** A player's own side of the game: points, kills, armor, a crate roll, and the reply to their last buy. */
interface Purse {
  points: number;
  kills: number;
  armor: number;
  roll: ZombieStateMessage['roll'];
  notice: number;
  noticeSeq: number;
  lastBuild?: number;
}

export interface Zombie {
  /** Fixed at creation, independent of the current controller, strain or appearance. */
  readonly scheduled: boolean;
  strain: InfectedStrain;
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  runner: boolean;
  /** Separate the special leap animation from the feet used for collision. */
  lift?: number;
  falling?: number;
  /** Reappearing infected must finish the directional warning before attacking. */
  returnUntil?: number;
  debrisVersion?: number;
  /** A sidewalk waypoint is needed only for a blocked supply beacon. */
  dropNode?: number;
  /** Keep to one side of an obstruction until the direct step clears it. */
  skirt?: number;
  stranded?: { target: number; y: number; range: number; since: number } | undefined;
  nextBite: number;
  /** Tick the pending bite or stomp lands. Zero between attacks. */
  biteAt: number;
  /** Only the intended person can be hit by this ordinary lunge. */
  biteTarget?: number;
  /** A legless one: it has been hurt below ZOMBIE_CRAWL_BELOW of its health and crawls from now on. */
  crawling: boolean;
  /** Prone (stance.ts) once crawling: it's hit as a body lying along its facing. */
  stance?: number;
  bodySize?: Target['bodySize'];
  maxHealth: number;
  /** Tick it gets up from a knock, 0 when on its feet. */
  downUntil: number;
  diedAt: number;
  /** The look of the person it was, shown while it lies turning (rising as one of the infected); -1 once risen. */
  wore: number;
  /** The player whose gunfire it heard (horde sense), and the tick it stops caring; 0 for none. */
  lure: number;
  lureUntil: number;
  snaredUntil?: number;
  decoy?: number;
  /** The body it wears (zombieLook): the bitten person's own, so every client draws the same one. */
  body: number;
}

/** A police officer on outbreak duty: shoots the infected, and the infected go for them like a player. */
interface Ally {
  rescued?: 'police' | 'survivor';
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  speed: number;
  /** The zombie they are shooting at, 0 for none. */
  aim: number;
  /** The sidewalk node they are heading for on patrol, or on the way to one of the infected. */
  to: number;
  nextSense: number;
  nextShot: number;
  downUntil: number;
  diedAt: number;
}

/** Someone the infected can go for: a player, an officer on outbreak duty, or a pedestrian or police officer. */
export interface Prey {
  id: number;
  x: number;
  y: number;
  z: number;
  vehicle: boolean;
  kind: 'player' | 'ally' | 'npc';
}

/** The shortest hop counts to one player's nearest sidewalk node, refreshed as they move. */
interface Route {
  goal: number;
  /** Next node on the way to the goal, per node (-1 where there is none). */
  next: Int32Array;
  at: number;
}

const ROUTE_REFRESH_TICKS = 15;
/** Close pursuit takes priority over distant gunfire. Officers also break patrol at this range. */
const STRAIGHT_RANGE = 9;
const NODE_ARRIVE = 0.8;
const CORPSE_TICKS = 6 * TICK_HZ;
const KNOCK_TICKS = Math.round(0.6 * TICK_HZ);
const SPAWN_TRIES = 40;
/** Allow enough movement to offset even a boosted runner's approach in a single tick. */
const MAX_CROWD_STEP = 0.31;
const STOMP_TRIGGER = 2.8;
const STOMP_RECOVERY = Math.round(2.5 * TICK_HZ);
const TURN_RATE = 6;
/** The farthest a prone head can touch a survivor's legs when facing them. */
const crawlReach = (size: number): number => (PRONE_HEAD + HEAD_RADIUS) * size + PLAYER_RADIUS;
const ALLY_SENSE_TICKS = 6;
const ALLY_WALK_SPEED = 1.5;
const ALLY_RUN_SPEED = 4.5;
/** Officers on outbreak duty go after the infected within this many metres of them, and patrol within ALLY_PATROL of a player otherwise. */
const ALLY_HUNT = 45;
const ALLY_PATROL = 35;
/** Prey this many metres above or below a zombie (a venue's floor, a deck) is out of its reach. */
const PREY_LEVEL = 1.5;
/** Pedestrians near the infected are startled this often (not every tick: running from them takes a while anyway). */
const SCARE_EVERY = 15;
/** Closer than this to their target, they back off while they shoot. */
const ALLY_BACK_OFF = 3;
/** New officers come in from a sidewalk corner this far from the nearest player. */
const ALLY_ARRIVE_MIN = 16;
const ALLY_ARRIVE_MAX = 32;
const ALLY_SEPARATE = 2;
/** Eye and chest heights for an officer's sight line and aim. */
const EYE = 1.4;
const CHEST = 1.0;

function turnToward(z: Zombie, yaw: number): void {
  const delta = yaw - z.yaw;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  z.yaw += Math.max(-TURN_RATE * TICK_DT, Math.min(TURN_RATE * TICK_DT, turn));
}

/** Test the prone head against the target at ankle height after this tick's step and turn. */
function crawlerTouches(z: Zombie, target: Prey): boolean {
  const size = z.bodySize?.height ?? 1;
  const dx = z.x - Math.sin(z.yaw) * PRONE_HEAD * size - target.x;
  const dz = z.z - Math.cos(z.yaw) * PRONE_HEAD * size - target.z;
  return dx * dx + dz * dz + (z.y - target.y) ** 2 <= (HEAD_RADIUS * size + PLAYER_RADIUS) ** 2;
}

/** Spawning and critical hits must apply the same wave multiplier to each kind. */
function baseHealth(runner: boolean, brute = false): number {
  if (brute) return ZOMBIE_BRUTE_HEALTH;
  return runner ? ZOMBIE_RUNNER_HEALTH : ZOMBIE_WALKER_HEALTH;
}

/**
 * Zombie Survival on the server: one game per room (rules in shared/zombies), in rooms whose mode is Zombie Survival.
 * Everyone in such a room plays: a game starts as soon as someone is there, a player who goes down sits out the rest
 * of its scoring, and the next game takes everyone in again. The rest of the city goes on around it.
 *
 * The infected go straight for the nearest player, detouring around solid obstacles, unless a pedestrian or officer
 * is visible, nearer and within ZOMBIE_PREY_SENSE. A pedestrian or officer they bite falls and rises with the same
 * id so clients turn the body they already draw. A player they kill rises where they fell. The room cap bounds the lot.
 * Hidden stragglers keep their place in the wave until defeated. Officers patrol nearby. Zombies take hits through
 * the room's combat like pedestrians. Motion rides the pedestrian snapshot, roles and cues travel only on change.
 */
export class Zombies {
  crossing?: LastCrossing;

  startCrossing(): void {
    this.crossing = new LastCrossing(this.sim, this);
    this.fort.cars.escort = true;
  }
  readonly care: SurvivorCare;
  readonly fort: Fortifications;
  readonly drops: SupplyDrops;
  readonly powers: PowerUps;
  readonly events: CityEvents;
  private readonly merchant: MerchantVisits;
  readonly waves: ZombieWaves;
  readonly squad = new SquadFund();
  readonly barricades = new Barricades();
  readonly zombies = new Map<number, Zombie>();
  private readonly joined = new Set<number>();
  /** Final fatalities only. A patient may rejoin immediately. */
  private readonly fallen = new Set<number>();
  private readonly away = new Set<number>();
  private readonly ready = new Set<number>();

  private readonly routes = new Map<number, Route>();
  private readonly pursuit: ZombiePursuit | undefined;
  private readonly returns: ZombieReturns;
  private readonly dirty = new Set<number>();
  private readonly living: Zombie[] = [];
  private readonly piles = new InfectedPiles();
  private readonly crowd = Array.from({ length: HORDE_CAP }, () => ({ x: 0, y: 0, z: 0, radius: 0, fixed: false }));
  /** Pedestrians and officers turned in the current wave (see zombieTurnBudget), and the wave that count is for. */
  private turned = { wave: 0, count: 0 };
  private nextId = ZOMBIE_ID_BASE;
  private spawnWave = 0;
  private spawnSlot = 0;
  /** Extra runners count toward the live limit and block a clear, but never advance city objectives. */
  private reinforcements = 0;
  private retryAt = 0;
  private readonly special: InfectedAbilities;
  private readonly joiners = new Set<number>();
  readonly allies = new Map<number, Ally>();
  private alliesSent = 0;
  private nextAllyId = ZOMBIE_ALLY_ID_BASE;
  /** Living zombies and allied officers, as hit targets. */
  private hittable: Target[] = [];
  /** Players the infected killed: one rises where each fell, once the body goes. */
  private rising: { x: number; y: number; z: number; yaw: number; at: number }[] = [];
  private prey: Prey[] = [];
  private sent = -1;
  private sentLeft = -1;
  private sentCity: ZombieCityState | null = null;
  private sentWarning: number | null = null;
  private injured = false;
  private lastHold = 0;
  /** Each player's points, kills and armor this game (never saved: points are not cash). */
  private readonly purses = new Map<number, Purse>();
  /** What each player was last sent of their own side, so it goes again only when it changes. */
  private readonly ownSent = new Map<number, string>();

  constructor(
    private readonly sim: Simulation,
    private readonly nodes: readonly WalkNode[],
    private readonly rng: Rng,
    private readonly host: ZombieHost,
    /** Whether this room plays at all (a Zombie Survival room). Elsewhere nobody is ever enrolled. */
    private readonly on = true,
    /** Points everyone starts a game with (0 in play; local testing sets more with ZOMBIE_START_POINTS). */
    private readonly startPoints = 0,
    largerHordes = false,
    powerRng?: Rng,
    /** Keep loot rolls independent of spawn positions, combat and normal crate draws. */
    private readonly rewards: Rng = createRng(1),
  ) {
    this.waves = new ZombieWaves(largerHordes);
    this.powers = new PowerUps(sim, this.barricades, this.waves, (kind, tick) => this.activate(kind, tick), powerRng);
    this.returns = new ZombieReturns(sim, nodes, this.barricades, this.fallen, id => host.lookYaw?.(id),
      (p, tick) => host.unsafeLanding?.(p, tick) ?? false);
    if (on) {
      sim.physics.barricades = this.barricades.panels;
      this.pursuit = new ZombiePursuit(sim.physics);
    }
    const occupants = () => [...this.gather(), ...Array.from(this.zombies.values()).filter(z => z.health > 0)];
    const gear = new FieldEquipment(sim, this.barricades, this.waves, host, occupants, this.living,
      (z, amount, tick, owner) => this.damage(z, amount, tick, owner));
    this.fort = new Fortifications(sim, this.barricades, this.waves, this.squad, host, occupants, gear);
    this.events = new CityEvents(sim, this.barricades, this.waves, (site, tick) => host.unsafeLanding?.(site, tick) ?? false,
      (kind, id, site, tick) => this.awardEvent(kind, id, site, tick));
    this.drops = new SupplyDrops(sim, this.barricades, this.waves, occupants, (site, tick) => host.unsafeLanding?.(site, tick) ?? false);
    this.merchant = new MerchantVisits(sim, this.barricades, this.waves, occupants, (site, tick) => host.unsafeLanding?.(site, tick) ?? false);
    if (on) sim.onVehicleRemoved = id => this.fort.cars.remove(id);
    const sites = new RecallSites(sim, nodes, this.barricades, (at, tick) => this.safeEntry(at.x, at.z, tick));
    const recalls = new SurvivorRecalls(this.waves, sites, this.fallen, this.away, (id, at, tick) => {
      if (!host.returnSurvivor?.(id, at, tick)) return false;
      // Preserve this run's purse and kills. A returning player isn't a late join.
      this.fallen.delete(id);
      this.joined.add(id);
      this.dirty.add(id);
      this.waves.revision++;
      return true;
    });
    this.care = new SurvivorCare(sim, this.barricades, this.waves, this.squad, this.fort, this.drops, recalls, {
      openDrop: (site, tick) => {
        this.refillSquad();
        this.rareDrop('drop', dropSite(site)!, tick);
      },
      standing: this.joined,
      placementYaw: id => this.placementYaw(id),
      interruptUpgrade: id => this.interruptUpgrade(id),
      incapacitate: id => {
        this.interruptUpgrade(id);
        this.special.removePlayer(id);
      },
      death: (id, hit, tick) => {
        const p = sim.players.get(id)!;
        this.fallen.add(id);
        host.death?.(id, tick, hit.attacker, hit.cause);
        if (this.joined.size && hit.cause === DeathCause.Zombie) {
          this.rising.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, at: tick + ZOMBIE_PLAYER_RISE_TICKS });
        }
      },
      notice: (id, notice) => this.squadNotice(id, notice),
      revive: (id, tick) => host.revive?.(id, tick),
    });
    this.special = new InfectedAbilities({
      players: sim.players,
      playing: (id, tick) => this.joined.has(id) && !this.squad.protected(tick) && !this.care.protected(id, tick),
      clear: (a, b) => this.specialClear(a, b),
      move: (z, x, depth, tick) => {
        if (this.barricades.attack(z, x, depth, tick, this.waves.wave)) return false;
        if (z.strain === 'vault') {
          const from = { x: z.x, y: z.y + (z.lift ?? 0), z: z.z };
          const to = { x, y: z.y + this.special.lift(z.id, tick), z: depth };
          if (!this.sim.physics.npcClimbClear(from, to)) return false;
          // A point-blank pounce goes straight up. There is no walking step to resolve.
          if (x === z.x && depth === z.z) return true;
        }
        return this.tryStep(z, x, depth);
      },
      strike: (id, amount, tick) => this.strike(id, amount, tick),
    });
  }

  input(id: number, input: InputCommand, tick: number): InputCommand {
    const result = this.special.input(id, input, tick);
    if (this.squad.channel?.player === id && (breaksUpgrade(input) || breaksUpgrade(result))) this.interruptUpgrade(id);
    return this.care.input(id, result);
  }

  flushInfected(ids: Iterable<number>, send: (id: number, m: InfectedStateMessage) => void): void {
    if (!this.on) return;
    this.special.flush(ids, this.joiners, send);
    this.joiners.clear();
  }

  /** A newcomer gets the room's state once. */
  join(id: number): void {
    if (this.on) this.joiners.add(id);
    this.ownSent.delete(id); // A fresh socket needs a baseline even when its player is unchanged.
    this.dirty.add(id);
  }

  voteReady(id: number, vote: PrepVote, tick: number): void {
    const w = this.waves;
    if (!this.waves.preparing || vote.runId !== w.runId || vote.nextAt !== w.nextAt ||
      tick + READY_WARNING_TICKS >= w.nextAt || !this.joined.has(id) || this.away.has(id) ||
      this.ready.has(id) === vote.prep) return;
    if (vote.prep) this.ready.add(id);
    else this.ready.delete(id);
    w.revision++;
  }

  private eligible(): number {
    let count = 0;
    for (const id of this.joined) if (!this.away.has(id)) count++;
    return count;
  }

  /** Resolve after disconnects, casualties and rescues. Keep the audible 3, 2, 1. */
  private settleReady(tick: number): void {
    if (!this.ready.size || !this.waves.preparing) return;
    for (const id of this.ready) if (!this.joined.has(id)) this.ready.delete(id);
    const soon = tick + READY_WARNING_TICKS;
    if (!this.ready.size || this.waves.nextAt <= soon || this.ready.size !== this.eligible()) return;
    this.waves.nextAt = soon;
    this.waves.revision++;
  }

  connection(id: number, away: boolean): void {
    this.crossing?.connection(id, away);
    if (!this.on || this.away.has(id) === away) return;
    if (away) this.away.add(id);
    else this.away.delete(id);
    if (away) this.ready.delete(id);
    if (this.fallen.has(id) || (this.waves.preparing && this.joined.has(id))) this.waves.revision++;
  }

  remove(id: number): void {
    this.connection(id, false);
    this.fort.cars.offers.delete(id);
    this.care.remove(id);
    this.interruptUpgrade(id);
    this.special.removePlayer(id);
    this.joiners.delete(id);
    this.purses.delete(id);
    this.ownSent.delete(id);
    this.ready.delete(id);
    if (this.joined.delete(id) && this.waves.preparing) this.waves.revision++;
    if (this.fallen.delete(id)) this.waves.revision++;
    this.routes.delete(id);
    this.dirty.delete(id);
  }

  /** A final death from any cause locks out ordinary respawn until reset. */
  awaitingNextRun(id: number): boolean {
    return this.waves.phase !== 'idle' && this.fallen.has(id);
  }

  isPlaying(id: number): boolean {
    return this.joined.has(id);
  }

  /** Everyone lying on the ground (dead, or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const z of this.zombies.values()) if (z.health <= 0 || z.downUntil) out.push(z);
  }

  /** Living zombies and allied officers as hit targets (live objects: read them, don't keep them). */
  targets(): readonly Target[] {
    return this.hittable;
  }

  isZombie(id: number): boolean {
    return this.zombies.has(id);
  }

  isAlly(id: number): boolean {
    return this.allies.has(id);
  }

  safeEntry(x: number, z: number, tick: number): boolean {
    return !this.host.unsafeLanding?.({ x, z }, tick);
  }

  /** Whether one of the infected is alive within `radius` of (x, z). */
  near(x: number, z: number, radius: number): boolean {
    for (const z0 of this.living) if (z0.health > 0 && Math.hypot(z0.x - x, z0.z - z) < radius) return true;
    return false;
  }

  /** The nearest of the infected within `range` of an eye at (x, y, z) with a clear line to it, or null (for the police). */
  threat(x: number, y: number, z: number, range: number): (Target & { health: number }) | null {
    let best: Zombie | null = null;
    let bd = range;
    for (const zb of this.living) {
      if (zb.health <= 0) continue;
      const d = Math.hypot(zb.x - x, zb.z - z);
      if (d < bd && this.clear(x, y + EYE, z, zb.x, zb.y + targetHeight(zb, CHEST), zb.z)) {
        best = zb;
        bd = d;
      }
    }
    return best;
  }

  /** Anyone the zombie game puts on the street: the infected and the officers fighting them. */
  /** Full health of one of the infected (or an officer on outbreak duty), for how hard fire takes them. */
  fullHealth(id: number): number {
    return this.zombies.get(id)?.maxHealth ?? ZOMBIE_ALLY_HEALTH;
  }

  owns(id: number): boolean {
    return this.zombies.has(id) || this.allies.has(id) || (id === MECHANIC_ID && !!this.crossing?.escort.onFoot);
  }

  isAlive(id: number): boolean {
    if (this.crossing && id === MECHANIC_ID) return this.crossing.escort.onFoot;
    return ((this.zombies.get(id) ?? this.allies.get(id))?.health ?? 0) > 0;
  }

  powerActive(id: number, kind: PowerKind, tick: number): boolean {
    return this.powers.active(kind, tick) && (this.joined.has(id) || this.care.patients.has(id));
  }

  private activate(kind: PowerKind, tick: number): void {
    if (kind === 'max') {
      for (const id of this.joined) this.host.maxAmmo?.(id);
    } else if (kind === 'carpenter') {
      for (const panel of this.barricades.panels) panel.hp = panelHP(panel);
      if (this.barricades.panels.length) this.barricades.change();
    } else if (kind === 'nuke') {
      // Only bodies already on the street. Arrivals, returns and pending rises keep their places.
      for (const z of this.zombies.values()) {
        if (z.health <= 0) continue;
        z.health = 0;
        this.defeat(z, tick, true);
      }
    }
  }

  /**
   * Returns true when it killed it (a zombie or an allied officer). A player in the game who hurts one of the infected
   * earns points for the hit, and a bonus by `how` for the kill.
   */
  damage(id: number, amount: number, tick: number, attacker = 0, how: KillHow = 'other'): boolean {
    if (this.crossing && id === MECHANIC_ID) return this.crossing.escort.hurt(amount);
    const a = this.allies.get(id);
    if (a) return this.hurtAlly(a, amount, tick);
    const z = this.zombies.get(id);
    if (!z || z.health <= 0 || this.waves.phase !== 'wave') return false;
    // A squad's finds only improve its shots against infected. Allies and other damage keep their usual rules.
    const shot = how === 'body' || how === 'head';
    const survivor = this.joined.has(attacker) || (shot && this.care.patients.has(attacker));
    if (shot && survivor) amount *= (100 + this.squad.shotBonus) / 100;
    // Headshots grow with the wave's toughness, so a head drops one as fast in wave 8 as in wave 1.
    const brute = z.body === ZOMBIE_BRUTE_BODY;
    if (how === 'head') amount = amount * z.maxHealth / (baseHealth(z.runner, brute) * infectedHealth(z.strain));
    if ((z.strain === 'guard' || z.strain === 'collector') && how !== 'other') {
      const from = this.sim.players.get(attacker) ?? this.allies.get(attacker);
      if (from && (from.x - z.x) * Math.sin(z.yaw) + (from.z - z.z) * Math.cos(z.yaw) < 0) amount = Math.ceil(amount / 4);
    }
    if (amount > 0 && this.powerActive(attacker, 'insta', tick)) amount = z.health;
    z.health = Math.max(0, z.health - amount);
    const purse = attacker && survivor ? this.purse(attacker) : null;
    if (purse) {
      const multiplier = this.waves.event === 'blood-moon' || this.powers.active('double', tick) ? 2 : 1;
      purse.points += ZOMBIE_HIT_POINTS * multiplier;
      // One real kill on both boards, regardless of the points multiplier.
      if (z.health <= 0) {
        purse.points += ZOMBIE_KILL_POINTS[how] * (brute ? 10 : 1) * multiplier;
        purse.kills++;
        // Kills can still drop spare rounds between supply runs.
        if (this.rng.next() < ZOMBIE_AMMO_DROP) this.host.scavenge?.(attacker);
      }
    }
    if (z.health > 0) {
      if (!z.crawling && z.health < z.maxHealth * ZOMBIE_CRAWL_BELOW) {
        // A standing lunge or stomp cannot carry over into a crawl.
        this.fort.cars.forget(id);
        z.biteAt = 0;
        z.crawling = true;
        z.stance = 2;
      }
      if (amount > 0 && z.strain !== 'ordinary') this.special.interrupt(id, tick, z.crawling);
      return false;
    }
    this.defeat(z, tick, false);
    if (purse && !this.crossing) this.powers.roll(z, tick);
    return true;
  }

  private defeat(z: Zombie, tick: number, nuked: boolean): void {
    z.y -= z.lift ?? 0;
    z.diedAt = tick;
    z.biteAt = 0;
    z.downUntil = 0;
    z.wore = -1;
    // Every defeat pays once, including a kill assisted by the outbreak officers.
    this.squad.defeat(z.body === ZOMBIE_BRUTE_BODY ? 40 : this.special.bonus(z.id));
    if (!nuked && z.strain !== 'ordinary') this.rareDrop('special', z, tick);
    if (!nuked && z.strain === 'boomer' && this.waves.phase === 'wave') {
      this.host.blast?.(z.x, z.y + 0.9, z.z);
      let nearby = false;
      for (const [id, p] of this.sim.players) {
        if (!this.joined.has(id) || isDead(p)) continue;
        const d = Math.hypot(z.x - p.x, z.y - p.y, z.z - p.z);
        if (d > 4) continue;
        nearby = true;
        if (p.vehicle) continue;
        if (d < 4 && this.specialClear(z, p)) this.strike(id, Math.ceil(30 * (1 - d / 4)), tick);
      }
      if (nearby) this.reinforcements += 5;
    }
    if (nuked) this.special.forget(z.id);
    else this.special.defeated(z, tick);
    if (z.scheduled) this.waves.resolveScheduled();
    this.waves.kill();
  }

  /** A player in the game fired a gun at (x, z): the infected within ZOMBIE_HEAR_RANGE come for them (horde sense). */
  hear(shooter: number, x: number, z: number, tick: number): void {
    if (!this.joined.has(shooter)) return;
    for (const zb of this.living) {
      if (zb.health <= 0 || zb.strain === 'muffler' || Math.hypot(zb.x - x, zb.z - z) > ZOMBIE_HEAR_RANGE) continue;
      zb.lure = shooter;
      zb.lureUntil = tick + ZOMBIE_LURE_TICKS;
    }
  }

  /** A shove or a bump staggers it (or knocks an officer off their feet for a moment). */
  knockDown(id: number, tick: number): void {
    const z = this.zombies.get(id) ?? this.allies.get(id);
    if (z && z.health > 0) {
      z.downUntil = tick + KNOCK_TICKS;
      if ('body' in z) {
        this.fort.cars.forget(id);
        this.special.interrupt(id, tick, true);
        // Getting back up must start a fresh warning, not land an overdue bite.
        z.biteAt = 0;
      }
    }
  }

  /** Clear the old run as soon as results expire, before the next enrollment. */
  private resetRun(): void {
    this.crossing?.reset();
    this.powers.reset();
    this.zombies.clear();
    this.returns.reset();
    this.piles.clear();
    this.care.reset();
    this.drops.end();
    this.events.reset();
    this.merchant.reset();
    this.fort.reset();
    this.barricades.reset();
    this.living.length = 0;
    this.hittable.length = 0;
    this.turned = { wave: 0, count: 0 };
    this.spawnWave = 0;
    this.reinforcements = this.retryAt = 0;
    this.special.reset();
    this.rising.length = 0;
    this.allies.clear();
    this.alliesSent = 0;
    this.host.resetPopulation?.();
    this.host.resetWorld?.();
    this.ready.clear();
    this.joined.clear();
    this.fallen.clear();
    this.routes.clear();
    this.purses.clear();
    for (const id of this.sim.players.keys()) this.dirty.add(id);
  }

  private refreshLiving(): void {
    this.living.length = 0;
    for (const z of this.zombies.values()) if (z.health > 0) this.living.push(z);
  }

  /** Once per server tick, after movement and combat. */
  step(tick: number): void {
    if (!this.on) return;
    const phase = this.waves.phase;
    this.enrol(tick);
    // Restock before checking positions, so a final pickup on the wave boundary can't pay twice.
    if (this.waves.phase === 'breather' && tick >= this.waves.nextAt) this.squad.restock();
    // Settle a hit from any source before the roster can lock. A breather's final
    // tick still belongs to the cleared wave for rescue completions.
    const building = phase === 'countdown' && this.waves.preparing;
    if (phase === 'wave' || phase === 'breather' || building) {
      this.fort.checkMounts();
      this.fort.gear.checkSupport();
      this.fort.cars.update(tick, this.joined);
      this.care.settle(tick);
      if (phase === 'breather' || building) this.care.advance(tick);
    }
    const up = this.upPlayers();
    this.settleReady(tick);
    if (phase === 'wave' || phase === 'breather') this.powers.step(tick, this.joined);
    // Sample after any Nuke and before reserving arrivals for this tick.
    this.refreshLiving();
    if (phase === 'wave' && up.length && this.drops.update(tick, up)) {
      for (const id of this.joined) this.squadNotice(id, ZombieNotice.WaveOff);
    }
    const beacon = this.drops.beacon(tick);
    const spawn = this.waves.beginTick(tick, this.population, up.length, this.joined.size, !!beacon, !!this.crossing);
    if (this.ready.size && !this.waves.preparing) this.ready.clear();
    if (this.waves.phase === 'idle') {
      if (phase === 'over') this.resetRun();
      return;
    }
    if (this.waves.phase === 'over') {
      if (phase !== 'over') this.powers.reset();
      this.events.reset();
      this.merchant.depart();
      this.reinforcements = 0;
      this.returns.reset();
      if (phase === 'wave') {
        this.special.reset();
        this.piles.clear();
        this.care.endDrop();
      }
      this.rising.length = 0;
      return;
    }
    if (this.waves.phase === 'wave') {
      if (phase === 'breather' || building) this.care.changeWave();
      if (phase !== 'wave') {
        this.drops.start(tick, up);
        if (!this.crossing) this.events.start(tick, up);
        if (this.events.companion) this.regroupCompanion(up[0]!);
      }
      this.care.recalls.update(tick, this.joined, this.drops.state && dropSite(this.drops.state.site));
      if (!this.crossing) this.merchant.arrive(tick, phase !== 'wave');
      this.special.advance(tick);
      const returning = this.returns.next(tick, up, this.living);
      if (returning) {
        this.zombies.set(returning.id, returning);
        this.living.push(returning);
      }
    }
    // Prioritise the call on the next tick. A blocked street keeps the group queued.
    if (this.reinforcements && tick >= this.retryAt && this.waves.phase === 'wave') {
      while (this.reinforcements && this.population < this.waves.releaseLimit) {
        const placed = this.spawn(up, tick, undefined, true);
        this.returns.spawnResult(placed);
        if (!placed) {
          this.retryAt = tick + 15;
          break;
        }
        this.reinforcements--;
      }
    }
    for (let i = 0; i < spawn; i++) {
      const placed = this.population < this.waves.releaseLimit && this.spawn(up, tick, beacon);
      this.returns.spawnResult(placed);
      if (placed) continue;
      // The wave already reserved this batch. Every survivor is still in the same place,
      // so one failed search puts the rest back in the queue until the next spawn tick.
      this.waves.toSpawn += spawn - i;
      break;
    }
    this.settleRolls(tick);
    if (this.waves.phase === 'wave') this.riseFallen(tick);
    this.callAllies(up);
    if (this.waves.phase === 'wave') this.fort.gear.step(tick);
    // Only the infected hunt. With none on the street, nobody needs gathering.
    const prey = this.zombies.size ? this.gather() : this.prey;
    if (this.waves.phase === 'wave') this.piles.step(tick, this.living, prey, this.sim.physics, this.barricades);
    const scare = tick % SCARE_EVERY === 0;
    for (const z of this.zombies.values()) {
      if (z.health <= 0) {
        if (tick - z.diedAt > CORPSE_TICKS) this.forget(z.id);
        continue;
      }
      const physics = this.sim.physics;
      z.y -= z.lift ?? 0;
      if (z.debrisVersion !== physics.debrisVersion) {
        this.pursuit!.invalidate(z);
        z.y = physics.aboveDebris(z.x, z.y, z.z);
        z.debrisVersion = physics.debrisVersion;
      }
      if (this.piles.held.has(z)) continue;
      if (!z.downUntil && !z.biteAt && !z.falling && !z.lift && !this.special.committed(z.id) &&
          (this.farFromPlayers(z) || this.pursuit!.stalled(z, tick)) && this.returns.hidden(z)) {
        this.pursuit!.reset(z);
        this.fort.cars.forget(z.id);
        this.special.interrupt(z.id, tick, true);
        this.zombies.delete(z.id);
        this.living.splice(this.living.indexOf(z), 1);
        this.returns.queue.push(z);
        continue;
      }
      this.move(z, prey, tick);
      // A missing slab can leave a stationary infected unsupported. Catch the first
      // floor below it, including an intermediate storey, with the player's foot probe.
      const falling = Math.min(255, (z.falling ?? 0) + 1);
      const drop = fallDistance(falling) - fallDistance(falling - 1);
      const gap = physics.npcGap(z.x, z.y, z.z, STEP_DOWN + drop);
      z.falling = gap > Math.max(drop, STEP_DOWN) ? falling : 0;
      z.y -= z.falling ? drop : gap;
      z.lift = this.special.lift(z.id, tick);
      z.y += z.lift;
      if (scare && !z.downUntil) this.host.scare?.(z.x, z.z, ZOMBIE_SCARE_RANGE, tick);
    }
    for (const a of this.allies.values()) {
      if (a.health <= 0) {
        if (tick - a.diedAt > CORPSE_TICKS) this.allies.delete(a.id);
        continue;
      }
      if (!a.rescued && tick % 20 === 0 && this.waves.city && !POPULATION[this.waves.city.stage].police &&
          !a.downUntil && this.farFromPlayers(a)) {
        this.allies.delete(a.id);
        continue;
      }
      this.actAlly(a, up, tick);
      a.y = this.sim.physics.roadAt(a.x, a.z);
    }
    // A remote charge can finish the wave on the last tick of its hold. Resolve
    // that damage before publishing hit targets and counting remaining enemies.
    if (this.waves.phase === 'wave') {
      this.care.settle(tick);
      if (phase !== 'breather' && !building) this.care.advance(tick);
    }
    this.refreshLiving();
    if (this.living.length > 1) this.separateCrowd();
    this.hittable.length = 0;
    for (const z of this.living) this.hittable.push(z);
    for (const a of this.allies.values()) if (a.health > 0) this.hittable.push(a);
    if (this.crossing?.escort.onFoot) this.hittable.push(this.crossing.escort.actor);
    // A hit on the last tick still interrupts the attempt.
    if (this.joined.size) {
      this.advanceUpgrade(tick);
      for (const id of this.joined) {
        const p = this.sim.players.get(id);
        if (p && !isDead(p) && atSupplyFloor(p)) this.collectSupply(p.x, p.z);
      }
    }
    this.events.update(tick, this.joined);
    // A bite or an officer's shot can land after the spawn decision.
    // Settle the roster before emitting a transition or paying the wave bonus.
    if (this.waves.phase === 'wave') {
      const previous = this.waves.city;
      const event = this.waves.event;
      const cleared = this.waves.endTick(tick, this.population + this.rising.length + this.reinforcements, this.joined.size);
      if (this.returns.update(tick, this.left, this.rising)) this.waves.revision++;
      if (this.waves.city && this.waves.city !== previous) this.host.cityChanged?.(this.waves.city);
      if (this.waves.phase !== 'wave') {
        this.returns.reset();
        this.special.reset();
        this.piles.clear();
        this.care.endDrop();
        if (!cleared || cleared !== this.merchant.state?.visit) this.merchant.depart();
      }
      if (!this.joined.size) {
        this.rising.length = 0;
        this.powers.reset();
        this.events.reset();
      }
      if (cleared) {
        this.squad.clearWave();
        const bonus = ZOMBIE_WAVE_POINTS * cleared * (event === 'blood-moon' || this.powers.active('double', tick) ? 2 : 1);
        for (const id of this.joined) this.purse(id).points += bonus;
      }
    }
    this.crossing?.step(tick, phase === 'wave' && this.waves.phase === 'breather' && this.waves.wave === 5);
  }

  private forget(id: number): void {
    this.fort.cars.forget(id);
    this.zombies.delete(id);
    this.special.forget(id);
    this.routes.delete(id);
  }

  /** A turned player's body stays put all run. It must not keep an unreachable horde on another island. */
  private farFromPlayers(z: { x: number; z: number }): boolean {
    for (const [id, p] of this.sim.players) {
      if (isDead(p) && (this.awaitingNextRun(id) || this.care.pending(id))) continue;
      if (Math.hypot(p.x - z.x, p.z - z.z) < ZOMBIE_DESPAWN_FAR) return false;
    }
    return true;
  }

  /** Everyone the infected can go for this tick: players (any, in the room's game or not), officers on duty, and the room's people. */
  private gather(): Prey[] {
    const prey = this.prey;
    prey.length = 0;
    for (const [id, p] of this.sim.players) if (!isDead(p)) prey.push({ id, x: p.x, y: p.y, z: p.z, vehicle: p.vehicle !== 0, kind: 'player' });
    for (const a of this.allies.values()) if (a.health > 0) prey.push({ id: a.id, x: a.x, y: a.y, z: a.z, vehicle: false, kind: 'ally' });
    this.host.people?.(prey);
    return prey;
  }

  /** Players the infected killed get up as one of them where they fell, once their body is gone. */
  private riseFallen(tick: number): void {
    for (let i = 0; i < this.rising.length; i++) {
      const r = this.rising[i]!;
      if (tick < r.at) continue;
      this.rising.splice(i--, 1);
      if (this.population >= this.waves.livingLimit) continue;
      const id = this.nextId++;
      if (this.nextId >= ZOMBIE_ID_END) this.nextId = ZOMBIE_ID_BASE;
      this.rise(id, { x: r.x, y: r.y, z: r.z, yaw: r.yaw, look: -1 }, tick);
    }
  }

  /** One of the infected getting up where `from` fell, with `id`: it lies ZOMBIE_TURN_TICKS first. */
  private rise(id: number, from: Turned, tick: number): void {
    const runner = this.rng.next() < runnerShare(this.waves.wave);
    const health = Math.round(baseHealth(runner) * zombieHealthScale(this.waves.wave));
    const body = from.look >= 0 ? bodyFromLook(from.look) : id % PED_LOOKS;
    const z: Zombie = { scheduled: false, strain: 'ordinary', lure: 0, lureUntil: 0, id, x: from.x, y: from.y, z: from.z, yaw: from.yaw, health, runner, maxHealth: health, crawling: false, nextBite: 0, biteAt: 0, downUntil: tick + ZOMBIE_TURN_TICKS, diedAt: 0, wore: from.look, body: body === ZOMBIE_BRUTE_BODY ? id % PED_LOOKS : body };
    this.zombies.set(id, z);
    this.living.push(z);
  }

  private strike(id: number, amount: number, tick: number): void {
    if (this.waves.phase !== 'wave') return;
    if (this.isPlaying(id) && (this.squad.protected(tick) || this.care.protected(id, tick))) return;
    const p = this.sim.players.get(id);
    if (!p || isDead(p)) return;
    const purse = this.purses.get(id);
    const soaked = purse ? Math.min(purse.armor, amount) : 0;
    if (purse) purse.armor -= soaked;
    if (soaked) {
      this.interruptUpgrade(id);
      this.care.hurt(id, true);
    }
    if (soaked < amount) this.host.hurt(id, amount - soaked, tick);
    if (isDead(p)) this.care.lethal(id, tick, 0, DeathCause.Zombie);
  }

  /**
   * A bite landed on a pedestrian, a police officer or an officer on duty: under the cap they fall and rise as one of
   * the infected; at it, the bite just hurts (it may kill).
   */
  private bite(target: Prey, tick: number, power = 1): void {
    const bite = zombieBite(this.waves.wave) * power;
    if (target.kind === 'player') {
      this.strike(target.id, bite, tick);
      return;
    }
    const full = this.population >= this.waves.livingLimit;
    if (target.kind === 'ally') {
      const a = this.allies.get(target.id);
      if (!a || a.health <= 0) return;
      if (full || a.rescued === 'survivor') {
        this.hurtAlly(a, bite, tick);
        return;
      }
      this.allies.delete(a.id);
      this.rise(a.id, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, look: POLICE_LOOK + (a.id & 1) }, tick);
      return;
    }
    // Each wave turns only so many bystanders; the rest of the bitten are mauled, so the party can't snowball the horde.
    if (this.turned.wave !== this.waves.wave) this.turned = { wave: this.waves.wave, count: 0 };
    const spent = this.turned.count >= zombieTurnBudget(this.waves.wave);
    const turned = full || spent || this.zombies.has(target.id) ? null : this.host.take?.(target.id) ?? null;
    if (turned) {
      this.turned.count++;
      this.rise(target.id, turned, tick);
    } else this.host.maul?.(target.id, bite, tick);
  }

  /** Map entries moved to the return queue reserve the same slot against both ceilings. */
  get population(): number {
    return this.living.length + this.returns.queue.length;
  }

  private get left(): number {
    return this.population + this.waves.toSpawn + this.rising.length + this.reinforcements;
  }

  /** Sends a player the room's state when it changed or they are new. */
  flush(ids: Iterable<number>, send: Send): void {
    // A Free Roam room never plays, so it has nothing to say: its idle state would show players a game that never starts.
    if (!this.on) {
      this.dirty.clear();
      return;
    }
    const injured = this.anyInjured();
    // Conversions can change the count without a wave event or a kill.
    const changed = this.waves.revision !== this.sent || this.injured !== injured || this.sentLeft !== this.left;
    this.sentLeft = this.left;
    this.injured = injured;
    this.sent = this.waves.revision;
    for (const id of ids) {
      const own = this.ownSig(id);
      if (!changed && !this.dirty.has(id) && this.ownSent.get(id) === own) continue;
      send(id, this.stateFor(id, !this.ownSent.has(id)));
      this.ownSent.set(id, own);
    }
    this.sentCity = this.waves.city;
    this.sentWarning = this.waves.blackoutWarningTick;
    this.dirty.clear();
  }

  /** A player's own side of the state as a short key: it changes when anything they're shown of it does. */
  private ownSig(id: number): string {
    const p = this.purses.get(id);
    const kit = this.host.kit?.(id);
    const car = this.fort.cars.offers.get(id);
    let reserve = car ? 'v' + car.generation + '/' + car.health + '|' : '';
    if (kit?.reserve) for (let w = 0; w < kit.reserve.length; w++) if (hasWeapon(kit.owned, w) && reserveFull(w)) reserve += `${w}:${kit.reserve[w]},`;
    if (kit?.rare) reserve += 'r' + kit.rare;
    return p ? `${p.points}|${p.kills}|${p.armor}|${p.roll.weapon}${p.roll.rare ? 'r' : ''}|${p.noticeSeq}|${reserve}` : `|${reserve}`;
  }

  private reserves(id: number): ZombieReserve[] {
    const kit = this.host.kit?.(id);
    const out: ZombieReserve[] = [];
    if (kit?.reserve) for (let w = 0; w < kit.reserve.length; w++) if (hasWeapon(kit.owned, w) && reserveFull(w)) {
      const rare = kit.rare && (kit.rare & weaponBit(w));
      out.push({ weapon: w, rounds: kit.reserve[w]!, ...(rare ? { rare: true } : {}) });
    }
    return out;
  }

  private purse(id: number): Purse {
    let p = this.purses.get(id);
    if (!p) {
      p = { points: this.startPoints, kills: 0, armor: 0, roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0 };
      this.purses.set(id, p);
    }
    return p;
  }

  kills(id: number): number {
    return this.purses.get(id)?.kills ?? 0;
  }

  pendingWeapon(id: number): number {
    return this.purses.get(id)?.roll.weapon ?? -1;
  }

  /** A player's points this game (0 when they have none). */
  points(id: number): number {
    return this.purses.get(id)?.points ?? 0;
  }

  /** A player's armor (zombie damage only). */
  armor(id: number): number {
    return this.purses.get(id)?.armor ?? 0;
  }

  /**
   * A player uses a buy point (ZOMBIE_SHOP): on foot, within reach, in the game and up, with the points for what it
   * offers them. The reply goes back as a notice. Returns true when something was bought.
   */
  buy(id: number, spot: number, tick: number): boolean {
    this.care.cancel(id);
    const s = ZOMBIE_SHOP[spot];
    const p = this.sim.players.get(id);
    if (!this.on || !s || !p || isDead(p) || p.vehicle || !this.joined.has(id) || this.waves.phase === 'over') return false;
    if (Math.hypot(p.x - s.x, p.z - s.z) > SHOP_REACH + 0.5) return false;
    const kit = this.host.kit?.(id);
    if (!kit) return false;
    const offer = shopOffer(spot, kit.owned, kit.weapon);
    if (!offer) return false;
    const purse = this.purse(id);
    const reply = (notice: number): boolean => {
      purse.notice = notice;
      purse.noticeSeq = (purse.noticeSeq + 1) & 0xff;
      return notice === ZombieNotice.Bought || notice === ZombieNotice.Armored || notice === ZombieNotice.Refilled || notice === ZombieNotice.Rolling;
    };
    if (offer.what === 'crate' && purse.roll.weapon >= 0) return reply(ZombieNotice.Rolling) && false;
    if (purse.points < offer.price) return reply(ZombieNotice.Poor);
    if (offer.what === 'armor') {
      if (purse.armor >= ZOMBIE_ARMOR_MAX) return reply(ZombieNotice.ArmorFull);
      purse.armor = ZOMBIE_ARMOR_MAX;
    } else if (offer.what === 'ammo') {
      if (!this.host.refill?.(id, offer.weapon)) return reply(ZombieNotice.AmmoFull);
    } else if (offer.what === 'gun') {
      if (!this.host.arm?.(id, offer.weapon, tick)) return false;
    } else {
      const weapon = crateRoll(this.rng, kit.owned);
      if (weapon < 0) return reply(ZombieNotice.CrateEmpty);
      const rare = rareWeapon(weapon) && this.rewards.next() < RARE_CHANCE.crate;
      purse.roll = { weapon, at: tick + CRATE_ROLL_TICKS, ...(rare ? { rare: true } : {}) };
    }
    purse.points -= offer.price;
    return reply(offer.what === 'armor' ? ZombieNotice.Armored : offer.what === 'ammo' ? ZombieNotice.Refilled : offer.what === 'crate' ? ZombieNotice.Rolling : ZombieNotice.Bought);
  }

  /** Validate the quote and grant synchronously. A rejected grant consumes neither stock nor funds. */
  buyMerchant(id: number, order: MerchantOrder, tick: number): boolean {
    const p = this.sim.players.get(id);
    const van = this.merchant.state;
    const w = this.waves;
    if (!this.on || !this.joined.has(id) || !p || isDead(p)) return false;
    const reject = (notice: number) => this.squadNotice(id, notice);
    if (!van || order.runId !== w.runId || order.visit !== van.visit ||
        !(w.phase === 'wave' || (w.phase === 'breather' && w.wave === van.visit))) return reject(ZombieNotice.MerchantGone);
    if (!merchantInReach(p, van.site) || !reachable(this.sim, this.barricades, p, merchantContact(p, van.site))) {
      return reject(ZombieNotice.OutOfReach);
    }
    const mask = 1 << order.merchant;
    if (van.sold & mask) return reject(ZombieNotice.SoldOut);
    const squad = this.squad.status(w.wave, this.anyInjured());
    const offer = merchantOffers(van.visit, squad)[order.merchant];
    if (!offer) return reject(ZombieNotice.StaleOrder);
    let notice: number = ZombieNotice.Bought;
    if (offer.kind === 'perk') {
      if (!order.confirmed) return reject(ZombieNotice.ConfirmScrap);
      if (!this.squad.current(order.runId, order.purchases)) return reject(ZombieNotice.StaleOrder);
      notice = this.squad.buy(offer.supply, w.wave, tick, squad.injured, offer.price);
      if (this.squad.purchases === order.purchases) return reject(notice);
    } else {
      const purse = this.purse(id);
      if (purse.points < offer.price) return reject(ZombieNotice.Poor);
      if (offer.kind === 'weapon') {
        if (!this.host.arm?.(id, offer.weapon, tick)) return reject(ZombieNotice.NoSlot);
      } else if (offer.kind === 'armor') {
        if (purse.armor >= ZOMBIE_ARMOR_MAX) return reject(ZombieNotice.ArmorFull);
        purse.armor = ZOMBIE_ARMOR_MAX;
        notice = ZombieNotice.Armored;
      } else {
        let filled = false;
        for (const { weapon } of this.reserves(id)) if (this.host.refill?.(id, weapon)) filled = true;
        if (!filled) return reject(ZombieNotice.AmmoFull);
        notice = ZombieNotice.Refilled;
      }
      purse.points -= offer.price;
    }
    this.care.cancel(id);
    van.sold |= mask;
    this.squadNotice(id, notice);
    w.revision++;
    return true;
  }

  private anyInjured(): boolean {
    for (const id of this.joined) {
      const p = this.sim.players.get(id);
      if (p && !isDead(p) && (p.health ?? MAX_HEALTH) < MAX_HEALTH) return true;
    }
    return false;
  }

  private squadNotice(id: number, notice: number): false {
    const purse = this.purse(id);
    purse.notice = notice;
    purse.noticeSeq = (purse.noticeSeq + 1) & 0xff;
    return false;
  }

  private placementYaw(id: number): number {
    return this.host.placementYaw?.(id) ?? this.host.lookYaw?.(id) ?? this.sim.players.get(id)!.yaw;
  }

  private build(id: number, tick: number, repairId: number): boolean {
    const p = this.sim.players.get(id)!;
    if (p.vehicle || p.down || p.ride || p.mode || p.jack || p.pilot || p.airborne) return this.squadNotice(id, ZombieNotice.BarricadeOnFoot);
    // Bound placement queries even if a client repeats an invalid request before the next tick.
    const purse = this.purse(id);
    if (purse.lastBuild === tick) return false;
    purse.lastBuild = tick;
    const result = this.barricades.build(this.sim, p, this.placementYaw(id), repairId, this.zombies.values(), this.squad);
    this.squadNotice(id, ZombieNotice[result]);
    return result === 'Built' || result === 'Repaired';
  }

  /** One synchronous transaction per quote. Reject stale orders before applying any effect. */
  order(id: number, order: SquadOrder, tick: number): boolean {
    this.care.cancel(id);
    const p = this.sim.players.get(id);
    const w = this.waves;
    if (!this.on || !this.joined.has(id) || !p || isDead(p) || w.phase === 'over' || w.phase === 'idle') return false;
    if (!this.squad.current(order.runId, order.purchases)) return this.squadNotice(id, ZombieNotice.StaleOrder);
    if (order.supply === 'build') {
      if (!this.build(id, tick, order.repairId)) return false;
      w.revision++;
      return true;
    }
    const notice = this.squad.buy(order.supply, w.wave, tick, this.anyInjured());
    this.squadNotice(id, notice);
    if (this.squad.purchases === order.purchases) return false;
    if (notice === ZombieNotice.Aid) this.healSquad(40);
    w.revision++;
    return true;
  }

  /** Crate rolls that have settled hand over their gun (to a player still up; one who went down meanwhile loses it). */
  private settleRolls(tick: number): void {
    for (const [id, purse] of this.purses) {
      if (purse.roll.weapon < 0 || tick < purse.roll.at) continue;
      const { weapon, rare } = purse.roll;
      purse.roll = { weapon: -1, at: 0 };
      if (this.joined.has(id)) this.host.arm?.(id, weapon, tick, { rare: !!rare });
    }
  }

  stateFor(id: number, baseline = true): ZombieStateMessage {
    const w = this.waves;
    const care = this.care.state(id);
    const fort = this.fort.state(id);
    const powers = this.powers.state();
    return {
      type: MessageType.ZombieState,
      ...(this.waves.preparing && this.joined.has(id) && !this.away.has(id) ? {
        prep: { eligible: this.eligible(), ready: this.ready.size, mine: this.ready.has(id) },
      } : {}),
      ...(this.crossing ? { crossing: this.crossing.state(id) } : {}),
      ...(care ? { care } : {}),
      ...(fort ? { fort } : {}),
      ...(powers ? { powers } : {}),
      ...(this.events.state ? { event: { ...this.events.state } } : {}),
      ...(this.events.powerUntil ? { cityPowerUntil: this.events.powerUntil } : {}),
      ...(this.drops.state ? { drop: { ...this.drops.state } } : {}),
      ...(this.merchant.state ? { merchant: { ...this.merchant.state } } : {}),
      revision: w.revision,
      ...(w.city && (baseline || w.city !== this.sentCity) ? { city: { ...w.city, baseline } } : {}),
      ...(w.blackoutWarningTick !== null && (baseline || w.blackoutWarningTick !== this.sentWarning)
        ? { blackoutWarningTick: w.blackoutWarningTick } : {}),
      phase: w.phase,
      wave: w.wave,
      left: this.left,
      ...(this.returns.trail ? { trail: this.returns.trail } : {}),
      nextAt: w.phase === 'wave' || w.phase === 'idle' ? 0 : w.nextAt,
      kills: w.kills,
      joined: this.joined.has(id),
      board: w.results.slice(),
      squad: this.squad.status(w.wave, this.anyInjured()),
      scrap: w.phase === 'idle' ? 0 : this.squad.scrap,
      points: this.purses.get(id)?.points ?? 0,
      myKills: this.purses.get(id)?.kills ?? 0,
      armor: this.purses.get(id)?.armor ?? 0,
      reserve: this.reserves(id),
      roll: { ...(this.purses.get(id)?.roll ?? { weapon: -1, at: 0 }) },
      notice: this.purses.get(id)?.notice ?? 0,
      noticeSeq: this.purses.get(id)?.noticeSeq ?? 0,
    };
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    if (this.crossing?.escort.onFoot) out.push({ ...this.crossing.escort.actor });
    for (const a of this.allies.values()) {
      out.push({ id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, health: a.health, running: a.health > 0 && !a.downUntil && a.speed > ALLY_WALK_SPEED * 1.5, look: a.rescued === 'survivor' ? 0 : POLICE_LOOK + (a.id & 1), down: a.health > 0 && a.downUntil > 0 });
    }
    for (const z of this.zombies.values()) {
      out.push({ id: z.id, x: z.x, y: z.y, serverHeight: true, act: this.piles.held.get(z) || 0, z: z.z, yaw: z.yaw, health: z.health, running: z.health > 0 && !z.downUntil && !z.crawling && (z.runner || this.special.running(z.id)), look: z.wore >= 0 ? z.wore : zombieLook(z.body), down: z.health > 0 && z.downUntil > 0, crawl: z.crawling, bite: z.biteAt > 0 });
    }
    return out;
  }

  /** Everyone in the room who is up and hasn't gone down this game joins it; the first one starts it. */
  private enrol(tick: number): void {
    const phase = this.waves.phase;
    if (!this.on || phase === 'over') return;
    for (const [id, p] of this.sim.players) {
      if (this.joined.has(id) || this.fallen.has(id) || this.care.pending(id) || isDead(p)) continue;
      // Joining a game already under way: a start on points, so wave 6 isn't hopeless.
      const purse = this.purse(id);
      if (phase === 'wave' || phase === 'breather') purse.points = Math.max(purse.points, catchUpPoints([...this.joined].map((o) => this.points(o))));
      this.joined.add(id);
      this.dirty.add(id);
      this.waves.revision++;
      if (this.waves.start(tick, this.joined.size, !!this.crossing)) this.squad.start(this.waves.runId);
    }
  }

  /** Returns true when a gun wouldn't fit and went to squad salvage instead. */
  private awardEvent(kind: CityEventKind, id: number, site: CityEventSite, tick: number): boolean {
    const weapon = cityEventWeapon(kind);
    const salvaged = weapon !== undefined && !this.host.arm?.(id, weapon, tick, { draw: false });
    if (salvaged) this.squad.scrap += CITY_SPARE_SCRAP;
    if (kind === 'convoy') this.refillSquad();
    if (kind === 'helicopter') this.healSquad(CITY_MEDICINE);
    if (kind === 'truck') this.squad.scrap += CITY_TRUCK_SCRAP;
    if (kind === 'police' || kind === 'survivor') {
      const nearest = this.nearestNode(site.x, site.z);
      this.addAlly(this.nodes[nearest]!, kind);
      if (kind === 'police') this.addAlly(this.nodes[this.nearestNode(site.x, site.z, nearest)]!, kind);
    }
    return salvaged;
  }

  /** A fallen or stranded companion rejoins at the next wave, once per squad. */
  private regroupCompanion(leader: { x: number; z: number }): void {
    for (const a of this.allies.values()) {
      if (a.rescued !== 'survivor') continue;
      if (a.health > 0 && !this.farFromPlayers(a)) return;
      this.allies.delete(a.id);
    }
    this.addAlly(this.nodes[this.nearestNode(leader.x, leader.z)]!, 'survivor');
  }

  private healSquad(amount: number): void {
    for (const member of this.joined) {
      const p = this.sim.players.get(member);
      if (p && !isDead(p)) p.health = Math.min(MAX_HEALTH, (p.health ?? MAX_HEALTH) + amount);
    }
  }

  /** One channel per squad. A held control sends a small renewal twice a second, never progress. */
  holdUpgrade(id: number, site: number, tick: number): void {
    if (site === -1) return this.interruptUpgrade(id);
    this.care.cancel(id);
    const active = this.squad.channel;
    if (active && (active.player !== id || active.site !== site)) return;
    if (!this.atConsole(id, site)) return;
    if (!active) {
      if (!this.squad.available(site)) return;
      this.squad.channel = { player: id, site, endsAt: tick + SUPPLY_CHANNEL_TICKS };
      this.waves.revision++;
    }
    this.lastHold = tick;
  }

  interruptUpgrade(id: number): void {
    if (this.squad.channel?.player !== id) return;
    this.squad.channel = null;
    this.waves.revision++;
  }

  private atConsole(id: number, site: number): boolean {
    const p = this.sim.players.get(id);
    return !!p && this.on && this.joined.has(id) && !isDead(p) && this.waves.phase !== 'over' && this.waves.phase !== 'idle' &&
      atSupplyFloor(p) && p.vx * p.vx + p.vz * p.vz < 0.01 && supplyAt(p.x, p.z, 0) === site;
  }

  private advanceUpgrade(tick: number): void {
    const active = this.squad.channel;
    if (!active) return;
    // A suspended tab cannot keep earning progress without fresh input.
    if (tick - this.lastHold > TICK_HZ * 1.5 || !this.atConsole(active.player, active.site)) {
      this.interruptUpgrade(active.player);
    } else if (tick >= active.endsAt) {
      this.squad.completeUpgrade();
      this.waves.revision++;
    }
  }

  /** The server checks actual feet, never the camera or a client-supplied site. */
  private collectSupply(x: number, z: number): void {
    const kind = this.squad.search(x, z);
    if (!kind) return;
    if (kind === 'aid') this.healSquad(SUPPLY_HEAL);
    else this.refillSquad();
    this.waves.revision++;
  }

  private refillSquad(): void {
    for (const member of this.joined) {
      const p = this.sim.players.get(member);
      if (p && !isDead(p)) this.host.scavenge?.(member, 'case');
    }
  }

  private rareDrop(source: 'special' | 'drop', at: Feet, tick: number): void {
    if (this.rewards.next() < RARE_CHANCE[source]) {
      this.host.rareDrop?.(RARE_WEAPONS[this.rewards.int(0, RARE_WEAPONS.length)]!, at, tick);
    }
  }

  private loseSurvivor(id: number): void {
    if (!this.joined.delete(id)) return;
    if (this.sim.players.has(id)) {
      this.fallen.add(id);
      this.squad.lostSurvivor();
    }
    this.dirty.add(id);
  }

  /** Joined players still on their feet (in a car counts: the zombies just can't reach them). */
  private upPlayers(): { id: number; x: number; z: number; vehicle: boolean }[] {
    const out: { id: number; x: number; z: number; vehicle: boolean }[] = [];
    for (const id of this.joined) {
      const p = this.sim.players.get(id);
      // Down for good: no respawning back into the fight; they play the next game.
      if (!p || isDead(p)) {
        this.loseSurvivor(id);
        continue;
      }
      out.push({ id, x: p.x, z: p.z, vehicle: p.vehicle !== 0 });
    }
    return out;
  }

  private approach(up: { x: number; z: number }[], beacon?: DropSite): WalkNode | undefined {
    const count = this.nodes.length;
    if (!up.length || !count) return;
    let closest: WalkNode | undefined;
    let best = Infinity, valid = 0;
    // Keep the random draws first. If all miss, walk once around the remaining
    // corners from the last draw so sparse streets don't silently shrink a wave.
    let index = 0;
    for (let tries = 0; tries < SPAWN_TRIES + count - 1; tries++) {
      index = tries < SPAWN_TRIES ? this.rng.int(0, count) : (index + 1) % count;
      const node = this.nodes[index]!;
      if (!node.edges.length) continue;
      let nearestSq = Infinity;
      for (const p of up) {
        nearestSq = Math.min(nearestSq, (p.x - node.x) ** 2 + (p.z - node.z) ** 2);
        if (nearestSq < ZOMBIE_SPAWN_NEAR ** 2) break;
      }
      if (nearestSq < ZOMBIE_SPAWN_NEAR ** 2 || nearestSq > ZOMBIE_SPAWN_FAR ** 2) continue;
      // Sample up to three legal approaches, leaving the normal search untouched outside the alarm.
      if (!beacon) return node;
      const distance = (node.x - beacon.x) ** 2 + (node.z - beacon.z) ** 2;
      if (distance < best) { closest = node; best = distance; }
      if (++valid >= 3 || tries >= SPAWN_TRIES - 1) break;
    }
    return closest;
  }

  private spawn(up: { x: number; z: number }[], tick: number, beacon?: DropSite, reinforcement = false): boolean {
    const node = this.approach(up, beacon);
    if (!node) return false;
    const id = this.nextId++;
    if (this.nextId >= ZOMBIE_ID_END) this.nextId = ZOMBIE_ID_BASE;
    // Failed placement and a bitten bystander never consume a special slot.
    if (this.spawnWave !== this.waves.wave) {
      this.spawnWave = this.waves.wave;
      this.spawnSlot = 0;
    }
    const strain = reinforcement ? 'ordinary' : infectedStrain(this.waves.wave, this.spawnSlot++, this.waves.event);
    const brute = strain === 'brute';
    const runner = reinforcement || (strain === 'ordinary' && (this.waves.event === 'stampede' || this.rng.next() < runnerShare(this.waves.wave)));
    const health = Math.round(baseHealth(runner, brute) * infectedHealth(strain) * zombieHealthScale(this.waves.wave));
    const z: Zombie = { scheduled: !reinforcement, strain, lure: 0, lureUntil: 0, id, x: node.x, y: this.sim.physics.roadAt(node.x, node.z), z: node.z, yaw: this.rng.next() * Math.PI * 2, health, runner, maxHealth: health, crawling: strain === 'mire', nextBite: 0, biteAt: 0, downUntil: 0, diedAt: 0, wore: -1, body: brute ? ZOMBIE_BRUTE_BODY : id % PED_LOOKS };
    if (brute) z.bodySize = ZOMBIE_BRUTE_SIZE;
    if (z.crawling) z.stance = 2;
    this.special.spawn(z, tick);
    this.zombies.set(id, z);
    this.living.push(z);
    return true;
  }

  private specialClear(a: Pick<Zombie, 'x' | 'y' | 'z'>, b: Pick<Zombie, 'x' | 'y' | 'z'>, height = CHEST): boolean {
    if (this.barricades.blocked(a, b)) return false;
    return Math.abs(a.y - b.y) <= PREY_LEVEL && this.clear(a.x, a.y + height, a.z, b.x, b.y + height, b.z);
  }

  /** Special moves and crowd separation use the same body sweep as pursuit. */
  private tryStep(z: Zombie, x: number, depth: number): boolean {
    const dx = x - z.x, dz = depth - z.z;
    const to = this.sim.physics.walkNpc(z.x, z.y, z.z, dx, dz);
    const advanced = (to.x - z.x) * dx + (to.z - z.z) * dz;
    z.x = to.x;
    z.y = to.y;
    z.z = to.z;
    return advanced > 0.1 * (dx * dx + dz * dz);
  }

  /** Open ground takes one sweep. At a wall the part of the step the capsule lost
   * points into the obstacle. Follow its tangent without flipping direction each
   * time the player crosses the perpendicular. Try the direct step again next tick. */
  private pursue(z: Zombie, dx: number, dz: number): boolean {
    const physics = this.sim.physics;
    const to = physics.walkNpc(z.x, z.y, z.z, dx, dz);
    const mx = to.x - z.x, mz = to.z - z.z;
    const lengthSq = dx * dx + dz * dz;
    // A shorter horizontal step can still be forward progress up sloped debris.
    const direct = to.y > z.y + 0.001 || mx * dx + mz * dz >= 0.9 * lengthSq;
    if (direct) {
      z.skirt = 0;
    } else {
      const nx = dx - mx, nz = dz - mz;
      const along = nz * dx - nx * dz;
      const side = z.skirt || (Math.abs(along) > lengthSq * 0.02 ? Math.sign(along) : (z.id & 1 ? 1 : -1));
      // Stop at first contact so the route search starts at the actual obstruction.
      // Follow its edge on subsequent blocked steps if no route is available.
      if (!z.skirt) z.skirt = side;
      else {
        const scale = side * Math.sqrt(lengthSq / (nx * nx + nz * nz));
        const tx = nz * scale, tz = -nx * scale;
        const around = physics.walkNpc(z.x, z.y, z.z, tx, tz);
        if ((around.x - z.x) * tx + (around.z - z.z) * tz > 0.25 * lengthSq) {
          z.skirt = side;
          z.x = around.x;
          z.y = around.y;
          z.z = around.z;
          return false;
        }
        // The chosen edge ended at another solid. Try the opposite direction next tick.
        z.skirt = -side;
      }
    }
    z.x = to.x;
    z.y = to.y;
    z.z = to.z;
    return direct;
  }

  /** Resolve nearby pairs after pursuit. Work on scratch positions so only the final adjustment
   * needs a world query, even when several infected converge on the same corner. */
  private separateCrowd(): void {
    const { living, crowd } = this;
    for (let i = 0; i < living.length; i++) {
      const z = living[i]!;
      const p = crowd[i]!;
      p.x = z.x;
      p.y = z.y;
      p.z = z.z;
      p.radius = z.strain === 'boomer' ? 0.6 : 0.38 * (z.bodySize?.width ?? 1);
      p.fixed = this.piles.held.has(z) || !!z.downUntil || (z.strain !== 'ordinary' && this.special.committed(z.id));
    }
    // Follow-up passes handle neighbours displaced by the first. Scratch storage covers the largest supported horde.
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let i = 0; i < living.length; i++) {
        const a = crowd[i]!;
        for (let j = i + 1; j < living.length; j++) {
          const b = crowd[j]!;
          const gap = a.radius + b.radius;
          let dx = a.x - b.x;
          let dz = a.z - b.z;
          const d2 = dx * dx + dz * dz;
          if (d2 >= gap * gap || Math.abs(a.y - b.y) > 0.8 || (a.fixed && b.fixed)) continue;
          const d = Math.sqrt(d2);
          if (d < 0.0001) {
            // Two arrivals can share the only valid spawn. Give them a stable direction without consuming game RNG.
            const angle = (living[i]!.id + living[j]!.id) * 2.4;
            dx = Math.cos(angle);
            dz = Math.sin(angle);
          } else {
            dx /= d;
            dz /= d;
          }
          const push = (gap - d) * (a.fixed || b.fixed ? 1 : 0.5);
          // A little sideways give lets a straight queue fan out instead of shoving its leader forward.
          const side = ((living[i]!.id ^ living[j]!.id) & 1) ? 0.2 : -0.2;
          const x = (dx - side * dz) * push;
          const z = (dz + side * dx) * push;
          if (!a.fixed) { a.x += x; a.z += z; }
          if (!b.fixed) { b.x -= x; b.z -= z; }
          moved = true;
        }
        // Don't let the back row push the front through a survivor.
        if (a.fixed || (a.x === living[i]!.x && a.z === living[i]!.z)) continue;
        for (const p of this.sim.players.values()) {
          const dx = a.x - p.x;
          const dz = a.z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 >= 0.8 ** 2 || d2 < 1e-8 || Math.abs(a.y - p.y) > 0.8 || isDead(p)) continue;
          const scale = 0.8 / Math.sqrt(d2);
          a.x = p.x + dx * scale;
          a.z = p.z + dz * scale;
        }
      }
      if (!moved) break;
    }
    for (let i = 0; i < living.length; i++) {
      const z = living[i]!;
      const p = crowd[i]!;
      const dx = p.x - z.x;
      const dz = p.z - z.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 1e-8) continue;
      // Ease out of a pile. A nudge never attacks a panel.
      const scale = Math.min(1, MAX_CROWD_STEP / Math.sqrt(d2));
      p.x = z.x + dx * scale;
      p.z = z.z + dz * scale;
      if (!this.barricades.blocked(z, p)) this.tryStep(z, p.x, p.z);
    }
  }

  private move(z: Zombie, prey: readonly Prey[], tick: number): void {
    if (z.downUntil) {
      if (tick < z.downUntil) return;
      z.downUntil = 0;
      // Up on its feet: whoever it was, it is one of them now.
      z.wore = -1;
    }
    const brute = z.body === ZOMBIE_BRUTE_BODY;
    const stomp = brute && !z.crawling;
    // A Brute uses the existing lunge flag for its wind-up. Stay put so the warning never follows a dodging player.
    if (z.biteAt && this.fort.cars.resolve(z, tick, id => this.strike(id, zombieBite(this.waves.wave) * (brute ? 2 : 1), tick))) return;
    if (stomp && z.biteAt) {
      if (tick >= z.biteAt) {
        z.biteAt = 0;
        z.nextBite = tick + STOMP_RECOVERY;
        this.special.stomp(z, 0);
        this.crossing?.route.stomp(tick);
        for (const p of prey) {
          if (p.kind !== 'player' || p.vehicle || Math.abs(p.y - z.y) > PREY_LEVEL) continue;
          const distance = Math.hypot(p.x - z.x, p.z - z.z);
          if (distance > ZOMBIE_STOMP_RADIUS || !this.specialClear(z, p)) continue;
          this.strike(p.id, zombieBite(this.waves.wave) * (distance <= ZOMBIE_REACH ? 2 : 1), tick);
        }
      }
      return;
    }
    // The nearest player wherever they are; a pedestrian or officer only when nearer still and close.
    let target: Prey | undefined;
    let best = Infinity;
    let priority = Infinity;
    const closing = this.left <= 4 && !z.biteAt;
    const huntPlayers = closing || stomp || (z.strain !== 'ordinary' && !z.crawling);
    const responsive = z.strain !== 'muffler';
    // Chase and diversion movement only. Preserve windups, attack travel and dodge windows.
    const paceScale = this.waves.event === 'blood-moon' ? 1.2 : 1;
    for (const p of prey) {
      // A planted stomp threatens players only. A passer-by cannot bait the leader away.
      if (p.id === z.id || (huntPlayers && p.kind !== 'player')) continue;
      const dx = p.x - z.x;
      const dz = p.z - z.z;
      // Players can be followed across the city. For everyone else reject the
      // distant crowd first. Keep the exact distance for ties and the boundary.
      if (p.kind !== 'player' && (Math.abs(dx) > ZOMBIE_PREY_SENSE || Math.abs(dz) > ZOMBIE_PREY_SENSE || Math.abs(p.y - z.y) > PREY_LEVEL)) continue;
      const d = Math.hypot(dx, dz);
      // A mark changes the chase priority, never reach or damage distance.
      const rank = responsive && p.kind === 'player' && this.special.marked(p.id) ? d * 0.25 : d;
      if (rank >= priority) continue;
      // A clerk behind a shop wall must not pull a passing horde off its chase.
      if (p.kind !== 'player' && (d > ZOMBIE_PREY_SENSE || !this.specialClear(z, p))) continue;
      best = d;
      priority = rank;
      target = p;
    }
    if (stomp && this.waves.event === 'boss' && this.special.shockwave(z, target, best, tick, this.waves.wave)) return;
    // Horde sense: one that heard a player's gunfire goes for them, unless someone is already within reach of its straight run.
    if (z.lure && tick < z.lureUntil && best > STRAIGHT_RANGE && target && !this.special.marked(target.id)) {
      const lured = prey.find((p) => p.id === z.lure && p.kind === 'player');
      if (lured) {
        target = lured;
        best = Math.hypot(lured.x - z.x, lured.z - z.z);
      }
    } else if (z.lure && tick >= z.lureUntil) z.lure = 0;
    if (!closing && best > STRAIGHT_RANGE && !z.biteAt && responsive && tick >= z.lureUntil &&
        (!target || !this.special.marked(target.id))) {
      const ordinary = z.strain === 'ordinary';
      const beacon = this.drops.beacon(tick, z);
      const pad = beacon && (ordinary || this.special.idle(z.id)) ? beacon :
        ordinary ? this.fort.gear.lure(z, tick) ?? this.fort.lure(z) : undefined;
      if (pad) {
        const d = Math.hypot(pad.x - z.x, pad.z - z.z);
        if (d < 1 || this.barricades.attack(z, pad.x, pad.z, tick, this.waves.wave, brute)) return;
        const pace = (z.crawling ? ZOMBIE_CRAWL_SPEED : zombieWalkSpeed(this.waves.wave)) * paceScale * TICK_DT *
          ((z.snaredUntil ?? 0) > tick ? 0.45 : 1);
        z.yaw = Math.atan2(z.x - pad.x, z.z - pad.z);
        if (this.tryStep(z, z.x + pace * (pad.x - z.x) / d, z.z + pace * (pad.z - z.z) / d) || !beacon) return;
        // A wall on the direct approach uses the same route table as the officers.
        const route = this.routeTo(-beacon.id, pad.x, pad.z, tick);
        z.dropNode ??= this.nearestNode(z.x, z.z);
        const node = this.nodes[z.dropNode];
        if (!node) return;
        const next = route.next[z.dropNode]!;
        if (next >= 0 && Math.hypot(node.x - z.x, node.z - z.z) < NODE_ARRIVE) z.dropNode = next;
        const via = this.nodes[z.dropNode]!;
        const scale = pace / Math.max(pace, Math.hypot(via.x - z.x, via.z - z.z));
        if (!this.barricades.attack(z, via.x, via.z, tick, this.waves.wave, brute)) {
          this.tryStep(z, z.x + scale * (via.x - z.x), z.z + scale * (via.z - z.z));
        }
        return;
      }
    }
    trackClimb(z, target, best, tick);
    if (!target) return;
    if (tick < (z.returnUntil ?? 0)) return;
    if (target.vehicle && target.kind === 'player' && best < 5 && !z.biteAt && this.fort.cars.approach(z, target.id, tick)) return;
    if (z.strain !== 'ordinary' && this.special.act(z, target, best, tick, this.waves.wave, closing)) return;
    const pace = z.crawling ? ZOMBIE_CRAWL_SPEED : (z.runner ? zombieRunSpeed(this.waves.wave) : zombieWalkSpeed(this.waves.wave)) * this.special.speed(z, target.id);
    const speed = (z.snaredUntil ?? 0) > tick ? pace * 0.45 : pace;
    const aim = this.pursuit!.aim(z, target, tick);
    const { x: tx, z: tz } = aim;
    if (this.barricades.attack(z, tx, tz, tick, this.waves.wave, brute)) return;
    if (!z.biteAt && !z.falling && target.kind === 'player' && best > ZOMBIE_REACH) {
      this.pursuit!.track(z, target, aim, tick, closing);
    }
    const dx = tx - z.x;
    const dz = tz - z.z;
    const len = Math.hypot(dx, dz);
    const size = z.bodySize?.height ?? 1;
    const reach = z.crawling ? crawlReach(size) : ZOMBIE_REACH;
    const height = z.crawling ? PRONE_HEAD_Y * size : CHEST;
    if ((aim !== target || best > reach * 0.8) && len > 1e-6) {
      const step = Math.min(len, speed * paceScale * TICK_DT);
      const oldX = z.x, oldZ = z.z;
      const direct = this.pursue(z, dx / len * step, dz / len * step);
      // Skirt the obstacle while the room's shared search budget is busy. A
      // different floor needs a climb, not a route across the current one.
      if (!direct && Math.abs(target.y - z.y) <= PREY_LEVEL) this.pursuit!.blocked(z, target, tick);
      // Clamp the float32 controller result to the requested horizontal stride.
      const moved = Math.hypot(z.x - oldX, z.z - oldZ);
      if (moved > step) {
        z.x = oldX + (z.x - oldX) * (step / moved);
        z.z = oldZ + (z.z - oldZ) * (step / moved);
      }
      if (oldX !== z.x || oldZ !== z.z) turnToward(z, Math.atan2(oldX - z.x, oldZ - z.z));
    } else {
      // A survivor can circle a stopped crawler. It still needs time to face them.
      if (z.crawling && len > 1e-6) turnToward(z, Math.atan2(-dx, -dz));
      if (!target.vehicle && tick >= z.nextBite && !z.biteAt && !this.specialClear(z, target, height)) {
        // Already within bite distance across a wall. A direct step would never be requested.
        if (Math.abs(target.y - z.y) <= PREY_LEVEL) this.pursuit!.blocked(z, target, tick);
        z.nextBite = tick + ZOMBIE_LUNGE_TICKS;
        return;
      }
    }
    if (stomp) {
      if (best <= STOMP_TRIGGER && !target.vehicle && tick >= z.nextBite && Math.abs(target.y - z.y) <= PREY_LEVEL) {
        z.biteAt = this.crossing?.route.warn(z, tick) || tick + ZOMBIE_STOMP_TICKS;
        this.special.stomp(z, target.id);
      }
    } else if (z.biteAt) {
      // Recheck at impact. The survivor can duck behind cover or move to another floor during the warning.
      if (tick >= z.biteAt) {
        z.biteAt = 0;
        z.nextBite = tick + ZOMBIE_HIT_TICKS;
        // Measure after the last chase step. Escaping or changing targets costs the bite.
        const aimed = z.biteTarget === target.id;
        unset(z, 'biteTarget');
        const inReach = z.crawling ? crawlerTouches(z, target) :
          Math.hypot(target.x - z.x, target.y - z.y, target.z - z.z) <= ZOMBIE_REACH;
        if (aimed && inReach && !target.vehicle && this.specialClear(z, target, height)) {
          if (target.kind !== 'player' && !this.zombies.has(target.id)) this.host.bitten?.(z.id, target.id);
          this.bite(target, tick, brute ? 2 : 1);
        }
      }
    } else if (best <= reach && !target.vehicle && tick >= z.nextBite) {
      // A blocked attacker retries at lunge cadence instead of casting through the same wall every tick.
      if (this.specialClear(z, target, height)) {
        z.biteTarget = target.id;
        z.biteAt = tick + ZOMBIE_LUNGE_TICKS;
      } else z.nextBite = tick + ZOMBIE_LUNGE_TICKS;
    }
  }

  private hurtAlly(a: Ally, amount: number, tick: number): boolean {
    if (a.health <= 0) return false;
    a.health = Math.max(0, a.health - amount);
    if (a.health > 0) return false;
    a.diedAt = tick;
    a.downUntil = 0;
    a.speed = 0;
    return true;
  }

  /** Only successful arrivals consume the game's allotment, never refill it on a death or conversion. */
  private callAllies(up: readonly { x: number; z: number }[]): void {
    const phase = this.waves.phase;
    if (phase === 'idle' || phase === 'over' || !up.length) return;
    const limit = populationLimit(ZOMBIE_ALLIES, POPULATION[this.waves.city?.stage ?? 'outbreak'].police);
    while (this.alliesSent < limit && this.spawnAlly(up)) this.alliesSent++;
  }

  private spawnAlly(up: readonly { x: number; z: number }[]): boolean {
    let node: WalkNode | undefined;
    for (let tries = 0; tries < SPAWN_TRIES && !node; tries++) {
      const n = this.nodes[this.rng.int(0, this.nodes.length)]!;
      let nearest = Infinity;
      for (const p of up) nearest = Math.min(nearest, Math.hypot(p.x - n.x, p.z - n.z));
      if (nearest >= ALLY_ARRIVE_MIN && nearest <= ALLY_ARRIVE_MAX && n.edges.length) node = n;
    }
    // No corner at the right distance (a small map): come in from the one nearest the first player.
    node ??= this.nodes[this.nearestNode(up[0]!.x, up[0]!.z)];
    if (!node) return false;
    this.addAlly(node);
    return true;
  }

  private addAlly(node: WalkNode, rescued?: Ally['rescued']): void {
    const id = this.nextAllyId++;
    if (this.nextAllyId >= (this.crossing ? MECHANIC_ID : ZOMBIE_ALLY_ID_END)) this.nextAllyId = ZOMBIE_ALLY_ID_BASE;
    this.allies.set(id, { id, ...(rescued ? { rescued } : {}), x: node.x, y: this.sim.physics.roadAt(node.x, node.z), z: node.z, yaw: 0, health: ZOMBIE_ALLY_HEALTH, speed: 0, aim: 0, to: node.id, nextSense: 0, nextShot: 0, downUntil: 0, diedAt: 0 });
  }

  /**
   * An allied officer's turn: a few times a second they pick the nearest of the infected in range that they can see
   * (sight checks only for the nearest three), then stand and shoot it, backing off when it gets close. With nothing
   * to shoot they keep near the nearest player.
   */
  private actAlly(a: Ally, up: readonly { id: number; x: number; z: number }[], tick: number): void {
    if (a.downUntil) {
      if (tick < a.downUntil) return;
      a.downUntil = 0;
    }
    if (tick >= a.nextSense) {
      a.nextSense = tick + ALLY_SENSE_TICKS;
      a.aim = this.sight(a);
    }
    let target = a.aim ? this.zombies.get(a.aim) : undefined;
    if (target && target.health <= 0) {
      a.aim = this.sight(a);
      target = a.aim ? this.zombies.get(a.aim) : undefined;
    }
    if (target) {
      const dx = target.x - a.x;
      const dz = target.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > ZOMBIE_ALLY_RANGE * 0.7) this.stepAlly(a, target.x, target.z, d - ZOMBIE_ALLY_RANGE * 0.6, ALLY_RUN_SPEED);
      else if (d < ALLY_BACK_OFF) this.stepAlly(a, a.x - dx, a.z - dz, ALLY_BACK_OFF - d, ALLY_WALK_SPEED * 1.5);
      else this.stepAlly(a, a.x, a.z, 0, 0);
      a.yaw = Math.atan2(-dx, -dz);
      if (tick >= a.nextShot && d <= ZOMBIE_ALLY_RANGE) {
        a.nextShot = tick + ZOMBIE_ALLY_SHOT_TICKS;
        const hit = this.rng.next() < ZOMBIE_ALLY_ACCURACY;
        const miss = hit ? 0 : 0.6 + this.rng.next() * 0.6;
        const side = this.rng.next() < 0.5 ? -1 : 1;
        const from: [number, number, number] = [a.x, a.y + EYE, a.z];
        if (hit) {
          // A hit lands somewhere on the body; a killing one to a limb or the head takes it off.
          const zone = aimedZone(a.id, target.id, tick);
          const shot: ShotEvent = { shooter: a.id, from, to: zonePoint(target, zone), target: target.id, head: zone === HitZone.Head, zone };
          if (this.damage(target.id, ZOMBIE_ALLY_DAMAGE, tick, a.id, 'body') && severs(zone)) shot.sever = true;
          this.host.shot(shot);
        } else {
          // A miss goes past the shoulder, across the line of fire.
          const to: [number, number, number] = [target.x + (dz / (d || 1)) * miss * side, target.y + targetHeight(target, CHEST), target.z - (dx / (d || 1)) * miss * side];
          this.host.shot({ shooter: a.id, from, to, target: 0, head: false });
        }
      }
      return;
    }
    // Nothing in sight: go after the nearest of the infected about (by the sidewalks), or walk a patrol near the players.
    let prey: Zombie | undefined;
    let best = ALLY_HUNT;
    for (const z of this.living) {
      if (z.health <= 0) continue;
      const d = Math.hypot(z.x - a.x, z.z - a.z);
      if (d < best) {
        best = d;
        prey = z;
      }
    }
    let node = this.nodes[a.to]!;
    const arrived = Math.hypot(node.x - a.x, node.z - a.z) < NODE_ARRIVE;
    if (prey) {
      if (best <= STRAIGHT_RANGE) {
        this.stepAlly(a, prey.x, prey.z, best - ZOMBIE_ALLY_RANGE * 0.3, ALLY_RUN_SPEED);
        a.yaw = Math.atan2(-(prey.x - a.x), -(prey.z - a.z));
        a.to = this.nearestNode(a.x, a.z);
        return;
      }
      if (arrived) {
        const next = this.routeTo(prey.id, prey.x, prey.z, tick).next[a.to]!;
        if (next >= 0) a.to = next;
        node = this.nodes[a.to]!;
      }
      this.stepAlly(a, node.x, node.z, Math.hypot(node.x - a.x, node.z - a.z), ALLY_RUN_SPEED);
      a.yaw = Math.atan2(-(node.x - a.x), -(node.z - a.z));
      return;
    }
    if (arrived) a.to = this.patrolStep(a.to, up, tick);
    node = this.nodes[a.to]!;
    this.stepAlly(a, node.x, node.z, Math.hypot(node.x - a.x, node.z - a.z), ALLY_WALK_SPEED);
    if (a.speed > 0.05) a.yaw = Math.atan2(-(node.x - a.x), -(node.z - a.z));
  }

  /**
   * The next corner of an officer's patrol from `at`: a random neighbour, but not one that takes them further than
   * ALLY_PATROL from every player (then the one that heads back towards the nearest player).
   */
  private patrolStep(at: number, up: readonly { id: number; x: number; z: number }[], tick: number): number {
    const edges = this.nodes[at]!.edges;
    if (!edges.length) return at;
    const pick = edges[this.rng.int(0, edges.length)]!.to;
    const n = this.nodes[pick]!;
    let near: { id: number; x: number; z: number } | undefined;
    let best = Infinity;
    for (const p of up) {
      const d = Math.hypot(p.x - n.x, p.z - n.z);
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (!near || best <= ALLY_PATROL) return pick;
    const back = this.routeTo(near.id, near.x, near.z, tick).next[at]!;
    return back >= 0 ? back : pick;
  }

  /** Moves an officer up to `gap` metres towards (tx, tz), easing to `want` m/s and leaning away from colleagues. */
  private stepAlly(a: Ally, tx: number, tz: number, gap: number, want: number): void {
    let dx = 0;
    let dz = 0;
    if (gap <= 0.05) a.speed = 0;
    else {
      a.speed += Math.max(-8 * TICK_DT, Math.min(8 * TICK_DT, want - a.speed));
      const len = Math.hypot(tx - a.x, tz - a.z) || 1;
      const step = Math.min(gap, a.speed * TICK_DT);
      dx = ((tx - a.x) / len) * step;
      dz = ((tz - a.z) / len) * step;
    }
    // Standing or moving, they don't stack on a colleague.
    for (const m of this.allies.values()) {
      if (m === a || m.health <= 0) continue;
      const d = Math.hypot(a.x - m.x, a.z - m.z);
      if (d < ALLY_SEPARATE && d > 0.01) {
        dx += ((a.x - m.x) / d) * (ALLY_SEPARATE - d) * 0.1;
        dz += ((a.z - m.z) / d) * (ALLY_SEPARATE - d) * 0.1;
      }
    }
    a.x += dx;
    a.z += dz;
  }

  /** The nearest living zombie in range with a clear line from the officer's eye to its chest, or 0. */
  private sight(a: Ally): number {
    const near: { z: Zombie; d: number }[] = [];
    for (const z of this.living) {
      if (z.health <= 0) continue;
      const d = Math.hypot(z.x - a.x, z.z - a.z);
      if (d <= ZOMBIE_ALLY_RANGE) near.push({ z, d });
    }
    near.sort((p, q) => p.d - q.d || p.z.id - q.z.id);
    for (let i = 0; i < Math.min(3, near.length); i++) {
      const z = near[i]!.z;
      if (this.clear(a.x, a.y + EYE, a.z, z.x, z.y + targetHeight(z, CHEST), z.z)) return z.id;
    }
    return 0;
  }

  /** Nothing solid (walls, cars) between two points. */
  private clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len <= 0.3) return true;
    return !this.sim.physics.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3);
  }

  /** The hop table towards a player's nearest sidewalk node, rebuilt when they have moved on or it has aged. */
  private routeTo(id: number, x: number, z: number, tick: number): Route {
    const old = this.routes.get(id);
    if (old && tick - old.at < ROUTE_REFRESH_TICKS) return old;
    const goal = this.nearestNode(x, z);
    if (old && old.goal === goal) {
      old.at = tick;
      return old;
    }
    const route: Route = { goal, next: this.hopsTo(goal), at: tick };
    this.routes.set(id, route);
    return route;
  }

  private nearestNode(x: number, z: number, skip = -1): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      if (i === skip) continue;
      const n = this.nodes[i]!;
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** For every node, the neighbour one hop closer to `goal` (breadth first over the whole graph). */
  private hopsTo(goal: number): Int32Array {
    const next = new Int32Array(this.nodes.length).fill(-1);
    const seen = new Uint8Array(this.nodes.length);
    const queue = [goal];
    seen[goal] = 1;
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head]!;
      for (const e of this.nodes[at]!.edges) {
        if (seen[e.to]) continue;
        seen[e.to] = 1;
        next[e.to] = at;
        queue.push(e.to);
      }
    }
    return next;
  }
}
