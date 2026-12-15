import * as THREE from 'three/webgpu';
import type { DamageReceiver } from './damage-receiver';
import type { FixedLookup } from './contact-receivers';

import type { PoolPatch } from './pool-aging';

interface Patch {
  outline?: PoolPatch | undefined;
  inverse: THREE.Matrix4;
  receiver: DamageReceiver;
  wet: number;
  id: number;
}

/** Metre grid rebuilt from the live pool instances only. Recycling a slot never leaves an invisible source. */
export class WetPools {
  private cells = new Map<number, Patch[]>();
  private at = new THREE.Vector3();
  private local = new THREE.Vector3();
  private patches: Patch[] = [];
  count = 0;

  constructor(private lookup: FixedLookup, private pixels: ArrayLike<number>, readonly lifetime: number) {}

  clear() {
    this.cells.clear();
    this.count = 0;
  }

  add(matrix: THREE.Matrix4, lift: number, age: number, id: number, outline?: PoolPatch) {
    const wet = 1 - age * 420 / (this.lifetime * 120);
    if (wet <= 0 || (outline && !outline.phase.pickup)) return;
    const center = this.at.setFromMatrixPosition(matrix);
    center.y -= lift;
    const receiver = outline?.receiver ?? this.lookup(center);
    if (!receiver || receiver.localToWorld || (receiver.material === 'sand' && age >= 5)) return;
    const p = this.patches[this.count] ??= { inverse: new THREE.Matrix4(), receiver, wet, id };
    p.inverse.copy(matrix).setPosition(center).invert();
    p.outline = outline;
    p.receiver = receiver;
    p.wet = wet;
    p.id = id;
    this.count++;
    const r = this.local.setFromMatrixColumn(matrix, 0).length() * 0.71;
    for (let x = Math.floor(center.x - r); x <= center.x + r; x++) {
      for (let z = Math.floor(center.z - r); z <= center.z + r; z++) {
        const key = x * 65536 + z;
        let bucket = this.cells.get(key);
        if (!bucket) this.cells.set(key, bucket = []);
        bucket.push(p);
      }
    }
  }

  sample(at: THREE.Vector3, receiver?: DamageReceiver) {
    const bucket = this.cells.get(Math.floor(at.x) * 65536 + Math.floor(at.z));
    if (!bucket) return;
    let best;
    let coverage = 0;
    for (const p of bucket) {
      if (receiver && receiver !== p.receiver) continue;
      const { x, y, z } = this.local.copy(at).applyMatrix4(p.inverse);
      if (Math.abs(z) > 0.05 || Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5) continue;
      const i = Math.floor((x + 0.5) * 128);
      const j = Math.floor((y + 0.5) * 128);
      const alpha = p.outline ? p.outline.pickup(x, y) : this.pixels[(j * 128 + i) * 4 + 3]! / 255;
      if (alpha > 0.01 && alpha * p.wet > coverage) {
        best = p;
        coverage = alpha * p.wet;
      }
    }
    return best;
  }
}
