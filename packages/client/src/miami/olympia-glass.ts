import { civicCanvas, whiteTexel } from './civic-canvas';
import * as THREE from 'three/webgpu';
import { attribute, texture } from 'three/tsl';

const ATLAS_WIDTH = 1024;
const ATLAS_HEIGHT = 1024;

type Point = [number, number, number];
type Panel = readonly [number, number, number, number];

// One small atlas for the two-sided neon blade, the readerboards and the
// painted and glazed panels. All lettering and ornament are drawn here.
export const BOARD = [0, 0, 864, 210] as const;
export const BLADE = [878, 0, 146, 762] as const;
export const HOUSE = [0, 215, 824, 48] as const;
export const FRIEZE = [0, 527, 458, 102] as const;
export const CREST = [466, 527, 380, 158] as const;
export const PANE = [0, 700, 180, 280] as const;
export const DOOR = [196, 700, 156, 310] as const;
export const SHOP = [363, 700, 300, 310] as const;
export const LAMPS = [672, 704, 168, 168] as const;
const WHITE: Panel = [956, 958, 20, 20];
export const poster = (i: number): Panel => [171 * (i % 5), 270, 162, 246];

function paint(): THREE.Texture {
  const surface = civicCanvas(ATLAS_WIDTH, ATLAS_HEIGHT);
  if (!surface) return whiteTexel();
  const { canvas, context: c } = surface;
  const rect = (x: number, y: number, w: number, h: number, ink: string) => {
    c.fillStyle = ink;
    c.fillRect(x, y, w, h);
  };
  const circle = (x: number, y: number, r: number, ink: string) => {
    c.fillStyle = ink;
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
  };
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const type = (label: string, x: number, y: number, font: string, w: number, ink: string) => {
    c.fillStyle = ink;
    c.font = font;
    c.fillText(label, x, y, w);
  };
  const cream = '#fff0c5', mint = '#94c2b2', dark = '#16302d', red = '#a3392a', gold = '#efb65a';
  const bulb = (x: number, y: number, r = 3) => {
    circle(x, y, r + 1.5, '#a96629');
    circle(x, y, r, '#fff4bb');
  };
  rect(924, 930, 80, 80, 'white');
  // Scalloped, double-beaded readerboard, following the fascia on Flagler.
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(13, 193);
  c.lineTo(13, 76);
  c.lineTo(206, 76);
  c.quadraticCurveTo(234, 76, 234, 42);
  c.quadraticCurveTo(432, -15, 630, 42);
  c.quadraticCurveTo(630, 76, 658, 76);
  c.lineTo(851, 76);
  c.lineTo(851, 193);
  c.closePath();
  c.fillStyle = '#131922';
  c.fill();
  c.strokeStyle = mint;
  c.lineWidth = 21;
  c.stroke();
  c.strokeStyle = cream;
  c.setLineDash([2, 12]);
  c.lineCap = 'round';
  c.lineWidth = 5;
  c.stroke();
  c.setLineDash([]);
  for (let i = 0; i < 11; i++) rect(28, 102 + i * 7, 808, 2, '#293031');
  for (let i = 0; i < 7; i++) {
    const y = 59 + (i - 3) ** 2 * 1.6;
    type('OLYMPIA'[i]!, 432 + (i - 3) * 49, y, 'bold 64px sans-serif', 45, cream);
  }
  type('F L A G L E R    J A Z Z    •    8    P M', 432, 140, 'bold 34px sans-serif', 715, '#ffdf9b');
  rect(...HOUSE, '#a6783e');
  type('G U S M A N    C E N T E R    F O R    T H E    P E R F O R M I N G    A R T S', 412, 239, '24px sans-serif', 785, cream);

  rect(...BLADE, '#d59942');
  rect(884, 5, 134, 752, '#154635');
  rect(895, 14, 112, 734, mint);
  rect(898, 17, 106, 728, '#16372f');
  for (let y = 18; y < 756; y += 16) for (const x of [889, 1013]) bulb(x, y, 3.5);
  c.save();
  c.shadowBlur = 13;
  c.shadowColor = '#ffb02c';
  c.strokeStyle = '#fff3bd';
  c.lineWidth = 4;
  c.font = 'bold 102px sans-serif';
  for (let i = 0; i < 7; i++) c.strokeText('OLYMPIA'[i]!, 951, 85 + 101 * i, 87);
  c.restore();

  for (let i = 0; i < 5; i++) {
    const frame = poster(i);
    const x = frame[0], mid = x + 81;
    const colour = [red, '#3f6565', '#1b2639', '#b67c37', '#603244'][i]!;
    rect(...frame, '#ede1bd');
    rect(x + 6, 276, 150, 231, colour);
    circle(mid, 387, 53, gold);
    circle(mid + 14, 377, 34, '#ffe8b8');
    for (let k = -4; k <= 4; k++) {
      const h = 56 + 17 * Math.sin(1.9 * k + i * 7);
      rect(mid + k * 13 - 5, 450 - h, 11, h, '#102d3b');
    }
    type('OLYMPIA', mid, 297, 'bold 25px serif', 132, cream);
    type(['CINEMA', 'JAZZ', 'THEATRE', 'RECITAL', 'OPERA'][i]!, mid, 329, 'bold 27px sans-serif', 137, cream);
    rect(x + 6, 447, 150, 60, cream);
    type('BOX OFFICE', mid, 462, 'bold 19px serif', 137, colour);
    for (let j = 0; j < 4; j++) rect(x + 21, 474 + j * 6, 118 - (j % 2) * 14, 2, dark);
  }
  rect(...FRIEZE, red);
  for (let i = 0; i < 6; i++) {
    const x = 38 + i * 76;
    circle(x, 595, 36, gold);
    circle(x, 595, 29, mint);
    circle(x, 595, 21, '#1c645c');
    circle(x + 38, 571, 11, gold);
    type('✦', x, 594, 'bold 38px serif', 27, gold);
  }
  rect(...CREST, '#937657');
  for (let a = 0; a < 9; a++) {
    const x = 487 + a * 42;
    for (const h of [542, 667]) type('◆', x, h, '24px serif', 20, cream);
    if (a < 3 || a > 5) type('❦', x, 606, '64px serif', 46, '#e1d4b0');
  }
  circle(656, 603, 56, '#d8c8a2');
  circle(656, 603, 45, '#ab8f68');
  type('❦', 656, 609, 'bold 88px serif', 78, '#f3e5bf');

  const pane = c.createLinearGradient(0, 700, 0, 980);
  pane.addColorStop(0, '#223537');
  pane.addColorStop(0.56, '#526775');
  pane.addColorStop(0.58, '#263c42');
  pane.addColorStop(1, '#19272e');
  c.fillStyle = pane;
  c.fillRect(...PANE);
  for (let j = 0; j < 5; j++) rect(4 + j * 35, 713, 31, 96, '#a8ad9b2b');
  rect(0, 829, 180, 11, '#21181c');
  rect(...DOOR, '#201b20');
  rect(209, 711, 130, 198, '#253d41');
  rect(209, 882, 130, 12, '#a07e4f');
  rect(213, 923, 123, 69, '#473734');
  type('OLYMPIA', 274, 783, 'bold 17px serif', 89, gold);
  rect(...SHOP, '#213438');
  for (const x of [375, 562]) rect(x, 718, 88, 276, '#4a4e48');
  for (let i = 0; i < 17; i++) rect(363, 712 + i * 17, 300, 5, '#172626');
  rect(...LAMPS, '#675030');
  rect(679, 711, 154, 154, '#997f5c');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) bulb(702 + i * 36, 734 + j * 36, 8);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.name = 'miami-owned/brickell-downtown/olympia';
  map.anisotropy = 4;
  return map;
}

/** Indexed quads in a single material. No light source, just the kit's night uniform. */
export class OlympiaGlass {
  private readonly pos: number[] = [];
  private readonly idx: number[] = [];
  private readonly uv: number[] = [];
  private readonly rgb: number[] = [];
  private readonly glow: number[] = [];

  panel(vertices: Point[], level: number, art: Panel = WHITE, tint = 0xffffff): void {
    const start = this.pos.length / 3;
    const [x, y, w, h] = art;
    const colour = new THREE.Color(tint);
    vertices.forEach((p, i) => {
      this.pos.push(...p);
      this.rgb.push(colour.r, colour.g, colour.b);
      this.glow.push(level);
      this.uv.push((x + (i === 1 || i === 2 ? w - 1 : 1)) / ATLAS_WIDTH, 1 - (y + (i < 2 ? h - 1 : 1)) / ATLAS_HEIGHT);
    });
    this.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  mesh(night: THREE.Node<'float'>): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const map = paint();
    const m = new THREE.MeshStandardNodeMaterial({ map, vertexColors: true, side: THREE.DoubleSide, roughness: 0.48, alphaTest: 0.45 });
    const ink = texture(map).rgb.mul(attribute('color', 'vec3'));
    m.emissiveNode = ink.mul(ink).mul(attribute('glow', 'float')).mul(night);
    m.addEventListener('dispose', () => map.dispose());
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'miami-olympia-glazing';
    mesh.receiveShadow = true;
    return mesh;
  }
}
