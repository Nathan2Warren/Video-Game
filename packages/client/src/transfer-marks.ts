import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, texture, uv, vec2 } from 'three/tsl';
import { createRng } from '@game/shared';
import type { DamageReceiver } from './damage-receiver';
import { ALPHA_CUT, markAlpha } from './gore';

const tiles = ['sole', 'tread', 'drag', 'hand', 'splash'] as const;
export type Print = typeof tiles[number];
export interface Deposit {
  kind: Print;
  receiver: DamageReceiver;
  matrix: THREE.Matrix4;
  born: number;
  strength: number;
}

/** Original masks in travel coordinates. Gaps in the ribs and fingers let the receiving surface show through. */
export function transferAtlas(size = 128) {
  const data = new Uint8Array(size * size * tiles.length * 4);
  const rng = createRng(437);
  for (let i = 0; i < size; i++) {
    const x = 2 * (i + 0.5) / size - 1;
    const fibre = rng.next();
    for (let j = 0; j < size; j++) {
      const y = 2 * (j + 0.5) / size - 1;
      const oval = (cx: number, cy: number, rx: number, ry: number) =>
        Math.max(0, Math.min(1, 10 * (1 - Math.hypot((x - cx) / rx, (y - cy) / ry))));
      const noise = rng.next();
      const write = (tile: number, density: number) => {
        const k = 4 * ((j * tiles.length + tile) * size + i);
        data[k] = 75 + 52 * noise;
        data[k + 1] = 4 + 6 * noise;
        data[k + 2] = 7 + 6 * noise;
        data[k + 3] = 255 * Math.min(1, Math.max(0, density)) * (0.55 + 0.45 * noise);
      };
      const sole = Math.max(oval(-0.06, -0.65, 0.64, 0.31), oval(0.05, 0.45, 0.83, 0.5), oval(-0.4, -0.08, 0.29, 0.4));
      write(0, sole * (Math.sin(y * 60 - Math.abs(x) * 5) > -0.4 || Math.abs(x) > 0.65 ? 1 : 0.15));
      const lane = Math.abs(x);
      const rib = lane < 0.88 && Math.abs(lane - 0.49) > 0.042 && lane > 0.045;
      write(1, rib && Math.cos(y * Math.PI * 6 - lane * 6) > -0.59 ? 1 : 0);
      const streak = 1 - Math.abs(x + 0.055 * Math.sin(y * 3)) - 0.27 * Math.abs(y);
      write(2, streak * (fibre * 1.9 + 0.17) * (0.6 + 0.4 * Math.cos(9 * x + 5 * y)) * Math.min(1, 6 * (1 - Math.abs(y))));
      let palm = Math.max(oval(0.18, -0.41, 0.58, 0.45), oval(-0.28, -0.61, 0.37, 0.3), oval(-0.69, -0.1, 0.18, 0.25));
      for (let f = 0; f < 4; f++) {
        const cx = (f - 1.35) * (0.32 + y * 0.08);
        const tip = 0.8 - 0.068 * (f - 1) ** 2;
        palm = Math.max(palm, oval(cx, tip, 0.125, 0.116), oval(cx, tip * 0.48, 0.112, 0.205), oval(cx, 0, 0.135, 0.135));
      }
      write(3, palm * (noise < 0.15 ? 0 : 1));
      write(4, Math.max(oval(-0.07, 0.16, 0.51, 0.47), oval(0.22, -0.25, 0.14, 0.61),
        oval(-0.34, -0.13, 0.08, 0.51), oval(0.56, 0.55, 0.12, 0.08), oval(-0.65, 0.07, 0.085, 0.08)));
    }
  }
  return data;
}

/** A single shadowless draw for all transfer types. Dynamic marks retain only a local transform. */
export class TransferMarks {
  readonly items: Deposit[] = [];
  private atlas = new THREE.DataTexture(transferAtlas(), 128 * tiles.length, 128);
  private material = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false,
    alphaTest: ALPHA_CUT, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  readonly mesh: THREE.InstancedMesh;
  private opacity: THREE.InstancedBufferAttribute;
  private tile: THREE.InstancedBufferAttribute;
  private matrix = new THREE.Matrix4();
  private narrow = new THREE.Vector3(0.62, 1, 1);

  constructor(readonly cap: number, private fade: number) {
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.atlas.magFilter = this.atlas.minFilter = THREE.LinearFilter;
    this.atlas.needsUpdate = true;
    this.opacity = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.tile = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    const coord = vec2(uv().x.mul(0.99).add(0.005).add(instancedDynamicBufferAttribute(this.tile, 'float' as const)).div(tiles.length), uv().y);
    const pixel = texture(this.atlas, coord);
    this.material.colorNode = pixel.rgb;
    this.material.opacityNode = pixel.a.mul(instancedDynamicBufferAttribute(this.opacity));
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), this.material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  add(d: Deposit) {
    if (this.items.length >= this.cap) this.items.shift();
    this.items.push(d);
  }

  draw(now: number, owns: (receiver: DamageReceiver) => boolean) {
    let n = 0;
    for (const d of this.items) {
      const alpha = markAlpha(now - d.born, this.fade);
      if (!alpha || !owns(d.receiver)) continue;
      const frame = d.receiver.localToWorld;
      const glass = d.receiver.material === 'glass';
      const smear = d.kind === 'splash' && frame && !glass;
      const matrix = frame ? this.matrix.multiplyMatrices(frame, d.matrix) : d.matrix;
      if (frame && glass && d.kind === 'splash') matrix.scale(this.narrow);
      this.mesh.setMatrixAt(n, matrix);
      this.tile.setX(n, tiles.indexOf(smear ? 'drag' : d.kind));
      this.opacity.setX(n, d.strength * alpha * (glass ? 0.55 : 1));
      this.items[n++] = d;
    }
    this.items.length = this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.opacity.needsUpdate = this.tile.needsUpdate = true;
  }

  clear() { this.items.length = this.mesh.count = 0; }

  dispose() {
    this.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.atlas.dispose();
    this.material.dispose();
  }
}
