import { isOceanPed } from '@game/shared/ocean-ids';
import * as THREE from 'three/webgpu';
import { inMiamiExtent, LUCERO_BODIES, LUCERO_LOOK, PartyAct, PED_HEALTH, TICK_HZ, type PedSnapshot } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { partyClip, personal } from '../party-pose';
import { CAST_ORDER, PED_CAST, streetCast } from '../ped-cast';
import { pedStyle, type PedSetting, type PedStyle } from '../ped-style';
import type { QualityProfile } from '../quality';
import { ViewShadowTest } from '../shadow-casters';
import type { CrowdLoop } from './crowd-format';
import type { OceanDriveLife } from './ocean-drive-life';
import { CrowdMesh } from './crowd-mesh';

/** New arrivals use the nominal radius. Subsequent transitions have a 2m dead band. */
export function useSkin(distance: number, radius: number, previous?: boolean): boolean {
  return distance <= radius + (previous === undefined ? 0 : previous ? 1 : -1);
}

export function loopTime(loop: CrowdLoop, seconds: number) {
  const time = ((seconds % loop.duration) + loop.duration) % loop.duration;
  return { time, frame: loop.first + time / loop.duration * loop.count };
}

export function testCount(value: string | null): number {
  return value && /^\d+$/.test(value) ? Math.min(300, Number(value)) : 0;
}

/** A fixed fan in front of the first camera, in the same spirit as crowdSample.
 * Only passed to PedestrianView. Never add test people to a snapshot or to gameplay. */
export function testPeople(camera: THREE.Camera, count: number, floor: (x: number, z: number) => number): PedSnapshot[] {
  const f = camera.getWorldDirection(new THREE.Vector3());
  f.y = 0;
  f.normalize();
  return Array.from({ length: count }, (_, i) => {
    const id = 1000000 + i;
    const row = Math.floor(i / 12);
    const lateral = count === 1 ? 0 : (i % 12 - 5.5) * 1.05 + personal(id, 17) * .65 - .325;
    const depth = count === 1 ? 25 : 11 + row * 1.43 + personal(id, 19) * .65;
    const x = camera.position.x + f.x * depth - f.z * lateral;
    const z = camera.position.z + f.z * depth + f.x * lateral;
    return { x, y: floor(x, z), z, yaw: Math.atan2(f.x, f.z) + (personal(id, 8) - .5) * 2.5, id,
      look: CAST_ORDER[i % CAST_ORDER.length]!, health: PED_HEALTH, down: false, running: false };
  });
}

interface Person {
  slot: number;
  style: PedStyle | undefined;
  position: THREE.Vector3;
  yaw: number;
  movingUntil: number;
  skinned?: boolean;
  clip: string;
  time: number;
  frame: number;
}

/** Owned and released by the lazy Miami view, including in-flight loads. A Miami
 * visit with no actual candidates pays no GPU or download cost for the batch. */
export class MiamiCrowd {
  life: OceanDriveLife | null = null;
  lifeEnabled = true;
  private showLife = false;
  private controller?: AbortController;
  private batch?: CrowdMesh;
  private readonly slots = new Map<string, number>();
  private readonly people = new Map<number, Person>();
  private readonly frustum = new ViewShadowTest();
  private readonly centre = new THREE.Vector3();
  private sample?: PedSnapshot[];
  readonly ids: number[] = [];
  private used = 0;
  private readonly url: string | null;
  private readonly count: number;

  constructor(assets: Pick<AssetLibrary, 'crowdUrl'>, private profile: QualityProfile, flag: string | null) {
    this.count = testCount(flag);
    this.url = assets.crowdUrl(profile.tier === 'low' ? 'crowd/low' : 'crowd/medium');
  }

  input(snapshot: readonly PedSnapshot[], camera: THREE.Camera, floor: (x: number, z: number) => number) {
    if (!this.count || !inMiamiExtent(camera.position)) return snapshot;
    this.sample ??= testPeople(camera, this.count, floor);
    return snapshot.concat(this.sample);
  }

  async load(parent: THREE.Group): Promise<void> {
    const url = this.url;
    if (!url || this.controller) return;
    const controller = this.controller = new AbortController();
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok || !res.body) throw new Error(`Crowd batch HTTP ${res.status}`);
      const buffer = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if (controller.signal.aborted) return;
      const batch = this.batch = new CrowdMesh(buffer, this.profile.crowd.limit);
      batch.batch.looks.forEach((look, index) => this.slots.set(look.model, index));
      batch.mesh.castShadow = this.profile.cardShadows;
      parent.add(batch.mesh);
    } catch (error) {
      if (!controller.signal.aborted) console.warn('Crowd unavailable, keeping skinned limits', error);
    }
  }

  begin(camera: THREE.Camera, parent: THREE.Group, ids: Set<number>, nearby: readonly { p: PedSnapshot }[], range: number, seconds: number): boolean {
    this.ids.length = this.used = 0;
    if (this.batch) {
      this.batch.mesh.visible = false;
      this.batch.mesh.count = 0;
    }
    for (const id of this.people.keys()) if (!ids.has(id)) this.people.delete(id);
    this.showLife = false;
    this.life?.props.clear();
    if (!this.url || !inMiamiExtent(camera.position)) return false;
    this.frustum.setCamera(camera);
    this.life?.sync(ids, nearby);
    this.showLife = !this.count && this.lifeEnabled && !!this.life?.prepare(camera.position, this.frustum, range, seconds);
    if (!this.showLife && !ids.size) return false;
    if (!this.controller && (this.showLife || nearby.some(({ p }) => inMiamiExtent(p) && (p.look < PED_CAST.length || LUCERO_BODIES[p.look - LUCERO_LOOK])))) {
      void this.load(parent);
    }
    return true;
  }

  /** Calm locals keep the same baked poses and props on both sides of the activation radius. */
  staged(p: PedSnapshot): boolean {
    return !!this.batch?.batch.loops['rocketbox/male']?.eat && this.lifeEnabled && !!this.life && !this.count && isOceanPed(p.id) && !!p.act && !p.down && !p.cower && p.health > 0;
  }

  /** A handful of nearby rigs wait behind the instances. Leave distant actors entirely batched. */
  prepareImpact(id: number, distance: number, held: boolean): boolean {
    return !!this.life?.drawn.has(id) && useSkin(distance, Math.min(16, this.profile.crowd.distance), held);
  }

  /** Give a loading actor's reserved draw back to their existing instance. */
  retain(id: number): void {
    this.life!.retain(id);
    this.used--;
  }

  poseForImpact(model: THREE.Object3D, frame: number): void {
    this.batch?.pose(model, frame);
  }

  inView(p: PedSnapshot): boolean {
    return this.frustum.inView(this.centre.set(p.x, p.y + 1, p.z), 1.5);
  }

  supports(p: PedSnapshot): boolean {
    return !p.down && p.health > 0 && p.act !== PartyAct.Swim && p.act !== PartyAct.Pole &&
      inMiamiExtent(p) && (p.look < PED_CAST.length || !!LUCERO_BODIES[p.look - LUCERO_LOOK]);
  }

  /** Officers, downed bodies and other special rigs also occupy a place. */
  reserve(): boolean {
    if (this.used >= this.profile.crowd.limit) return false;
    this.used++;
    return true;
  }

  /** Called in drawRank order. A special gameplay pose takes its normal skinned path. */
  choose(p: PedSnapshot, d: number, room: boolean, size: number, tick: number, idle: string,
    setting?: (x: number, z: number) => PedSetting): 'rig' | 'tier' | 'skip' | null {
    if (!this.batch) return null;
    const dye = this.life?.dyes.get(p.id);
    const street = p.look < PED_CAST.length ? (dye ? PED_CAST[p.look] : streetCast(p.look, size)) : null;
    const model = street?.model ?? LUCERO_BODIES[p.look - LUCERO_LOOK]?.model;
    const slot = model && this.slots.get(model);
    if (typeof slot !== 'number') return null;
    if (!this.reserve()) return 'skip';
    let person = this.people.get(p.id);
    if (!person || person.slot !== slot) {
      const style = dye ? { dye, hat: 0, eyes: 0, extras: 0 } : street && setting ? pedStyle(p.id, street.model, street.clips === 'rocketbox/female', setting(p.x, p.z)) : undefined;
      this.people.set(p.id, person = { slot, style, position: new THREE.Vector3(p.x, p.y, p.z), yaw: p.yaw, movingUntil: -1, clip: '', frame: 0, time: 0 });
    }
    if (Math.hypot(p.x - person.position.x, p.z - person.position.z) > .002) person.movingUntil = tick + TICK_HZ * .15;
    const seconds = tick / TICK_HZ;
    const party = p.act ? partyClip(p.act, p.id, seconds, p.x, p.z) : null;
    const clip = p.cower ? 'cowerHold' : p.running ? 'jog' : party ?? (tick < person.movingUntil ? 'walk' : idle);
    const batch = this.batch.batch;
    const loop = batch.loops[batch.looks[slot]!.rig]![clip]!;
    const rate = party ? .92 + personal(p.id, 13) * .16 : 1;
    const { time, frame } = loopTime(loop, seconds * rate + personal(p.id, 7) * 10);
    person.frame = frame;
    person.clip = clip;
    person.time = time;
    person.skinned = room && useSkin(d, this.profile.crowd.distance, person.skinned);
    if (person.skinned) {
      person.position.set(p.x, p.y, p.z);
      return 'rig';
    }
    this.draw(p, person);
    return 'tier';
  }

  pose(id: number): Person | undefined { return this.people.get(id); }

  /** Body-attached effects follow the displayed snapshot while no rig is visible. */
  instance(id: number): Pick<Person, 'position' | 'yaw'> | undefined {
    return this.ids.includes(id) ? this.people.get(id) : undefined;
  }

  draw(p: PedSnapshot, person: Person): void {
    person.position.set(p.x, p.y, p.z);
    person.yaw = p.yaw;
    this.batch!.add(person.slot, person.frame, p.x, p.y, p.z, p.yaw, person.style?.dye);
    this.ids.push(p.id);
  }

  finish(camera: THREE.Vector3, range: number, seconds: number): void {
    if (!this.batch) return;
    this.life?.drawn.clear();
    if (this.showLife) this.life?.draw(this.batch, this.slots, this.profile.crowd.limit - this.used, seconds);
    this.batch.finish(camera, range);
  }

  dispose(): void {
    this.controller?.abort();
    this.batch?.dispose();
    this.people.clear();
    this.ids.length = 0;
  }
}
