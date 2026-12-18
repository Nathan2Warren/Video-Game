import sludge from './mire-sludge.svg?inline';
import * as THREE from 'three/webgpu';
import {
  infectedInput, mireInput, MAX_INFECTED_ZONES, HORDE_CAP, ZOMBIE_STOMP_RADIUS, type InfectedRole, type InfectedStateMessage,
  type InfectedStrain, type InfectedZone, type InputCommand, type PedSnapshot,
} from '@game/shared';
import { ACCENTS, InfectedOutfits, type InfectedFit } from './infected-outfits';

const WARNINGS: Partial<Record<InfectedStrain, string>> = {
  vault: 'Vault · Leap incoming', bloom: 'Bloom · Burst incoming', seep: 'Seep · Leave the ring',
  hitch: 'Hitch · Incoming latch', ram: 'Ram · Sidestep the charge', reeler: 'Reeler · Incoming pull',
  brute: 'Brute · Leave the orange ring',
};
const HOLDS: Partial<Record<InfectedRole['action'], string>> = {
  pin: 'Pinned by Vault', ride: 'Hitch is steering you', carry: 'Ram is carrying you', pull: 'Reeler is pulling you',
};
const ZONES: Record<InfectedZone['kind'], number> = {
  warning: 0xff693d, bloom: ACCENTS.bloom, seep: ACCENTS.seep, rattle: 0xffb254, mire: 0xb9dc37,
};

function activeHold(state: InfectedStateMessage, player: number, tick: number): InfectedRole | undefined {
  return state.infected.find((r) => r.victim === player && r.until > tick && HOLDS[r.action]);
}

/** Prediction follows the same short hold as the room. A windup targeting us must never move us. */
export function heldInput(state: InfectedStateMessage, player: number, tick: number, input: InputCommand): InputCommand {
  const role = activeHold(state, player, tick);
  if (role) return infectedInput(input, role, tick);
  return slimed(state, player, tick) ? mireInput(input) : input;
}

function slimed(state: InfectedStateMessage, player: number, tick: number): boolean {
  return state.marks.some(m => m.id === player && m.kind === 'mire' && m.end > tick);
}

/** Keep a grab legible through overlapping effects and show only the local player's warning. */
export function threat(state: InfectedStateMessage, player: number, tick: number): string {
  if (!player) return '';
  const hold = activeHold(state, player, tick);
  if (hold) return HOLDS[hold.action]!;
  if (state.infected.some(r => r.victim === player && r.until > tick && r.strain === 'brute' && r.action === 'call')) {
    return 'Siege Brute · Leave the red ring';
  }
  const attack = state.infected.find((r) => r.victim === player && r.until > tick && r.action === 'windup');
  if (attack) return WARNINGS[attack.strain] ?? '';
  const mark = state.marks.find((m) => m.id === player && m.end > tick);
  return mark ? mark.kind === 'bloom' ? 'Bloom marked you for the horde' : 'Mire sludge · Slowed 35%' : '';
}

function layer(geometry: THREE.BufferGeometry, capacity: number, opacity: number): THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial> {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false, opacity }), capacity);
  mesh.frustumCulled = mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return mesh;
}

type Point = Pick<THREE.Vector3, 'x' | 'y' | 'z'>;
const UP = new THREE.Vector3(0, 1, 0);

/** Fixed-size batches reused across waves. The server supplies the footprint and expiry of each effect. */
export class InfectedSignals {
  private readonly outfits: InfectedOutfits;
  private readonly rings = layer(new THREE.RingGeometry(0.95, 1, 48).rotateX(-Math.PI / 2), MAX_INFECTED_ZONES * 2 + HORDE_CAP, 0.94);
  private readonly pools = layer(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), MAX_INFECTED_ZONES, 0.36);
  private readonly cords = layer(new THREE.CylinderGeometry(0.023, 0.023, 1, 6), HORDE_CAP, 0.96);
  private readonly batches = [this.rings, this.pools, this.cords];
  private readonly tint = new THREE.Color();
  private readonly matrix = new THREE.Matrix4();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(parent: THREE.Object3D, wounds = true) {
    this.outfits = new InfectedOutfits(parent, wounds);
    parent.add(...this.batches);
  }

  private stamp(mesh: THREE.InstancedMesh, colour: number, p: Point, radius: number): void {
    mesh.setMatrixAt(mesh.count, this.matrix.makeScale(radius, 1, radius).setPosition(p.x, p.y + 0.065, p.z));
    mesh.setColorAt(mesh.count++, this.tint.setHex(colour));
  }

  private cord(p: Point, target: Point): void {
    this.axis.set(target.x - p.x, target.y - p.y - 0.3, target.z - p.z);
    const length = this.axis.length();
    if (!length) return;
    this.turn.setFromUnitVectors(UP, this.axis.normalize());
    this.matrix.makeRotationFromQuaternion(this.turn).scale(this.axis.set(1, length, 1));
    this.matrix.setPosition((p.x + target.x) / 2, (p.y + target.y) / 2 + 1.25, (p.z + target.z) / 2);
    this.cords.setMatrixAt(this.cords.count, this.matrix);
    this.cords.setColorAt(this.cords.count++, this.tint.setHex(ACCENTS.reeler));
  }

  frame(state: InfectedStateMessage | null, tick: number, peds: readonly PedSnapshot[], fit: (id: number) => InfectedFit | null, locate: (id: number) => Point | null, reduced: boolean): void {
    for (const mesh of this.batches) mesh.count = 0;
    this.outfits.begin();
    if (state) {
      for (const zone of state.zones) {
        if (tick >= zone.end || tick < zone.start) continue;
        // The boss uses the same fixed footprint as its stomp, but centered on the target.
        const siege = zone.kind === 'warning' && zone.r === ZOMBIE_STOMP_RADIUS &&
          state.infected.some(r => r.strain === 'brute' && r.action === 'call' && r.until === zone.end);
        const colour = siege ? 0xff1741 : ZONES[zone.kind];
        this.stamp(this.rings, colour, zone, zone.r);
        if (zone.kind === 'seep' || zone.kind === 'warning' || zone.kind === 'mire') this.stamp(this.pools, colour, zone, zone.r);
        if (!reduced && zone.kind !== 'seep') {
          const t = (tick - zone.start) / (zone.end - zone.start);
          this.stamp(this.rings, colour, zone, zone.r * (zone.kind === 'warning' && !siege ? 1 - t : t));
        }
      }
      for (const r of state.infected) {
        const actor = fit(r.id);
        if (actor) this.outfits.dress(r.strain, actor);
        if (r.until <= tick || r.strain === 'brute' || (r.action !== 'windup' && r.action !== 'rage' && r.action !== 'pull')) continue;
        // Warn at the snapshot position even on a phone still waiting for the model.
        const p = peds.find((ped) => ped.id === r.id);
        if (!p || p.health <= 0 || p.down) continue;
        if (r.action === 'pull') {
          const victim = locate(r.victim);
          if (victim) this.cord(p, victim);
        } else {
          this.stamp(this.rings, r.action === 'rage' ? 0xff4936 : ACCENTS[r.strain], p, 0.67);
        }
      }
    }
    this.outfits.end();
    for (const mesh of this.batches) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.outfits.dispose();
    for (const m of this.batches) {
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
  }
}

/** This view is only created once a survival room has a special infected. */
export class InfectedView {
  private readonly signals: InfectedSignals;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly splatter = document.createElement('div');
  private readonly alert = document.createElement('div');
  state: InfectedStateMessage | null = null;
  get warning(): boolean { return !this.alert.hidden; }

  constructor(parent: THREE.Object3D, private readonly fit: (id: number) => InfectedFit | null, private readonly locate: (id: number) => Point | null, wounds = true) {
    this.signals = new InfectedSignals(parent, wounds);
    this.alert.setAttribute('role', 'alert');
    this.alert.className = 'infected-warning';
    this.alert.style.cssText = 'position:fixed;left:50%;top:64%;transform:translate(-50%,-50%);width:max-content;max-width:80vw;z-index:21;pointer-events:none;color:#fff5e4;background:rgba(45,9,12,.91);border-left:4px solid #ff8150;padding:7px 12px;text-align:center;font:700 14px system-ui,sans-serif';
    this.alert.hidden = true;
    this.splatter.className = 'mire-sludge';
    this.splatter.setAttribute('aria-hidden', 'true');
    this.splatter.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:4;background:url("${sludge}") center/100% 100% no-repeat`;
    this.splatter.hidden = true;
    document.body.append(this.splatter, this.alert);
  }

  frame(tick: number, player: number, peds: readonly PedSnapshot[]): void {
    this.signals.frame(this.state, tick, peds, this.fit, this.locate, this.reduced.matches);
    const hit = !!player && !!this.state && slimed(this.state, player, tick);
    if (hit === this.splatter.hidden) this.splatter.hidden = !hit;
    const text = this.state ? threat(this.state, player, tick) : '';
    if (this.alert.textContent === text) return;
    this.alert.hidden = !text;
    this.alert.textContent = text;
  }

  dispose(): void {
    this.splatter.remove();
    this.alert.remove();
    this.signals.dispose();
  }
}
