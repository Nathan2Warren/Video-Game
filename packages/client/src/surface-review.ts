import * as THREE from 'three/webgpu';
import { createRng } from '@game/shared';
import { enableContact } from './damage-contacts';
import type { DamageReceiver } from './damage-receiver';
import { Effects } from './fx';
import { Gore, type GorePolicy } from './gore';
import { poolLifetime, poolPhase } from './pool-aging';

// One tiled grain for the review slabs. The actual stain, pickup and spray use the game layers.
function finish() {
  const data = new Uint8Array(128 * 128 * 4);
  const rng = createRng(209);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 150 + rng.next() * 105;
    data[i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, 128, 128);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 2);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map });
}

export class SurfaceReview {
  private readonly group = new THREE.Group();
  private readonly fx = new Effects(0.95, false);
  private readonly gore: Gore;
  private readonly slab = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.14, 1.76), finish());
  private readonly curb = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.16, 0.36), new THREE.MeshStandardMaterial({ color: 0xc5bfb4 }));
  private readonly water = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.1, 2.4), new THREE.MeshStandardMaterial({ color: 0x287784, roughness: 0.34 }));
  private readonly receiver: DamageReceiver = { material: 'concrete', owner: 'sample', generation: 0, localToWorld: null };
  private readonly seeds = [-0.74, 0.74].map((x, i) => ({ x, y: 0.4, z: 0, key: 'body' + i, infected: !!i }));
  private readonly probe = new THREE.Vector3();
  readonly lifetime: number;
  readonly height = 0.38;
  private slope = 0;
  private target = 0;
  private count = 2;
  mode = '';
  seconds = 0;

  constructor(scene: THREE.Scene, policy: GorePolicy, private shallow = false) {
    this.lifetime = poolLifetime(policy);
    for (const s of this.seeds.slice()) this.seeds.push({ ...s, key: s.key + '~2', x: s.x * 0.57, z: 0.18 });
    this.gore = new Gore(policy.profile!, (x, y, z, _dx, dy, _dz, max) => {
      if (dy !== -1 || Math.abs(x) > 1.64 || Math.abs(z) > 0.88) return null;
      const ledge = this.mode === 'curb' && z < -0.29 && z > -0.65;
      const t = y - (this.height - this.depth - this.slope * z + (ledge ? 0.16 : 0));
      const ny = 1 / Math.hypot(1, this.slope);
      return t >= 0 && t <= max ? { t, nx: 0, ny, nz: ny * this.slope } : null;
    }, true);
    // Deliberately return a submerged ray hit above. The receiver lookup rejects it.
    enableContact(this.gore, policy, () => this.mode === 'water' ? null : this.receiver);
    this.gore.waterImpact = (x, y, z) => {
      if (this.mode !== 'water') return false;
      this.fx.blood(x, y, z, 0.53, { x: 0.17, z: 0.04 });
      return true;
    };
    this.curb.position.set(0, this.height + 0.08, -0.47);
    this.group.add(this.slab, this.curb, this.water, this.fx.group, this.gore.group);
    scene.add(this.group);
  }

  private get depth() { return this.shallow && this.mode === 'water' ? 0.12 : 0; }

  get end() { return this.mode === 'water' ? 8 : this.mode === 'overlap' ? this.lifetime + this.lifetime / 7 : this.lifetime; }
  get state() {
    const { transfer, coverage, marks } = this.gore;
    const phase = poolPhase(this.seconds, this.lifetime, this.receiver);
    const water = this.mode === 'water';
    const stage = water ? this.fx.puffs ? 'Drifting' : 'Clear' : this.seconds >= this.lifetime && marks.pools ? 'Second deposit' : phase.stage;
    const pickup = this.seeds.slice(0, this.count).some(s => transfer?.pools.sample(this.probe.set(s.x, this.height - s.z * this.slope, s.z)));
    return { mode: this.mode, seconds: this.seconds, end: this.end, lifetime: this.lifetime, stage, pickup,
      wet: transfer?.pools.count, ...marks, puffs: this.fx.puffs, transfer: transfer?.counts, coverage };
  }

  start(mode: string) {
    this.mode = mode;
    this.group.visible = !!mode;
    this.slope = mode === 'wet' ? 0.12 : 0;
    this.receiver.wet = !!this.slope;
    this.receiver.material = mode === 'sand' || mode === 'concrete' ? mode : mode === 'deck' ? 'wood' : 'asphalt';
    this.slab.visible = mode !== 'water' || !!this.depth;
    this.water.material.transparent = !!this.depth;
    this.water.material.depthWrite = !this.depth;
    this.water.material.opacity = this.depth ? 0.48 : 1;
    this.curb.visible = mode === 'curb';
    this.water.visible = mode === 'deck' || mode === 'water';
    const span = mode === 'water' ? 5 : 1;
    this.water.scale.set(span, 1, span);
    // The mock water has no refraction pass. Let the submerged halves of its puffs show through.
    this.fx.group.traverse(object => {
      if (object instanceof THREE.Mesh && !Array.isArray(object.material)) object.material.depthTest = mode !== 'water';
    });
    this.water.position.y = this.height - (mode === 'water' ? 0.05 : 0.25);
    this.slab.rotation.x = Math.atan(this.slope);
    this.slab.position.y = this.height - this.depth - 0.07 / Math.cos(this.slab.rotation.x);
    this.slab.material.color.set(mode === 'sand' || this.depth ? 0xe2c692 : mode === 'deck' ? 0xa77851 :
      mode === 'concrete' ? 0xbab7ac : mode === 'wet' ? 0x56626b : 0x696c70);
    this.slab.material.roughness = this.slope ? 0.36 : 0.95;
    this.seconds = this.target = 0;
    this.count = 2;
    this.fx.clearDamage(563);
    this.gore.reset(566);
    if (mode) {
      this.gore.update(0, this.seeds.slice(0, 2));
      this.splash();
    }
  }

  splash() {
    for (const { x, infected } of this.seeds.slice(0, 2)) {
      if (this.mode === 'water') {
        this.gore.hit([x, this.height + 0.04, 0], [0, 0, -1], false, undefined, infected);
        continue;
      }
      this.fx.spray(x, this.height + 0.21, 0, 0, -1, 1.5, infected ? 'infected' : 'human');
      const n = infected ? 7 : 12;
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const d = 0.25 + 0.39 * ((i * 7) % 11) / 10;
        this.gore.drop(x + d * Math.sin(a), this.height + 0.23, d * Math.cos(a), (infected ? 0.14 : 0.084) + i % 3 * 0.027, infected);
      }
    }
  }

  seek(t: number) {
    if (t < this.seconds) this.start(this.mode);
    this.target = Math.min(this.end, Math.max(0, t));
  }

  update(dt: number, camera: THREE.Camera, comparing: boolean) {
    this.fx.group.visible = this.gore.group.visible = !comparing;
    this.target = Math.min(this.end, this.target + dt);
    let elapsed = this.target - this.seconds;
    const delayed = this.lifetime / 7;
    if (this.mode === 'overlap' && this.count === 2 && this.target >= delayed) {
      // Even a direct seek across the second deposit must give it its own birth time.
      this.gore.update(delayed - this.seconds, this.seeds);
      this.seconds = delayed;
      this.count = 4;
    }
    this.gore.update(this.target - this.seconds, this.seeds.slice(0, this.count));
    this.seconds = this.target;
    // Integrate only the short lived particles in small steps during timeline jumps.
    while (elapsed > 1 / 30 && elapsed < 8 && this.fx.puffs) {
      this.fx.update(1 / 30, camera, 1);
      elapsed -= 1 / 30;
    }
    this.fx.update(elapsed, camera, 1);
  }
}
