import { MeshoptSimplifier } from 'meshoptimizer';
import { AnimationMixer, SkinnedMesh, Vector3, Vector4, type AnimationClip, type Object3D } from 'three';

/** Intermediate mesh for a single look. Retain the source indices until we have sampled the skin. */
export function reduceBody(body: Object3D, budget: number) {
  const meshes: SkinnedMesh[] = [];
  body.traverse((o) => { if (o instanceof SkinnedMesh) meshes.push(o); });
  const sourceTriangles = meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
  if (!sourceTriangles) throw new Error('Expected an indexed Rocketbox skin');
  const vertices: { mesh: SkinnedMesh; source: number }[] = [];
  const parts: { material: string; firstVertex: number; vertices: number }[] = [];
  const indices: number[] = [];
  const uv: number[] = [];

  // Keep each material separate (head, clothes, hair cards) and penalize UV distortion for the eventual look atlas.
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const original = Uint32Array.from(g.index!.array);
    const target = Math.max(1, Math.floor(budget * original.length / (3 * sourceTriangles)));
    const pos = g.getAttribute('position');
    const tex = g.getAttribute('uv');
    // GLTFLoader can return interleaved or normalized attributes. Pack only the lanes meshoptimizer needs.
    const positions = new Float32Array(pos.count * 3);
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      positions[3 * i] = pos.getX(i);
      positions[3 * i + 1] = pos.getY(i);
      positions[3 * i + 2] = pos.getZ(i);
      uvs[2 * i] = tex.getX(i);
      uvs[2 * i + 1] = tex.getY(i);
    }
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      original, positions, 3, uvs, 2, [0.05, 0.05],
      null, target * 3, 1, ['Permissive', 'Prune'],
    );
    if (!reduced.length || Array.isArray(mesh.material)) throw new Error(`Expected a surviving single-material primitive: ${mesh.name}`);
    const firstVertex = vertices.length;
    const remap = new Map<number, number>();
    for (const source of reduced) {
      if (!remap.has(source)) {
        remap.set(source, vertices.length);
        vertices.push({ mesh, source });
        uv.push(tex.getX(source), tex.getY(source));
      }
      indices.push(remap.get(source)!);
    }
    parts.push({ material: mesh.material.name, firstVertex, vertices: vertices.length - firstVertex });
  }
  if (indices.length > budget * 3) throw new Error(`Crowd mesh exceeded ${budget} triangles`);
  return { sourceTriangles, parts, vertices, indices: Uint16Array.from(indices), uv: Float32Array.from(uv) };
}

/** Octahedral normal. Two unsigned bytes (x low) in the fourth 16-bit component. */
function packNormal(n: Vector4): number {
  const length = Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z);
  if (!(length > 0)) throw new Error('Invalid skinned normal');
  const x = n.x / length, y = n.y / length;
  const byte = (v: number) => Math.round((v + 1) * 127.5);
  if (n.z >= 0) return byte(x) | (byte(y) << 8);
  return byte((1 - Math.abs(y)) * (x < 0 ? -1 : 1)) | (byte((1 - Math.abs(x)) * (y < 0 ? -1 : 1)) << 8);
}

/** World metres relative to the person's root. Reject overflow instead of wrapping a limb around. */
function coordinate(metres: number): number {
  const n = Math.round(metres * 8192) + 32768;
  if (!(n >= 0 && n <= 65535)) throw new Error(`Crowd position out of range: ${metres}`);
  return n;
}

export interface CrowdClip {
  clip: AnimationClip;
  fps: number;
}

/**
 * One RGBA16UI texel per vertex per frame. X is the reduced vertex index, Y is the clip's first row
 * plus its frame. Decode xyz as (value - 32768) / 8192 metres. Interpolate decoded frames, wrapping
 * to the clip's first row at the end of the loop. No duplicate end pose or cross-clip interpolation.
 */
export async function bakeCrowdBody(body: Object3D, clips: CrowdClip[], budget: number) {
  await MeshoptSimplifier.ready;
  const { sourceTriangles, parts, vertices, uv, indices } = reduceBody(body, budget);
  let frames = 0;
  const loops = clips.map(({ clip, fps }) => {
    const count = Math.ceil(clip.duration * fps);
    const first = frames;
    frames += count;
    return { name: clip.name, duration: clip.duration, first, count };
  });
  const width = vertices.length;
  const texture = new Uint16Array(width * frames * 4);
  const mixer = new AnimationMixer(body);
  const p = new Vector3(), n = new Vector4();
  let at = 0;
  for (const [i, loop] of loops.entries()) {
    const action = mixer.clipAction(clips[i]!.clip).play();
    for (let frame = 0; frame < loop.count; frame++) {
      mixer.setTime(loop.duration * frame / loop.count);
      body.updateMatrixWorld(true);
      for (const { mesh, source } of vertices) {
        mesh.getVertexPosition(source, p).applyMatrix4(mesh.matrixWorld);
        const normal = mesh.geometry.getAttribute('normal');
        n.set(normal.getX(source), normal.getY(source), normal.getZ(source), 0);
        mesh.applyBoneTransform(source, n).applyMatrix4(mesh.matrixWorld);
        texture[at++] = coordinate(p.x);
        texture[at++] = coordinate(p.y);
        texture[at++] = coordinate(p.z);
        texture[at++] = packNormal(n);
      }
    }
    action.stop();
  }
  const geometry = { sourceTriangles, triangles: indices.length / 3, parts, width, frames, loops };
  return { geometry, indices, uv, texture };
}
