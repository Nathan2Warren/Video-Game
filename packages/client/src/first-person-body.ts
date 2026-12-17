import * as THREE from 'three/webgpu';
import { screenOnly, SCREEN_ONLY_LAYER } from './screen-only';
import { SHADOW_ONLY_LAYER } from './shadow-casters';

// The shirt and both arms share one skinned mesh. Keep triangles carried by the arms,
// including sleeves and fingers, without cutting a hole in the shared third-person model.
function armGeometry(mesh: THREE.SkinnedMesh): THREE.BufferGeometry | null {
  const source = mesh.geometry;
  const joints = source.getAttribute('skinIndex');
  const weights = source.getAttribute('skinWeight');
  if (!joints || !weights) return null;
  const arm = mesh.skeleton.bones.map(b => /^Bip01_[LR]_(Forearm|Hand|Finger)/.test(b.name));
  const keep = new Uint8Array(joints.count);
  for (let i = 0; i < joints.count; i++) {
    let weight = 0;
    for (let j = 0; j < joints.itemSize; j++) {
      if (arm[joints.getComponent(i, j)]) weight += weights.getComponent(i, j);
    }
    if (weight >= 0.5) keep[i] = 1;
  }
  const index = source.index;
  const triangles: number[] = [];
  for (let i = 0, n = index?.count ?? joints.count; i < n; i += 3) {
    const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
    if (keep[a] && keep[b] && keep[c]) triangles.push(a, b, c);
  }
  if (!triangles.length) return null;
  return source.clone().setIndex(triangles);
}

const views = new WeakMap<THREE.Object3D, FirstPersonBody>();

/** A render-only view of the local player. The full rig still animates and casts its shadow. */
export class FirstPersonBody {
  private masked: { mesh: THREE.Mesh; layers: number }[] = [];
  private arms: { source: THREE.SkinnedMesh; mesh: THREE.SkinnedMesh }[] = [];

  private constructor(model: THREE.Object3D) {
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      // A watch follows the visible wrist. Hats, glasses and necklaces stay with the body.
      for (let p = o.parent; p && p !== model; p = p.parent) {
        if (/^Bip01_[LR]_Forearm$/.test(p.name)) return;
      }
      this.masked.push({ mesh: o, layers: 0 });
      if (!(o instanceof THREE.SkinnedMesh)) return;
      const geometry = armGeometry(o);
      if (!geometry) return;
      const mesh = new THREE.SkinnedMesh(geometry, o.material);
      mesh.bind(o.skeleton, o.bindMatrix);
      mesh.frustumCulled = false;
      mesh.receiveShadow = o.receiveShadow;
      screenOnly(mesh);
      this.arms.push({ source: o, mesh });
      // releaseClone sends dispose to the original meshes when the look changes.
      type RenderMesh = THREE.EventDispatcher<{ dispose: object }>;
      (o as unknown as RenderMesh).addEventListener('dispose', () => {
        geometry.dispose();
        (mesh as unknown as RenderMesh).dispatchEvent({ type: 'dispose' });
      });
    });
  }

  static show(model: THREE.Object3D): FirstPersonBody {
    let view = views.get(model);
    if (!view) {
      view = new FirstPersonBody(model);
      views.set(model, view);
    }
    for (const entry of view.masked) {
      const layers = entry.mesh.layers;
      entry.layers = layers.mask;
      if (layers.isEnabled(0)) layers.enable(SHADOW_ONLY_LAYER);
      layers.disable(0);
      layers.disable(SCREEN_ONLY_LAYER);
    }
    for (const { source, mesh } of view.arms) {
      mesh.material = source.material;
      source.add(mesh);
    }
    return view;
  }

  restore(): void {
    for (const { source, mesh } of this.arms) source.remove(mesh);
    for (const { mesh, layers } of this.masked) mesh.layers.mask = layers;
  }
}
