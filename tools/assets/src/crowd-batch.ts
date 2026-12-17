/** Miami crowd batch. Keep the small two-body VAT in crowd.ts as the reference decoder. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { AnimationMixer, DataUtils, Matrix4, SkinnedMesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PED_CAST } from '../../../packages/client/src/ped-cast';
import type { CrowdBatch, CrowdLoop } from '../../../packages/client/src/miami/crowd-format';
import { LUCERO_BODIES } from '../../../packages/shared/src/world/club-lucero-people';
import { beachLoops, beachPose, type BeachLoop } from './ocean-drive-poses';
import { loadBody } from './crowd';
import { reduceBody } from './crowd-bake';
import { groundClips, GROUNDED_SETS } from './ground-clips';

const root = resolve(import.meta.dirname, '../../../assets');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cast = new Map(PED_CAST.map(({ model, clips }) => [model, clips]));
for (const b of LUCERO_BODIES) cast.set(b.model, b.female ? 'rocketbox/female' : 'rocketbox/male');

const sets: Record<string, Record<string, number>> = {
  '': { walk: 16, jog: 16, idle: 3, lie: 3 },
  '-idles': { idleBus: 4, idleRest: 5, idleShift: 6, idleStill: 3 },
  '-party': { chat: 8, drink: 8, cheer: 10, twist: 16, salsa: 16, charleston: 16, sit: 6 },
  '-hostage': { cowerHold: 6 },
};
const tiers = { low: { triangles: 800, tile: 128 }, medium: { triangles: 1500, tile: 192 } };
const source = (model: string) => join(root, 'models', model + '.glb');
const animation = (id: string) => join(root, 'animations', id + '.glb');
const half = DataUtils.toHalfFloat;

/** Three rows per joint. The last row of each loop repeats its first so hardware
 * bilinear filtering can interpolate in time without sampling the next clip. */
async function bakeRig(body: Object3D, rig: string, matrices: number[], batch: CrowdBatch) {
  const skin = body.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  const { bones, boneInverses } = skin.skeleton;
  const joints = new Map(bones.map((bone, i) => [bone.name, i]));
  batch.joints = Math.max(batch.joints, bones.length);
  const mixer = new AnimationMixer(body);
  const loops: Record<string, CrowdLoop> = {};
  batch.loops[rig] = loops;
  const matrix = new Matrix4();
  // No prone PartyAct yet. Lay the neutral breathing loop on its back, centred at the hips.
  const recumbent = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 0.15, 0.9);
  function sample(lie: boolean) {
    body.updateMatrixWorld(true);
    for (let i = 0; i < batch.joints; i++) {
      if (i >= bones.length) { matrices.push(...Array(12).fill(0)); continue; }
      matrix.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
      if (lie) matrix.premultiply(recumbent);
      const e = matrix.elements;
      for (let j = 0; j < 3; j++) matrices.push(e[j]!, e[j + 4]!, e[j + 8]!, e[j + 12]!);
    }
    batch.frames++;
  }
  for (const [suffix, rates] of Object.entries(sets)) {
    const id = rig + suffix;
    const doc = await io.read(animation(id));
    if (GROUNDED_SETS[id]) groundClips(doc, GROUNDED_SETS[id]);
    const { animations } = await new GLTFLoader().parseAsync(Uint8Array.from(await io.writeBinary(doc)).buffer, '');
    for (const [name, fps] of Object.entries(rates)) {
      const clip = animations.find((a) => a.name === (name === 'lie' ? 'idle' : name));
      if (!clip) throw new Error(`Missing ${id} ${name}`);
      const action = mixer.clipAction(clip).play();
      const count = Math.ceil(clip.duration * fps);
      loops[name] = { first: batch.frames, duration: clip.duration, count };
      for (let frame = 0; frame <= count; frame++) {
        mixer.setTime((frame % count) * clip.duration / count);
        sample(name === 'lie');
      }
      // Pose against a fixed sample, restoring even unkeyed bones between
      // frames. A mixer can skip tracks whose value hasn't changed.
      if (name === 'sit' || name === 'idle') {
        mixer.setTime(0);
        const rest = [body, ...bones].map(b => ({ b, p: b.position.clone(), q: b.quaternion.clone() }));
        const reset = () => {
          for (const { b, p, q } of rest) { b.position.copy(p); b.quaternion.copy(q); }
          body.updateMatrixWorld(true);
        };
        for (const act of Object.keys(beachLoops) as BeachLoop[]) {
          if ((act === 'eat') !== (name === 'sit')) continue;
          const duration = beachLoops[act], count = duration * (act === 'jumpSet' ? 16 : 8);
          const loop = loops[act] = { first: batch.frames, duration, count } as CrowdLoop;
          for (let f = 0; f <= count; f++) {
            reset();
            const grips = beachPose(body, act, (f % count) / count);
            if (grips.length) (loop.grips ??= []).push(...grips);
            sample(false);
          }
        }
        reset();
      }
      action.stop();
    }
  }
  return joints;
}

async function bake(triangles: number, tile: number) {
  await MeshoptSimplifier.ready;
  const columns = 8;
  const width = columns * tile, height = Math.ceil(cast.size / columns) * tile * 1.5;
  const atlas = Buffer.alloc(width * height * 4);
  const batch: CrowdBatch = { looks: [], loops: {}, frames: 0, joints: 0, triangles, vertices: 0, tile, columns, vatBytes: 0 };
  const rigs = new Map<string, Map<string, number>>();
  const matrices: number[] = [];
  const indices = new Uint16Array(cast.size * triangles * 3);
  const records: number[][] = [];
  for (const [model, rig] of cast) {
    const slot = batch.looks.length;
    const bytes = readFileSync(source(model));
    const body = await loadBody(bytes);
    if (!rigs.has(rig)) rigs.set(rig, await bakeRig(body, rig, matrices, batch));
    const joints = rigs.get(rig)!;
    const reduced = reduceBody(body, triangles);
    batch.vertices = Math.max(batch.vertices, reduced.vertices.length);
    batch.looks.push({ model, rig, vertices: reduced.vertices.length, triangles: reduced.indices.length / 3 });
    const frames = Object.values(batch.loops[rig]!).reduce((n, loop) => n + loop.count, 0);
    batch.vatBytes += frames * reduced.vertices.length * 8;
    indices.set(reduced.indices.map(half), slot * triangles * 3);
    const data: number[] = [];
    records.push(data);
    const doc = await io.readBinary(bytes);
    const originX = slot % columns * tile, originY = Math.floor(slot / columns) * tile * 1.5;
    for (const part of reduced.parts) {
      const material = doc.getRoot().listMaterials().find((m) => m.getName() === part.material);
      const image = material?.getBaseColorTexture()?.getImage();
      if (!image) throw new Error(`No crowd albedo for ${model} ${part.material}`);
      const clothes = part.material.endsWith('_body'), hair = part.material.endsWith('_opacity');
      const side = clothes ? tile : tile / 2;
      const x = originX + (hair ? side : 0), y = originY + (clothes ? 0 : tile);
      const pixels = await sharp(image).resize(side, side, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
      for (let line = 0; line < side; line++) pixels.copy(atlas, ((y + line) * width + x) * 4, line * side * 4, (line + 1) * side * 4);
      for (let i = part.firstVertex; i < part.firstVertex + part.vertices; i++) {
        const { mesh, source } = reduced.vertices[i]!;
        const g = mesh.geometry;
        const point = new Vector3().fromBufferAttribute(g.getAttribute('position'), source).applyMatrix4(mesh.bindMatrix);
        const normal = new Vector3().fromBufferAttribute(g.getAttribute('normal'), source).transformDirection(mesh.bindMatrix);
        const coord = (v: number) => Math.max(0.5, Math.min(side - 0.5, v * side));
        // Signs identify body and hair without another texture channel.
        const u = (x + coord(reduced.uv[i * 2]!)) / width, v = (y + coord(reduced.uv[i * 2 + 1]!)) / height;
        data.push(...point.toArray(), clothes ? -u : u, ...normal.toArray(), hair ? -v : v);
        for (let k = 0; k < 4; k++) {
          const bone = mesh.skeleton.bones[g.getAttribute('skinIndex').getComponent(source, k)]!;
          const j = joints.get(bone.name);
          if (j === undefined && g.getAttribute('skinWeight').getComponent(source, k)) throw new Error(`Missing joint ${model} ${bone.name}`);
          data.push(j ?? 0);
        }
        for (let k = 0; k < 4; k++) data.push(g.getAttribute('skinWeight').getComponent(source, k));
      }
    }
  }
  if (batch.vertices > 2048 || matrices.length !== batch.frames * batch.joints * 12) throw new Error('Incompatible crowd mesh or rig');
  const geometry = new Uint16Array(cast.size * batch.vertices * 16);
  records.forEach((data, i) => geometry.set(data.map(half), i * batch.vertices * 16));
  const header = Buffer.from(JSON.stringify(batch));
  const prefix = Buffer.alloc(4 + header.length + header.length % 2, 32);
  prefix.writeUInt32LE(prefix.length - 4);
  header.copy(prefix, 4);
  const rows = Uint16Array.from(matrices, half);
  const payload = Buffer.concat([prefix, Buffer.from(rows.buffer), Buffer.from(indices.buffer), Buffer.from(geometry.buffer), atlas]);
  if (payload.length > (tile === tiers.low.tile ? 7.8e6 : 15.8e6)) throw new Error(`Crowd budget: ${payload.length}`);
  return gzipSync(payload);
}

export async function buildCrowdBatches(out: string, cache = join(root, 'crowd-cache')) {
  mkdirSync(cache, { recursive: true });
  mkdirSync(join(out, 'crowd'), { recursive: true });
  const key = createHash('sha256').update(JSON.stringify([...cast]));
  for (const file of ['crowd-batch.ts', 'crowd-bake.ts', 'crowd.ts', 'ground-clips.ts', 'ocean-drive-poses.ts', '../../../packages/client/src/limb-ik.ts']) key.update(readFileSync(join(import.meta.dirname, file)));
  for (const model of cast.keys()) key.update(readFileSync(source(model)));
  for (const rig of new Set(cast.values())) for (const suffix of Object.keys(sets)) key.update(readFileSync(animation(rig + suffix)));
  let baked = 0;
  const manifest: Record<string, string> = {};
  for (const [tier, { tile, triangles }] of Object.entries(tiers)) {
    const hash = key.copy().update(tier).digest('hex').slice(0, 20);
    const name = `${tier}.${hash}.bin`;
    const path = join(cache, name);
    if (!existsSync(path)) {
      writeFileSync(path, await bake(triangles, tile));
      baked++;
    }
    copyFileSync(path, join(out, 'crowd', name));
    manifest['crowd/' + tier] = 'crowd/' + name;
  }
  return { baked, manifest };
}
