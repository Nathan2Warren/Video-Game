import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
import { AnimationMixer, DataUtils, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import type { CrowdBatch } from '../../../packages/client/src/miami/crowd-format';
import { loadBody } from './crowd';
import { reduceBody } from './crowd-bake';
import { buildCrowdBatches } from './crowd-batch';

const assets = resolve(import.meta.dirname, '../../../assets');
const cache = join(assets, 'crowd-cache');

it('ships current cached batches for both manifest ids without rebaking', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'crowd-manifest-'));
  try {
    const copy = join(dir, 'cache');
    cpSync(cache, copy, { recursive: true });
    const { baked, manifest } = await buildCrowdBatches(dir, copy);
    expect(baked).toBe(0);
    expect(Object.keys(manifest)).toEqual(['crowd/low', 'crowd/medium']);
    for (const file of Object.values(manifest)) expect(readFileSync(join(dir, file)).length).toBeGreaterThan(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reconstructs a walk on both rigs and other looks using the shared rows within 5 mm', async () => {
  const file = readdirSync(cache).find((f) => f.startsWith('low.'))!;
  const bytes = Uint8Array.from(gunzipSync(readFileSync(join(cache, file)))).buffer;
  const header = new DataView(bytes).getUint32(0, true);
  const batch: CrowdBatch = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, header)));
  const rows = new Uint16Array(bytes, 4 + header, batch.frames * batch.joints * 12);
  const records = new Uint16Array(bytes, 4 + header + rows.byteLength + batch.looks.length * batch.triangles * 6);
  await MeshoptSimplifier.ready;
  for (const n of [1, 2, 20, 26, 37]) {
    const slot = batch.looks.findIndex((look) => look.model === 'characters/civilian-' + n);
    const { model, rig } = batch.looks[slot]!;
    const body = await loadBody(readFileSync(join(assets, 'models', model + '.glb')));
    const { vertices } = reduceBody(body, batch.triangles);
    const loop = batch.loops[rig]!.walk!;
    const f = Math.floor(loop.count / 3);
    const { animations } = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(join(assets, 'animations', rig + '.glb'))).buffer, '');
    const mixer = new AnimationMixer(body);
    mixer.clipAction(animations.find((a) => a.name === 'walk')!).play();
    mixer.update(loop.duration * f / loop.count);
    body.updateMatrixWorld(true);
    let maxError = 0;
    vertices.forEach(({ mesh, source }, i) => {
      const expected = mesh.getVertexPosition(source, new Vector3()).applyMatrix4(mesh.matrixWorld);
      const base = (slot * batch.vertices + i) * 16;
      const vertex = (j: number) => DataUtils.fromHalfFloat(records[base + j]!);
      const result = new Vector3();
      for (let j = 0; j < 4; j++) {
        const bone = vertex(8 + j);
        const at = ((loop.first + f) * batch.joints + bone) * 12;
        const m = (k: number) => DataUtils.fromHalfFloat(rows[at + k]!);
        for (let axis = 0; axis < 3; axis++) {
          const k = axis * 4;
          const coord = m(k) * vertex(0) + m(k + 1) * vertex(1) + m(k + 2) * vertex(2) + m(k + 3);
          result.setComponent(axis, result.getComponent(axis) + coord * vertex(12 + j));
        }
      }
      maxError = Math.max(maxError, result.distanceTo(expected));
    });
    expect(maxError, model).toBeLessThan(.005);
  }
});
