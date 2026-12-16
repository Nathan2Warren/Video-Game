import { civicCanvas, whiteTexel } from './civic-canvas';
import * as THREE from 'three/webgpu';
import { attribute, texture } from 'three/tsl';

export type Point = [number, number, number];
type Rect = readonly [number, number, number, number];

const ATLAS_WIDTH = 1024, ATLAS_HEIGHT = 1024;

// One mipmapped atlas for all four elevations. The gaps keep adjacent cells
// out of the first few mip levels. All the lettering and patterns are drawn here.
export const ART = {
  entry: [8, 8, 612, 388],
  hall: [636, 8, 380, 490],
  double: [8, 410, 300, 230],
  single: [324, 410, 168, 230],
  shop: [636, 514, 380, 232],
  name: [8, 658, 612, 88],
  carved: [8, 762, 502, 104],
  crest: [526, 762, 222, 254],
  louvre: [766, 762, 250, 200],
} as const;

function finish(): THREE.Texture {
  const surface = civicCanvas(ATLAS_WIDTH, ATLAS_HEIGHT);
  if (!surface) return whiteTexel();
  const { canvas: sheet, context: c } = surface;
  c.fillStyle = '#423e36';
  c.fillRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
  function cell(r: Rect, paint: (w: number, h: number) => void) {
    const [x, y, w, h] = r;
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    paint(w, h);
    c.restore();
  }
  function fill(color: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function line(color: string, width: number, x: number, y: number, a: number, b: number) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(a, b);
    c.stroke();
  }
  // Five blades rising from a foot, as in the bronze screens over the six leaves.
  function fan(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color;
    for (let k = -2; k <= 2; k++) {
      c.beginPath();
      c.moveTo(x - w * 0.035, y);
      c.quadraticCurveTo(x + k * w * 0.03, y - h * 0.67, x + k * w * 0.225, y - h * (1 - Math.abs(k) * 0.11));
      c.quadraticCurveTo(x + k * w * 0.05, y - h * 0.45, x + w * 0.035, y);
      c.fill();
    }
  }
  const bronze = '#cea369', edge = '#fae6ac';
  cell(ART.entry, (w, h) => {
    fill('#312726', 0, 0, w, h);
    for (let p = 0; p < 3; p++) {
      const a = p * 204;
      fill('#966a41', a + 3, 2, 198, 146);
      fill('#292b29', a + 8, 7, 188, 135);
      // Four alternating courses of foliate grilles, linked by paired zigzags.
      for (let j = 0; j < 4; j++) {
        const y = 7 + j * 33.5;
        line(bronze, 2.8, a + 6, y + 33, a + 198, y + 33);
        line(edge, 0.9, a + 6, y + 32, a + 198, y + 32);
        for (let i = 0; i < 5; i++) {
          const x = a + 27 + i * 37.5;
          line(bronze, 2, x - 19, y, x - 19, y + 33);
          if ((i + j) % 2) fan(x, y + 32, 39, 36, edge);
          else for (const sign of [-1, 1]) {
            const u = x + 5 * sign;
            for (let k = 0; k < 4; k++) line(bronze, 2.5, u + (k % 2) * sign * 2, y + k * 8.4, u + (1 - k % 2) * sign * 2, y + (k + 1) * 8.4);
            line(bronze, 2, u, y + 16, x + sign * 19, y + 16);
          }
        }
      }
      for (const i of [0, 1]) {
        const x = a + i * 102;
        fill('#d7aa73', x + 3, 158, 96, h - 158);
        fill('#725034', x + 12, 167, 78, 193);
        fill('#323b40', x + 15, 170, 72, 187);
        fill('#78766a', x + 16, 174, 70, 27);
        fill('#e4c48a', x + 24, 181, 54, 3);
        fill('#c7a467', x + 29, 188, 44, 1.5);
        fill('#67645a', x + 16, 277, 70, 80);
        for (const v of [214, 217, 251, 254]) line('#b9bdb3', 1, x + 20, v, x + 82, 468 - v);
        line(edge, 2, x + 4, 158, x + 4, h);
        line('#936f4e', 2, x + 96, 158, x + 96, h);
      }
    }
  });
  function windows(w: number, h: number, panes: number, bars: number, metal: string, inset: string) {
    fill(inset, 0, 0, w, h);
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#29343d');
    grad.addColorStop(0.17, '#8aa0ad');
    grad.addColorStop(0.53, '#78909c');
    grad.addColorStop(0.54, '#657077');
    grad.addColorStop(0.84, '#53616a');
    grad.addColorStop(1, '#444944');
    c.fillStyle = grad;
    c.fillRect(6, 6, w - 12, h - 12);
    for (let k = 1; k < panes; k++) {
      const x = (w * k) / panes;
      const width = k % 2 ? 4 : 9;
      line(metal, width, x, 6, x, h - 6);
      line('#b2ae92', 1, x + width * 0.5, 6, x + width * 0.5, h - 6);
    }
    for (let k = 1; k < bars; k++) {
      const y = bars === 2 ? h * 0.38 : (h * k) / bars;
      line(metal, 6, 6, y, w - 6, y);
      line('#c6b99c', 1, 6, y - 3, w - 6, y - 3);
    }
  }
  cell(ART.double, (w, h) => windows(w, h, 4, 2, '#25322e', '#192423'));
  cell(ART.single, (w, h) => windows(w, h, 2, 2, '#25322e', '#192423'));
  cell(ART.hall, (w, h) => {
    windows(w, h, 6, 8, '#514733', '#494138');
    for (let k = 0; k < 6; k++) fan((k + 0.5) * w / 6, 58, 58, 48, bronze);
    for (const y of [125, 247, 370]) line(bronze, 3, 6, y, w - 6, y);
  });
  cell(ART.shop, (w, h) => {
    windows(w, h, 4, 3, '#3b342a', '#292e2e');
    fill('#373c3b', 5, 34, 370, 15);
    for (let i = 0; i < 4; i++) {
      fill('#b2a28a', i * 94 + 24, 47, 42, 5);
      fill(i % 2 ? '#313635' : '#494c49', i * 94 + 11, 154, 76, 72);
    }
  });
  cell(ART.name, (w, h) => {
    fill('#252426', 0, 0, w, h);
    c.textAlign = 'center';
    c.font = '500 46px serif';
    c.fillStyle = '#e3cda3';
    c.fillText('A L F R E D  I.  d u P O N T', w / 2, 42, w - 20);
    c.font = '500 39px serif';
    c.fillText('B U I L D I N G', w / 2, 82);
  });
  cell(ART.carved, (w, h) => {
    fill('#c7bca6', 0, 0, w, h);
    for (let k = 0; k < 5; k++) {
      const x = w * (0.1 + 0.2 * k);
      fan(x, 89, 102, 82, '#897b67');
      fan(x + 3, 89, 97, 76, '#e8deca');
      line('#817a6c', 3, x - 48, 48, x, 100);
      line('#817a6c', 3, x + 48, 48, x, 100);
    }
  });
  cell(ART.crest, (w, h) => {
    fill('#cfc4ad', 0, 0, w, h);
    for (const sign of [-1, 1]) for (let i = 0; i < 4; i++) {
      const x = w / 2 + sign * (42 + i * 17);
      line('#948c7d', 5, x, 0, x, h - 80 + 11 * i);
      line('#f3ead9', 5, x + 5, 0, x + 5, h - 80 + 11 * i);
    }
    fan(w / 2, h, w - 30, 131, '#847968');
    fan(w / 2 + 4, h, w - 34, 124, '#e3dbc7');
  });
  cell(ART.louvre, (w, h) => {
    fill('#283937', 0, 0, w, h);
    for (let i = 0; i < w; i += 11) line('#41504a', 4, i, 0, i, h);
  });
  return new THREE.CanvasTexture(sheet);
}

export class DuPontGlass {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly night: number[] = [];
  private readonly indices: number[] = [];

  panel(points: Point[], art: Rect, glow: Point): void {
    const [u, v, w, h] = art;
    const k = this.pos.length / 3;
    for (const p of points) {
      this.pos.push(...p);
      this.night.push(...glow);
    }
    for (const [a, b] of [[0, 1], [1, 1], [1, 0], [0, 0]] as const) this.uv.push((u + a * w) / ATLAS_WIDTH, 1 - (v + b * h) / ATLAS_HEIGHT);
    this.indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  mesh(night: THREE.Node<'float'>): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('afterDark', new THREE.Float32BufferAttribute(this.night, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const map = finish();
    map.name = 'miami-owned/brickell-downtown/dupont';
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.36 });
    material.emissiveNode = texture(map).rgb.mul(attribute('afterDark', 'vec3')).mul(night);
    material.addEventListener('dispose', () => map.dispose());
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'miami-dupont-bronze-and-windows';
    mesh.receiveShadow = true;
    return mesh;
  }
}
