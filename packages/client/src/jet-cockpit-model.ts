import * as THREE from 'three/webgpu';
import { ELBOW, STICK_GRIP, THROTTLE_GRIP } from './jet-cockpit-pose';

const black = 0x10151c;
const trim = 0x343941;
const edge = 0x69717a;
const rubber = 0x1f2326;
const cloth = 0x545640;
const leather = 0x292b2c;
const amber = 0xffbc4b;

/** Bake the small fittings into the cabin or one of its moving groups, never individual draws. */
class Parts {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];

  add(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    const c = new THREE.Color(color);
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < (g.index?.count ?? p.count); i++) {
      const j = g.index?.getX(i) ?? i;
      this.positions.push(p.getX(j), p.getY(j), p.getZ(j));
      this.normals.push(n.getX(j), n.getY(j), n.getZ(j));
      this.colors.push(c.r, c.g, c.b);
    }
    g.dispose();
  }

  box(c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0): void {
    this.add(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
  }

  oval(c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, rz = 0): void {
    this.add(new THREE.SphereGeometry(1, 8, 6).scale(w, h, d), c, x, y, z, rx, 0, rz);
  }

  shaft(c: number, x: number, y: number, z: number, r: number, h: number, front = false, bottom = r): void {
    this.add(new THREE.CylinderGeometry(r, bottom, h, 8, 1, true), c, x, y, z, front ? Math.PI / 2 : 0);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return g;
  }
}

export const PANEL_WIDTH = 0.572;
export const PANEL_HEIGHT = PANEL_WIDTH / 2.5;
export const PANEL_Y = -0.319;
export const PANEL_Z = -0.703;
export const PANEL_TILT = -0.18;

export function cabinGeometry(low: boolean): THREE.BufferGeometry {
  const b = new Parts();
  // The display leans away from the pilot. Layers behind the glass form a gasket and bevel.
  b.box(black, 0, -0.41, -0.825, 0.91, 0.43, 0.16);
  b.box(trim, 0, PANEL_Y, PANEL_Z - 0.045, 0.648, 0.293, 0.071, PANEL_TILT);
  b.box(edge, 0, PANEL_Y, PANEL_Z - 0.013, 0.607, 0.255, 0.013, PANEL_TILT);
  b.box(black, 0, PANEL_Y, PANEL_Z - 0.009, 0.604, 0.252, 0.015, PANEL_TILT);
  b.box(rubber, 0, -0.174, -0.812, 0.69, 0.037, 0.218);
  b.box(trim, 0, -0.154, -0.812, 0.62, 0.009, 0.22);
  b.box(black, 0, -0.155, -0.731, 0.252, 0.045, 0.058);
  b.box(trim, 0, -0.131, -0.764, 0.244, 0.011, 0.134);
  b.box(0x080d10, 0, -0.153, -0.7, 0.206, 0.024, 0.008);
  // The lower console and footwell remain visible on an ordinary downward glance.
  b.box(black, 0, -0.89, -0.29, 1, 0.065, 1.38);
  b.box(0x191e24, 0, -0.678, -0.76, 0.96, 0.46, 0.09);
  b.box(trim, 0, -0.513, -0.586, 0.138, 0.195, 0.094, -0.23);
  for (let i = 0; i < 12; i++) {
    const y = 0.025 - 0.032 * Math.floor(i / 3);
    const x = (i % 3 - 1) * 0.035;
    b.box(black, x, -0.51 + y, -0.53 - y * 0.23, 0.028, 0.026, 0.015, -0.23);
    b.box(edge, x, -0.51 + y, -0.52 - y * 0.23, 0.009, 0.003, 0.003);
  }
  b.box(0x83e9b2, 0, -0.446, -0.546, 0.088, 0.009, 0.004);
  b.box(rubber, 0, -0.41, 0.238, 0.56, 1.15, 0.18);
  b.box(black, 0, -0.028, 0.26, 0.32, 0.44, 0.19);
  for (const side of [-1, 1]) {
    b.box(trim, side * 0.145, -0.148, -0.755, 0.056, 0.012, 0.13, 0, 0, -side * 0.69);
    b.box(black, side * 0.36, -0.218, -0.802, 0.153, 0.065, 0.225, 0, 0, -side * 0.57);
    b.box(trim, side * 0.37, -0.198, -0.774, 0.151, 0.014, 0.195, 0, 0, -side * 0.55);
    b.box(black, side * 0.47, -0.55, -0.228, 0.073, 0.685, 1.21);
    b.box(trim, side * 0.455, -0.21, -0.21, 0.046, 0.043, 1.24);
    b.shaft(rubber, side * 0.433, -0.186, -0.208, 0.016, 1.26, true);
    b.box(0xc79b5e, side * 0.453, -0.185, -0.21, 0.004, 0.004, 1.245);
    b.box(rubber, side * 0.352, -0.65, -0.196, 0.192, 0.367, 1.016);
    b.box(trim, side * 0.343, -0.467, -0.2, 0.152, 0.012, 0.91);
    b.box(black, side * 0.35, -0.458, -0.505, 0.084, 0.009, 0.26);
    b.box(trim, side * 0.37, -0.366, -0.722, 0.091, 0.266, 0.07);
    b.box(black, side * 0.37, -0.276, -0.685, 0.069, 0.056, 0.01);
    for (let i = 0; i < 5; i++) {
      b.box(edge, side * 0.37, -0.256 - i * 0.01, -0.678, 0.061, 0.002, 0.005);
      b.box(i % 3 ? trim : amber, side * (0.106 + i * 0.009), -0.153, -0.692, 0.006, 0.004, 0.004);
      b.box(black, side * 0.34, -0.452, -0.297 + i * 0.05, 0.11, 0.014, 0.03);
      b.box(i === 2 ? amber : edge, side * 0.36, -0.438, -0.297 + i * 0.05, 0.018, 0.017, 0.011, -0.28);
    }
    for (let i = 0; i < 3; i++) {
      const y = -0.338 - i * 0.051;
      b.shaft(black, side * 0.37, y, -0.668, 0.019, 0.042, true);
      b.box(rubber, side * 0.37, y, -0.648, 0.027, 0.026, 0.009, 0, 0, i * 0.6);
      b.box(0xd3d2be, side * 0.37, y, -0.643, 0.003, 0.021, 0.003, 0, 0, i * 0.6);
    }
    if (!low) for (let i = 0; i < 7; i++) {
      b.shaft(edge, side * 0.312, -0.197 - i * 0.041, -0.705 + i * 0.007, 0.004, 0.008, true);
      b.box(black, side * 0.312, -0.197 - i * 0.041, -0.70 + i * 0.007, 0.005, 0.002, 0.003);
    }
    b.box(edge, side * 0.23, -0.161, -0.705, 0.125, 0.003, 0.004);
    b.box(black, side * 0.334, -0.437, -0.556, 0.128, 0.032, 0.221);
    b.box(trim, side * 0.315, -0.417, -0.557, 0.067, 0.009, 0.188);
    b.box(black, side * 0.315, -0.41, -0.557, 0.046, 0.01, 0.167);
    b.box(0x96c5cb, side * 0.30, -0.187, -0.697, 0.011, 0.003, 0.006);
    b.box(amber, side * 0.396, -0.233, -0.668, 0.034, 0.005, 0.004);
    for (let i = 0; i < 6; i++) {
      b.box(edge, side * 0.384, -0.454, -0.597 + i * 0.031, 0.018, 0.002, 0.003);
      b.box(i % 2 ? 0x4d545a : trim, side * (0.182 + i * 0.019), -0.468, -0.637, 0.014, 0.021, 0.029, -0.18);
    }
    b.oval(cloth, side * (ELBOW.x - 0.025), ELBOW.y + 0.147, ELBOW.z + 0.069, 0.087, 0.23, 0.095, 0.43, side * 0.15);
    // Flight suit, knee reinforcement, stitched seam, boot and lap straps.
    const leg = side * 0.148;
    b.oval(cloth, leg, -0.593, -0.213, 0.105, 0.112, 0.313, -0.25);
    b.oval(0x454939, leg, -0.634, -0.46, 0.081, 0.203, 0.092, -0.48);
    b.oval(rubber, leg, -0.767, -0.578, 0.077, 0.084, 0.145, -0.38);
    b.oval(0x66634d, leg, -0.504, -0.375, 0.094, 0.081, 0.109, 0.2);
    b.oval(cloth, leg, -0.496, -0.376, 0.091, 0.078, 0.105, 0.2);
    b.box(rubber, leg, -0.49, -0.105, 0.213, 0.022, 0.057, 0, side * 0.25);
    b.box(edge, leg, -0.476, -0.103, 0.067, 0.018, 0.061, 0, side * 0.25);
  }
  return b.build();
}

/** Local grip space. The hand, thumb, fingers and handle rotate/slide as one rigid assembly. */
export function gripGeometry(right: boolean, low: boolean): THREE.BufferGeometry {
  const b = new Parts();
  const { y } = right ? STICK_GRIP : THROTTLE_GRIP;
  const side = right ? 1 : -1;
  if (right) {
    b.shaft(black, 0, 0.05, 0, 0.022, 0.108, false, 0.055);
    b.shaft(edge, 0, 0.114, 0, 0.013, 0.05);
    b.shaft(rubber, 0, y - 0.011, 0, 0.025, 0.145);
    b.oval(0x373d42, 0, y + 0.065, -0.006, 0.047, 0.044, 0.031);
    b.oval(rubber, 0, y + 0.064, 0.001, 0.045, 0.042, 0.03);
    b.oval(0xb84426, -0.02, y + 0.071, 0.028, 0.011, 0.01, 0.008);
    b.box(trim, 0.013, y + 0.081, 0.028, 0.026, 0.02, 0.013);
    for (let i = 0; i < 3; i++) b.box(edge, 0.013, y + 0.076 + 0.006 * i, 0.035, 0.023, 0.002, 0.002);
  } else {
    b.box(black, 0, -0.115, 0, 0.05, 0.235, 0.041);
    b.box(trim, 0, 0, 0, 0.14, 0.081, 0.084);
    for (let i = 0; i < 4; i++) b.box(edge, 0.06, -0.026 + i * 0.011, 0.045, 0.026, 0.003, 0.006);
    b.box(rubber, 0.065, 0, 0, 0.02, 0.076, 0.087);
    b.box(amber, 0.066, 0.029, 0.046, 0.014, 0.007, 0.004);
  }
  b.oval(leather, side * 0.016, y + (right ? 0 : 0.033), 0.028, 0.054, 0.052, 0.073, 0.12);
  for (let i = 0; i < 4; i++) {
    if (right) b.oval(i % 2 ? rubber : leather, 0.007, y + 0.035 - i * 0.021, -0.016, 0.043, 0.013, 0.028);
    else b.oval(i % 2 ? rubber : leather, -0.043 + 0.023 * i, y + 0.042, -0.019, 0.014, 0.022, 0.046, -0.35);
  }
  b.oval(leather, -side * 0.031, y + 0.019, 0.032, 0.018, 0.043, 0.024, -0.65, side * 0.28);
  b.oval(rubber, side * 0.014, y - 0.014, 0.075, 0.049, 0.047, 0.069, 0.45);
  // Gathered cuff and slightly tapered, continuous forearm. Only the fabric beyond the cuff flexes.
  const sleeve = [
    [0.055, 0], [0.067, 0.022], [0.064, 0.034], [0.072, 0.05], [0.066, 0.062],
    [0.078, 0.11], [0.085, 0.22], [0.082, 0.29], [0.089, 0.32], [0.081, 0.38], [0.052, 0.431], [0, 0.453],
  ].map(([r, z]) => new THREE.Vector2(r, z));
  b.add(new THREE.LatheGeometry(sleeve, low ? 8 : 16), cloth, 0, y - 0.049, 0.14, Math.PI / 2 + 0.38);
  b.oval(0x404330, side * 0.011, y - 0.053, 0.14, 0.066, 0.066, 0.073, 0.38);
  b.oval(rubber, side * 0.011, y - 0.039, 0.112, 0.062, 0.06, 0.049, 0.38);
  b.box(0x414343, side * 0.018, y - 0.004, 0.099, 0.066, 0.012, 0.046, 0.45);
  if (!low) {
    b.box(0x51575a, side * 0.014, y + 0.007, 0.109, 0.052, 0.006, 0.027, 0.45);
    for (let i = -1; i <= 1; i++) {
      b.box(0x202728, side * 0.014 + i * 0.012, y + 0.011, 0.108, 0.002, 0.003, 0.021, 0.45);
      b.oval(0x36393a, side * 0.016 + i * 0.02, y + (right ? 0.043 : 0.076), 0.05, 0.009, 0.006, 0.021, 0.22);
    }
    for (let i = 0; i < 3; i++) b.oval(rubber, side * 0.014 + (i - 1) * 0.023, y + (right ? 0.039 : 0.075), 0.026, 0.012, 0.009, 0.029, 0.17);
  }
  return b.build();
}
