import * as THREE from 'three/webgpu';
import { miamiGroundY, type MiamiGroundField, type PedSnapshot } from '@game/shared';
import { BEACH_NIGHT, oceanParties, runnerAt, type OceanGame, type OceanParty, type OceanPerson } from '@game/shared/miami-ocean-life';
import type { StreetPoses } from '../props-view';
import type { Dye } from '../outfit-dye';
import { pedStyle } from '../ped-style';
import type { ViewShadowTest } from '../shadow-casters';
import type { CrowdMesh } from './crowd-mesh';
import { OceanDriveProps } from './ocean-drive-props';

interface Actor extends OceanPerson {
  model: string;
  dye: Dye;
  frame: number;
}

interface Party extends OceanParty {
  broken: boolean;
  distance: number;
  centre: THREE.Vector3;
  people: Actor[];
}

/** One unit of time per pass. The same clock drives the hands and the ball. */
export function rallyBall(game: OceanGame, time: number, out: THREE.Vector3): THREE.Vector3 {
  const step = Math.floor(time), t = time - step;
  const a = game.contacts[step % 4]!, b = game.contacts[(step + 1) % 4]!;
  const lift = 4.905 * game.interval ** 2 * t * (1 - t);
  return out.set(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y) + lift, a.z + t * (b.z - a.z));
}

/** Placed once with South Beach's furniture, picked as whole tables and games
 * after the networked pedestrians have taken their places in the Miami batch. */
export class OceanDriveLife {
  readonly props: OceanDriveProps;
  readonly dyes = new Map<number, Dye>();
  /** Only the last rendered sample can seed a fall. No per-frame bone work for the crowd. */
  readonly drawn = new Map<number, Actor>();
  private readonly active = new Set<number>();
  private readonly parties: Party[] = [];
  private readonly visible: Party[] = [];
  private readonly ball = new THREE.Vector3();
  night = 0;

  constructor(private readonly field: MiamiGroundField | null, limit: number, private readonly street?: StreetPoses) {
    this.props = new OceanDriveProps(limit);
    this.parties = oceanParties((x, z) => miamiGroundY(x, z, field)).map(group => ({
      ...group,
      distance: 0, broken: false,
      centre: new THREE.Vector3().copy(group.centre),
      people: group.people.map(a => {
        const model = 'characters/civilian-' + a.body;
        const dye = a.uniform ? { first: a.uniform, second: '#202438', hair: null, hat: null } : pedStyle(a.seed, model, false, 'beach').dye;
        this.dyes.set(a.id, dye);
        return { ...a, model, dye, frame: 0 };
      }),
    }));
  }

  // A fleeing, struck or playing pedestrian is drawn by PedestriansView in place of their usual animation.
  private readonly displaced = new Set<number>();
  sync(ids: ReadonlySet<number>, nearby: readonly { p: PedSnapshot }[]): void {
    this.displaced.clear();
    this.active.clear();
    // Someone can run beyond the camera's draw range while their original chair is still visible.
    for (const id of ids) if (this.dyes.has(id)) this.displaced.add(id);
    for (const { p } of nearby) {
      if (p.act && !p.down && !p.cower && p.health > 0 && this.displaced.delete(p.id)) this.active.add(p.id);
    }
  }

  /** Local contact prediction can beat the snapshot. Draw only the live rig in that case. */
  replace(id: number): void {
    this.displaced.add(id);
  }

  /** Leave the instance visible if its replacement is still loading. */
  retain(id: number): void {
    this.displaced.delete(id);
  }

  prepare(camera: THREE.Vector3, frustum: ViewShadowTest, range: number, seconds: number): boolean {
    this.visible.length = 0;
    const down = this.street?.poses;
    for (const p of this.parties) {
      if (p.daylight && this.night > BEACH_NIGHT) continue;
      if (p.run !== undefined) {
        const { x, z, yaw } = runnerAt(p.run, seconds);
        const y = miamiGroundY(x, z, this.field) + .035;
        Object.assign(p.people[0]!, { x, y, z, yaw });
        p.centre.set(x, y + 1, z);
      }
      p.distance = p.centre.distanceToSquared(camera);
      if (p.distance >= range ** 2 || !frustum.inView(p.centre, p.game ? 8 : 2.4)) continue;
      p.broken = !!down?.size && !!p.supports?.some(id => down.has(id));
      // Predicted furniture movement often arrives before the people react.
      if (p.broken && !p.people.some(a => this.active.has(a.id) || this.drawn.has(a.id))) continue;
      this.visible.push(p);
    }
    this.visible.sort((a, b) => a.distance - b.distance);
    return this.visible.length > 0;
  }

  draw(mesh: CrowdMesh, slots: ReadonlyMap<string, number>, remaining: number, seconds: number): void {
    // During a rolling deploy the previous manifest can still be in a tab.
    if (!mesh.batch.loops['rocketbox/male']?.eat) return;
    for (const p of this.visible) {
      let needed = 0;
      for (const a of p.people) if (!this.displaced.has(a.id)) needed++;
      if (!needed || needed > remaining) continue;
      remaining -= needed;
      const game = p.game;
      const time = game ? ((seconds / game.interval + game.start) % 4 + 4) % 4 : 0;
      if (game && needed === p.people.length) {
        const b = rallyBall(game, time, this.ball);
        this.props.put('ball', b.x, b.y, b.z, seconds * 1.8, seconds * 5);
      }
      for (let i = 0; i < p.people.length; i++) {
        const a = p.people[i]!;
        if (this.displaced.has(a.id)) continue;
        const slot = slots.get(a.model)!;
        const loop = mesh.batch.loops[mesh.batch.looks[slot]!.rig]![a.act]!;
        // Hold the ready pose between contacts, including across the loop seam.
        const phase = game ? THREE.MathUtils.clamp(.5 + ((time - i + 6) % 4 - 2) * game.interval / loop.duration, 0, 1) :
          ((seconds * a.rate + a.offset) % loop.duration + loop.duration) % loop.duration / loop.duration;
        const frame = phase * loop.count;
        let yaw = a.yaw;
        if (game) {
          // Follow the play between hits. Square up to the fixed contact
          // during the last half second so hands still meet the ball.
          const turn = Math.atan2(a.x - this.ball.x, a.z - this.ball.z) - yaw;
          const track = THREE.MathUtils.smoothstep(Math.abs(phase - .5), .14, .5);
          yaw += track * THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -.65, .65);
        }
        a.frame = loop.first + frame;
        mesh.add(slot, a.frame, a.x, a.y, a.z, yaw, a.dye);
        if (a.act === 'eat' || a.act === 'jog' || a.act === 'serveTable') this.drawn.set(a.id, a);
        if (p.distance > 32 ** 2) continue;
        if (a.act !== 'sit') {
          const lift = a.meal || a.act === 'serveTable' ? .055 : .022;
          this.props.put('contact', a.x, (a.floor ?? a.y) + lift, a.z, yaw);
        }
        if (p.broken) continue;
        if (a.meal) this.props.put('lunch', a.meal.x, a.meal.y, a.meal.z, a.yaw);
        const grips = loop.grips;
        if (!grips) continue;
        const stride = a.act === 'press' ? 6 : 3;
        const f = Math.floor(frame), c = Math.cos(a.yaw), s = Math.sin(a.yaw);
        const sample = (n: number) => THREE.MathUtils.lerp(grips[f * stride + n]!, grips[(f + 1) * stride + n]!, frame - f);
        for (let j = 0; j < stride; j += 3) {
          const dx = sample(j), dz = sample(j + 2);
          this.props.put(a.act === 'eat' ? 'bite' : a.act === 'press' ? 'weight' : 'tray',
            a.x + c * dx + s * dz, a.y + sample(j + 1), a.z - s * dx + c * dz, a.yaw);
        }
      }
      if (!remaining) break;
    }
  }
}
