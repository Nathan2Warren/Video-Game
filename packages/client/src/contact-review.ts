import * as THREE from 'three/webgpu';
import { CHEETAH } from '@game/shared';
import { BodyContacts, enableContact } from './damage-contacts';
import type { BloodTransfer } from './blood-transfer';
import type { DamageReceiver } from './damage-receiver';
import { Gore, type GorePolicy } from './gore';
import type { ReviewStage } from './review-stage';
import type { Rig } from './ragdoll/rig';
import type { Wounds } from './wounds';

interface Actor { key: string; id: number; rig: Rig; root: THREE.Group; dead: boolean; crawling: boolean; wash: number }
const fixed: DamageReceiver = { material: 'concrete', owner: 'stage', generation: 0, localToWorld: null };

/** Review fixtures supply known contacts, using the same pool layer, receiver lookup and travel integrator as play. */
export class ContactReview {
  readonly gore: Gore;
  readonly transfer: BloodTransfer;
  private body = new BodyContacts();
  private door = new THREE.Group();
  private pane: THREE.Mesh;
  private paint: THREE.Mesh;
  private at = new THREE.Vector3();
  private mode = '';
  private time = 0;
  private issued = false;

  constructor(scene: THREE.Scene, policy: GorePolicy, private stage: ReviewStage, private actors: Actor[]) {
    const gore = this.gore = new Gore(policy.profile!, (x, y, z, _dx, dy, _dz, max) => {
      if (dy !== -1) return null;
      const hit = stage.ground(x, y, z, max);
      return hit && { ...hit, t: y - hit.y };
    }, true);
    this.transfer = enableContact(gore, policy, () => fixed)!;
    const slab = (width: number, height: number, y: number, color: number) => {
      const object = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.044), new THREE.MeshStandardMaterial({ color, roughness: 0.36 }));
      object.position.y = y;
      this.door.add(object);
      return object;
    };
    this.paint = slab(1.35, 0.79, 0.48, 0xd5cdbb);
    this.pane = slab(1.25, 0.54, 1.15, 0x84b2c5);
    Object.assign(this.pane.material, { transparent: true, opacity: 0.38, depthWrite: false });
    for (const x of [-0.652, 0.652]) slab(0.046, 0.56, 1.15, 0x253339).position.x = x;
    slab(1.354, 0.052, 1.44, 0x253339).position.z = 0.006;
    slab(1.354, 0.04, 0.86, 0x253339).position.z = 0.006;
    slab(0.19, 0.053, 0.73, 0x253339).position.set(-0.45, 0.73, 0.044);
    this.door.visible = false;
    scene.add(this.door, gore.group);
  }

  get panelActive() { return this.mode === 'panel' || this.mode === 'paint'; }
  get carZ() { return Math.min(6.45, -4.6 + this.time * 2.65); }
  get active() { return this.mode; }
  get walking() { return this.mode === 'steps' && this.time < 4.2; }

  start(mode: string) {
    this.mode = mode;
    this.time = 0;
    this.issued = false;
    this.gore.reset();
    this.pane.visible = true;
    this.door.visible = this.panelActive;
    this.door.rotation.y = 0;
    this.door.position.set(0, 0, 0.55);
    for (const a of this.actors) {
      a.root.visible = mode !== 'tires';
      if (mode === 'steps') a.root.position.z = -2.6;
    }
    if (mode === 'tires') void this.stage.support('tires');
    if (mode === 'steps' || mode === 'tires' || mode === 'overlap') {
      const x = mode === 'tires' ? CHEETAH.track / 2 : mode === 'steps' ? 0.434 : 0.18;
      const z = mode === 'overlap' ? 0.5 : -2.18;
      // Seed normal settled pools, then start playback at a known spread.
      const seeds = [-x, x].map((x, i) => ({ key: 'review' + i, x, y: 0.01, z }));
      this.gore.update(0, seeds);
      this.gore.update(10, seeds);
    }
  }

  shatter() {
    this.pane.visible = false;
    this.transfer.panels.remove('pane');
    this.transfer.redraw();
  }

  advance(dt: number) {
    this.time += dt;
    if (this.mode === 'steps') for (const a of this.actors) a.root.position.z = -2.6 + Math.min(4.2, this.time) * 1.33;
    if (this.panelActive) {
      const turn = Math.max(0, this.time - 0.65) * 1.3;
      this.door.rotation.y = Math.sin(turn) * 0.58;
      this.door.position.x = Math.sin(turn) * 0.47;
    }
  }

  private panel(t: BloodTransfer) {
    this.door.updateMatrixWorld(true);
    for (const face of [this.paint, this.pane]) {
      if (!face.visible) continue;
      const glass = face === this.pane;
      const frame = face.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.022));
      t.panels.register(glass ? 'pane' : 'paint', glass ? 'glass' : 'metal', frame, 1.25, glass ? 0.54 : 0.74);
    }
    // A repeatable loaded hand moving into the door, and one impact group reaching the chosen panel.
    t.hand('fixture', this.at.set(0.17, 0.53, 0.73 - Math.min(this.time, 0.35) * 0.45), this.time < 0.16);
    if (!this.issued && this.time > 0.24) {
      t.splash([-0.16, this.mode === 'paint' ? 0.48 : 1.18, 1], [0, 0, -1]);
      this.issued = true;
    }
  }

  update(dt: number, wounds: Wounds, comparing: boolean, settled: ReadonlySet<string>) {
    this.gore.group.visible = !comparing;
    if (!dt) return;
    const sources = wounds.pools(key => settled.has(key) && this.stage.currentSupport !== 'hood')
      .map(p => ({ ...p, infected: p.key.startsWith('n2') }));
    this.gore.update(dt, sources, t => {
      if (this.panelActive) return this.panel(t);
      if (this.mode === 'tires') {
        const z = this.carZ;
        this.stage.drive(z);
        for (const axle of CHEETAH.axles) for (const side of [-1, 1]) {
          t.wheel('car/' + axle + '/' + side, this.at.set(side * CHEETAH.track / 2, 0, z - axle), 0.235);
        }
        return;
      }
      this.body.fresh.length = 0;
      wounds.contacts(t, this.body.fresh);
      for (const a of this.actors) if (!a.wash) this.body.sample(t, a.key, a.rig, !a.dead && !a.crawling, [], dt);
    }, wounds.spills?.queries);
  }
}
