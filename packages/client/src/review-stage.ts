import RAPIER from '@dimforge/rapier3d-compat';
import { CHEETAH } from '@game/shared';
import * as THREE from 'three/webgpu';
import { carBounds } from './car-fleet';
import { CHEETAH_STYLE } from './car-styles';
import type { AssetLibrary } from './assets';
import { Ragdolls } from './ragdoll/ragdolls';

/** Small static supports, plus the same kinematic vehicle collider used in the game. */
export class ReviewStage {
  readonly physics = new Ragdolls({ lands: [], forEachStaticNear() {}, hasCollider: () => false }, 2);
  private supports: { box: THREE.Mesh; collider: RAPIER.Collider }[] = [];
  private surface = new THREE.MeshStandardMaterial({ color: 0x485b60, roughness: 0.86 });
  private car?: Promise<THREE.Group>;
  private current = '';

  constructor(private scene: THREE.Scene, private assets: AssetLibrary) {
    this.box(24, 0.12, 24, -0.06, 0, true);
    const grid = new THREE.GridHelper(24, 48, 0x647478, 0x647478);
    grid.position.y = 0.001;
    scene.add(grid);
  }

  private box(width: number, height: number, depth: number, y: number, z: number, permanent = false): void {
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), this.surface);
    box.position.set(0, y, z);
    box.castShadow = box.receiveShadow = true;
    this.scene.add(box);
    const collider = this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
      .setTranslation(0, y, z).setFriction(0.91));
    if (!permanent) this.supports.push({ box, collider });
  }

  async support(kind: string): Promise<void> {
    this.current = kind;
    for (const { box, collider } of this.supports) {
      this.scene.remove(box);
      box.geometry.dispose();
      this.physics.world.removeCollider(collider, false);
    }
    this.supports.length = 0;
    if (this.car) (await this.car).removeFromParent();
    if (this.current !== kind) return;
    this.physics.setCars([]);
    if (kind === 'wall') this.box(4, 2.4, 0.16, 1.2, -0.43);
    if (kind === 'curb') this.box(4, 0.18, 0.38, 0.09, -0.54);
    if (kind === 'bench') {
      this.box(2.6, 0.12, 0.6, 0.42, -0.64);
      for (const z of [-0.42, -0.86]) this.box(2.3, 0.36, 0.08, 0.18, z);
    }
    if (kind === 'hood') {
      const z = -CHEETAH.halfLength - 0.32;
      this.physics.setCars([{ id: 1, x: 0, z, yaw: Math.PI, speed: 0 }]);
      this.car ??= this.fitCar();
      const car = await this.car;
      if (this.current !== kind) return;
      car.position.z = z;
      car.rotation.y = Math.PI;
      this.scene.add(car);
    }
  }

  private async fitCar(): Promise<THREE.Group> {
    const model = await this.assets.instantiate(CHEETAH_STYLE.model);
    const size = carBounds(model).getSize(new THREE.Vector3());
    model.scale.setScalar(2 * CHEETAH.halfLength / Math.max(size.x, size.z));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    model.position.y -= carBounds(model).min.y;
    return new THREE.Group().add(model);
  }
}
