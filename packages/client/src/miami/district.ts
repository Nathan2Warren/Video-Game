import * as THREE from 'three/webgpu';
import type { StreetPoses } from '../props-view';
import type { BlockLayout, PropField, MiamiGroundField } from '@game/shared';
import type { MiamiDistrictChunk, MiamiTreeRecords } from '@game/shared/miami-tables';
import type { DistrictStreets } from './district-streets';
import type { ViewIndex } from './district-index';
import type { AssetLibrary } from '../assets';
import type { MiamiMaterials } from './miami-view';
import type { CrossingsView } from './crossings-view';
import type { HeroDistricts } from './hero-districts';
import { MiamiFurnitureView } from './furniture-view';
import type { LincolnView } from './lincoln-view';
import type { BayfrontParkView } from './bayfront-park-view';
import type { MarinaView } from './marina-view';
import type { StationsView } from './stations-view';
import type { MiamiCrowd } from './crowd';
import type { OceanDriveLife } from './ocean-drive-life';
import type { LummusView } from './lummus-view';
import type { OceanDriveStreetView } from './ocean-drive-street-view';
import type { OceanDriveCafesView } from './ocean-drive-cafes-view';
import type { RescueHqView } from './rescue-hq-view';
import { drain, stepFor } from './miami-ground';
import { MiamiLampsView } from './miami-lamps-view';
import type { MiamiTableLookup } from './miami-tables';
import { MiamiTreesView, type MiamiTreesOptions } from './miami-trees-view';

export interface DistrictOptions {
  root: THREE.Group;
  impacts?: { field: PropField; street: StreetPoses } | undefined;
  layout: BlockLayout;
  kit: MiamiMaterials;
  /** The ground it's drawn on (Miami's own, or `?groundtest`'s hill). */
  field: MiamiGroundField | null;
  /** The world session's live ground (the prediction world's solid posts stand on it), or null (tests: the datum). */
  ground?: MiamiGroundField | null;
  /** Resolves once every ground tile is in: the solid posts wait for it (nothing is made on a tile still waiting). */
  groundIn?: Promise<void>;
  assets: AssetLibrary | null;
  crowd?: MiamiCrowd | null;
  trees: MiamiTreesOptions;
  lampNear: number;
  lookup: MiamiTableLookup;
  /** Which district owns each tile (the stream's index), or none yet: the river and canal bridges go by it (district-roads.ts). */
  owners?: ViewIndex | null;
}

export interface DistrictPlan {
  id: MiamiDistrictChunk;
  /** Hard surfaces in world metres where decorative planting would grow through the paving. */
  pavedAt?: (x: number, z: number) => boolean;
  /** These wells follow the raised panels, not the surface underneath. */
  raisedWalkAt?: (x: number, z: number) => boolean;
  /** Installed once the street records and ground tiles are ready. The district owns both resources. */
  streetPaint?: (field: MiamiGroundField | null, trees?: MiamiTreeRecords) => THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  palmLights?: typeof import('./ocean-drive-palms').oceanDrivePalms;
  /** Model ids used by this district, in addition to the shared tree kit. */
  models: readonly string[];
  build: (district: District) => Generator<void, void>;
}

/** A district owns its camera-dependent resources. The stream owns shared street records. */
export class District {
  readonly group = new THREE.Group();
  furniture: MiamiFurnitureView | null = null;
  heroes: HeroDistricts | null = null;
  lamps: MiamiLampsView | null = null;
  trees: MiamiTreesView | null = null;
  stations: StationsView | null = null;
  life: OceanDriveLife | null = null;
  lummus: LummusView | null = null;
  oceanDrive: OceanDriveStreetView | null = null;
  cafes: OceanDriveCafesView | null = null;
  rescue: RescueHqView | null = null;
  lincoln: LincolnView | null = null;
  park: BayfrontParkView | null = null;
  marina: MarinaView | null = null;
  roads: CrossingsView | null = null;
  deck: THREE.Material | null = null;
  private streetPaint?: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private jobs: Generator<void, void>[] = [];
  private pending = 0;
  private disposed = false;
  private night = 0;

  constructor(readonly plan: DistrictPlan, readonly options: DistrictOptions, readonly streets: DistrictStreets) {
    this.group.name = 'miami-' + plan.id;
    options.root.add(this.group);
    this.jobs.push(plan.build(this));
  }

  addStreets(): void {
    this.track(this.streets.ready.then(() => {
      if (!this.disposed) this.jobs.push(this.buildStreets());
    }));
  }

  track(work: Promise<void>): void {
    this.pending++;
    void work.catch((e: unknown) => {
      if (!this.disposed) console.warn('Miami district', this.plan.id, e);
    }).finally(() => this.pending--);
  }

  private *buildStreets(): Generator<void, void> {
    const { lamps, trees, furniture } = this.streets;
    if (this.plan.streetPaint) {
      this.streetPaint = this.plan.streetPaint(this.options.field, trees);
      this.group.add(this.streetPaint);
      yield;
    }
    if (furniture && furniture.x.length > 0) {
      this.furniture = new MiamiFurnitureView(furniture, this.options.field, this.options.assets, this.options.trees.profile);
      this.group.add(this.furniture.group);
      this.furniture.setNight(this.night);
      yield;
    }
    if (lamps) {
      this.lamps = new MiamiLampsView(lamps, this.options.field, { near: this.options.lampNear });
      this.group.add(this.lamps.group);
      this.lamps.setNight(this.night);
      yield;
    }
    if (trees) {
      this.trees = new MiamiTreesView(trees, this.options.field, this.options.trees, this.plan);
      this.trees.setNight(this.night);
      this.group.add(this.trees.group);
      this.track(this.trees.ready);
    }
  }

  get building(): boolean { return this.pending > 0 || this.jobs.length > 0; }

  buildAll(): boolean {
    for (const job of this.jobs) drain(job);
    this.jobs.length = 0;
    this.heroes?.buildAll();
    this.setNight(this.night);
    return !this.building;
  }

  update(camera: THREE.PerspectiveCamera, left: () => number): void {
    while (this.jobs.length && left() > 0) {
      // Rotate the queue so a long causeway never holds up nearby posts or trees.
      const job = this.jobs.shift()!;
      if (!stepFor(job, Math.min(1, left()))) this.jobs.push(job);
      else this.setNight(this.night);
    }
    this.heroes?.update(camera.position.x, camera.position.z);
    const street = this.plan.id === 'south-beach' ? this.options.impacts?.street : undefined;
    this.furniture?.update(camera.position.x, camera.position.z, street);
    this.lincoln?.update(camera);
    this.park?.update(camera);
    this.marina?.update(camera);
    this.lamps?.update(camera.position.x, camera.position.z, street);
    this.trees?.update(camera);
    this.stations?.update(camera.position);
    this.lummus?.update(camera.position, this.streets.trees);
    this.cafes?.update(camera.position, street);
  }

  setNight(value: number): void {
    this.night = value;
    this.furniture?.setNight(value);
    this.lamps?.setNight(value);
    this.trees?.setNight(value);
    this.roads?.setNight(value);
    this.lincoln?.setNight(value);
    this.park?.setNight(value);
    this.marina?.setNight(value);
    this.rescue?.setNight(value);
    this.lummus?.setNight(value);
    this.cafes?.setNight(value);
    if (this.life) this.life.night = value;
  }

  dispose(): void {
    this.disposed = true;
    this.jobs.length = 0;
    this.group.removeFromParent();
    this.group.clear();
    this.furniture?.dispose();
    this.heroes?.dispose();
    this.lamps?.dispose();
    this.trees?.dispose();
    this.roads?.dispose();
    this.lincoln?.dispose();
    this.park?.dispose();
    this.marina?.dispose();
    this.deck?.dispose();
    this.streetPaint?.geometry.dispose();
    this.streetPaint?.material.dispose();
    this.stations?.dispose();
    this.rescue?.dispose();
    this.lummus?.dispose();
    this.oceanDrive?.dispose();
    this.cafes?.dispose();
    if (this.life) {
      if (this.options.crowd?.life === this.life) this.options.crowd.life = null;
      this.life.props.dispose();
    }
  }
}
