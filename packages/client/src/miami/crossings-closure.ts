import * as THREE from 'three/webgpu';
import type { CrossingBox } from '@game/shared/miami-crossings-code';
import { civicCanvas, whiteTexel } from './civic-canvas';
import { boxPart, place, tint, type Part } from './crossings-geometry';

const SHEET_SIZE = 512;

/** One sheet for both closures. The sign, amber buttons and orange tape occupy
 * the top 320, middle 64 and bottom 128 pixels respectively. */
export function closureSheet(): THREE.Texture {
  const sheet = civicCanvas(SHEET_SIZE, SHEET_SIZE);
  if (!sheet) return whiteTexel();
  const { canvas, context: c } = sheet;
  c.fillStyle = '#fffef6';
  c.fillRect(0, 0, SHEET_SIZE, SHEET_SIZE);
  c.lineWidth = 9;
  c.strokeStyle = c.fillStyle = '#101317';
  c.strokeRect(15, 15, 482, 290);
  c.font = 'bold 116px Arial, sans-serif';
  c.textAlign = 'center';
  // Keep the stems dark when the sign mips down on a long approach.
  c.lineWidth = 6;
  for (const [word, y] of [['ROAD', 138], ['CLOSED', 266]] as const) {
    c.strokeText(word, SHEET_SIZE / 2, y, 436);
    c.fillText(word, SHEET_SIZE / 2, y, 436);
  }
  c.fillRect(0, 320, 64, 64);
  for (const [radius, colour] of [[28, '#f07800'], [22, '#ffbf11'], [14, '#ffdf67']] as const) {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(32, 352, radius, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = '#ff5500';
  for (let x = -128; x < SHEET_SIZE; x += 128) {
    c.beginPath();
    c.moveTo(x, 384);
    c.lineTo(x + 64, 384);
    c.lineTo(x + 192, SHEET_SIZE);
    c.lineTo(x + 128, SHEET_SIZE);
    c.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** The wall itself is the shared end box. All hardware sits on it, with the
 * reflective faces looking back up the approach (local -x, driver's right +z). */
export function closureParts(b: CrossingBox, atStart: boolean, concrete: Part[], faces: Part[]): void {
  const yaw = b.yaw + (atStart ? Math.PI : 0);
  const top = b.y + b.sy / 2;
  const steel = (x: number, y: number, z: number, sx: number, sy: number, sz: number, colour: number) => {
    const g = boxPart({ x, y, z, sx, sy, sz, yaw: 0 });
    concrete.push(tint(place(g, b.x, top, b.z, yaw), colour));
  };
  const face = (x: number, y: number, z: number, w: number, h: number, row: number, pixels: number, width = SHEET_SIZE) => {
    const g = new THREE.PlaneGeometry(Math.abs(w), h);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = w < 0 ? 1 - uv.getX(i) : uv.getX(i);
      uv.setXY(i, u * width / SHEET_SIZE, 1 - (row + (1 - uv.getY(i)) * pixels) / SHEET_SIZE);
    }
    faces.push(place(g.rotateY(-Math.PI / 2).translate(x, y, z), b.x, top, b.z, yaw));
  };

  // Galvanised posts and the back of the sign, then its forward face.
  for (const z of [-0.74, 0.74]) steel(0, 0.83, z, 0.09, 1.66, 0.09, 0xa7afb2);
  steel(-0.08, 1.08, 0, 0.07, 1.5, 2.4, 0x777e84);
  face(-0.12, 1.08, 0, 2.4, 1.5, 0, 320);

  // Mirror the diagonal bands about the centre. Keep the last button inboard
  // of each parapet and the strips just clear of the concrete face.
  const half = b.sz / 2 - 0.55;
  const panel = half / 4;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = side * (i + 0.5) * panel;
      for (const y of [-0.26, -0.72]) face(-b.sx / 2 - 0.012, y, z, -side * (panel - 0.04), 0.35, 384, 128);
    }
    for (const z of [1.65, half * 0.62, half - 0.2]) {
      steel(0, 0.14, z * side, 0.16, 0.28, 0.28, 0x282e32);
      face(-0.085, 0.14, z * side, 0.26, 0.26, 320, 64, 64);
    }
  }
}
