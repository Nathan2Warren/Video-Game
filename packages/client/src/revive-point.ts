import * as THREE from 'three/webgpu';
import { positionView, smoothstep } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARE_REACH, RECALL_SITES, TICK_HZ } from '@game/shared';

// Streets are rendered above the simulation floor. Clear the road paint and dropped kerbs.
const SPILL_HEIGHT = 0.048;
const RING_HEIGHT = SPILL_HEIGHT + 0.02;

/** Low enough to walk over. All the hardware batches into the normal supply material. */
export function projector(add: (g: THREE.BufferGeometry, color: number, emission?: number) => void): void {
  const graphite = 0x222535, enamel = 0xd4deed, rim = 0x566280;
  const violet = 0x9342ff, lilac = 0xcd97ff, ice = 0xb4fbff;
  const tau = Math.PI * 2;
  const disc = (r: number, bottom: number, y: number, h: number, color: number, glow?: number) =>
    add(new THREE.CylinderGeometry(r, bottom, h, 24).translate(0, y + h / 2, 0), color, glow);
  const arc = (r: number, width: number, y: number, start: number, length: number, color: number, glow: number) =>
    add(new THREE.RingGeometry(r - width, r, 16, 1, start, length).rotateX(-Math.PI / 2).translate(0, y, 0), color, glow);

  // Armoured rim around a recessed, concentric lens.
  disc(0.56, 0.63, 0, 0.1, graphite);
  disc(0.55, 0.56, 0.1, 0.04, rim);
  disc(0.49, 0.55, 0.14, 0.08, graphite);
  disc(0.46, 0.47, 0.22, 0.016, violet, 1.4);
  disc(0.4, 0.42, 0.236, 0.02, rim);
  disc(0.37, 0.38, 0.256, 0.02, graphite);
  disc(0.295, 0.31, 0.276, 0.008, lilac, 2);
  disc(0.27, 0.27, 0.284, 0.008, 0x5b1ef1, 1.6);
  disc(0.19, 0.2, 0.292, 0.01, 0xf0caff, 2);

  for (let i = 0; i < 8; i++) {
    const a = i * tau / 8;
    const block = (w: number, h: number, d: number, y: number, z: number, color: number, glow?: number) =>
      add(new THREE.BoxGeometry(w, h, d).translate(0, y, z).rotateY(a), color, glow);
    block(0.375, 0.08, 0.24, 0.04, 0.59, graphite);
    block(0.315, 0.047, 0.23, 0.102, 0.58, violet, 1.7);
    block(0.36, 0.07, 0.23, 0.16, 0.58, i % 2 ? rim : enamel, 0.17);
    block(0.24, 0.013, 0.096, 0.198, 0.59, graphite);
    if (i % 2) {
      block(0.15, 0.015, 0.032, 0.205, 0.59, ice, 1.7);
    } else {
      for (const r of [0.56, 0.59, 0.62]) block(0.18, 0.012, 0.014, 0.21, r, rim);
    }

    // Direction ticks and range arcs end exactly at the interaction boundary.
    const gap = 0.045;
    arc(CARE_REACH, 0.036, RING_HEIGHT, a + gap, tau / 8 - 2 * gap, lilac, 1.25);
    arc(CARE_REACH - 0.075, 0.018, RING_HEIGHT, a + 0.12, tau / 8 - 0.24, violet, 1.2);
    block(0.055, 0.008, 0.15, RING_HEIGHT, CARE_REACH - 0.075, ice, 1.15);
    if (!(i % 2)) for (const side of [-1, 1]) {
      add(new THREE.PlaneGeometry(0.19, 0.062).rotateX(-Math.PI / 2).rotateY(-side * 0.52)
        .translate(side * 0.075, RING_HEIGHT, 1.22).rotateY(a), lilac, 1.7);
    }
  }
}

/** One atlas for the light column, suspended ECG and spill on the ground. Painted
 * once on the first revive wave. The glow stays readable with bloom disabled. */
function projectionMap(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.translate(256, 0);
  const glow = (y: number, r: number, color: string) => {
    const g = c.createRadialGradient(0, y, 0, 0, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, '#7421ff00');
    c.fillStyle = g;
    c.fillRect(-r, y - r, 2 * r, 2 * r);
  };
  // Lower quarter of the atlas covers a square on the pavement.
  c.save();
  c.scale(1, 0.5);
  glow(1792, 254, '#bd67ffe6');
  c.restore();

  c.save();
  c.beginPath();
  c.rect(-256, 0, 512, 767);
  c.clip();
  const shaft = c.createLinearGradient(0, 385, 0, 768);
  shaft.addColorStop(0, '#974dff00');
  shaft.addColorStop(0.85, '#a461ff42');
  shaft.addColorStop(1, '#ebdfffad');
  c.fillStyle = shaft;
  for (const width of [12, 32, 59]) {
    c.beginPath();
    c.moveTo(-width, 768); c.lineTo(-2 * width, 385);
    c.lineTo(2 * width, 385); c.lineTo(width, 768);
    c.fill();
  }
  glow(766, 142, '#ffeaffed');
  for (let i = 0; i < 42; i++) {
    const x = Math.sin(i * 2.34) * (28 + i * 19 % 96);
    const y = 424 + i * 137 % 338;
    c.fillStyle = i % 3 ? '#e6b6ff9f' : '#f6f3ff';
    c.fillRect(x, y, 2 + i % 3, 3 + i % 7);
  }

  c.translate(0, 246);
  glow(0, 246, '#a228ffdb');
  c.lineJoin = c.lineCap = 'round';
  c.shadowBlur = 18;
  c.shadowColor = '#aa42ff';
  for (const angle of [0, Math.PI]) {
    c.strokeStyle = '#d3afff';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(0, 0, 161, angle + 0.29, angle + Math.PI - 0.29);
    c.stroke();
  }

  const heart = new Path2D('M0 -68 C-56 -146 -156 -77 -115 3 Q-96 45 0 123 Q96 45 115 3 C156 -77 56 -146 0 -68Z');
  const glass = c.createLinearGradient(0, -97, 0, 120);
  glass.addColorStop(0, '#ed89ff');
  glass.addColorStop(0.37, '#af29ed');
  glass.addColorStop(1, '#4624c2');
  c.fillStyle = glass;
  c.fill(heart);
  c.strokeStyle = '#ffcfff';
  c.lineWidth = 8;
  c.stroke(heart);
  c.shadowBlur = 0;
  const pulse = new Path2D('M-184 5 H-70 L-51 -18 L-34 5 H-21 L-5 57 L19 -52 L36 5 H59 L73 -12 L89 5 H184');
  c.strokeStyle = '#411272';
  c.lineWidth = 23;
  c.stroke(pulse);
  c.strokeStyle = '#fff';
  c.lineWidth = 12;
  c.stroke(pulse);
  c.fillStyle = '#f3deff';
  c.fill(new Path2D('M-29 185 L0 199 L29 185 L0 218Z'));
  c.restore();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Both points share a single depth-tested transparent draw. The column pivots
 * around its lens so the heart is legible from every approach and stays upright. */
export class ReviveProjection {
  private readonly map = projectionMap();
  private readonly material = new THREE.MeshBasicNodeMaterial({ map: this.map, transparent: true, depthWrite: false, toneMapped: false });
  private readonly pose = new THREE.Matrix4();
  readonly mesh: THREE.InstancedMesh;

  constructor() {
    // Fade through the hologram when a first-person camera steps onto the pad.
    this.material.opacityNode = smoothstep(0.8, 2.3, positionView.z.negate());
    const spill = new THREE.PlaneGeometry(2 * CARE_REACH, 2 * CARE_REACH).rotateX(-Math.PI / 2).translate(0, SPILL_HEIGHT, 0);
    const column = new THREE.PlaneGeometry(2.2, 3.3).translate(0, 1.94, 0);
    for (const [g, offset, size] of [[spill, 0, 0.25], [column, 0.25, 0.75]] as const) {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setY(i, offset + uv.getY(i) * size);
    }
    this.mesh = new THREE.InstancedMesh(mergeGeometries([spill, column])!, this.material, RECALL_SITES);
    this.mesh.name = 'revive-projections';
    spill.dispose();
    column.dispose();
  }

  update(pads: THREE.InstancedMesh, eye: THREE.Vector3, tick: number, steady: boolean): void {
    this.mesh.count = pads.count;
    this.mesh.visible = true;
    for (let i = 0; i < pads.count; i++) {
      pads.getMatrixAt(i, this.pose);
      const x = this.pose.elements[12], y = this.pose.elements[13], z = this.pose.elements[14];
      const rise = steady ? 0 : 0.046 * Math.sin(tick / TICK_HZ * 2.2 + Math.PI * i);
      this.pose.makeRotationY(Math.atan2(eye.x - x, eye.z - z)).setPosition(x, y, z);
      this.pose.elements[5] = 1 + rise / 3;
      this.mesh.setMatrixAt(i, this.pose);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
    this.map.dispose();
  }
}
