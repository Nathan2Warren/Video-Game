import { createRng } from '../rng';
import { TICK_HZ } from '../constants';
import { zombieCityStage, zombieRainAt, type ZombieCityState } from './city';
import { isMarchLook, MARCH_LOOK, MARCHER_LOOKS } from '../world/pilar-march';
import { KNOCKDOWN_TICKS } from '../combat';
import { CAMP_LOOK, isCampLook, LUCERO_LOOK, officerBody, POLICE_LOOK } from '../net/codec';

/** Infected use the pedestrian action field for their pose on a pile. */
export const PILE_BRACE = 1;
export const PILE_CLIMB = 2;

/**
 * Zombie Survival: co-op waves in a living city. Pure and deterministic (the clock is the server tick), so the server
 * owns one `ZombieWaves` per room and tests drive it with plain numbers.
 *
 * It is played in Zombie Survival rooms, which are Free Roam with an outbreak: pedestrians, traffic and the police go
 * about their business, and the wanted level works as usual, except that fighting the infected is never a crime. The
 * first player in starts a short countdown, then waves of the infected come. They go for anyone near them (players,
 * pedestrians, officers), and a pedestrian or officer they bite falls and rises as one of them; a player they kill
 * rises as one where they fell. Police fight the infected: a few officers on outbreak duty patrol near the players,
 * and any officer on the street shoots one that comes close. A wave ends when the last one is down, there is a
 * breather, and the next is bigger. The game is over when every player who joined is down or gone. Zombies ride the
 * pedestrian snapshot (their `look` is ZOMBIE_LOOK or more), so there is no per-zombie wire format.
 */

/** Zombie ids: clear of players, traffic, patrol boats and helicopters (people share one id space on the wire). */
export const ZOMBIE_ID_BASE = 0xea00;
export const ZOMBIE_ID_END = 0xef00;
/** Officers on outbreak duty in a zombie game: the ids between the infected's and the police's. */
export const ZOMBIE_ALLY_ID_BASE = ZOMBIE_ID_END;
// Stops short of the smuggling buyer (0xef80), Ephue Bank (0xefe0) and Biscayne Mutual (0xeff0) staff ids.
export const ZOMBIE_ALLY_ID_END = 0xef80;
/** A snapshot `look` at or above this is an infected body (officers start at POLICE_LOOK = 128). */
export const ZOMBIE_LOOK = 192;

/**
 * A snapshot `look` of ZOMBIE_LOOK and up is an infected body, and what's above ZOMBIE_LOOK says which body it wears,
 * so every client draws the same person (the one who was bitten, clothes and all): a street body (an index into the
 * client's street cast, like a pedestrian's look) below ZOMBIE_POLICE_BODY, an officer's from it up. Crawling and
 * biting ride in the snapshot's own flags (PedSnapshot.crawl and .bite).
 */
export const ZOMBIE_POLICE_BODY = 32;
/** Reserve the last street-body slot for the Brute. A late arrival can identify it from the usual look byte. */
export const ZOMBIE_BRUTE_BODY = ZOMBIE_POLICE_BODY - 1;
export const ZOMBIE_BRUTE_LOOK = ZOMBIE_LOOK + ZOMBIE_BRUTE_BODY;
/** Multipliers relative to an ordinary walker, shared by the rig and hit volumes. */
export const ZOMBIE_BRUTE_SCALE = 2;
export const ZOMBIE_BRUTE_WIDTH = ZOMBIE_BRUTE_SCALE * 1.3;
/** The walking Brute leans forward, with the head partly over the chest. */
export const ZOMBIE_BRUTE_SIZE = { height: ZOMBIE_BRUTE_SCALE, width: ZOMBIE_BRUTE_WIDTH, headForward: 0.22 } as const;
export const bruteWave = (wave: number): boolean => wave > 0 && wave % 5 === 0;
/** A standing Brute plants its feet and raises its arms before striking everyone inside the marked circle. */
export const ZOMBIE_STOMP_RADIUS = 3.2;
export const ZOMBIE_STOMP_TICKS = Math.round(1.25 * TICK_HZ);
/** The server supplies the height. The rig uses these clocks for the crouch and flight. */
export const VAULT_CROUCH_TICKS = Math.round(0.6 * TICK_HZ);
export const VAULT_FLIGHT_TICKS = Math.round(0.8 * TICK_HZ);
export const zombieLook = (body: number): number => ZOMBIE_LOOK + Math.max(0, Math.min(255 - ZOMBIE_LOOK, body));
/** The body of an infected look (see zombieLook). */
export const zombieBody = (look: number): number => look - ZOMBIE_LOOK;
/** The infected body for someone who wore `look` (a pedestrian's street body, or POLICE_LOOK and up for an officer). */
export const bodyFromLook = (look: number): number =>
  look >= POLICE_LOOK ? ZOMBIE_POLICE_BODY + officerBody(look) : look >= LUCERO_LOOK ? look - LUCERO_LOOK : isCampLook(look) ? look - CAMP_LOOK : isMarchLook(look) ? MARCHER_LOOKS[look - MARCH_LOOK]!.body : look;

/** The start marker, on the plaza crossing of Harbor Key's east avenue and middle street. */
export const ZOMBIE_ZONE = { x: 30, z: -216, radius: 4 } as const;

export const ZOMBIE_WALK_SPEED = 1.7;
/** Runners outrun a jogging player but fall behind a sprinter. */
export const ZOMBIE_RUN_SPEED = 6.2;
/** Give survivors more room to react early. Runners recover their full pace by wave seven. */
export const zombieRunSpeed = (wave: number): number => Math.min(ZOMBIE_RUN_SPEED, 5 + 0.2 * Math.max(0, wave - 1));
export const ZOMBIE_WALKER_HEALTH = 50;
export const ZOMBIE_BRUTE_HEALTH = 30 * ZOMBIE_WALKER_HEALTH;
/** Hurt below this share of its health, the legs go: a zombie drops and crawls, slowly, still reaching for you. */
export const ZOMBIE_CRAWL_BELOW = 0.4;
export const ZOMBIE_CRAWL_SPEED = 0.8;
/** A bite is a lunge: it shows for this long before it lands, so you can see it coming and step back. */
export const ZOMBIE_LUNGE_TICKS = Math.round(0.35 * TICK_HZ);
export const ZOMBIE_RUNNER_HEALTH = 30;
/** A zombie bites when this close to a player, once every ZOMBIE_HIT_TICKS. */
export const ZOMBIE_REACH = 1.4;
export const ZOMBIE_DAMAGE = 12;
export const ZOMBIE_HIT_TICKS = Math.round(1.2 * TICK_HZ);
/** Zombies appear this far from every player and no further than ZOMBIE_SPAWN_FAR from one. */
export const ZOMBIE_SPAWN_NEAR = 28;
export const ZOMBIE_SPAWN_FAR = 70;
/** Never more than this many alive at once; the rest of the wave waits its turn. */
export const ZOMBIE_CAP = 64;
export const ZOMBIE_MAX_ALIVE = ZOMBIE_CAP;
export const ZOMBIE_COUNTDOWN_TICKS = 90 * TICK_HZ;
export const ZOMBIE_BREATHER_TICKS = 30 * TICK_HZ;
export const READY_WARNING_TICKS = 3 * TICK_HZ;
export const preparationTicks = (nextWave: number, crossing = false) => crossing
  ? (nextWave === 1 ? 6 : 10) * TICK_HZ
  : nextWave === 1 ? ZOMBIE_COUNTDOWN_TICKS : bruteWave(nextWave) ? 60 * TICK_HZ : ZOMBIE_BREATHER_TICKS;

/** A ballot belongs to one deadline. Retries set a choice instead of toggling it. */
export interface PrepVote {
  runId: number;
  nextAt: number;
  prep: boolean;
}
export const ZOMBIE_OVER_TICKS = 10 * TICK_HZ;
/** The opening wave spawns in groups, with a shorter gap each round. */
export const ZOMBIE_SPAWN_EVERY = Math.round(0.7 * TICK_HZ);
/** The spawn gap of a wave: 0.7 s in wave 1, shorter by 0.1 s a wave, never under 0.25 s. */
export const zombieSpawnEvery = (wave: number): number => Math.max(Math.round(0.25 * TICK_HZ), ZOMBIE_SPAWN_EVERY - Math.round(0.1 * TICK_HZ) * (wave - 1));
/** Live rooms keep the 36-to-64 curve. Only isolated trial rooms use the staged 32-to-84 schedule. */
export function zombieMaxAlive(wave: number, largerHordes = false): number {
  if (!largerHordes) return Math.min(ZOMBIE_MAX_ALIVE, 28 + 8 * wave, 44 + 2 * wave);
  return Math.min(HORDE_RELEASE_LIMIT, 24 + 8 * wave, 36 + 4 * wave);
}
/** After wave eight, difficulty comes from the crowd. Health stops at 2.75 times the starting value. */
export const LAST_HEALTH_WAVE = 8;
export const zombieHealthScale = (wave: number): number => 1 + 0.25 * Math.max(0, Math.min(wave, LAST_HEALTH_WAVE) - 1);
/** A bite's damage: ZOMBIE_DAMAGE in wave 1, three more each wave, up to 30. */
export const zombieBite = (wave: number): number => Math.min(30, ZOMBIE_DAMAGE + 3 * Math.max(0, wave - 1));
/** Walkers shuffle a little faster each wave, up to 2.4 m/s. */
export const zombieWalkSpeed = (wave: number): number => Math.min(2.4, ZOMBIE_WALK_SPEED + 0.12 * Math.max(0, wave - 1));
/** Gunfire draws the infected within this many metres to the shooter (horde sense), for ZOMBIE_LURE_TICKS. */
export const ZOMBIE_HEAR_RANGE = 100;
export const ZOMBIE_LURE_TICKS = 8 * TICK_HZ;
/** The share of kills that drop ammo for the killer's gun in hand (ammo is otherwise scarce in a zombie game). */
export const ZOMBIE_AMMO_DROP = 0.45;
export const ZOMBIE_BOARD_SIZE = 5;
/** Officers on outbreak duty for the whole game. A fallen officer is lost until the next game. */
export const ZOMBIE_ALLIES = 3;
export const ZOMBIE_ALLY_HEALTH = 100;
/** They shoot the nearest of the infected they can see within this range, once per ZOMBIE_ALLY_SHOT_TICKS. */
export const ZOMBIE_ALLY_RANGE = 20;
export const ZOMBIE_ALLY_SHOT_TICKS = Math.round(1.2 * TICK_HZ);
export const ZOMBIE_ALLY_DAMAGE = 15;
/** The share of their shots that land. */
export const ZOMBIE_ALLY_ACCURACY = 0.5;
/** Staged server trial. Reserve sixteen more slots for turns, independent of the client graphics tier. */
export const HORDE_RELEASE_LIMIT = 84;
export const HORDE_CAP = HORDE_RELEASE_LIMIT + 16;
/**
 * Keep the original bystander conversion budget independent of the larger scheduled waves.
 * Once the budget runs out, a bite hurts the bystander without turning them.
 */
export const zombieTurnBudget = (wave: number): number => Math.min(16, Math.max(2, Math.floor((4 + wave * 3 + wave * wave) / 5)));
/** Beyond this distance from everyone, look for a hidden return without spending a new slot. */
export const ZOMBIE_DESPAWN_FAR = 150;
/** A zombie goes for a pedestrian or officer within this many metres when they're nearer than any player. */
export const ZOMBIE_PREY_SENSE = 12;
/** Bitten, someone lies this long before they rise as one of the infected (the client's get-up timing). */
export const ZOMBIE_TURN_TICKS = KNOCKDOWN_TICKS;
/** A player killed by the infected rises as one where they fell, as their body goes (when they respawn). */
export const ZOMBIE_PLAYER_RISE_TICKS = 4 * TICK_HZ;
/** Pedestrians this close to one of the infected run from it. */
export const ZOMBIE_SCARE_RANGE = 9;
/** Any police officer turns their gun on one of the infected within this range that they can see, before their suspect. */
export const ZOMBIE_THREAT_RANGE = 12;
/** Gunfire that hits nobody, with one of the infected this close to the shooter, is someone fighting them off: nobody phones it in. */
export const ZOMBIE_CALM_RANGE = 30;

export type ZombiePhase = 'idle' | 'countdown' | 'wave' | 'breather' | 'over';
export const canFortify = (s: { phase: ZombiePhase; crossing?: unknown }) =>
  s.phase === 'wave' || s.phase === 'breather' || (s.phase === 'countdown' && !s.crossing);
export const ZOMBIE_PHASES: readonly ZombiePhase[] = ['idle', 'countdown', 'wave', 'breather', 'over'];

/** Each extra survivor adds a quarter of the solo quota. Use the same factor for spawn groups so
 * squads face more enemies together even in the opening waves. The live cap still bounds every batch. */
function squadScale(survivors: number): number {
  return 1 + 0.25 * Math.max(0, survivors - 1);
}

/** Start with 48. Add 24 per round through wave eight, then eight per round indefinitely. */
export function zombiesInWave(wave: number, survivors = 1): number {
  const early = Math.min(wave, LAST_HEALTH_WAVE) - 1;
  const late = Math.max(0, wave - LAST_HEALTH_WAVE);
  return Math.round((48 + 24 * early + 8 * late) * squadScale(survivors));
}

/** The share of a wave that sprints instead of shambling: one in ten in wave 1, one in five by wave 3, up to two in five. */
export const runnerShare = (wave: number): number => Math.min(0.4, 0.05 + wave * 0.05);

/** One finished game on the room's board: the wave reached, and the room's kills in it. */
export interface ZombieResult {
  wave: number;
  kills: number;
  players: number;
}

/** What `ZombieWaves.step` asks the host to do this tick. */
export interface ZombieStep {
  /** Zombies to put on the street now. */
  spawn: number;
  /** The wave just cleared (0 for none), so the host can pay the survivors. */
  cleared: number;
}

/** Rebuild the same event schedule on reconnect, independent of combat and spawn RNG. */
export function hordeWave(wave: number, runId: number): boolean {
  if (wave < 3 || !runId) return false;
  const rng = createRng(0x484f5244 ^ runId);
  let event = rng.int(3, 8);
  while (event < wave) event += rng.int(3, 8);
  return event === wave;
}

const ROUND_EVENTS = ['stampede', 'blood-moon', 'fog', 'outbreak', 'blackout', 'boss'] as const;
export type ZombieRoundEvent = (typeof ROUND_EVENTS)[number] | null;

// Only the current run is needed by the HUD and sky. The server looks up each fight once.
let cachedRun = 0;
const rounds = new Map<number, ZombieRoundEvent>();

/** Same rotation on a fresh join as on the server. Never consume a combat or horde RNG draw. */
export function zombieRoundEvent(wave: number, runId: number, crossing = false): ZombieRoundEvent {
  // Wave 255 saturates on the wire. Keep that and any later fights unmodified on both peers.
  if (!runId || wave < 2 || wave >= 255 || (crossing && wave <= 5)) return null;
  if (runId !== cachedRun) {
    cachedRun = runId;
    rounds.clear();
    const rng = createRng(0x4d4f4f4e ^ runId);
    // One early preview before ferry preparations. Save the Siege Brute for a seasoned squad.
    const rotation = [...ROUND_EVENTS];
    const index = rng.int(0, rotation.length - 1);
    [rotation[0], rotation[index]] = [rotation[index]!, rotation[0]!];
    for (let i = 1; i < rotation.length - 1; i++) {
      const j = rng.int(i, rotation.length);
      [rotation[i], rotation[j]] = [rotation[j]!, rotation[i]!];
    }
    const first = !hordeWave(3, runId) && rng.int(0, 2) ? 3 : 2;
    rounds.set(first, rotation[0]!);
    // Waves 4–8 belong to the crossing, grid failure and storm. Resume in isolation.
    let count = 1;
    for (let next = 9; next < 255; next += rng.int(2, 5)) {
      while (next < 255 && (bruteWave(next) || hordeWave(next, runId))) next++;
      if (next >= 255) break;
      rounds.set(next, rotation[count++ % rotation.length]!);
    }
  }
  return rounds.get(wave) ?? null;
}

export class ZombieWaves {
  constructor(private readonly largerHordes = false) {}

  get releaseLimit(): number {
    return zombieMaxAlive(this.wave, this.largerHordes);
  }

  get livingLimit(): number {
    return this.largerHordes ? HORDE_CAP : ZOMBIE_CAP;
  }

  phase: ZombiePhase = 'idle';
  event: ZombieRoundEvent = null;
  wave = 0;
  runId = 0;
  /** Original scheduled arrivals and permanent resolutions for this fight only. */
  quota = 0;
  resolved = 0;
  city: ZombieCityState | null = null;
  /** First tick at 40% of wave five, including a batch that also cuts the grid. */
  blackoutWarningTick: number | null = null;
  /** Zombies of this wave still to come on to the street. */
  toSpawn = 0;
  /** The tick the current countdown, breather or spawn gap ends, or the over screen goes. */
  nextAt = 0;
  kills = 0;
  /** The best games this room has seen, best first. */
  readonly results: ZombieResult[] = [];
  /** The just-completed game, even when it missed this room's top five. */
  result: ZombieResult | null = null;
  private crossing = false;
  get preparing(): boolean {
    return !this.crossing && (this.phase === 'countdown' || this.phase === 'breather');
  }
  private players = 0;
  private batch = 1;
  /** Bumped whenever anything a client shows changes. */
  revision = 0;

  /** Start the clock once, when the first playable survivor joins. */
  start(tick: number, players: number, crossing = false): boolean {
    if (this.phase !== 'idle') return false;
    this.phase = 'countdown';
    this.runId++;
    this.wave = 1;
    this.kills = 0;
    this.players = players;
    this.crossing = crossing;
    this.nextAt = tick + preparationTicks(1, crossing);
    this.revision++;
    return true;
  }

  /** A zombie went down. */
  kill(): void {
    this.kills++;
    this.revision++;
  }

  /** Called only on the first death of a scheduled body. */
  resolveScheduled(): void {
    if (this.phase === 'wave' && this.resolved < this.quota) this.resolved++;
  }

  /** Standalone step when every requested spawn succeeds and no combat intervenes. */
  step(tick: number, alive: number, up: number, joined: number): ZombieStep {
    const spawn = this.beginTick(tick, alive, up, joined);
    return { spawn, cleared: this.endTick(tick, alive + spawn, up) };
  }

  /** Reserve arrivals before movement. The host returns failed placements to toSpawn. */
  beginTick(tick: number, alive: number, up: number, joined: number, surge = false, crossing = false): number {
    if (this.phase === 'idle') return 0;
    if (this.phase === 'over') {
      if (tick >= this.nextAt) this.reset();
      return 0;
    }
    this.players = Math.max(this.players, joined);
    if (up === 0) {
      this.finish(tick);
      return 0;
    }
    if (this.phase === 'countdown' || this.phase === 'breather') {
      if (tick < this.nextAt) return 0;
      if (this.phase === 'breather') this.wave++;
      this.phase = 'wave';
      this.event = zombieRoundEvent(this.wave, this.runId, crossing);
      // Lock the roster here. A late arrival or a death cannot add or erase enemies mid-wave.
      this.quota = zombiesInWave(this.wave, up);
      this.resolved = 0;
      this.toSpawn = this.quota;
      // Double after squad rounding to keep the original number of spawn intervals.
      this.batch = 2 * Math.round(Math.max(2, 1 + Math.floor(this.wave / 3)) * squadScale(up));
      this.nextAt = tick;
      this.revision++;
    }
    const most = this.releaseLimit;
    if (this.toSpawn === 0 || tick < this.nextAt || alive >= most) return 0;
    // Fill the street in one tick. If no corner was safe, the host returned the
    // entire reservation and the opening burst can retry on the next spawn beat.
    const opening = this.toSpawn === this.quota && hordeWave(this.wave, this.runId);
    const spawn = Math.min(this.toSpawn, most - alive, opening ? most : surge ? 2 * this.batch : this.batch);
    this.toSpawn -= spawn;
    this.nextAt = tick + zombieSpawnEvery(this.wave);
    this.revision++;
    return spawn;
  }

  /** Settle all hits together. Pending rises block a clear but never fill a scheduled slot. */
  endTick(tick: number, aliveOrRising: number, up: number): number {
    if (this.phase !== 'wave') return 0;
    if (up === 0) {
      this.finish(tick);
      return 0;
    }
    if (this.wave === 5 && this.blackoutWarningTick === null && this.resolved >= Math.ceil(0.4 * this.quota)) {
      this.blackoutWarningTick = tick;
      this.revision++;
    }
    const stage = zombieCityStage(this.wave, this.quota, this.resolved);
    if (this.city?.stage !== stage) {
      const rainStart = this.city ? Math.round(zombieRainAt(this.city, tick) * 255) : 0;
      this.city = { runId: this.runId, stage, stageTick: tick, rainStart };
      this.revision++;
    }
    if (this.toSpawn || aliveOrRising) return 0;
    this.phase = 'breather';
    this.event = null;
    this.nextAt = tick + preparationTicks(this.wave + 1, this.crossing);
    this.revision++;
    return this.wave;
  }

  /** A unanimous escape gets its own result screen and no entry on the survival board. */
  evacuate(tick: number): void {
    if (this.phase !== 'breather' || this.wave !== 5 || tick >= this.nextAt) return;
    this.phase = 'over';
    this.nextAt = tick + ZOMBIE_OVER_TICKS;
    this.revision++;
  }

  /** Everyone who joined is down or gone: the game is over, and it goes on the board. */
  private finish(tick: number): void {
    this.phase = 'over';
    this.event = null;
    this.nextAt = tick + ZOMBIE_OVER_TICKS;
    // A game that was abandoned before anything happened isn't a result.
    if (this.wave > 1 || this.kills > 0) {
      this.result = { wave: this.wave, kills: this.kills, players: this.players };
      this.results.push(this.result);
    }
    this.results.sort((a, b) => b.wave - a.wave || b.kills - a.kills);
    this.results.length = Math.min(this.results.length, ZOMBIE_BOARD_SIZE);
    this.revision++;
  }

  private reset(): void {
    this.phase = 'idle';
    this.event = null;
    this.result = null;
    this.wave = 0;
    this.quota = 0;
    this.resolved = 0;
    this.city = null;
    this.blackoutWarningTick = null;
    this.toSpawn = 0;
    this.kills = 0;
    this.players = 0;
    this.revision++;
  }
}
