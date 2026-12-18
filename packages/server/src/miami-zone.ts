import { BlockoutColliders, type BlockoutPart } from '@game/shared/miami-blockout-physics';
import { beachFurniture, beachLamps, FurnitureColliders, withOceanDriveCafes } from '@game/shared/miami-furniture-physics';
import type { PolySource } from '@game/shared/miami-poly';
import { PostColliders, LampColliders, TreeColliders } from '@game/shared/miami-lamp-physics';
import { tilesWithin, type MiamiFurnitureRecords, type MiamiGroundStore, type MiamiLampRecords, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { RoadNetwork, type RoadGraph } from '@game/shared/miami-roads';
import type { MiamiTables } from './miami-tables';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { deckAt, isAircraft, isBoat, landShape, leafAngle, leafLength, overBridge, restingOnWheels, toLocal, unset, BLAST_CHUNK_RADIUS, tileAt, groundFieldOf, HIMARS_REACH, isMiamiDistrict, MIAMI_SERVER_REACH, MIAMI_TILE_SLACK, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, TICK_HZ, ZoneGroundMeshes, type MiamiBlockout, type MiamiGroundField, type PhysicsWorld, type Simulation, type ZoneCrossings } from '@game/shared';
import { decodeCrossings, miamiCrossings, zoneCrossings } from '@game/shared/miami-crossings-code';
import { MIAMI_CROSSINGS_DATA } from '@game/shared/miami-crossings';
import { Districts } from './districts';

/**
 * Miami's blockout data (`@game/shared/miami-blockout`, ~670 KB of packed strings, ~2.5 MB of heap decoded), loaded the
 * first time any room's zone wakes, not at boot: a process whose players never go to Miami never holds it. The import is
 * cached by the module system and the decode by decodeBlockout's WeakMap, so every room and wake after shares one.
 * (esbuild keeps it in the one server.mjs, its module run on first import.)
 */
export function loadMiamiBlockout(): Promise<MiamiBlockout> {
  return import('@game/shared/miami-blockout').then((m) => decodeBlockout(m.MIAMI_BLOCKOUT_DATA));
}

/**
 * The hero hotels' own collider parts (`@game/shared/miami-heroes`: their facade records and footprints, ~20 KB, and the
 * facade code that makes the parts; the blockout leaves their prisms out). Loaded with the blockout, worked out once.
 */
export function loadMiamiHeroes(): Promise<readonly BlockoutPart[]> {
  return import('@game/shared/miami-heroes').then((m) => m.shippedHeroParts());
}

/**
 * Miami's causeways and bridges (MI4, world/miami/crossings.ts): the data's string is in the bundle, parsed and worked
 * into viaducts and collider pieces the first time any room's zone wakes (or the warm-up primes it), then shared by every
 * room (each makes only its own Rapier colliders, a share a tick with the ground).
 */
export const miamiZoneCrossings = (): ZoneCrossings => zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)));

/**
 * The polygon source of Miami's buildings (`@game/shared/miami-poly`: the fracture's code and a view of the blockout,
 * docs/miami/ARCHITECTURE.md §9), loaded with the blockout at the first wake of a room that can destroy them.
 */
export function loadMiamiPoly(d: MiamiBlockout, field?: MiamiGroundField | null): Promise<PolySource> {
  return import('@game/shared/miami-poly').then((m) => m.polySource(d, field));
}

/** The polygon module (`@game/shared/miami-poly`: code only, none of Miami's data), as the warm-up loads it. */
export type MiamiPolyModule = typeof import('@game/shared/miami-poly');

/** How many times the warm-up cuts, breaks and rebuilds its two made-up buildings (primePoly). */
const PRIME_ROUNDS = 6;
/** Where they stand (m): open sea far south-west of everything, in a room nobody is in. */
const PRIME_AT = { x: -20_000, z: 20_000 };

/**
 * Runs a polygon building's first hit on a throwaway simulation, so V8 has compiled it before anyone plays: two
 * made-up buildings (`primeSource`: a turned block with a diagonal wall, a 60 m tower) are cut by rockets round
 * their walls, broken until storeys come down, handed over to their chunks' colliders and rebuilt, PRIME_ROUNDS times.
 * None of Miami's data is loaded. The simulation is left as it was: no source, no table, no collider. Measured
 * (perf/miami-first-hit.ts): the process's first real hit costs about what any does instead of four to seven times it.
 */
export function primePoly(sim: Simulation, poly: MiamiPolyModule): void {
  if (!sim.miamiDestruction || sim.miamiPolyOn) return;
  const source = poly.primeSource(PRIME_AT.x, PRIME_AT.z);
  // (No shared collider part stands behind them: taking one out of it, and putting it back, is nothing.)
  sim.setMiamiPoly({ source, colliders: { exclude: () => false, include: () => false } });
  const d = sim.destruction;
  const reach = BLAST_CHUNK_RADIUS * HIMARS_REACH;
  for (let round = 0; round < PRIME_ROUNDS; round++) {
    for (let b = 0; b < source.count; b++) {
      const cx = (source.bounds[b * 4]! + source.bounds[b * 4 + 2]!) / 2;
      const cz = (source.bounds[b * 4 + 1]! + source.bounds[b * 4 + 3]!) / 2;
      const far = Math.hypot(source.bounds[b * 4 + 2]! - cx, source.bounds[b * 4 + 3]! - cz) + 2;
      // Rockets round it, a different way each round: each from outside in to its wall, low and then a storey up.
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + round * 0.37;
        let r = far;
        for (let i = 0; i < 12; i++) {
          const gap = source.distance(b, cx + Math.cos(a) * r, cz + Math.sin(a) * r);
          if (gap < 0.3) break;
          r -= gap - 0.2;
        }
        sim.breakChunks(d.near(cx + Math.cos(a) * r, 1.5 + (k % 3) * 3.5, cz + Math.sin(a) * r, reach));
        // (The hand-over's slices, as the zone's ticks would make them.)
        sim.stepPolyHandover(k % 2 === 1);
      }
    }
    sim.stepPolyHandover(true);
    for (const built of d.polyBuilt()) sim.restoreBuilding(built.index);
  }
  sim.setMiamiPoly(null);
}

/** What the zone asks of the room's rebuild (rebuilds.ts) for Miami's polygon buildings. */
export interface ZoneRebuilds {
  /** The tick a building was last damaged, or -1 when it stands whole. */
  lastDamage(index: number): number;
  /** Every cut polygon building back to its prism, everyone told of the damaged ones. */
  restorePoly(): void;
  /** A kit district's damaged buildings stood up, everyone told: false while it can't (someone in a ruin), unless `force`. */
  restoreDistrict(name: string, force?: boolean): boolean;
}

/** How often (ticks) the zone frees polygon buildings something cut but didn't break (a blast that only reached them). */
export const POLY_SWEEP_TICKS = 5 * TICK_HZ;

/** Where the zone looks for players: anything with a position. */
export interface ZoneWatcher {
  x: number;
  z: number;
  /** Its own reaches (residency.ts ResidencyPoint), for a holder. */
  reach?: number;
  free?: number;
}

/**
 * What the zone makes a tick while it fills in, nearest the players first: its ground and seawalls (Physics.fillZone,
 * about a collider a unit) and its buildings (BlockoutColliders, triangles). Fixed counts, never the clock, sized so a
 * tick's share stays well under a millisecond here (perf/miami-zone.ts; about three times that on the production box).
 * Halved by F4 (#1572), which also stopped a big piece overrunning them (a building is now split between its blocks).
 */
const GROUND_A_TICK = 20;
const BUILDING_TRIANGLES_A_TICK = 150;
/**
 * Anything within this (m) of a player is made at once, whatever the budget: a few seconds' running, or a car's second.
 * Capped (NOW_CAP_*) so a jump into unbuilt ground (a jet's dive, a teleport) spreads over a few ticks rather than one.
 */
const BUILD_NOW = 40;
const NOW_CAP_GROUND = GROUND_A_TICK * 2;
const NOW_CAP_TRIANGLES = BUILDING_TRIANGLES_A_TICK * 2;
/**
 * Lamp posts (#1440, world/miami/lamp-physics.ts) made a tick at most, a 64 m cell's at a time: a static cylinder each,
 * a few microseconds apiece, so a tick's share is a small fraction of the buildings' (perf/miami-zone.ts).
 */
const POSTS_A_TICK = 48;
const NOW_CAP_POSTS = POSTS_A_TICK * 2;
/** Solid tree trunks (#1445, the same posts by another source) made a tick at most, as the lamps'. */
const TRUNKS_A_TICK = 48;
const NOW_CAP_TRUNKS = TRUNKS_A_TICK * 2;
/**
 * The street furniture's solid items (#1442, world/miami/furniture-physics.ts: one small triangle mesh a 64 m cell,
 * ~16 triangles an item) made a tick at most, in triangles: a cell or two a tick, a small share of the buildings'.
 */
const FURNITURE_TRIANGLES_A_TICK = 200;
const NOW_CAP_FURNITURE = FURNITURE_TRIANGLES_A_TICK * 2;
/**
 * A vehicle in Miami nobody is in keeps the tiles within this (m): the ground under it and what it could roll into, not
 * a driver's look-ahead (its driver's own reach covers that).
 */
const HOLDER_REACH = 60;
/** Tiles freed a tick at most (each frees a few dozen colliders: spread, so a jet leaving doesn't stall one tick). */
const FREES_A_TICK = 2;
/** Round a place link's start, what's made before the spot is checked (Room.startAt looks up to 6 m out). */
const START_REACH = 12;
/**
 * Real ground tiles (#1551/#1338) kept decoded round each player: those whose 256 m tile lies within this of them. The
 * colliders' free reach (F4 #1572), so every tile a collider may stand on (its own, or a neighbour a footprint reaches
 * into) has its heights while that collider is in, and they go together.
 */
const GROUND_TILE_REACH = MIAMI_SERVER_REACH + MIAMI_TILE_SLACK;
/** Round a place link's start, the ground tiles decoded before the start is checked (ready): the start's own and its neighbours'. */
const START_TILE_REACH = 64;

/**
 * Real Miami's server zone (docs/MIAMI-ISLAND.md, "Lazy server zone"): the area is bigger than the rest of the world,
 * and every room holds the whole world on a 512 MB box, so nothing of Miami's that costs memory or tick time exists
 * until a player comes within MIAMI_ZONE_REACH of Miami's land, and all of it goes MIAMI_ZONE_LINGER seconds after the
 * last one leaves. Owned by the Room (online-ready rules 1 and 2): disposed with it.
 *
 * It holds the ground's colliders (Physics.openZone and fillZone: the coast's ground and its seawalls) and, from MI3,
 * every building's (a few triangle meshes a tile, world/miami/blockout-physics.ts, from the blockout data this module
 * imports; the meshes aren't kept: Rapier holds its own copy), the hero hotels each as a part of its own, made from
 * their facade records (loadMiamiHeroes, deco-facade.ts heroColliders, issue #1573). Waking makes nothing: the ground, seawalls and buildings
 * come a fixed share a tick, nearest the players first, and at once within BUILD_NOW of one; the buildings' data loads
 * at the first wake, between ticks (loadMiamiBlockout). Measured (perf/miami-zone.ts, a 4-core cloud dev box,
 * 2026-12-11, after the warm-up's prime): the wake tick 3.4 to 4 ms, a place link's join 6 to 8 ms, then ~540 ticks
 * (18 s) of fill at a mean 1.1 to 1.3 ms a tick (the room alone: 0.5) and a p99 of 3.4 to 4.9 ms (the room alone: 1 to
 * 1.4). Before: the wake made all ~5,100 ground and seawall colliders in one tick (93 ms cold, 29 ms warm), decoded the
 * blockout in it, and a place link's join made every building within 160 m (161 ms); the fill's p99 was 7.3 ms.
 *
 * Per tile (F4 #1572, world/miami/residency.ts): only the 256 m tiles within MIAMI_SERVER_REACH of a player (and a few
 * round each vehicle left in Miami) are made, and a tile is freed once everyone is MIAMI_TILE_SLACK past that, a couple
 * a tick; the zone still wakes and sleeps whole. A player's fill is ~95 ticks of ~26 ground and ~22 building tiles,
 * not 539 of all of Miami (docs/miami/ARCHITECTURE.md section 6 has the production-limit numbers). MI4's crossings
 * (#1570) ride the same fill and residency: openZone gets the baked decks (miamiZoneCrossings, decoded once per
 * process), swaps in a viaduct index with them, and their pieces load and free with their tiles. The street lights'
 * posts (#1440, world/miami/lamp-physics.ts: a static cylinder each, a 64 m cell's under one key) ride the same fill and
 * residency at POSTS_A_TICK, from the `miami/lamps` table loaded at the first wake (MiamiTables.lamps; none without it).
 * Street furniture uses a separate per-tick budget from the miami/furniture table.
 * Later phases hang their Miami-only systems (streets, people) on wake and sleep.
 *
 * Destruction (F6, docs/miami/ARCHITECTURE.md §9): awake with the blockout loaded, the zone gives the simulation the
 * polygon source and its BlockoutColliders (Simulation.setMiamiPoly), so a blast or a car cuts a building at its first
 * hit. Every POLY_SWEEP_TICKS it frees the ones something cut but left whole. Going to sleep (and on dispose) it takes
 * everything down in this order: the physics zone freed (so no shared part is made again for nothing), every cut
 * building stood up and freed through the room's rebuild (clients told in one Rebuild message, every reader of the
 * destruction log moved), then the source taken away. Asleep, `Destruction.polyCounts` is all zeros and the colliders'
 * exclusion set is empty (test). A tile's coming and going while the zone is awake touches none of it: a cut building
 * keeps its own chunk colliders when its tile is freed (they are the simulation's until its rebuild or the sleep), and
 * the tile's shared parts come back without it.
 *
 * MI2's kit districts in Miami (a `Footprint.district` naming one of the grid's canonical districts; today only the
 * development test block) are the zone's too (`districts`): built when a player comes within DISTRICT_REACH of their
 * buildings or a blast reaches them, but only while the zone is awake (`Destruction.districtOpen`), freed after their
 * own linger, and all of them stood up and freed when the zone sleeps.
 */
export class MiamiZone {
  /** Adds the buildings' colliders while awake (made once the blockout has loaded: loadMiamiBlockout). */
  private colliders: BlockoutColliders | null = null;
  /** The blockout's load, from the first wake (it resolves between ticks; until then the buildings wait). */
  private loading: Promise<void> | null = null;
  private disposed = false;
  /** Ticks since a player was last near, while awake. */
  private idle = 0;
  private awake = false;
  /** Times it has woken (tests and the debug readout). */
  wakes = 0;
  private readonly lingerTicks: number;
  private readonly physics: PhysicsWorld;
  /** The polygon source, loaded with the blockout when the room's Miami buildings can be destroyed. */
  private source: PolySource | null = null;
  /** Ticks until the next sweep of cut-but-whole polygon buildings. */
  private sweepIn = POLY_SWEEP_TICKS;
  /** Polygon buildings the sweep has freed (tests and the debug readout). */
  swept = 0;
  /** MI2's kit districts inside Miami (the grid's canonical districts): theirs to build and free while the zone is awake. */
  readonly districts: Districts;
  /** Brings in the blockout (loadMiamiBlockout; tests give a failing one). */
  private readonly load: () => Promise<MiamiBlockout>;
  /** The process's data tables (game-server.ts makes one and passes it to every room), or none (tests, warm-up). */
  private readonly tables: MiamiTables | null;
  private readonly roadSource: (() => Promise<RoadGraph | null>) | null;
  private roadLoad: Promise<void> | null = null;
  private roadNetwork: RoadNetwork | null = null;
  /** Null while sleeping, loading or missing the table. Consumers wait and never fall back to CITY. */
  get roads(): RoadNetwork | null { return this.roadNetwork; }

  private loadRoads(): void {
    if (!this.roadSource || this.roadLoad || this.roadNetwork) return;
    const pending = this.roadSource().then((graph) => {
      if (!graph || this.roadLoad !== pending) return;
      this.roadNetwork = new RoadNetwork(graph, miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)), this.groundField);
      this.roadNetwork.hold(this.groundKeys);
    }).catch((error: unknown) => console.error('Miami roads unavailable', error));
    this.roadLoad = pending;
  }
  /** The real ground's tiles, once its table has loaded (from the first wake): this zone holds those round its players. */
  private ground: MiamiGroundStore | null = null;
  private groundLoad: Promise<void> | null = null;
  private bedLoad: Promise<void> | null = null;
  /** The tiles the players stood in when the held set was last worked out (it changes only when one crosses a tile). */
  private groundAt = '';
  /** The ground tiles it holds (holdGround). */
  private groundKeys: ReadonlySet<number> = new Set();
  /** Brings in the street lights' records (MiamiTables.lamps, or a test's), or null for none (no tables: tests, warm-up). */
  private readonly lampSource: (() => Promise<MiamiLampRecords>) | null;
  /** The lamp posts' colliders while awake (made once the lamps' records have loaded, from the first wake). */
  private lamps: LampColliders | null = null;
  private lampLoad: Promise<void> | null = null;
  /** Whether a failed lamps load has been logged (once: a build without the table has no lamp posts). */
  private lampsLogged = false;
  /** The street trees' records (MiamiTables.trees, or a test's), or null for none; their solid trunks while awake (#1445). */
  private readonly treeSource: (() => Promise<MiamiTreeRecords>) | null;
  private trees: TreeColliders | null = null;
  private treeLoad: Promise<void> | null = null;
  private treesLogged = false;

  /** Brings in the street furniture's records (MiamiTables.furniture, or a test's), or null for none (tests, warm-up). */
  private readonly furnitureSource: (() => Promise<MiamiFurnitureRecords>) | null;
  /** The solid furniture's colliders while awake (made once the records have loaded, from the first wake). */
  private loose: PostColliders | null = null;
  private furniture: FurnitureColliders | null = null;
  private furnitureLoad: Promise<void> | null = null;
  /** Whether a failed furniture load has been logged (once: a build without the table has no solid furniture). */
  private furnitureLogged = false;

  constructor(
    private readonly sim: Simulation,
    /** The room's rebuild, which stands polygon buildings up and tells everyone (null: a zone with no destruction, tests). */
    private readonly rebuilds: ZoneRebuilds | null = null,
    options: { lingerSeconds?: number; districtLingerSeconds?: number; tables?: MiamiTables | null; roads?: () => Promise<RoadGraph | null>; load?: () => Promise<MiamiBlockout>; lamps?: () => Promise<MiamiLampRecords>; trees?: () => Promise<MiamiTreeRecords>; furniture?: () => Promise<MiamiFurnitureRecords> } = {},
  ) {
    this.physics = sim.physics;
    this.lingerTicks = Math.round((options.lingerSeconds ?? MIAMI_ZONE_LINGER) / TICK_DT);
    this.districts = new Districts(sim, (name, force) => rebuilds?.restoreDistrict(name, force) ?? true, { only: (d) => isMiamiDistrict(d.name), ...(options.districtLingerSeconds === undefined ? {} : { lingerSeconds: options.districtLingerSeconds }) });
    // A Miami district's table exists only while the zone is awake: a blast into sleeping Miami builds nothing.
    sim.destruction.districtOpen = (d) => this.awake || !isMiamiDistrict(d.name);
    this.tables = options.tables ?? null;
    this.load = options.load ?? loadMiamiBlockout;
    const tables = this.tables;
    this.roadSource = options.roads ?? (tables ? () => tables.holdRoads(this) : null);
    this.lampSource = options.lamps ?? (tables ? () => tables.lamps() : null);
    this.treeSource = options.trees ?? (tables ? () => tables.trees() : null);
    this.furnitureSource = options.furniture ?? (tables ? () => tables.furniture() : null);
    // On Miami's live ground (#1338), its ground pieces are cut on it between ticks, never in one (physics.ts ZoneGroundMeshes).
    const field = this.groundField;
    // Rapier's heap is grown ahead of what their colliders will take (MiamiTables.groundHeap), not a page at a time in the fill.
    if (field?.pending && !this.physics.groundMeshes) {
      const tables = this.tables;
      this.physics.groundMeshes = new ZoneGroundMeshes(field, () => new Promise<void>((resolve) => setImmediate(resolve)), undefined, tables ? (tris) => tables.groundHeap(this.physics, tris) : undefined);
    }
  }

  /**
   * Loads the street furniture's records (once a process through the tables, between ticks) the first time this zone
   * wakes, and makes their colliders' builder. A build without the table has none (logged once); a later wake tries again.
   */
  private loadFurniture(): void {
    if (!this.furnitureSource || this.furnitureLoad || this.furniture) return;
    this.furnitureLoad = Promise.all([this.furnitureSource(), this.tables?.districts()]).then(
      ([records, owners]) => {
        if (!this.disposed) {
          const field = groundFieldOf(this.physics.lands);
          const loose = beachFurniture(records, owners ?? new Map());
          this.sim.props.streetFurniture = loose.props;
          this.loose = new PostColliders(loose.source, field, 0.25);
          this.furniture = new FurnitureColliders(withOceanDriveCafes(records), field);
        }
        this.furnitureLoad = null;
      },
      (error: unknown) => {
        if (!this.furnitureLogged) console.error('Miami furniture table (no solid street furniture)', error);
        this.furnitureLogged = true;
        this.furnitureLoad = null;
      },
    );
  }

  /**
   * The real ground's field the room's Miami stands on (#1338: the process's MiamiTables.groundField, through the
   * layout's lands), or null when its lands carry none (no tables: tests, the warm-up): the datum.
   */
  get groundField(): MiamiGroundField | null {
    return groundFieldOf(this.physics.lands);
  }

  /** Holds the ground tiles within GROUND_TILE_REACH of the points (worked out again only when one changes tile). */
  private holdGround(points: readonly ZoneWatcher[]): void {
    const store = this.ground;
    if (!store) return;
    let at = '';
    for (const p of points) {
      const t = tileAt(p.x, p.z);
      at += `${t.tx},${t.tz};`;
    }
    if (at === this.groundAt) return;
    this.groundAt = at;
    const keys = new Set<number>();
    for (const p of points) for (const k of tilesWithin(p.x, p.z, GROUND_TILE_REACH)) keys.add(k);
    this.groundKeys = keys;
    this.roadNetwork?.hold(keys);
    void store.want(this, keys).catch((error: unknown) => console.error('Miami ground tiles', error));
  }

  /** Loads the real ground's table (once a process, between ticks) the first time this zone wakes. */
  private loadGround(): void {
    if (!this.tables || this.groundLoad) return;
    this.groundLoad = this.tables
      .groundStore()
      .then((store) => {
        if (!this.disposed) this.ground = store;
      })
      .catch((error: unknown) => {
        // A build without the table (or a read error): the datum ground, as before. A later wake tries again.
        console.error('Miami ground table', error);
        this.groundLoad = null;
      });
  }

  /**
   * Loads the street lights' records (once a process through the tables, between ticks) the first time this zone wakes,
   * and makes their posts' builder. A build without the table has no lamp posts (logged once); a later wake tries again.
   */
  private loadLamps(): void {
    if (!this.lampSource || this.lampLoad || this.lamps) return;
    this.lampLoad = Promise.all([this.lampSource(), this.tables?.districts()]).then(
      ([records, owners]) => {
        if (!this.disposed) {
          const lights = beachLamps(records, owners ?? new Map());
          this.sim.props.streetLights = lights.props;
          this.lamps = new LampColliders(records, groundFieldOf(this.physics.lands), lights.byRow);
        }
        this.lampLoad = null;
      },
      (error: unknown) => {
        if (!this.lampsLogged) console.error('Miami lamps table (no lamp posts)', error);
        this.lampsLogged = true;
        this.lampLoad = null;
      },
    );
  }

  /** As loadLamps, for the street trees' solid trunks (#1445). */
  private loadTrees(): void {
    if (!this.treeSource || this.treeLoad || this.trees) return;
    this.treeLoad = this.treeSource().then(
      (records) => {
        if (!this.disposed) this.trees = new TreeColliders(records, groundFieldOf(this.physics.lands));
        this.treeLoad = null;
      },
      (error: unknown) => {
        if (!this.treesLogged) console.error('Miami trees table (no solid trunks)', error);
        this.treesLogged = true;
        this.treeLoad = null;
      },
    );
  }

  /** The layout has Miami at all (a test layout may not). */
  get present(): boolean {
    return this.physics.zones.includes('miami');
  }

  get active(): boolean {
    return this.awake;
  }

  /**
   * Once a tick, before anything moves: wakes the zone if any player is near, puts it to sleep once nobody has been for
   * long enough; while awake, loads the tiles round every player and every `holder` (a vehicle in Miami: what stands on
   * the ground must keep it), nearest first, and frees the tiles nobody is near any more.
   */
  update(watchers: Iterable<ZoneWatcher>, holders: Iterable<ZoneWatcher> = []): void {
    this.groundLeft = NOW_CAP_GROUND;
    this.trianglesLeft = NOW_CAP_TRIANGLES;
    this.postsLeft = NOW_CAP_POSTS;
    this.looseLeft = NOW_CAP_POSTS;
    this.trunksLeft = NOW_CAP_TRUNKS;
    this.furnitureLeft = NOW_CAP_FURNITURE;
    const near = this.near;
    near.length = 0;
    for (const w of watchers) if (miamiDistance(w.x, w.z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH) near.push(w);
    if (near.length) {
      this.idle = 0;
      if (!this.awake) this.wake();
      const players = near.length;
      for (const h of holders) near.push({ x: h.x, z: h.z, reach: HOLDER_REACH, free: HOLDER_REACH + MIAMI_TILE_SLACK });
      this.fill(near, GROUND_A_TICK, BUILDING_TRIANGLES_A_TICK, POSTS_A_TICK, BUILD_NOW, true, TRUNKS_A_TICK, FURNITURE_TRIANGLES_A_TICK);
      // Cut buildings' chunk colliders still going in: this tick's slice (Simulation's hand-over).
      this.sim.stepPolyHandover();
      this.sweep();
      this.trim(near);
      // (The kit districts follow the players alone: a car left in Miami holds its ground, not a district's table.)
      near.length = players;
      if (this.awake) this.districts.update(near);
      return;
    }
    if (!this.awake) return;
    if (++this.idle >= this.lingerTicks) this.sleep();
    else {
      this.sim.stepPolyHandover();
      this.districts.update(near);
    }
  }

  /** update's list of points, kept between ticks. */
  private readonly near: ZoneWatcher[] = [];

  // Respawns run after update and share its immediate-build caps, even for simultaneous deaths.
  private groundLeft = NOW_CAP_GROUND;
  private trianglesLeft = NOW_CAP_TRIANGLES;
  private postsLeft = NOW_CAP_POSTS;
  private looseLeft = NOW_CAP_POSTS;
  private trunksLeft = NOW_CAP_TRUNKS;
  private furnitureLeft = NOW_CAP_FURNITURE;

  /** Joins run outside the tick. A respawn waits for a complete bounded pass over the stand. */
  wakeFor(x: number, z: number, respawn = false): boolean {
    if (miamiDistance(x, z, MIAMI_ZONE_REACH + 1) > MIAMI_ZONE_REACH) return false;
    this.idle = 0;
    if (!this.awake) this.wake();
    if (!this.awake) return false;
    // The shared ground promise remains cached after it resolves. Only a missing store means it is still loading.
    if (respawn && (!this.colliders || this.bedLoad || (this.groundLoad && !this.ground) || this.lampLoad || this.treeLoad || this.furnitureLoad)) {
      if (!this.loading) void this.ready().catch(() => { /* retry while the player waits */ });
      return false;
    }
    if (!this.fill([{ x, z }], 0, 0, 0, START_REACH, respawn, 0)) return false;
    this.districts.wakeFor(x, z);
    return true;
  }

  private fill(points: readonly ZoneWatcher[], ground: number, triangles: number, posts: number, now: number, capped = true, trunks = posts, furniture = 0): boolean {
    if (!this.awake) return false;
    const cost = this.physics.fillZone('miami', points, ground, now, MIAMI_SERVER_REACH, capped ? this.groundLeft : Infinity);
    const mesh = this.colliders?.build(this.physics, points, triangles, now, MIAMI_SERVER_REACH, capped ? this.trianglesLeft : Infinity) ?? 0;
    const lamps = this.lamps?.build(this.physics, points, posts, now, MIAMI_SERVER_REACH, capped ? this.postsLeft : Infinity) ?? 0;
    const loose = this.loose?.build(this.physics, points, posts, now, MIAMI_SERVER_REACH, capped ? this.looseLeft : Infinity) ?? 0;
    const trees = this.trees?.build(this.physics, points, trunks, now, MIAMI_SERVER_REACH, capped ? this.trunksLeft : Infinity) ?? 0;
    const street = this.furniture?.build(this.physics, points, furniture, now, MIAMI_SERVER_REACH, capped ? this.furnitureLeft : Infinity) ?? 0;
    if (ground || !capped) this.holdGround(points);
    if (this.colliders && this.source && !this.sim.miamiPolyOn) this.sim.setMiamiPoly({ source: this.source, colliders: this.colliders });
    if (!capped) return true;
    this.groundLeft -= cost;
    this.trianglesLeft -= mesh;
    this.postsLeft -= lamps;
    this.looseLeft -= loose;
    this.trunksLeft -= trees;
    this.furnitureLeft -= street;
    // Done when no builder stopped on one of the points' own immediate pieces. A cap already spent (update's fill can
    // overrun it by a piece the same tick) only holds a respawn up if something within its reach is still missing.
    return !this.physics.zoneHeld && !this.colliders?.held && !this.loose?.held && !this.lamps?.held && !this.trees?.held && !this.furniture?.held;
  }

  /**
   * Frees the polygon buildings that are cut but stand whole (a blast reached their footprint and broke nothing, a
   * topple passed beside them): back to their prisms. Every POLY_SWEEP_TICKS, a pass over the cut buildings only.
   */
  private sweep(): void {
    if (--this.sweepIn > 0) return;
    this.sweepIn = POLY_SWEEP_TICKS;
    if (!this.sim.miamiPolyOn) return;
    for (const b of this.sim.destruction.polyBuilt()) {
      if ((this.rebuilds?.lastDamage(b.index) ?? -1) >= 0) continue;
      if (this.sim.freePolyBuilding(b.index)) this.swept++;
    }
  }

  /** What is held for polygon destruction now (tests and the debug readout). */
  get polyState(): { given: boolean; excluded: number } {
    return { given: this.sim.miamiPolyOn, excluded: this.colliders?.excludedCount ?? 0 };
  }

  private trim(points: readonly ZoneWatcher[]): void {
    this.physics.trimZone('miami', points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.colliders?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.furniture?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.loose?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.lamps?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.trees?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
  }

  /**
   * Whether everything round the players is in: the ground, seawalls, buildings and lamp posts of every tile in reach
   * (tests). Without a lamps source (or after a failed load) there are no posts to wait for.
   */
  get filled(): boolean {
    return this.physics.zonePending('miami') === 0 && (this.colliders?.done(this.physics) ?? false) && (this.lamps ? this.lamps.done(this.physics) : !this.lampLoad) && (this.trees ? this.trees.done(this.physics) : !this.treeLoad) && (this.loose?.done(this.physics) ?? true) && (this.furniture ? this.furniture.done(this.physics) : !this.furnitureLoad);
  }

  /** Tiles loaded now (ground and seawalls; buildings), and how many each has (tests, perf and the debug readout). */
  get tiles(): { ground: { loaded: number; total: number }; buildings: { loaded: number; total: number }; lamps: { loaded: number; total: number }; trees: { loaded: number; total: number }; furniture: { loaded: number; total: number } } {
    return { ground: this.physics.zoneTiles('miami'), buildings: this.colliders?.tileCounts ?? { loaded: 0, total: 0 }, lamps: this.lamps?.tileCounts ?? { loaded: 0, total: 0 }, trees: this.trees?.tileCounts ?? { loaded: 0, total: 0 }, furniture: this.furniture?.tileCounts ?? { loaded: 0, total: 0 } };
  }

  private wake(): void {
    if (!this.present) return;
    this.physics.openZone('miami', miamiZoneCrossings());
    void this.ready().catch((error: unknown) => console.error('Miami buildings', error));
    this.loadGround();
    this.loadLamps();
    this.loadTrees();
    this.loadFurniture();
    this.awake = true;
    this.loadRoads();
    this.wakes++;
  }

  /**
   * Resolves once the buildings' data is in (loading it the first time): a place link's join waits on it before the
   * start is checked (game-server.ts), so the spot is checked against the buildings too.
   */
  ready(): Promise<void> {
    if (!this.present) return Promise.resolve();
    this.loading ??= Promise.all([this.load(), loadMiamiHeroes()])
      .then(async ([d, heroes]) => {
        // The buildings stand on Miami's ground (ground.ts): their colliders and their chunks on the same field.
        const field = groundFieldOf(this.physics.lands);
        const source = this.sim.miamiDestruction ? await loadMiamiPoly(d, field) : null;
        if (this.disposed) return;
        this.colliders = new BlockoutColliders(d, heroes, field);
        this.source = source;
      })
      .catch((error: unknown) => {
        // A later wake (or join) tries again rather than holding a failed load (the blockout's or the polygon
        // module's) for good.
        this.loading = null;
        throw error;
      });
    // And the real ground's table and the street lights, where the process has them (neither ever fails a join: without
    // them, the datum ground and no lamp posts).
    this.loadGround();
    this.loadLamps();
    this.loadTrees();
    this.loadFurniture();
    if (this.tables && !this.groundField?.bathymetry) {
      this.bedLoad ??= this.tables.bathymetry()
        .catch((error: unknown) => console.error('Miami bathymetry, using the estimated bank', error))
        .finally(() => { this.bedLoad = null; });
    }
    const extra = [this.roadLoad, this.bedLoad, this.groundLoad, this.lampLoad, this.treeLoad, this.furnitureLoad].filter((p) => p !== null);
    return extra.length ? Promise.all([this.loading, ...extra]).then(() => undefined) : this.loading;
  }

  /**
   * Whether a place link's start at (x, z) needs readyAt first: it's in reach and the buildings aren't loaded, or the
   * ground's heights round it aren't in.
   */
  needsLoad(x: number, z: number): boolean {
    if (!this.present || miamiDistance(x, z, MIAMI_ZONE_REACH + 1) > MIAMI_ZONE_REACH) return false;
    if (!this.colliders || this.bedLoad) return true;
    const field = this.groundField;
    // (Its heights, then the ground meshes cut on them between ticks: what's round a start is made at once.)
    return !!field?.pending && (tilesWithin(x, z, START_TILE_REACH).some((k) => field.pending!(k)) || this.physics.zoneGroundReady('miami', x, z, START_TILE_REACH) !== true);
  }

  /**
   * ready, and the ground's heights round (x, z) decoded (held by this zone until its players' own hold takes over): a
   * place link's join waits on it, so the start is checked on the real ground and nothing round it waits for heights.
   */
  async readyAt(x: number, z: number): Promise<void> {
    await this.ready();
    if (!this.tables || !this.groundField || this.disposed) return;
    const store = await this.tables.groundStore().catch(() => null);
    if (!store || this.disposed) return;
    this.ground = store;
    const keys = new Set([...this.groundKeys, ...tilesWithin(x, z, START_TILE_REACH)]);
    // (Worked out again from the players at the next fill.)
    this.groundAt = '';
    await store.want(this, keys);
    // Then the ground meshes round it, cut between ticks (physics.ts ZoneGroundMeshes).
    const meshes = this.disposed ? true : this.physics.zoneGroundReady('miami', x, z, START_TILE_REACH);
    if (meshes !== true) await meshes;
  }

  /** A parked car can outlive the zone. Its support returns closed on the next wake. */
  private lowerParkedCars(): void {
    const { bridges, bridgeAngles } = this.physics;
    const draw = bridges.at(-1);
    const angle = bridgeAngles.at(-1);
    if (!draw?.survey || !angle) return;
    const state = this.sim.bridgeStates[bridges.length - 1]!;
    const previous = leafAngle(state, this.sim.bridgeTick - 1);
    // At any fixed wheel position, height is distance from hinge times tan(angle).
    const roadStep = leafLength(draw) * Math.abs(Math.tan(angle) - Math.tan(previous));
    const road = (x: number, z: number) => overBridge(draw, x, z) ? deckAt(draw, toLocal(draw, x, z)[1], angle)?.h : undefined;
    for (const v of this.sim.vehicles.values()) {
      if (v.driver || isBoat(v) || isAircraft(v) || !overBridge(draw, v.x, v.z)) continue;
      const along = toLocal(draw, v.x, v.z)[1];
      if (along <= draw.openNorth || along >= draw.openSouth) continue;
      if (!restingOnWheels(v, landShape(v), road, roadStep, TICK_DT)) continue;
      // Residual suspension motion alone would step the car against the
      // unloaded riverbed, even once the centre is back on the road.
      v.speed = v.lateral = v.spin = v.pitch = v.roll = v.pitchRate = v.rollRate = 0;
      unset(v, 'vy');
      this.physics.setBoxLift(v.id, 0);
      v.y = Math.fround(draw.survey.baseY);
      this.physics.placeBox(v.id, v.x, v.z, v.yaw, v.y);
    }
  }

  private sleep(): void {
    this.lowerParkedCars();
    this.roadLoad = null;
    this.roadNetwork?.dispose();
    this.roadNetwork = null;
    this.tables?.releaseRoads(this);
    this.ground?.release(this);
    this.groundAt = '';
    this.groundKeys = new Set();
    // The zone's colliders first: a building put back in its shared part then makes no mesh.
    this.physics.freeZone('miami');
    if (this.sim.miamiPolyOn) {
      if (this.rebuilds) this.rebuilds.restorePoly();
      else this.sim.freeAllPoly();
      this.sim.setMiamiPoly(null);
    }
    // MI2's kit districts in Miami: stood up (everyone told) and freed.
    this.districts.freeAll();
    this.sweepIn = POLY_SWEEP_TICKS;
    this.awake = false;
    this.idle = 0;
  }

  /**
   * Works out the zone's ground and seawall pieces (Physics zonePieces: triangulations, wall boxes, trimesh arrays, once
   * a process) and makes and frees them once, so V8 has compiled that code: the server's warm-up calls it before anyone
   * joins (warmup.ts), and the first wake then costs a tick what any wake does (~50 ms cold otherwise). With `poly`
   * (the polygon module, loaded by the caller) it also runs a polygon building's first hit on two made-up buildings
   * (primePoly). The buildings' data stays unloaded. Leaves the zone asleep and the simulation as it was.
   */
  prime(poly?: MiamiPolyModule): void {
    if (!this.present || this.awake) return;
    this.physics.buildZone('miami', miamiZoneCrossings());
    this.physics.freeZone('miami');
    if (poly) primePoly(this.sim, poly);
  }

  /** Frees everything it holds (the room's dispose). */
  dispose(): void {
    this.disposed = true;
    if (this.awake) this.sleep();
    this.districts.dispose();
    this.ground?.release(this);
    this.ground = null;
    this.lamps = null;
    this.trees = null;
    this.loose = null;
    this.furniture = null;
  }
}
