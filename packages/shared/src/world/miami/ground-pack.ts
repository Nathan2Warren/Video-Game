import { MIAMI_ORIGIN, navd88ToGameY } from './frame';
import { tileAt, tileKey } from './grid';

/**
 * The shipped ground heights' format (#1338; the offline side is tools/miami/py/ground.py, the files assets/miami/ground/):
 * the NOAA 2021 4 m bare-earth DEMs as one table per 256 m tile, 65 x 65 samples on the tile's corners every 4 m, which is
 * exactly a MiamiGroundField tile (ground.ts). A tile is loaded alone (a byte range of ground.bin from its index entry),
 * inflated (raw deflate, by the caller: this module is pure and has no zlib) and decoded here. The field tile it gives is in
 * game y: the table holds NAVD88, `navd88ToGameY` applies the one sea-level constant, so changing MSL_NAVD88 needs no re-run.
 *
 * Bare earth only: no bridge deck, ramp or other structure is in it (those come from the crossings, #1339).
 */

/** The index file's `meta` (the fields the decoder needs). */
export interface GroundPackMeta {
  readonly tileM: number;
  readonly stepM: number;
  readonly samplesPerSide: number;
  /** Metres NAVD88 per stored step. */
  readonly scale: number;
}

/** One tile's entry in ground.json. tx and tz are packet-local tile indices (world tile minus `groundOriginTile`). */
export interface GroundPackTile {
  readonly tx: number;
  readonly tz: number;
  readonly offset: number;
  readonly bytes: number;
}

/** The world tile holding MIAMI_ORIGIN's corner: a packet-local tile index plus this is the world's. */
export const groundOriginTile = (): { tx: number; tz: number } => tileAt(MIAMI_ORIGIN.x, MIAMI_ORIGIN.z);

/** The field key (grid.ts tileKey) of an index entry. */
export function groundPackTileKey(t: Pick<GroundPackTile, 'tx' | 'tz'>): number {
  const o = groundOriginTile();
  return tileKey(t.tx + o.tx, t.tz + o.tz);
}

/** Decodes one tile's inflated bytes (zigzag varint residuals, predictor left + up - up-left) to game-y heights. */
export function decodeGroundTile(inflated: Uint8Array, meta: Pick<GroundPackMeta, 'samplesPerSide' | 'scale'>): Float32Array {
  const side = meta.samplesPerSide;
  const q = new Int32Array(side * side);
  let at = 0;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      let x = 0;
      let mul = 1;
      for (;;) {
        const b = inflated[at++];
        if (b === undefined) throw new Error('Miami ground: tile data ends early');
        x += (b & 127) * mul;
        if (b < 128) break;
        mul *= 128;
      }
      const r = x % 2 ? -(x + 1) / 2 : x / 2;
      const p = j === 0 ? (i === 0 ? 0 : q[i - 1]!) : i === 0 ? q[(j - 1) * side]! : q[j * side + i - 1]! + q[(j - 1) * side + i]! - q[(j - 1) * side + i - 1]!;
      q[j * side + i] = r + p;
    }
  }
  if (at !== inflated.length) throw new Error('Miami ground: tile data has trailing bytes');
  const out = new Float32Array(q.length);
  for (let k = 0; k < q.length; k++) out[k] = navd88ToGameY(q[k]! * meta.scale);
  return out;
}

/**
 * Decodes a tile's quadtree (ground.json `leaves`, the table's column 1; tools/miami/py/ground.py leaf_bits): pre-order
 * from the whole tile, MSB first, 1 = split into north-west, north-east, south-west, south-east, 0 = a leaf; squares one
 * cell across are leaves and take no bit. Returns per cell (n² of them, row by row) the log2 size in cells of its leaf.
 */
export function decodeGroundLeaves(bits: Uint8Array, n: number): Uint8Array {
  const top = Math.round(Math.log2(n));
  if (1 << top !== n) throw new Error(`Miami ground: ${n} cells a side is not a power of two`);
  const out = new Uint8Array(n * n);
  let at = 0;
  const bit = (): number => {
    const byte = bits[at >> 3];
    if (byte === undefined) throw new Error('Miami ground: leaf data ends early');
    return (byte >> (7 - (at++ & 7))) & 1;
  };
  const node = (level: number, i0: number, j0: number): void => {
    const k = 1 << level;
    if (level === 0 || !bit()) {
      for (let j = j0; j < j0 + k; j++) out.fill(level, j * n + i0, j * n + i0 + k);
      return;
    }
    const h = k >> 1;
    node(level - 1, i0, j0);
    node(level - 1, i0 + h, j0);
    node(level - 1, i0, j0 + h);
    node(level - 1, i0 + h, j0 + h);
  };
  node(top, 0, 0);
  if (bits.length !== Math.ceil(at / 8)) throw new Error('Miami ground: leaf data has trailing bytes');
  return out;
}
