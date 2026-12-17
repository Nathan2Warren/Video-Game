/**
 * Run `pnpm --filter @game/assets crowd` to measure the first two street looks on both tiers.
 * Output and cache live in tools/assets/dist/crowd, outside dist-assets and the default build.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { NodeIO } from '@gltf-transform/core';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clipSetKey, listClipSets } from './animations';
import { bakeCrowdBody, type CrowdClip } from './crowd-bake';

// First two entries of tierCast() in pedestrians-view.ts. Exercise both Rocketbox rigs.
const CAST = [
  { model: 'characters/civilian-21', rig: 'rocketbox/female' },
  { model: 'characters/civilian-37', rig: 'rocketbox/male' },
];
const TIERS = { low: 800, medium: 1500 };
const CLIP_SETS = [
  { suffix: '', loops: [{ name: 'walk', fps: 12 }, { name: 'idle', fps: 3 }] },
  { suffix: '-idles', loops: [{ name: 'idleShift', fps: 6 }] },
];

type Bake = Awaited<ReturnType<typeof bakeCrowdBody>>;
type Entry = Bake['geometry'] & { model: string; file: string; bytes: number };
const assets = resolve(import.meta.dirname, '../../../assets');

/** Node has no image decoder. Keep material names and UVs but don't ask the loader for pixels. */
export async function loadBody(bytes: Uint8Array) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const body = await io.readBinary(bytes);
  for (const texture of body.getRoot().listTextures()) texture.dispose();
  const stripped = await io.writeBinary(body);
  return (await new GLTFLoader().parseAsync(Uint8Array.from(stripped).buffer, '')).scene;
}

export async function buildCrowd(dir: string) {
  mkdirSync(dir, { recursive: true });
  const index = join(dir, 'manifest.json');
  const previous: Record<string, Entry> = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')) : {};
  const manifest: Record<string, Entry> = {};
  const sets = listClipSets(join(assets, 'animations'));
  // A change to the inputs, sampling or binary layout invalidates all affected entries.
  const recipe = createHash('sha256').update(readFileSync(import.meta.filename))
    .update(readFileSync(join(import.meta.dirname, 'crowd-bake.ts')));
  let baked = 0;
  for (const { model, rig } of CAST) {
    const bytes = readFileSync(join(assets, 'models', model + '.glb'));
    const sources = CLIP_SETS.map(({ suffix, loops }) => {
      const source = sets.find((s) => s.id === rig + suffix);
      if (!source) throw new Error(`Missing crowd clip set ${rig + suffix}`);
      return { source, loops };
    });
    const key = recipe.copy().update(bytes);
    for (const { source } of sources) key.update(clipSetKey(source, 1));
    let body: Awaited<ReturnType<typeof loadBody>> | undefined;
    const clips: CrowdClip[] = [];
    for (const [tier, budget] of Object.entries(TIERS)) {
      const id = `crowd/${model.split('/')[1]}/${tier}`;
      const file = key.copy().update(String(budget)).digest('hex').slice(0, 24) + '.bin';
      const path = join(dir, file);
      const cached = previous[id];
      if (cached?.file === file && existsSync(path) && statSync(path).size === cached.bytes) {
        manifest[id] = cached;
        continue;
      }
      if (!body) {
        body = await loadBody(bytes);
        for (const { source, loops } of sources) {
          const { animations } = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(source.glb)).buffer, '');
          for (const loop of loops) {
            const clip = animations.find((a) => a.name === loop.name);
            if (!clip) throw new Error(`Missing ${source.id} clip ${loop.name}`);
            clips.push({ clip, fps: loop.fps });
          }
        }
      }
      const { geometry, uv, indices, texture } = await bakeCrowdBody(body, clips, budget);
      // Contiguous typed arrays: float32 UV pairs, RGBA16UI animation texture, uint16 triangle indices.
      const binary = Buffer.concat([Buffer.from(uv.buffer), Buffer.from(texture.buffer), Buffer.from(indices.buffer)]);
      writeFileSync(path, binary);
      manifest[id] = { model, file, bytes: binary.length, ...geometry };
      baked++;
    }
  }
  writeFileSync(index, JSON.stringify(manifest, null, 2) + '\n');
  return { manifest, baked };
}

if (process.argv[1] === import.meta.filename) {
  const { manifest, baked } = await buildCrowd(resolve(import.meta.dirname, '../dist/crowd'));
  for (const [id, m] of Object.entries(manifest)) {
    console.log(`${id}: ${m.sourceTriangles} -> ${m.triangles} triangles, ${m.width} vertices x ${m.frames} frames, ${m.bytes} bytes including geometry`);
  }
  console.log(`${baked} new bakes`);
}
