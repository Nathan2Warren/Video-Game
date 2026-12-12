import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AnimationMixer, SkinnedMesh, Vector3, Vector4 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildCrowd, loadBody } from './crowd';

const dir = mkdtempSync(join(tmpdir(), 'crowd-bake-'));
let first: Awaited<ReturnType<typeof buildCrowd>>;
beforeAll(async () => { first = await buildCrowd(dir); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function read(id: string) {
  const m = first.manifest[id]!;
  const bytes = Uint8Array.from(readFileSync(join(dir, m.file))).buffer;
  const uv = new Float32Array(bytes, 0, m.width * 2);
  const texture = new Uint16Array(bytes, uv.byteLength, m.width * m.frames * 4);
  const indices = new Uint16Array(bytes, uv.byteLength + texture.byteLength);
  return { m, uv, texture, indices };
}

it('reuses the two rigs at both tiers and rebuilds only a missing output', async () => {
  expect(first.baked).toBe(4);
  expect((await buildCrowd(dir)).baked).toBe(0);
  rmSync(join(dir, first.manifest['crowd/civilian-37/low']!.file));
  const restored = await buildCrowd(dir);
  expect(restored.baked).toBe(1);
  expect(restored.manifest).toEqual(first.manifest);
});

it('keeps both real skins under their triangle caps with compact indices and distinct looping poses', () => {
  for (const look of [21, 37]) {
    for (const tier of ['low', 'medium']) {
      const { m, texture, indices } = read(`crowd/civilian-${look}/${tier}`);
      expect(m.model).toBe(`characters/civilian-${look}`);
      expect(m.triangles).toBeLessThanOrEqual(tier === 'low' ? 800 : 1500);
      expect(m.triangles).toBeLessThan(m.sourceTriangles);
      expect(m.parts.map((p) => p.material)).toEqual(expect.arrayContaining([expect.stringMatching(/_body$/), expect.stringMatching(/_head$/)]));
      expect(indices.length).toBe(m.triangles * 3);
      expect(Math.max(...indices)).toBeLessThan(m.width);
      expect(new Set(indices).size).toBe(m.width);
      expect(m.loops.map((l) => l.name)).toEqual(['walk', 'idle', 'idleShift']);
      let row = 0;
      for (const loop of m.loops) {
        expect(loop.first).toBe(row);
        row += loop.count;
        expect(loop.count).toBeGreaterThan(1);
        const start = loop.first * m.width * 4;
        const last = (row - 1) * m.width * 4;
        expect(texture.subarray(start, start + m.width * 4).every((v, i) => v === texture[last + i])).toBe(false);
      }
      expect(row).toBe(m.frames);
    }
  }
});

it('matches the live skin within one position step and one degree of normal error', async () => {
  const { m, uv, texture } = read('crowd/civilian-21/low');
  const source = (file: string) => Uint8Array.from(readFileSync(resolve(import.meta.dirname, '../../../assets', file)));
  const body = await loadBody(source('models/' + m.model + '.glb'));
  const { animations } = await new GLTFLoader().parseAsync(source('animations/rocketbox/female.glb').buffer, '');
  const clip = animations.find((a) => a.name === 'walk')!;
  const loop = m.loops.find((l) => l.name === 'walk')!;
  const frame = Math.floor(loop.count / 3);
  const mixer = new AnimationMixer(body);
  mixer.clipAction(clip).play();
  mixer.update(clip.duration * frame / loop.count);
  body.updateMatrixWorld(true);

  const part = m.parts.find((p) => p.material.endsWith('_body'))!;
  const vertex = part.firstVertex;
  const at = ((loop.first + frame) * m.width + vertex) * 4;
  const point = new Vector3().fromArray(texture, at).subScalar(32768).divideScalar(8192);
  const packed = texture[at + 3]!;
  const x = (packed & 255) / 127.5 - 1;
  const y = (packed >>> 8) / 127.5 - 1;
  const normal = new Vector3(x, y, 1 - Math.abs(x) - Math.abs(y));
  if (normal.z < 0) {
    normal.x += x < 0 ? -normal.z : normal.z;
    normal.y += y < 0 ? -normal.z : normal.z;
  }
  // The same UV can be used by more than one original vertex, so compare all candidates.
  let distance = Infinity;
  let angle = Infinity;
  body.traverse((skin) => {
    if (!(skin instanceof SkinnedMesh) || Array.isArray(skin.material) || skin.material.name !== part.material) return;
    const sourceUV = skin.geometry.getAttribute('uv');
    for (let i = 0; i < sourceUV.count; i++) {
      if (sourceUV.getX(i) !== uv[2 * vertex] || sourceUV.getY(i) !== uv[2 * vertex + 1]) continue;
      const p = skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld);
      const error = point.distanceTo(p);
      distance = Math.min(distance, error);
      if (error >= 1 / 8192) continue;
      const n = skin.geometry.getAttribute('normal');
      const direction = new Vector4(n.getX(i), n.getY(i), n.getZ(i), 0);
      skin.applyBoneTransform(i, direction).applyMatrix4(skin.matrixWorld);
      angle = Math.min(angle, normal.angleTo(new Vector3(direction.x, direction.y, direction.z)));
    }
  });
  expect(distance).toBeLessThan(1 / 8192);
  expect(angle).toBeLessThan(Math.PI / 180);
});
