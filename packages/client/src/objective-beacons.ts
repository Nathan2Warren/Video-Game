import * as THREE from 'three/webgpu';
import { positionView, smoothstep } from 'three/tsl';
import { TICK_HZ } from '@game/shared';
import { badges, beam, objectiveAtlas, pool, white } from './objective-atlas';
import type { ObjectiveKind } from './objective-art';

type Point = Pick<THREE.Vector3, 'x' | 'y' | 'z'>;
const pearl = new THREE.Color(0xfaffff);
const segments = 48;
const circle = Array.from({ length: segments + 1 }, (_, i) => {
  const a = i * 2 * Math.PI / segments;
  return { x: Math.sin(a), y: Math.cos(a) };
});
// Room for every site, the flight, four power-ups, Crossing and simultaneous work.
const maxQuads = 32 * (3 + segments);
const stream = (n: number) => new THREE.BufferAttribute(new Float32Array(maxQuads * 4 * n), n).setUsage(THREE.DynamicDrawUsage);

/** One depth-tested draw for every projected objective. Only update the used prefix
 * of the buffers. The texture, geometry and material survive pickups and restocks. */
export class ObjectiveBeacons {
  private readonly positions = stream(3);
  private readonly colors = stream(3);
  private readonly uvs = stream(2);
  private readonly eye = new THREE.Vector3();
  private quads = 0;
  private phase = 0;
  private steady = false;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;

  constructor(map: THREE.Texture = objectiveAtlas()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.positions);
    g.setAttribute('color', this.colors);
    g.setAttribute('uv', this.uvs);
    const indices = [];
    for (let i = 0; i < 4 * maxQuads; i += 4) indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    g.setIndex(indices);
    const m = new THREE.MeshBasicNodeMaterial({
      map, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    });
    // Walk or aim through a marker without a full-screen flash.
    m.opacityNode = smoothstep(0.65, 2.1, positionView.z.negate());
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'survival-projections';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  begin(eye: THREE.Vector3, tick: number, steady: boolean): void {
    this.quads = 0;
    this.eye.copy(eye);
    this.phase = tick * 2.4 / TICK_HZ;
    this.steady = steady;
  }

  private quad(tile: typeof pool, color: THREE.Color) {
    const v = 4 * this.quads++;
    this.uvs.setXY(v, tile.left, tile.bottom);
    this.uvs.setXY(v + 1, tile.right, tile.bottom);
    this.uvs.setXY(v + 2, tile.right, tile.top);
    this.uvs.setXY(v + 3, tile.left, tile.top);
    for (let i = v; i < v + 4; i++) this.colors.setXYZ(i, color.r, color.g, color.b);
    return v;
  }

  /** Lens height is relative to the floor. A zero radius gives a small standalone
   * progress badge above a teammate without projecting light through their model. */
  mark(kind: ObjectiveKind, at: Point, radius: number, lens: number, size: number, progress?: number) {
    const { x, y, z } = at;
    const dx = this.eye.x - x, dz = this.eye.z - z;
    const distance = Math.hypot(dx, dz);
    if (distance > 100 || this.quads + 3 + segments > maxQuads) return;
    // Cap the apparent size when approaching a prop so it stays below the HUD.
    // The floor circle always covers the same interaction area.
    if (radius) size = Math.min(size, 0.34 * Math.max(1, distance));
    const { uv, tint } = badges.get(kind)!;
    const rightX = distance ? dz / distance : 1, rightZ = distance ? -dx / distance : 0;
    const lift = this.steady || !radius ? 0 : 0.024 * Math.sin(this.phase + x + z);
    const center = y + lens + (radius ? size * (0.72 + lift) : 0);
    const pos = this.positions;
    if (radius) {
      // Above the road paint. The dial remains planted while the emblem floats.
      const v = this.quad(pool, tint);
      const h = y + 0.066;
      pos.setXYZ(v, x - radius, h, z + radius);
      pos.setXYZ(v + 1, x + radius, h, z + radius);
      pos.setXYZ(v + 2, x + radius, h, z - radius);
      pos.setXYZ(v + 3, x - radius, h, z - radius);
      const b = this.quad(beam, tint);
      const bx = rightX * size * 0.24, bz = rightZ * size * 0.24;
      pos.setXYZ(b, x - bx, y + lens, z - bz);
      pos.setXYZ(b + 1, x + bx, y + lens, z + bz);
      pos.setXYZ(b + 2, x + bx, center, z + bz);
      pos.setXYZ(b + 3, x - bx, center, z - bz);
    }
    const v = this.quad(uv, pearl);
    const w = size / 2, wx = rightX * w, wz = rightZ * w;
    pos.setXYZ(v, x - wx, center - w, z - wz);
    pos.setXYZ(v + 1, x + wx, center - w, z + wz);
    pos.setXYZ(v + 2, x + wx, center + w, z + wz);
    pos.setXYZ(v + 3, x - wx, center + w, z - wz);
    if (progress === undefined) return;

    // The white arc drains on expiring drops, and fills on acknowledged holds.
    const n = Math.round(THREE.MathUtils.clamp(progress, 0, 1) * segments);
    const inner = size * 0.393, outer = size * 0.425;
    for (let i = 0; i < n; i++) {
      const a = circle[i]!, b = circle[i + 1]!;
      const k = this.quad(white, pearl);
      pos.setXYZ(k, x + rightX * a.x * inner, center + a.y * inner, z + rightZ * a.x * inner);
      pos.setXYZ(k + 1, x + rightX * b.x * inner, center + b.y * inner, z + rightZ * b.x * inner);
      pos.setXYZ(k + 2, x + rightX * b.x * outer, center + b.y * outer, z + rightZ * b.x * outer);
      pos.setXYZ(k + 3, x + rightX * a.x * outer, center + a.y * outer, z + rightZ * a.x * outer);
    }
  }

  end(): void {
    this.mesh.visible = this.quads > 0;
    this.mesh.geometry.setDrawRange(0, 6 * this.quads);
    if (!this.quads) return;
    for (const attr of [this.positions, this.colors, this.uvs]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, 4 * this.quads * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}
