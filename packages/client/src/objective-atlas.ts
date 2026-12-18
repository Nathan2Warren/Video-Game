import * as THREE from 'three/webgpu';
import { OBJECTIVE_COLORS, paintEmblem, type ObjectiveKind } from './objective-art';

// Fifteen badges plus a neutral tile of reusable light effects. All pixel coordinates
// below are local to a cell. Atlas edges have padding for texture filtering.
const CELL = 320;
const SIZE = 4 * CELL;
const tau = Math.PI * 2;
const kinds = Object.keys(OBJECTIVE_COLORS) as ObjectiveKind[];

function tile(index: number, x = 0, y = 0, width = CELL, height = CELL) {
  const left = (index % 4 * CELL + x) / SIZE;
  const top = 1 - (Math.floor(index / 4) * CELL + y) / SIZE;
  return { left, right: left + width / SIZE, top, bottom: top - height / SIZE };
}

export const badges = new Map(kinds.map((kind, i) => [kind, {
  uv: tile(i), tint: new THREE.Color(OBJECTIVE_COLORS[kind]),
}]));
export const pool = tile(15, 4, 4, 224, 224);
export const beam = tile(15, 232, 4, 84, 236);
export const white = tile(15, 128, 278, 0, 0);

function halo(c: CanvasRenderingContext2D, r: number, color: string) {
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, color + 'ec');
  g.addColorStop(0.44, color + '76');
  g.addColorStop(1, color + '00');
  c.fillStyle = g;
  c.fillRect(-r, -r, 2 * r, 2 * r);
}

function emblem(c: CanvasRenderingContext2D, kind: ObjectiveKind) {
  const color = OBJECTIVE_COLORS[kind];
  halo(c, 157, color);
  c.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8;
    c.beginPath();
    c.arc(0, 0, 131, a + 0.045, a + tau / 8 - 0.045);
    c.strokeStyle = '#10142bba';
    c.lineWidth = 12;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.stroke();
  }
  c.fillStyle = '#fff';
  c.fill(new Path2D('M-19 139 L0 145 L19 139 L0 156Z'));
  paintEmblem(c, kind);
}

/** White optics take the tint of each projector when drawn. The outer stroke
 * meets the interaction radius, with four inward arrows and twelve lit ticks. */
function optics(c: CanvasRenderingContext2D) {
  c.save();
  c.translate(116, 116);
  halo(c, 110, '#ffffff');
  c.strokeStyle = c.fillStyle = '#fff';
  for (let i = 0; i < 12; i++) {
    c.beginPath();
    c.arc(0, 0, 110, 0.026, tau / 12 - 0.026);
    c.lineWidth = 3;
    c.stroke();
    c.beginPath();
    c.arc(0, 0, 104, 0.076, tau / 12 - 0.076);
    c.lineWidth = 1.4;
    c.stroke();
    c.fillRect(-1.5, -110, 3, 10);
    if (!(i % 3)) c.fill(new Path2D('M-12 -95 L0 -90 L12 -95 L12 -90 L0 -84 L-12 -90Z'));
    c.rotate(tau / 12);
  }
  c.restore();

  c.translate(274, 240);
  const shaft = c.createLinearGradient(0, -236, 0, 0);
  shaft.addColorStop(0, '#ffffff00');
  shaft.addColorStop(0.78, '#ffffff50');
  shaft.addColorStop(1, '#ffffffc0');
  c.fillStyle = shaft;
  for (const width of [11, 23, 40]) {
    c.beginPath();
    c.moveTo(-width / 2, 0);
    c.lineTo(-width, -236);
    c.lineTo(width, -236);
    c.lineTo(width / 2, 0);
    c.fill();
  }
  for (let i = 0; i < 28; i++) {
    c.fillStyle = i % 4 ? '#ffffff99' : '#fff';
    c.fillRect(Math.sin(i * 2.3) * 35, -15 - i * 83 % 188, 1.5, 2 + i % 4);
  }
  c.fillStyle = '#fff';
  c.fillRect(-196, 10, 100, 56);
}

export function objectiveAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d')!;
  kinds.forEach((kind, i) => {
    c.save();
    c.translate((i % 4 + 0.5) * CELL, (Math.floor(i / 4) + 0.5) * CELL);
    emblem(c, kind);
    c.restore();
  });
  c.translate(3 * CELL, 3 * CELL);
  optics(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
