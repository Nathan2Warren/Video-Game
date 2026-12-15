/**
 * Tests and the data tools only (#1338): Miami's shipped ground table decoded through the game's own decoder into a field,
 * as the server's and the client's tables make it (ground-store.ts). Read with Node's built-ins through
 * process.getBuiltinModule (shared has no Node types); never imported by the game.
 */
import { decodeGroundLeaves, decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from './ground-pack';
import type { MiamiGroundField } from './ground';
import { makeGroundField } from './ground-mesh';

interface Fs {
  readFileSync(path: string, encoding?: string): Uint8Array & { toString(): string };
}
interface Zlib {
  inflateRawSync(data: Uint8Array): Uint8Array;
}
const builtin = <T>(name: string): T => (globalThis as unknown as { process: { getBuiltinModule(n: string): T } }).process.getBuiltinModule(name);

const shipped = new Map<string, MiamiGroundField>();

/** The shipped field from the ground table's directory (the caller names it: game code reads tables by id, #1551), decoded once a process. */
export function shippedGround(dir: string): MiamiGroundField {
  const done = shipped.get(dir);
  if (done) return done;
  const fs = builtin<Fs>('node:fs');
  const zlib = builtin<Zlib>('node:zlib');
  const bin = fs.readFileSync(`${dir}/ground.bin`);
  const index = JSON.parse(fs.readFileSync(`${dir}/ground.json`, 'utf8').toString()) as { meta: GroundPackMeta; tiles: (GroundPackTile & { leaves: string })[] };
  const tiles = new Map<number, Float32Array>();
  const leaves = new Map<number, Uint8Array>();
  for (const t of index.tiles) {
    tiles.set(groundPackTileKey(t), decodeGroundTile(zlib.inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), index.meta));
    const hex = t.leaves;
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    leaves.set(groundPackTileKey(t), decodeGroundLeaves(bytes, index.meta.samplesPerSide - 1));
  }
  const field = makeGroundField(index.meta.stepM, tiles, leaves);
  shipped.set(dir, field);
  return field;
}
