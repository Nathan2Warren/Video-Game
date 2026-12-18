import * as THREE from 'three/webgpu';
import { attribute, float, materialColor, mix, mx_noise_float, positionWorld, vec3 } from 'three/tsl';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { groundFieldOf, type Destruction, type LiveGroundField, type MiamiGroundField, MIAMI_BANK_BOUNDS, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, MIAMI_VIEW_MARGIN, seabedY, WATER_LEVEL, type BlockLayout, type Land, type MiamiBlockout } from '@game/shared';
import { shoreMaterial } from '../beach-shore';
import { apronCells, LOW_SEA_BOX, type SkyMeshData } from '../skyline-plan';
import { MiamiCrowd } from './crowd';
import { MiamiAmbience } from './ambience';
import type { DecoContext } from './deco-heroes-view';
import { provideCoast } from './coast';
import { miamiTestHill } from '@game/shared/miami-ground';
import { drain, miamiGroundBuild, stepFor } from './miami-ground';
import { MASSING_AO, massingTone, MiamiBlockoutView } from './miami-blockout-view';
import { FreedomTowerLight } from './freedom-tower-light';
import { PammLight } from './pamm-light';
import { pammGardenMaterial } from './pamm-gardens';
import { lummusMassing } from './lummus-massing';
import { MiamiFar } from './miami-far';
import { MiamiPolyView } from './miami-poly-view';
import { PodiumView } from './podium-view';
import { TableTowers } from './tower-source';
import { DistrictStream } from './district-stream';
import { readRoadGraph, RoadNetwork } from '@game/shared/miami-roads';
import { decodeCrossings, miamiCrossings } from '@game/shared/miami-crossings-code';
import { MIAMI_CROSSINGS_DATA } from '@game/shared/miami-crossings';
import { drawRoads, type RoadRegion } from './road-overlay';
import { browserInflate, MiamiTablesClient, type MiamiTableLookup } from './miami-tables';
import type { MiamiTreesOptions } from './miami-trees-view';
import type { AssetLibrary } from '../assets';
import type { PolySource } from '@game/shared/miami-poly';

/**
 * Real Miami's client view (docs/MIAMI-ISLAND.md, MI1 and MI3): a lazy chunk, imported and built only once the camera
 * comes within MIAMI_RANGE of Miami's land, and disposed (every geometry and material of its own) when it goes
 * MIAMI_RANGE_SLACK further out. Nothing of it is in the first download or drawn from the city.
 *
 * It draws each land's own polygon (paving, the Atlantic beach's sand and its slope into the water, seawalls along the
 * edges that meet the water: miami-ground.ts), the blockout on it (streets, parks and beaches, every building as plain
 * massing: miami-blockout-view.ts, built a few tiles a frame), and the shallow bed of Biscayne Bay under the water
 * (shared world/miami/bank.ts). The blockout's data is a chunk of its own (loadMiamiBlockout). The kit's materials are
 * shared with the city and not ours to free; the copies made here are.
 */

/** Grid step (m) of the bay's bed: it is smooth and seen through 2 to 4 m of water. */
const BED_STEP = 60;
/** What the view builds a frame (ms): its ground, bed, blockout and far view, a step at a time. */
const BUILD_MS = 3;
/** What cut buildings' meshes may take a frame (ms), beside BUILD_MS (miami-poly-view.ts). */
const POLY_MS = 2;
/** The bed's tiles (m): each its own mesh, culled on its own. */
const BED_TILE = 1500;
/** How far past the Miami sea's walls (m) Low's added far sea runs. */
const MIAMI_APRON_MARGIN = 3000;

export interface MiamiMaterials {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  concrete: THREE.Material;
  sand: THREE.Material;
  grass: THREE.Material;
  seawall?: THREE.Material;
  /** The city kit's surfaces and the tier, for the hero hotels (deco-heroes-view.ts). Absent: no heroes. */
  deco?: DecoContext;
  /** The small-feature cull's detail ranges (small-cull.ts), for views that register their own (the tower podiums' signs and furniture). */
  detail?: { add(object: THREE.Object3D, range: number): void; remove(object: THREE.Object3D): void };
}

/**
 * The blockout's data, imported (its own chunk) and decoded, and what adds its buildings to the prediction world (made
 * here so that code stays in this lazy chunk, out of the first download).
 */
export interface MiamiBlockoutLoaded {
  data: MiamiBlockout;
  colliders: BlockoutColliders;
  /** A building's massing tone (sRGB hex) from its id and its roof's height: its debris and its mound take it. */
  tone(id: string, top: number): number;
}

/** `field`: the world session's Miami ground (the prediction world's lands carry it), which the buildings stand on. */
export async function loadMiamiBlockout(field: MiamiGroundField | null = groundFieldOf(MIAMI_LANDS)): Promise<MiamiBlockoutLoaded> {
  // The heroes' collider parts too: their colliders are their own (the server's zone loads the same).
  const [{ MIAMI_BLOCKOUT_DATA }, heroes] = await Promise.all([import('@game/shared/miami-blockout'), import('@game/shared/miami-heroes')]);
  const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  return { data, colliders: new BlockoutColliders(data, heroes.shippedHeroParts(), field), tone: (id, top) => massingTone(id, top).getHex(THREE.SRGBColorSpace) };
}

/**
 * What cuts Miami's buildings into chunks (F6 #1574: `@game/shared/miami-poly`, a chunk of its own, fetched only in a
 * room whose Hello says Miami's buildings can be destroyed), for Simulation.setMiamiPoly: the source of this decode,
 * on the ground its colliders stand on.
 */
export async function loadMiamiPoly(data: MiamiBlockout, field: MiamiGroundField | null = groundFieldOf(MIAMI_LANDS)): Promise<PolySource> {
  const { polySource } = await import('@game/shared/miami-poly');
  return polySource(data, field);
}

/**
 * A material drawn a little nearer in the depth test (negative polygon offset), so flat layers a few centimetres apart
 * don't fight at range: the grass and sand over the ground, the paths over those, the roads over everything. (Never the
 * ground pushed back instead: from the air at a few hundred metres that sank it under the water, 0.9 m below.)
 */
function layered<T extends THREE.Material>(m: T, factor: number, units: number): T {
  Object.assign(m, { polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: units });
  return m;
}

/**
 * The ground between the streets (lots, yards, plazas: the blockout has no parking or yard data) as the paving's pavers
 * mottled over tens of metres, a little darker and warmer, so it doesn't read as one plaza kilometres wide. The footways
 * use it too, so their wandering OSM outlines leave no seam.
 */
function mottled<T extends THREE.MeshStandardNodeMaterial>(m: T): T {
  const n = mx_noise_float(positionWorld.xz.mul(0.011));
  m.colorNode = materialColor.rgb.mul(mix(vec3(0.84, 0.82, 0.77), vec3(0.98, 0.97, 0.94), n.mul(0.5).add(0.5)));
  m.name = 'miami-ground';
  return m;
}

/**
 * The parks' sand cut ragged where it meets the lawn: its fringe (sandFringe in smooth-outline.ts, `reach` 1 at the
 * traced edge to 0 a couple of metres out over the grass) kept where reach plus noise passes the alpha test, so the
 * edge wanders in drifts and tufts across the strip instead of running a ruled line. Cut, not blended: no sorting, and
 * the sand inside (reach 1) always passes.
 */
function ragged<T extends THREE.MeshStandardNodeMaterial>(m: T): T {
  const p = positionWorld.xz;
  const n = mx_noise_float(p.mul(0.45)).mul(0.3).add(mx_noise_float(p.mul(1.7)).mul(0.15));
  m.opacityNode = attribute<'float'>('reach', 'float').add(n);
  m.alphaTest = 0.5;
  return m;
}

/** The blockout's massing: vertex-coloured concrete, its sky light cut (MASSING_AO) so it doesn't fade into the haze. */
function massingMaterial(light: FreedomTowerLight, pamm: PammLight): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, name: 'miami-massing' });
  m.aoNode = float(MASSING_AO);
  // The Freedom Tower and the Pérez Art Museum are drawn in the massing: their night lighting is this material's emissive.
  m.emissiveNode = light.emissive.add(pamm.massing);
  return m;
}

/** The Pérez Art Museum's hanging gardens' leaf sheet (tools/assets/src/make-hanging-garden-cards.ts). */
const PAMM_LEAVES = 'props/garden/hanging-garden-cards';
/** Its leaves are drawn within this of the camera (m, times the tier's detailScale: main.ts DETAIL.foliage). */
const PAMM_LEAVES_RANGE = 150;

export class MiamiView {
  readonly ambience = new MiamiAmbience();
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly apron: { dispose(): void } | null;
  /** The hero hotels (MI5), built over a few frames. */
  get heroes() { return this.districts.first('heroes'); }
  get furniture() { return this.districts.first('furniture'); }
  /** The blockout over the ground, once attached (attachBlockout: within MIAMI_ZONE_REACH, its data loaded). */
  blockout: MiamiBlockoutView | null = null;
  /** The ground and massing past the far plane (miami-far.ts), with the blockout. Register it as a far layer. */
  far: MiamiFar | null = null;
  /** The buildings cut into chunks (miami-poly-view.ts, F6 #1574), with the blockout: a skin of the debris view. */
  poly: MiamiPolyView | null = null;
  /** The towers' podiums (MI8, podium-view.ts), with the blockout: they take their prisms over from its massing. */
  podiums: PodiumView | null = null;
  /** The towers' tables, fetched a district at a time once DistrictStream wants it. */
  private towers: TableTowers | null = null;
  private readonly kit: MiamiMaterials;
  /** The Freedom Tower's night floodlighting (in the massing material). */
  private readonly towerLight = new FreedomTowerLight();
  /** The Pérez Art Museum's night lighting (in the massing material and its gardens' leaves). */
  private readonly pammLight = new PammLight();
  readonly crowd: MiamiCrowd | null;
  private readonly assets: AssetLibrary | null;
  private disposed = false;
  /** The ground's build while it runs (update). */
  private job: Generator<void, void> | null;
  /**
   * Miami's data tables (#1551), fetched by manifest id and dropped with the view. Every ground tile is decoded into
   * the session's field (#1338): the ground, massing, far proxy and districts are built on it once it's all in.
   */
  readonly tables: MiamiTablesClient;
  private roads: Promise<RoadNetwork> | null = null;
  private overlay: HTMLCanvasElement | null = null;
  private roadRequest = 0;

  /** Only map routing or the diagnostic view asks for this table. */
  roadNetwork(): Promise<RoadNetwork> {
    this.roads ??= this.tables.load('miami/roads')
      .then((file) => readRoadGraph(file, browserInflate))
      .then((graph) => new RoadNetwork(graph, miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)), this.ground))
      .catch((error: unknown) => { this.roads = null; throw error; });
    return this.roads;
  }

  async showRoads(region: RoadRegion | false): Promise<void> {
    const request = ++this.roadRequest;
    this.overlay?.remove();
    this.overlay = null;
    if (!region) return;
    const net = await this.roadNetwork();
    if (request === this.roadRequest) this.overlay = drawRoads(net, region);
  }
  readonly districts: DistrictStream;
  /** The world session's live ground field (the prediction world stands on it too), or null (tests: the datum). */
  private readonly ground: LiveGroundField | null;
  /** Resolves once every ground tile is in (or there's no ground table): what's built on the ground waits for it. */
  private readonly groundIn: Promise<void>;
  get lamps() { return this.districts.first('lamps'); }
  get trees() { return this.districts.first('trees'); }
  get marina() { return this.districts.first('marina'); }
  get stations() { return this.districts.first('stations'); }

  /** The ground heights it's drawn on (world/miami/ground.ts): Miami's own, or the test hill. */
  private readonly field: MiamiGroundField | null;
  /**
   * `testHill`: draw it on a hill this many metres high (`?groundtest`; the drawing only, the physics stay on Miami's
   * own). `lookup`: Miami's data tables by manifest id. `ground`: the world session's live ground field (ground.ts
   * liveGroundField: the prediction world's lands carry it), which the tables fill with every tile and everything here
   * stands on (null: the datum, tests).
   */
  constructor(layout: BlockLayout, materials: MiamiMaterials, apron: ((sea: SkyMeshData) => { dispose(): void }) | undefined,
    testHill: number | undefined, lookup: MiamiTableLookup, lampNear: number, trees: MiamiTreesOptions, assets: AssetLibrary | null, ground: LiveGroundField | null = null, crowdTest: string | null = null, impacts?: import('./district').DistrictOptions['impacts']) {
    this.crowd = assets ? new MiamiCrowd(assets, trees.profile, crowdTest) : null;
    this.ground = ground;
    this.assets = assets;
    this.field = testHill === undefined ? ground : miamiTestHill(testHill);
    this.group.name = 'miami';
    this.tables = new MiamiTablesClient(lookup, undefined, undefined, ground);
    this.groundIn = ground ? this.tables.groundEverywhere() : Promise.resolve();
    this.kit = materials;
    provideCoast(); // the same immutable road axes as the prediction world
    // (Its dressing and solid posts stand on the ground once its heights are in: districts wait for groundIn.)
    this.districts = new DistrictStream({ root: this.group, layout, kit: materials, field: this.field, ground,
      groundIn: this.groundIn, lookup, trees, lampNear, assets, impacts, crowd: this.crowd }, trees.profile.miamiDistrict);
    this.job = this.build(layout);
    const m = MIAMI_APRON_MARGIN;
    this.apron = apron ? apron(apronCells({ west: MIAMI_SEA.west - m, east: MIAMI_SEA.east + m, north: MIAMI_SEA.north - m, south: MIAMI_CHANNEL.south }, LOW_SEA_BOX)) : null;
  }

  /** The ground, seawalls and bay bed, a step at a time: about BUILD_MS a frame (update), meshes joining as they're made. */
  private *build(layout: BlockLayout): Generator<void, void> {
    const materials = this.kit;
    const parts = yield* miamiGroundBuild(MIAMI_LANDS, layout.lands, this.field);
    const ground = this.own(mottled(materials.sidewalk.clone() as THREE.MeshStandardNodeMaterial));
    for (const g of parts.paving) this.mesh(g, ground, 'miami-ground');
    const beach = this.own(shoreMaterial(materials.sand));
    for (const g of parts.sand) this.mesh(g, beach, 'miami-beach');
    for (const g of parts.seawall) this.mesh(g, materials.seawall ?? materials.concrete, 'miami-seawall');
    yield;
    // (On the layout's lands: Miami's on its ground, so the bed meets the beach's slope where the walkers wade.)
    const bed = bedBuild(BED_STEP, BED_TILE, layout.lands.filter((l) => l.zone === 'miami'));
    for (let r = bed.next(); !r.done; r = bed.next()) {
      if (r.value) this.mesh(r.value, materials.sand, 'miami-bay-bed');
      yield;
    }
  }

  /** Whether the ground's heights are all in (or there are none to come): the blockout and districts wait for it (main.ts attachBlockout). */
  get groundReady(): boolean {
    return !this.ground || this.tables.groundDone;
  }

  /** True while the ground and bed are still being built (tests, the debug readout). */
  get building(): boolean {
    return this.job !== null;
  }

  /** Builds the ground, bed, blockout and far view now (tests, the perf check's Miami views). */
  buildAll(): boolean {
    if (!this.groundReady) return false;
    if (this.job) drain(this.job);
    this.job = null;
    // Between polls, camera streaming frees distant tiles. Build the whole city
    // only on the final pass, after this district's async work has finished.
    if (!this.districts.buildAll()) return false;
    this.blockout?.buildAll();
    // The towers of the tiles just built may still be on their way (a district's table, a tile's read): asked again.
    if (this.podiums && !this.podiums.buildAll()) return false;
    this.poly?.buildAll();
    this.far?.buildAll();
    return true;
  }

  private own<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /**
   * Adds the blockout (streets, parks and beaches, the buildings' massing), built a few tiles a frame from here on.
   * `destruction`: the world's, so the buildings cut into chunks are drawn chunk by chunk (`poly`).
   */
  attachBlockout(data: MiamiBlockout, destruction?: Destruction): MiamiBlockoutView {
    if (this.blockout) return this.blockout;
    const materials = this.kit;
    const massing = this.own(massingMaterial(this.towerLight, this.pammLight));
    // The museum's hanging gardens' leaves: hidden until their leaf sheet is in (the library's texture, freed with it).
    const leaves = this.own(pammGardenMaterial(null, this.pammLight.gardens));
    leaves.visible = false;
    const assets = this.assets;
    if (assets?.has(PAMM_LEAVES)) {
      void assets.gltf(PAMM_LEAVES).then((gltf) => {
        if (this.disposed) return;
        gltf.scene.traverse((o) => {
          const map = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map;
          if (map && !leaves.map) leaves.map = map;
        });
        leaves.needsUpdate = true;
        leaves.visible = !!leaves.map;
      }, (e: unknown) => console.warn('hanging garden leaves failed to load', e));
    }
    this.blockout = new MiamiBlockoutView(data, {
      asphalt: this.own(layered(materials.asphalt.clone(), -2, -4)),
      // Footways and paths in the ground's own mottled paving (both take world-metre uvs): OSM traces where people walk, not
      // kerb lines, so a cleaner tile drew zig-zag seams across plazas (Brickell Key). Kerb-straight sidewalks come with the
      // road graph (#1450).
      paving: this.own(layered(mottled(materials.sidewalk.clone() as THREE.MeshStandardNodeMaterial), -1.5, -3)),
      grass: this.own(layered(materials.grass.clone(), -1, -2)),
      sand: this.own(layered(ragged(shoreMaterial(materials.sand)), -1, -2)),
      massing,
      night: materials.deco?.kit.night,
      gardens: { material: leaves, tier: materials.deco?.tier ?? 'medium' },
    }, this.field);
    this.blockout.onFreedomTower = (frame) => this.towerLight.place(frame);
    this.blockout.onPamm = (base) => this.pammLight.place(base);
    materials.detail?.add(this.blockout.gardens, PAMM_LEAVES_RANGE);
    this.group.add(this.blockout.group);
    lummusMassing.set(this.group, { data, view: this.blockout });
    if (materials.deco) {
      // The towers' podiums: built tile by tile after the massing, which is then merged again without them.
      const blockout = this.blockout;
      this.podiums = new PodiumView(data, { kit: materials.deco.kit, tier: materials.deco.tier, ...(materials.deco.compile ? { compile: materials.deco.compile } : {}), ...(materials.detail ? { detail: materials.detail } : {}) }, this.field, { source: this.towers = new TableTowers(data, this.tables, undefined, (district) => this.districts.wants(district)), restale: (tile) => blockout.rebuild(tile) });
      blockout.setTakeover(this.podiums);
      this.group.add(this.podiums.group, this.podiums.shafts.group);
      if (typeof location !== 'undefined') {
        const params = new URLSearchParams(location.search);
        const swatches = import.meta.env.DEV && params.has('crownRow');
        if (swatches || params.get('at')?.trim().toLowerCase() === 'tower-kit') {
          const { kit, tier } = materials.deco;
          const owner = this.podiums;
          void import('./tower-demo').then(({ towerRow, crownRow }) => {
            if (owner !== this.podiums || !this.far) return;
            const meshes = swatches ? [crownRow(kit.night, owner.shafts.crown)] : towerRow(kit, tier);
            for (const mesh of meshes) {
              this.geometries.push(mesh.geometry);
              this.own(mesh.material);
              this.far.group.add(mesh);
            }
          });
        }
      }
    }
    if (destruction) {
      // (Its chunks stand on the ground the prediction's colliders do, whatever hill a test draws.)
      this.poly = new MiamiPolyView(data, massing, destruction, this.blockout, this.ground);
      this.group.add(this.poly.group);
    }
    this.districts.attach(data, this.tables);
    this.far = new MiamiFar(data, MIAMI_LANDS, this.field);
    this.group.add(this.far.group);
    return this.blockout;
  }

  private mesh(g: THREE.BufferGeometry, material: THREE.Material, name: string): void {
    this.geometries.push(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /**
   * Once a frame: builds on for about BUILD_MS (never all at once: the ground alone took 60-200 ms in one frame, the far
   * view ~250 ms), and picks the far squares to draw.
   */
  update(camera: THREE.PerspectiveCamera): void {
    // Cut buildings' meshes first, on their own budget: a hole that is there on the server should show.
    this.poly?.update(POLY_MS, camera.position.x, camera.position.z, camera.position.y);
    const start = performance.now();
    // (Nothing on the ground before its heights are in.)
    const ready = this.groundReady;
    if (this.job && ready && stepFor(this.job, BUILD_MS)) this.job = null;
    const left = () => Math.max(0, BUILD_MS - (performance.now() - start));
    // Then the blockout's tiles nearest the camera, then the far view (only seen past the far plane) with what's left.
    // Only the tiles out to the far plane and a margin (past it the far proxy draws Miami): F4 #1572.
    if (!this.job && this.blockout && left() > 0) this.blockout.update(camera.position.x, camera.position.z, left(), camera.far + MIAMI_VIEW_MARGIN);
    if (!this.job && this.podiums && left() > 0) this.podiums.update(camera.position.x, camera.position.z, left());
    if (!this.job && this.far && left() > 0) this.far.step(left());
    this.far?.update(camera);
    if (ready) this.districts.update(camera, left);
    // Tiles of a district that was not wanted when their massing was built got no towers: ask again now it is.
    if (this.towers && this.podiums) for (const name of this.districts.wantedNames) for (const key of this.towers.takeDeferred(name)) this.podiums.retile(key);
  }

  setNight(night: number): void {
    this.towerLight.night.value = night;
    this.pammLight.night.value = night;
    this.far?.setNight(night);
    this.districts.setNight(night);
  }

  dispose(): void {
    this.disposed = true;
    if (this.blockout) this.kit.detail?.remove(this.blockout.gardens);
    lummusMassing.delete(this.group);
    this.ambience.dispose();
    this.crowd?.dispose();
    this.group.removeFromParent();
    this.poly?.dispose();
    this.poly = null;
    this.podiums?.dispose();
    this.podiums = null;
    this.districts.dispose();
    void this.showRoads(false);
    void this.roads?.then((network) => network.dispose(), () => {});
    this.roads = null;
    this.tables.dispose();
    this.blockout?.dispose();
    this.blockout = null;
    this.far?.dispose();
    this.far = null;
    this.apron?.dispose();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}

/**
 * The bay's bed over the Miami bank's box, in BED_TILE squares (each its own mesh and bounds, so frustum culling and the
 * far plane leave out what's off screen: one mesh had a 5.4 km bounding sphere and was always drawn). One grid of
 * heights across them all, so the tiles meet without a seam; cells under land are left out (the slabs stand there).
 */
export function bedTiles(step = BED_STEP, tile = BED_TILE): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const job = bedBuild(step, tile);
  for (let r = job.next(); !r.done; r = job.next()) if (r.value) out.push(r.value);
  return out;
}

/** bedTiles a step at a time: each yield a tile's geometry, or nothing between a column of heights. */
export function* bedBuild(step = BED_STEP, tile = BED_TILE, lands: readonly Land[] = MIAMI_LANDS): Generator<THREE.BufferGeometry | undefined, void> {
  const b = MIAMI_BANK_BOUNDS;
  const ni = Math.ceil((b.east - b.west) / step) + 1;
  const nj = Math.ceil((b.south - b.north) / step) + 1;
  const at = (i: number) => Math.min(b.east, b.west + i * step);
  const atZ = (j: number) => Math.min(b.south, b.north + j * step);
  const ys = new Float32Array(ni * nj);
  const wet = new Uint8Array(ni * nj);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const y = seabedY(lands, at(i), atZ(j));
      // Under a slab the bed is let down out of the way (the slab and its seawall stand there).
      ys[i * nj + j] = Math.min(y, WATER_LEVEL - 0.6);
      wet[i * nj + j] = y < WATER_LEVEL - 0.3 ? 1 : 0;
    }
    yield;
  }
  // A sample on land takes the deepest of the water's within two steps: the bed runs on level under the seawall, not up
  // to just under the surface there (on a narrow water, the Miami River's 60 to 110 m, every cell has a land corner, and
  // the bed sloped up to 0.6 m under the water across it: the water drew as the shallows' bright turquoise).
  const under = Float32Array.from(ys);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      if (wet[i * nj + j]) continue;
      let deepest = Infinity;
      for (let r = 1; r <= 2 && deepest === Infinity; r++) {
        for (let a = Math.max(0, i - r); a <= Math.min(ni - 1, i + r); a++) {
          for (let b = Math.max(0, j - r); b <= Math.min(nj - 1, j + r); b++) if (wet[a * nj + b]) deepest = Math.min(deepest, ys[a * nj + b]!);
        }
      }
      if (deepest < Infinity) under[i * nj + j] = deepest;
    }
  }
  yield;
  const y = (i: number, j: number) => under[Math.min(ni - 1, Math.max(0, i)) * nj + Math.min(nj - 1, Math.max(0, j))]!;
  const per = Math.max(1, Math.round(tile / step));
  for (let ti = 0; ti < ni - 1; ti += per) {
    for (let tj = 0; tj < nj - 1; tj += per) {
      const [i1, j1] = [Math.min(ni - 1, ti + per), Math.min(nj - 1, tj + per)];
      const [w, h] = [i1 - ti + 1, j1 - tj + 1];
      const index: number[] = [];
      for (let i = ti; i < i1; i++) {
        for (let j = tj; j < j1; j++) {
          if (!wet[i * nj + j] && !wet[(i + 1) * nj + j] && !wet[(i + 1) * nj + j + 1] && !wet[i * nj + j + 1]) continue;
          const a = (i - ti) * h + (j - tj);
          const [bb, c, d] = [a + h, a + h + 1, a + 1];
          index.push(a, d, c, a, c, bb);
        }
      }
      if (!index.length) continue;
      const pos = new Float32Array(w * h * 3);
      const nor = new Float32Array(w * h * 3);
      const uv = new Float32Array(w * h * 2);
      for (let i = ti; i <= i1; i++) {
        for (let j = tj; j <= j1; j++) {
          const k = (i - ti) * h + (j - tj);
          const [x, z] = [at(i), atZ(j)];
          pos.set([x, y(i, j), z], k * 3);
          // The normal from the whole grid's heights (central differences), the same either side of a tile's edge.
          const [dx, dz] = [(y(i + 1, j) - y(i - 1, j)) / (2 * step), (y(i, j + 1) - y(i, j - 1)) / (2 * step)];
          const len = Math.hypot(dx, 1, dz);
          nor.set([-dx / len, 1 / len, -dz / len], k * 3);
          uv.set([x / 8, z / 8], k * 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(index);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      yield g;
    }
  }
}
