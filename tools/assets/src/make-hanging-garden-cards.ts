/**
 * One-off: builds assets/models/props/garden/hanging-garden-cards.glb, the leaf sheet of the Pérez Art Museum's hanging
 * gardens (packages/client/src/miami/pamm-gardens.ts), from four scanned Poly Haven plants (CC0, see CREDITS.md): Fern 02,
 * Anthurium Botany 01, Calathea Orbifolia 01 and Shrub 02. The glb holds no real geometry: one alpha-tested material on a
 * unit quad, so the asset pipeline compresses its texture. Its colour map is a 2 x 2 atlas of 512 px cells:
 *   - 0 (top left): a lush clump, anthurium, calathea and shrub leaves fanned out from its middle, the deep ones darker;
 *   - 1 (top right): a lighter clump, mostly the shrub's narrow leaves and calathea, for the sunnier faces;
 *   - 2 (bottom left): trailing fern fronds hanging from the top edge;
 *   - 3 (bottom right): a spray of big anthurium and calathea leaves from the bottom middle (leaves standing out).
 *
 *   tsx src/make-hanging-garden-cards.ts <dir with the 1k diffuse and alpha PNGs of the four plants>
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-hanging-garden-cards.ts <dir>');

type Rect = [x: number, y: number, w: number, h: number];
/** A leaf in a source map: its box, and which way its tip points there (degrees clockwise from up). */
interface Leaf {
  plant: string;
  rect: Rect;
  tip: number;
}

const FERNS: Leaf[] = [
  [90, 110, 150, 860], [320, 30, 150, 750], [540, 20, 140, 490], [520, 520, 120, 470], [730, 110, 150, 810],
].map((rect) => ({ plant: 'fern_02', rect: rect as Rect, tip: 0 }));
const ANTHURIUM: Leaf[] = [
  { plant: 'anthurium_botany_01', rect: [36, 50, 430, 180], tip: 90 },
  { plant: 'anthurium_botany_01', rect: [496, 30, 510, 210], tip: 90 },
  { plant: 'anthurium_botany_01', rect: [626, 260, 380, 150], tip: 90 },
  { plant: 'anthurium_botany_01', rect: [226, 330, 430, 160], tip: 90 },
  { plant: 'anthurium_botany_01', rect: [26, 500, 680, 240], tip: 90 },
  { plant: 'anthurium_botany_01', rect: [786, 430, 200, 550], tip: 0 },
  { plant: 'anthurium_botany_01', rect: [46, 740, 690, 260], tip: 90 },
];
const CALATHEA: Leaf[] = [[40, 16, 390, 450], [470, 16, 430, 440], [40, 526, 390, 450], [470, 526, 430, 430]]
  .map((rect) => ({ plant: 'calathea_orbifolia_01', rect: rect as Rect, tip: 0 }));
const SHRUB: Leaf[] = [
  [176, 296, 140, 580], [326, 86, 60, 360], [346, 416, 70, 390], [536, 326, 100, 540], [696, 416, 110, 430], [726, 36, 70, 380], [846, 376, 120, 460], [866, 36, 50, 340],
].map((rect) => ({ plant: 'shrub_02', rect: rect as Rect, tip: 0 }));

/** RGB and a separate alpha, as raw RGBA (sharp's joinChannel dropped the alpha here). */
function interleave(rgb: Buffer, alpha: Buffer): Buffer {
  const out = Buffer.alloc(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    out[i * 4] = rgb[i * 3]!;
    out[i * 4 + 1] = rgb[i * 3 + 1]!;
    out[i * 4 + 2] = rgb[i * 3 + 2]!;
    out[i * 4 + 3] = alpha[i]!;
  }
  return out;
}

/** Each plant's colour map with its alpha joined, as raw RGBA. */
const maps = new Map<string, Buffer>();
for (const plant of ['fern_02', 'anthurium_botany_01', 'calathea_orbifolia_01', 'shrub_02']) {
  const alpha = await sharp(join(dir, `${plant}_alpha_1k.png`)).extractChannel(0).toColourspace('b-w').normalise().raw({ depth: 'uchar' }).toBuffer();
  if (alpha.length !== 1024 * 1024) throw new Error(`${plant}: alpha is ${alpha.length} bytes`);
  const rgb = await sharp(join(dir, `${plant}_diff_1k.png`)).removeAlpha().raw().toBuffer();
  maps.set(plant, await sharp(interleave(rgb, alpha), { raw: { width: 1024, height: 1024, channels: 4 } }).png().toBuffer());
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CELL = 512;
/** Each cell is drawn on a canvas this much bigger all round, then cut out (leaves may hang over its edge). */
const PAD = 400;

/** One leaf placed: its stem at (x, y) of the cell, its tip pointing `dir` (degrees clockwise from up), `len` px long. */
interface Placed {
  leaf: Leaf;
  x: number;
  y: number;
  dir: number;
  len: number;
  /** Brightness (the leaves underneath are darker). */
  lum: number;
}

async function leafImage(p: Placed): Promise<{ input: Buffer; left: number; top: number }> {
  const [x, y, w, h] = p.leaf.rect;
  // Upright first (tip up), at its length.
  const upright = await sharp(maps.get(p.leaf.plant)!).extract({ left: x, top: y, width: w, height: h }).rotate(-p.leaf.tip, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const meta = await sharp(upright).metadata();
  const s = p.len / meta.height!;
  const [uw, uh] = [Math.max(2, Math.round(meta.width! * s)), Math.max(2, Math.round(meta.height! * s))];
  const sized = await sharp(upright).resize(uw, uh).modulate({ brightness: p.lum }).png().toBuffer();
  const turned = await sharp(sized).rotate(p.dir, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const tm = await sharp(turned).metadata();
  // Where the stem (the upright leaf's bottom middle) lands after the turn: its offset from the middle, turned clockwise.
  const a = (p.dir * Math.PI) / 180;
  const [bx, by] = [-(uh / 2) * Math.sin(a), (uh / 2) * Math.cos(a)];
  return { input: turned, left: Math.round(PAD + p.x - tm.width! / 2 - bx), top: Math.round(PAD + p.y - tm.height! / 2 - by) };
}

async function cell(placed: Placed[]): Promise<Buffer> {
  const layers = await Promise.all(placed.map(leafImage));
  const size = CELL + PAD * 2;
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer()
    .then((b) => sharp(b).extract({ left: PAD, top: PAD, width: CELL, height: CELL }).png().toBuffer());
}

/** A clump: leaves fanned out from round the middle, tips outward, the first (deepest) darkest, kept inside the cell. */
function clump(seed: number, pool: Leaf[], n: number, len: [number, number]): Placed[] {
  const rng = mulberry32(seed);
  const out: Placed[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const ang = rng() * 360;
    const r = rng() * 110 * (1 - t * 0.5);
    const a = (ang * Math.PI) / 180;
    const l = len[0] + rng() * (len[1] - len[0]) * (1 - t * 0.4);
    // Keep the tip inside the cell: the reach from the middle is the stem's radius plus the leaf.
    const reach = Math.min(l, 236 - r);
    out.push({ leaf: pool[Math.floor(rng() * pool.length)]!, x: 256 + Math.sin(a) * r, y: 256 - Math.cos(a) * r, dir: ang + (rng() - 0.5) * 40, len: Math.max(60, reach), lum: 0.55 + 0.5 * t + (rng() - 0.5) * 0.12 });
  }
  return out;
}

const rng = mulberry32(7);
const fronds: Placed[] = [];
for (let i = 0; i < 9; i++) {
  const x = 50 + (i / 8) * 412 + (rng() - 0.5) * 30;
  // Hanging: the stem at the top edge, the tip down (180), fanned a little.
  fronds.push({ leaf: FERNS[i % FERNS.length]!, x, y: 4 + rng() * 30, dir: 180 + (x - 256) * 0.05 + (rng() - 0.5) * 12, len: 380 + rng() * 120, lum: 0.75 + rng() * 0.35 });
}
const spray: Placed[] = [];
for (let i = 0; i < 9; i++) {
  const big = [...ANTHURIUM, ...CALATHEA];
  const dir = -78 + (i / 8) * 156 + (rng() - 0.5) * 14;
  spray.push({ leaf: big[Math.floor(rng() * big.length)]!, x: 256 + (rng() - 0.5) * 30, y: 500, dir, len: 150 + rng() * 110 - Math.abs(dir) * 0.5, lum: 0.8 + rng() * 0.3 });
}

const cells = await Promise.all([
  cell(clump(11, [...ANTHURIUM, ...ANTHURIUM, ...CALATHEA, ...SHRUB, ...FERNS], 50, [110, 200])),
  cell(clump(23, [...SHRUB, ...CALATHEA, ...FERNS, ...FERNS, ...ANTHURIUM], 56, [110, 190])),
  cell(fronds),
  cell(spray),
]);
const sheet = await sharp({ create: { width: CELL * 2, height: CELL * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(cells.map((input, k) => ({ input, left: (k % 2) * CELL, top: Math.floor(k / 2) * CELL })))
  .png()
  .toBuffer();
// Leaf green under the cut-away pixels, so the mips and the alpha test's edge don't bleed dark.
const alpha = await sharp(sheet).extractChannel(3).raw().toBuffer();
const flat = await sharp(sheet).flatten({ background: { r: 52, g: 66, b: 38 } }).raw().toBuffer();
const png = await sharp(interleave(flat, alpha), { raw: { width: CELL * 2, height: CELL * 2, channels: 4 } }).png().toBuffer();
if (process.env.PREVIEW) writeFileSync(process.env.PREVIEW, png);

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('hanging-garden-cards');
const material = doc
  .createMaterial('hanging-garden')
  .setAlphaMode('MASK')
  .setAlphaCutoff(0.5)
  .setDoubleSided(true)
  .setRoughnessFactor(0.75)
  .setMetallicFactor(0)
  .setBaseColorTexture(doc.createTexture('hanging-garden').setImage(new Uint8Array(png)).setMimeType('image/png'));
const prim = doc
  .createPrimitive()
  .setMaterial(material)
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer))
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0])).setBuffer(buffer))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0])).setBuffer(buffer));
scene.addChild(doc.createNode('hanging-garden').setMesh(doc.createMesh('hanging-garden').addPrimitive(prim)));
const out = resolve(import.meta.dirname, '../../../assets/models/props/garden/hanging-garden-cards.glb');
writeFileSync(out, await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc));
console.error(`${out} written`);
