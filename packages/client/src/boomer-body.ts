import * as THREE from 'three/webgpu';
import { rippedHoodie, tornCloth } from './boomer-cloth';

const { smoothstep, lerp } = THREE.MathUtils;

/** Reshape the clothed street rig in its bind pose. Its original skin weights still drive every fold. */
function sculpt(mesh: THREE.SkinnedMesh): THREE.BufferGeometry {
  const { bones, boneInverses } = mesh.skeleton;
  const hip = bones.findIndex(b => b.name === 'Bip01_Pelvis');
  const rest = mesh.bindMatrix.clone().invert().multiply(boneInverses[hip]!.clone().invert());
  // The packed LODs each have their own origin and scale. Work in centimetres about the pelvis.
  const origin = new THREE.Vector3().setFromMatrixPosition(rest);
  const unit = new THREE.Vector3().setFromMatrixScale(rest).x;
  const arms = bones.map(b => /_(UpperArm|Forearm|Hand|Finger)/.test(b.name));
  const g = mesh.geometry.clone();
  const src = g.getAttribute('position');
  const joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight');
  const points = new THREE.Float32BufferAttribute(new Float32Array(src.count * 3), 3);
  const cloth = new THREE.Float32BufferAttribute(new Float32Array(src.count * 3), 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < src.count; i++) {
    p.fromBufferAttribute(src, i).sub(origin).divideScalar(unit);
    let arm = 0;
    for (let j = 0; j < 4; j++) if (arms[joints.getComponent(i, j)]) arm += weights.getComponent(i, j);
    const { x, y, z } = p;
    const legs = smoothstep(y, -78, -25);
    const torso = 1 - smoothstep(y, 51, 70);
    const waist = smoothstep(y, -7, 17) * (1 - smoothstep(y, 22, 54));
    const front = 1 - smoothstep(z, -13, 1);
    const belly = smoothstep(y, 1, 20) * (1 - smoothstep(y, 26, 50));
    const hang = front * smoothstep(y, -25, 7) * (1 - smoothstep(y, 8, 45));
    const width = 1 + legs * (0.89 * torso + 0.11) + 0.59 * waist;
    const depth = 1 + legs * (1.12 * torso + 0.17) + 0.17 * waist + 0.53 * belly * front - 0.60 * hang * (1 - belly);
    p.set(x * width, y - 15 * hang, z * depth - 10 * belly * front);
    // Pull the front hem under the overhang and bunch up the cloth at the side seams.
    if (y > 0 && y < 48) {
      const drape = Math.cos((y + 0.4 * x) * .73) * 1.3 * waist;
      p.x += drape * x / 18;
      p.z += drape * z / 24;
    }
    if (arm > 0) {
      // Expand sleeves around the descending arm, easing back into the wrists.
      const side = Math.sign(x);
      const sleeve = 1 - smoothstep(Math.abs(x), 42, 61);
      const bulge = (Math.abs(x) + y - 74) * 0.69 * sleeve;
      p.x = lerp(p.x, x + side * (bulge + 12 * sleeve), arm);
      p.y = lerp(p.y, y + bulge, arm);
      p.z = lerp(p.z, z * (1 + sleeve * 1.1), arm);
    }
    // The rips stay fixed to the garment through the walk and bite animation.
    cloth.setXYZ(i, .5 + p.x / 160, .5 + p.y / 160, -p.z);
    p.multiplyScalar(unit).add(origin);
    points.setXYZ(i, p.x, p.y, p.z);
  }
  g.setAttribute('position', points);
  g.setAttribute('clothUV', cloth);
  g.deleteAttribute('normal');
  fray(g, unit);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Lift a second layer of the front of the hoodie away from the belly. Copying the original
 * triangles keeps the weave and bone weights continuous across the tear, even during a bite. */
function fray(g: THREE.BufferGeometry, unit: number): void {
  const index = g.index;
  if (!index) return;
  const cloth = g.getAttribute('clothUV');
  const extra = new Map<number, number>();
  const triangles = Array.from(index.array);
  for (let j = 0; j < index.count; j += 3) {
    const a = index.getX(j), b = index.getX(j + 1), c = index.getX(j + 2);
    // Only the front panel, from below the chest to the waist, can peel away.
    if (Math.max(cloth.getZ(a), cloth.getZ(b), cloth.getZ(c)) < 30) continue;
    for (const v of [a, b, c]) {
      if (!extra.has(v)) extra.set(v, cloth.count + extra.size);
      triangles.push(extra.get(v)!);
    }
  }
  for (const [key, src] of Object.entries(g.attributes)) {
    const ArrayType = src.array.constructor as THREE.TypedArrayConstructor;
    const next = new THREE.BufferAttribute(new ArrayType((cloth.count + extra.size) * src.itemSize), src.itemSize, src.normalized);
    if (src instanceof THREE.BufferAttribute) next.array.set(src.array);
    else {
      for (let i = 0; i < cloth.count; i++) {
        for (let j = 0; j < src.itemSize; j++) next.setComponent(i, j, src.getComponent(i, j));
      }
    }
    for (const [i, k] of extra) {
      next.copyAt(k, next, i);
      const x = (cloth.getX(i) - .5) * 160, y = (cloth.getY(i) - .5) * 160;
      const flap = smoothstep(cloth.getZ(i), 23, 37) * (1 - smoothstep(y, 9, 38));
      if (key === 'position') {
        next.setZ(k, src.getZ(i) - unit * flap * (4.6 + 2 * Math.sin(x * .55)));
        next.setY(k, src.getY(i) - unit * flap * 3);
      }
      if (key === 'clothUV') next.setZ(k, -100);
    }
    g.setAttribute(key, next);
  }
  g.setIndex(triangles);
}

/** Only the Boomer wears this version. Civilian and Brute clones retain their shared scan. */
export class BoomerBodies {
  private readonly shapes = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  private readonly fabrics = new Map<THREE.Material, THREE.Material>();
  private cloth?: THREE.DataTexture;

  dress(model: THREE.Object3D): void {
    model.traverse(o => {
      if (!(o instanceof THREE.SkinnedMesh) || Array.isArray(o.material) || !o.material.name.endsWith('_body')) return;
      let shape = this.shapes.get(o.geometry);
      if (!shape) {
        shape = sculpt(o);
        this.shapes.set(o.geometry, shape);
      }
      o.geometry = shape;
      if (o.material instanceof THREE.MeshStandardNodeMaterial && o.material.colorNode) {
        let fabric = this.fabrics.get(o.material);
        if (!fabric) {
          fabric = rippedHoodie(o.material, this.cloth ??= tornCloth());
          this.fabrics.set(o.material, fabric);
        }
        o.material = fabric;
      }
      if (o.boundingBox) o.computeBoundingBox();
      if (o.boundingSphere) o.computeBoundingSphere();
    });
  }

  dispose(): void {
    for (const g of this.shapes.values()) g.dispose();
    this.shapes.clear();
    for (const m of this.fabrics.values()) m.dispose();
    this.fabrics.clear();
    this.cloth?.dispose();
  }
}
