import * as THREE from 'three/webgpu';
import { attribute, materialColor, materialRoughness, mx_noise_float, positionWorld, texture, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECK_TOP, harbourLayout } from '@game/shared/miami-crossings-code';
import { miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { BayfrontBuilder, MARKET_SIGNS, marketSteps, type BayfrontBatch } from '@game/shared/miami-bayfront';
import type { MarineGrowth } from '../water/marine-growth';
import type { District } from './district';

// The hall and the waterfront pavilion have separate rows in the sign atlas.
function signs(b: BayfrontBuilder, night: THREE.Node<'float'>, hallBase: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [i, text] of [
    ...MARKET_SIGNS,
    'MIAMARINA',
    'BAYSIGHT',
    'SALT COCINA',
    'CASA SNAPPER',
    'SEA OAT SURF',
    'REEF CAFÉ',
  ].entries()) {
    const y = 128 * i;
    ctx.fillStyle = ['#18494d', '#9b4940', '#275564', '#18494d', '#923931', '#b5622d', '#295853', '#27465b'][i]!;
    ctx.fillRect(0, y, 1024, 128);
    ctx.strokeStyle = '#f6ce8d';
    ctx.lineWidth = 4;
    ctx.strokeRect(7, y + 7, 1010, 114);
    ctx.fillStyle = '#fff1cf';
    ctx.font = 'bold ' + (i === 0 ? 74 : 94) + 'px Georgia, serif';
    ctx.fillText(text, 512, y + 70, i === 2 ? 730 : 944);
  }
  // The two ends of the marina row hold the slip numbers. Reuse the same
  // lettering material for the painted deck plates, readable from the ramp.
  const { slips } = harbourLayout();
  for (const [i, slip] of slips.entries()) {
    const left = i === 0 ? 0 : 896;
    ctx.fillStyle = '#18494d';
    ctx.fillRect(left, 256, 128, 128);
    ctx.strokeRect(left + 6, 262, 116, 116);
    ctx.fillStyle = '#fff1cf';
    ctx.font = 'bold 74px sans-serif';
    ctx.fillText(slip.id.split(' ').at(-1)!, left + 64, 323, 98);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'miami-owned/brickell-downtown/market-lettering';
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.55 });
  m.map = map;
  const ink = texture(map).rgb;
  m.emissiveNode = ink.mul(night.mul(1.5).add(0.075));
  const panels: THREE.BufferGeometry[] = [];
  const panel = (row: number, x: number, z: number, y: number, yaw: number, w: number, h: number) => {
    const plane = new THREE.PlaneGeometry(w, h);
    const uv = plane.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      if (row === 2) uv.setX(i, 0.128 + uv.getX(i) * 0.744);
      uv.setY(i, (7 - row + 0.035 + uv.getY(i) * 0.93) / 8);
    }
    const p = miamiToWorld(x, z);
    plane.rotateY(yaw);
    plane.translate(p.x, y, p.z);
    panels.push(plane);
  };
  panel(0, -5364.77, -276.55, hallBase + 10.48, Math.PI - 0.381, 14, 1.75);
  const angle = Math.atan2(49.73, 124.13),
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  const onHall = (row: number, u: number, v: number, h: number, yaw: number, w: number, height: number) =>
    panel(row, -5373 + cs * u - sn * v, -256 + sn * u + cs * v, hallBase + h, yaw - angle, w, height);
  // Fascias sit on the shop return walls behind the gallery, clear of columns.
  onHall(3, 61.24, -9.65, 3.68, Math.PI / 2, 9.6, 1.25);
  onHall(3, -66.24, -9.65, 3.68, -Math.PI / 2, 9.6, 1.25);
  onHall(3, -64.24, 14.5, 3.68, -Math.PI / 2, 6.4, 1.18);
  onHall(0, 0, 25.84, 10.42, 0, 14, 1.75);
  for (const [start, n, w] of [
    [-66, 8, 62],
    [4, 7, 57],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const u = start + ((i + 0.5) * w) / n;
      onHall(4 + (i % 4), u, -16.36, 3.59, Math.PI, 5.2, 0.52);
      onHall(4 + ((i + 2) % 4), u, -2.94, 3.59, 0, 5.2, 0.52);
    }
  }
  const pavilion = b.building('dt-w263238667').base;
  panel(1, -5269.08, -304.73, pavilion + 5.1, Math.PI - 0.044, 11.2, 1.67);
  panel(1, -5294.52, -281.4, pavilion + 5.1, -Math.PI / 2 - 0.05, 11.2, 1.67);
  panel(2, -5301.24, -238.21, b.building('dt-w484563422').base + 3.84, -Math.PI / 2 - 0.373, 8.9, 1.46);
  for (const [i, s] of slips.entries()) {
    const plate = new THREE.PlaneGeometry(1.1, 1.1);
    const uv = plate.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i * 7 + 0.02 + uv.getX(k) * 0.96) / 8, (5.02 + uv.getY(k) * 0.96) / 8);
    plate.rotateX(-Math.PI / 2).rotateY(Math.atan2(-s.nz, s.nx));
    plate.translate(s.x - s.nx, DECK_TOP + 0.012, s.z - s.nz);
    panels.push(plate);
  }
  const g = mergeGeometries(panels);
  for (const plane of panels) plane.dispose();
  return new THREE.Mesh(g, m);
}

// The existing merged marina mesh also covers the Miami River. Keep its
// original finish outside the basin, including the original roughness.
function tideBand(d: District, growth: MarineGrowth) {
  if (!d.deck) return;
  const m = d.deck as THREE.MeshStandardNodeMaterial;
  const p = miamiToWorld(-5319, -394);
  const mask = positionWorld.x.sub(p.x).abs().lessThan(128).and(positionWorld.z.sub(p.z).abs().lessThan(147));
  growth.apply(m, 'concrete');
  m.colorNode = mask.select(m.colorNode as THREE.Node<'vec3'>, materialColor.rgb);
  m.roughnessNode = mask.select(m.roughnessNode!, materialRoughness);
  m.emissiveNode = mask.select(m.emissiveNode!, vec3(0));
  m.needsUpdate = true;
}

export function* marketView(
  d: District,
  night: THREE.Node<'float'>,
  growth: MarineGrowth,
  geometry: (batch: BayfrontBatch) => THREE.BufferGeometry,
  add: (mesh: THREE.Mesh, distance: number) => void
): Generator<void, THREE.Texture> {
  const b = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), d.options.field, true);
  const hallBase = yield* marketSteps(b);
  tideBand(d, growth);
  for (const finish of ['concrete', 'timber', 'stone'] as const) {
    const pieces: THREE.BufferGeometry[] = [];
    for (const batch of b.batches.values()) if (batch.finish === finish) pieces.push(geometry(batch));
    const g = mergeGeometries(pieces);
    for (const p of pieces) p.dispose();
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.76, vertexColors: true });
    if (finish === 'stone') {
      m.colorNode = vec3(1, 0.987, 0.95).mul(mx_noise_float(positionWorld.mul(2.1)).mul(0.035).add(1));
      m.emissiveNode = attribute('color', 'vec3').mul(attribute('glow', 'float')).mul(night);
    } else {
      growth.apply(m, finish);
    }
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'baysight-' + finish;
    mesh.receiveShadow = true;
    add(mesh, finish === 'stone' ? 425 : 108);
    yield;
  }
  const lettering = signs(b, night, hallBase);
  lettering.name = 'baysight-lettering';
  add(lettering, 210);
  return lettering.material.map!;
}
