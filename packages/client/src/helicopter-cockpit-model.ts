import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { seatPoint, VehicleModel } from '@game/shared';
import { Parts as CockpitParts } from './cockpit-parts';

// Metres relative to the midpoint between the Black Hawk eyes, or to the Apache pilot's eyes.
export const HAWK_OFFSET = seatPoint({ id: 0, model: VehicleModel.BlackHawk, police: false }, 0).at[0];
export const PANEL_Y = -0.354;
export const PANEL_Z = -0.8;
export const PANEL_WIDTH = 0.724;
export const PANEL_HEIGHT = 0.244;
export const PANEL_TILT = -0.14;

const black = 0x090e15;
const rubber = 0x191f27;
const graphite = 0x303944;
const titanium = 0x8192a0;
const amber = 0xffa337;
const ice = 0x55eaff;
const mint = 0x6efa96;
const red = 0xe53c1e;
const sides = [-1, 1];
type Point = [number, number, number];

class Cabin extends CockpitParts {
  constructor(readonly low: boolean) { super(); }

  round(color: number, x: number, y: number, z: number, w: number, h: number, d: number, r: number, rx = 0, rz = 0): void {
    if (this.low && r < 0.02) return this.box(color, x, y, z, w, h, d, rx, 0, rz);
    this.add(new RoundedBoxGeometry(w, h, d, this.low || r < 0.028 ? 1 : 2, r), color, x, y, z, rx, 0, rz);
  }

  pipe(color: number, r: number, points: Point[], segments = 12): void {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const steps = this.low ? Math.max(3, Math.ceil(segments * 0.58)) : segments;
    this.add(new THREE.TubeGeometry(path, steps, r, this.low ? 5 : r < 0.01 ? 6 : 10), color, 0, 0, 0);
  }

  // Machined bezels, backlit rings and a pointer set into each rotary control.
  dial(x: number, y: number, z: number, r: number, color: number, angle = 0): void {
    const disc = (paint: number, radius: number, depth: number, offset: number) =>
      this.add(new THREE.CylinderGeometry(radius * r, radius * r, depth * r, this.low ? 9 : 16), paint, x, y, z + offset * r, Math.PI / 2);
    if (!this.low) {
      disc(black, 1.22, 0.35, 0);
      disc(titanium, 1, 0.12, 0.19);
    }
    disc(color, 0.93, this.low ? 0.7 : 0.12, this.low ? 0 : 0.28);
    disc(rubber, 0.82, 0.5, 0.52);
    if (!this.low) disc(graphite, 0.68, 0.04, 0.78);
    this.box(color, x - Math.sin(angle) * r * 0.52, y + Math.cos(angle) * r * 0.52, z + 0.81 * r,
      r * 0.11, r * 0.5, r * 0.04, 0, 0, angle);
  }
}

// The pilot looks over the gunner's lower roof through a flat armoured screen.
// Straight posts and a separate quarter window give the tandem cabin its stepped profile.
function apacheWindscreen(b: Cabin, metal: number): void {
  const olive = 0x59604b;
  const bolt = (x: number, y: number, z: number) => {
    if (b.low) return;
    b.add(new THREE.CylinderGeometry(0.006, 0.008, 0.005, 6), titanium, x, y, z, Math.PI / 2);
  };
  // Layered seals, roof spar and overhead electrical panel.
  b.round(black, 0, 0.438, -0.905, 1.094, 0.135, 0.162, 0.021);
  b.round(metal, 0, 0.41, -0.873, 1.01, 0.065, 0.12, 0.013);
  b.round(rubber, 0, 0.427, -0.747, 0.486, 0.173, 0.371, 0.031);
  b.round(black, 0, 0.352, -0.866, 0.391, 0.059, 0.135, 0.013);
  for (let i = -3; i <= 3; i++) {
    b.box(graphite, i * 0.052, 0.321, -0.859, 0.044, 0.013, 0.043, 0.15);
    b.box(i === -3 ? amber : mint, i * 0.052, 0.314, -0.863, 0.023, 0.005, 0.011, 0.15);
  }
  for (const s of sides) {
    const x = s * 0.514;
    const rake = 0.48;
    b.round(black, x, 0.089, -1.08, 0.105, 0.853, 0.11, 0.019, rake);
    b.round(metal, x, 0.089, -1.043, 0.082, 0.846, 0.084, 0.014, rake);
    b.round(graphite, x, 0.089, -1.012, 0.056, 0.84, 0.039, 0.009, rake);
    b.box(olive, x - s * 0.03, 0.089, -1.008, 0.009, 0.826, 0.019, rake);
    for (let i = -2; i <= 2; i++) bolt(x, 0.09 + i * 0.123, -0.986 + i * 0.123 * Math.tan(rake));
    // Door jamb and diagonal reinforcement between the door and forward glazing.
    b.round(black, s * 0.567, 0.082, -0.659, 0.05, 0.809, 0.065, 0.011, 0.21);
    b.round(metal, s * 0.552, 0.082, -0.655, 0.044, 0.806, 0.039, 0.01, 0.21);
    b.pipe(rubber, 0.018, [[x, 0.294, -0.956], [x, 0.351, -0.856], [s * 0.55, 0.359, -0.572]], 6);
    b.pipe(black, 0.01, [[x + s * 0.027, -0.243, -1.139], [x + s * 0.027, 0.273, -0.866],
      [s * 0.454, 0.376, -0.799], [s * 0.152, 0.379, -0.8]]);
    // Roof rails of the front station converge below the pilot's line of sight.
    b.round(black, 0.47 * s, -0.263, -1.893, 0.058, 0.049, 1.375, 0.013, -0.096);
    b.box(olive, 0.47 * s, -0.243, -1.893, 0.039, 0.018, 1.375, -0.096);
    b.round(metal, s * 0.197, -0.234, -1.431, 0.042, 0.153, 0.13, 0.016, 0.19);
    bolt(s * 0.197, -0.182, -1.35);
  }
  // Forward canopy header, armoured headrest and the parked wiper with its pivot.
  b.round(graphite, 0, -0.325, -2.546, 0.991, 0.055, 0.096, 0.018);
  b.box(olive, 0, -0.304, -2.546, 0.956, 0.019, 0.08);
  b.round(black, 0, -0.343, -1.57, 0.926, 0.133, 0.783, 0.033);
  b.round(olive, 0, -0.26, -1.49, 0.392, 0.191, 0.247, 0.035, 0.1);
  b.round(rubber, 0, -0.23, -1.412, 0.333, 0.157, 0.143, 0.043, 0.1);
  b.round(black, 0, -0.23, -1.339, 0.267, 0.101, 0.025, 0.011);
  for (let i = -2; i <= 2; i++) b.box(graphite, 0, -0.233 + i * 0.016, -1.323, 0.213, 0.006, 0.008);
  b.pipe(black, 0.006, [[0.433, -0.171, -1.148], [0.404, -0.01, -1.09], [0.389, 0.062, -1.065]]);
  b.round(rubber, 0.391, 0.061, -1.064, 0.014, 0.46, 0.022, 0.006, 0.47);
  b.round(graphite, 0.391, 0.062, -1.058, 0.021, 0.047, 0.024, 0.008, 0.47);
  b.dial(0.433, -0.171, -1.151, 0.019, graphite);
  // Safety-striped release under the left roof rail.
  b.pipe(amber, 0.011, [[-0.476, 0.393, -0.848], [-0.465, 0.346, -0.821], [-0.432, 0.337, -0.82]]);
  b.pipe(amber, 0.011, [[-0.29, 0.393, -0.848], [-0.301, 0.346, -0.821], [-0.334, 0.337, -0.82]]);
  for (let i = 0; i < 9; i++) {
    b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 10, 1, true),
      i % 2 ? black : amber, -0.439 + i * 0.014, 0.337, -0.82, 0, 0, Math.PI / 2);
  }
}

function hawkWindscreen(b: Cabin, metal: number, half: number, roof: number): void {
  const bow: Point[] = [[1.04, -0.32, -1.22], [1.027, 0.08, -1.11], [0.99, 0.31, -0.98],
    [0.895, 0.415, -0.91], [0.64, 0.45, -0.88]];
  const arch: Point[] = [...bow, [0, roof, -0.87], ...bow.slice().reverse().map(([x, y, z]): Point => [-x, y, z])];
  const rib = (color: number, r: number, inset: number, dz: number) =>
    b.pipe(color, r, arch.map(([x, y, z]) => [x * (1 - inset / half), y * (1 - inset / roof), z + dz]), 42);
  rib(black, 0.048, 0, 0);
  rib(metal, 0.037, 0, 0.027);
  rib(graphite, 0.028, 0, 0.04);
  rib(titanium, 0.004, 0.029, 0.044);
  if (!b.low) {
    rib(black, 0.009, -0.014, 0.062);
    rib(titanium, 0.003, -0.024, 0.052);
  }

  for (const s of sides) {
    // The upper hinge and a curved grab rail follow the outside of the pilot's window.
    const [px, py, pz] = bow[2]!;
    const [hx, hy, hz] = bow[3]!;
    b.pipe(graphite, 0.012, [[s * px, py, pz], [s * px, py, pz + 0.105],
      [s * (px - 0.054), py + 0.064, pz + 0.153], [s * hx, hy, hz + 0.114], [s * hx, hy, hz]], 24);
    if (!b.low) for (const [u, y, z] of bow.slice(1, 4)) {
      b.oval(black, u * s, y, z + 0.066, 0.011, 0.011, 0.006);
      b.oval(titanium, u * s, y, z + 0.071, 0.007, 0.007, 0.003);
    }
    // Parked blades and linkage clear the vents.
    b.pipe(rubber, 0.007, [[s * 0.063, -0.204, -1.22], [s * 0.255, -0.145, -1.197], [s * 0.543, -0.133, -1.201]]);
    b.pipe(black, 0.006, [[s * 0.22, -0.137, -1.21], [s * 0.543, -0.131, -1.201], [s * 0.935, -0.13, -1.196]]);
  }
}

function canopy(b: Cabin, hawk: boolean, half: number, metal: number, light: number): void {
  const roof = hawk ? 0.46 : 0.44;
  b.box(black, 0, -1.09, -0.33, half * 2, 0.07, 2.45);
  b.round(rubber, 0, roof + 0.066, 0.05, half * 2, 0.14, 1.85, 0.067);
  b.box(rubber, 0, -0.28, 0.62, half * 2, 1.56, 0.06);
  b.round(rubber, 0, -0.271, -1.105, 2 * half, 0.167, 0.27, 0.076);
  b.box(black, 0, -0.68, -1.17, half * 2, 0.875, 0.13);
  if (hawk) {
    hawkWindscreen(b, metal, half, roof);
    b.pipe(black, 0.036, [[0, -0.25, -1.29], [0, 0.16, -1.1], [0, roof, -0.87]]);
    b.pipe(metal, 0.027, [[0, -0.25, -1.26], [0, 0.16, -1.07], [0, roof, -0.84]]);
    b.pipe(rubber, 0.016, [[0, -0.25, -1.239], [0, 0.16, -1.049], [0, roof, -0.819]]);
  } else {
    apacheWindscreen(b, metal);
  }

  for (const s of sides) {
    const x = s * half;
    // Curved door surround and recessed sill. The rails overlap the bow at both ends.
    b.round(graphite, x, -0.705, -0.39, 0.115, 0.86, 2.15, 0.054);
    b.round(black, x, -0.279, -0.37, 0.165, 0.082, 2.16, 0.04);
    const channel: Point[] = [[x, -0.251, -1.37], [x, -0.251, -0.38], [x, -0.251, 0.09],
      [x, -0.207, 0.211], [x, -0.09, 0.249], [x, 0.258, 0.249], [x * 0.976, roof - 0.06, 0.19],
      [x * 0.94, roof - 0.015, 0.045], [x * 0.86, roof - 0.015, -0.89]];
    b.pipe(rubber, 0.055, channel, 56);
    b.pipe(metal, 0.014, channel.map(([u, y, z]) => [u - 0.051 * s, y, z]), 56);
    b.round(black, x, 0, 0.376, 0.096, 0.914, 0.261, 0.047);
    const sill = x - s * 0.076;
    b.pipe(graphite, 0.018, [[sill, -0.283, -1.26], [sill, -0.283, -0.41], [sill, -0.283, 0.31]], 3);
    if (hawk) b.pipe(light, 0.002, [[sill - s * 0.017, -0.274, -0.98], [sill - s * 0.017, -0.274, -0.45], [sill - s * 0.017, -0.274, -0.14]], 3);
    b.round(rubber, sill, -0.34, -0.39, 0.057, 0.113, 0.34, 0.028);
    b.pipe(0xc86221, 0.011, [[sill, -0.34, -0.5], [sill - s * 0.063, -0.324, -0.47],
      [sill - s * 0.063, -0.324, -0.31], [sill, -0.34, -0.28]]);
  }
}

// The two square display units share a texture with the engine instruments between them.
// Work in the inclined plane of the displays so the keycaps stay flush with each bezel.
function apachePanel(b: Cabin, metal: number): void {
  const face = (color: number, x: number, y: number, z: number, w: number, h: number, depth: number, r = 0) => {
    const py = PANEL_Y + y * Math.cos(PANEL_TILT) - z * Math.sin(PANEL_TILT);
    const pz = PANEL_Z + y * Math.sin(PANEL_TILT) + z * Math.cos(PANEL_TILT);
    if (r) b.round(color, x, py, pz, w, h, depth, r, PANEL_TILT);
    else b.box(color, x, py, pz, w, h, depth, PANEL_TILT);
  };
  face(graphite, 0, -0.017, -0.106, 0.92, 0.375, 0.175, 0.034);
  face(black, 0, -0.022, -0.046, 0.865, 0.351, 0.08, 0.027);
  // Flat glare shield with clipped corners, raised middle and a recessed edge.
  const hood = new THREE.Shape();
  hood.moveTo(-0.472, -0.262);
  for (const [x, y] of [[-0.408, -0.182], [-0.158, -0.182], [-0.112, -0.17], [0.112, -0.17],
    [0.158, -0.182], [0.408, -0.182], [0.472, -0.262], [0.44, -0.29], [0.396, -0.208],
    [-0.396, -0.208], [-0.44, -0.29]] as const) hood.lineTo(x, y);
  hood.closePath();
  b.add(new THREE.ExtrudeGeometry(hood, {
    depth: 0.354, bevelThickness: 0.009, bevelSize: 0.007, bevelSegments: b.low ? 1 : 3,
  }), rubber, 0, 0, -1.151);
  b.round(black, 0, -0.177, -0.946, 0.214, 0.036, 0.283, 0.014);
  b.round(metal, 0, -0.179, -0.797, 0.177, 0.026, 0.008, 0.003);
  for (let i = -3; i <= 3; i++) b.box(black, i * 0.022, -0.179, -0.791, 0.011, 0.014, 0.007);
  for (const side of sides) {
    const x = side * 0.24;
    face(rubber, x, 0, -0.019, 0.316, 0.318, 0.036, 0.015);
    for (const s of sides) {
      face(graphite, x + s * 0.137, 0, 0.005, 0.034, 0.303, 0.018);
      face(graphite, x, s * 0.134, 0.005, 0.245, 0.029, 0.018);
      // Six pushbuttons on every edge, with illuminated index marks.
      for (let j = 0; j < 6; j++) {
        const t = (j - 2.5) * 0.038;
        face(black, x + t, s * 0.134, 0.017, 0.029, 0.02, 0.012);
        face(black, x + s * 0.137, t, 0.017, 0.022, 0.028, 0.012);
        if (!b.low) {
          face(titanium, x + t, s * 0.134, 0.024, 0.014, 0.003, 0.002);
          face(titanium, x + s * 0.137, t, 0.024, 0.003, 0.013, 0.002);
        }
      }
      b.dial(x + s * 0.134, -0.481, -0.767, 0.013, titanium, side * s);
      b.box(black, x + s * 0.132, -0.221, -0.801, 0.019, 0.019, 0.019, PANEL_TILT);
    }
    // Master switches, guarded safety catches and a grab bar beside each screen.
    const edge = 0.42 * side;
    face(rubber, edge, -0.027, -0.013, 0.056, 0.232, 0.049, 0.011);
    for (let i = 0; i < 4; i++) {
      face(black, edge, 0.047 - i * 0.04, 0.017, 0.038, 0.03, 0.017);
      face(i === 0 ? amber : i === 1 ? mint : titanium, edge, 0.05 - i * 0.04, 0.026, 0.022, 0.006, 0.004);
    }
    face(red, edge, -0.113, 0.021, 0.036, 0.029, 0.023, 0.005);
    b.pipe(rubber, 0.016, [[side * 0.424, -0.524, -0.813], [side * 0.466, -0.478, -0.756],
      [side * 0.475, -0.326, -0.784], [side * 0.45, -0.271, -0.826]], 16);
    for (let j = 0; j < 6; j++) b.box(black, x, -0.172, -1.1 + j * 0.029, 0.124, 0.007, 0.014, 0.32);
  }
  // Keypad on the pilot's central pedestal, clear of the cyclic.
  face(graphite, 0, -0.181, -0.004, 0.263, 0.107, 0.058, 0.016);
  for (let i = -4; i <= 4; i++) for (let j = 0; j < 3; j++) {
    face(black, i * 0.026, -0.151 - j * 0.028, 0.03, 0.022, 0.022, 0.02);
    if (!b.low) face(mint, i * 0.026, -0.151 - j * 0.028, 0.041, 0.009, 0.003, 0.002);
  }
}

// The coaming sweeps down over the shoulders of the panel. Each lip uses the same profile
// so its rubber seal, polished edge and recessed light follow the curve without gaps.
function coaming(b: Cabin, x: number, metal: number, light: number): void {
  const cross: [number, number][] = [[0, -0.154], [0.19, -0.16], [0.337, -0.175], [0.405, -0.198], [0.441, -0.254], [0.453, -0.35]];
  const profile = new THREE.SplineCurve([
    ...cross.slice(1).reverse().map(([u, v]) => new THREE.Vector2(-u, v)),
    ...cross.map(([u, v]) => new THREE.Vector2(u, v)),
  ]).getPoints(48);
  const shape = new THREE.Shape(profile);
  shape.lineTo(0.432, -0.518);
  shape.lineTo(-0.432, -0.518);
  shape.closePath();
  b.add(new THREE.ExtrudeGeometry(shape, {
    depth: 0.365, bevelThickness: 0.018, bevelSize: 0.013, bevelSegments: b.low ? 1 : 4,
  }), rubber, x, 0, -1.22);
  const lip = (color: number, radius: number, y: number, z: number, start = 0, end = profile.length) => {
    const points = profile.slice(start, end).map(({ x: u, y: v }): Point => [x + u, v + y, z - 0.32 * u * u]);
    b.pipe(color, radius, points, points.length);
  };
  lip(black, 0.032, -0.014, -0.794);
  lip(metal, 0.024, -0.007, -0.785);
  lip(graphite, 0.02, -0.005, -0.777);
  lip(titanium, 0.003, -0.017, -0.759);
  lip(light, 0.0024, -0.026, -0.762, 3, 20);
  lip(light, 0.0024, -0.026, -0.762, 29, 46);
  // Inset projector and grilles under the head-up glass.
  b.round(black, x, -0.153, -0.948, 0.318, 0.046, 0.19, 0.021);
  b.round(metal, x, -0.131, -0.948, 0.289, 0.011, 0.16, 0.005);
  b.round(black, x, -0.125, -0.948, 0.279, 0.01, 0.15, 0.004);
  b.round(light, x, -0.12, -0.946, 0.215, 0.003, 0.011, 0.001);
  for (const s of sides) {
    const vent = x + s * 0.285;
    for (let i = 0; i < 6; i++) {
      b.box(black, vent, -0.153, -1.044 + i * 0.026, 0.138, 0.009, 0.014, 0.45, 0, -s * 0.1);
    }
  }
}

function hawkPanel(b: Cabin, x: number, metal: number, light: number): void {
  coaming(b, x, metal, light);
  // Tapering layers behind the panoramic glass, from the casting up to the seal.
  b.round(graphite, x, PANEL_Y, PANEL_Z - 0.068, 0.896, 0.341, 0.116, 0.057, PANEL_TILT);
  b.round(black, x, PANEL_Y, PANEL_Z - 0.036, 0.794, 0.304, 0.056, 0.028, PANEL_TILT);
  b.round(metal, x, PANEL_Y, PANEL_Z - 0.02, 0.764, 0.282, 0.029, 0.014, PANEL_TILT);
  b.round(black, x, PANEL_Y, PANEL_Z - 0.012, 0.756, 0.273, 0.021, 0.01, PANEL_TILT);
  b.round(rubber, x, -0.523, -0.841, 0.792, 0.077, 0.158, 0.038);
  for (const s of sides) {
    const edge = x + s * 0.411;
    b.dial(edge, -0.296, -0.818, 0.024, light, 0.48 * s);
    b.dial(edge, -0.437, -0.797, 0.024, amber, -0.86 * s);
    for (let i = 0; i < 3; i++) {
      b.box(rubber, edge, -0.34 - i * 0.026, -0.805 + i * 0.004, 0.041, 0.021, 0.019, PANEL_TILT);
      b.box(i === 0 ? light : titanium, edge, -0.34 - i * 0.026, -0.794 + i * 0.004, 0.018, 0.003, 0.003);
    }
    b.pipe(graphite, 0.015, [[x + s * 0.385, -0.532, -0.816], [x + s * 0.423, -0.49, -0.758],
      [x + s * 0.461, -0.353, -0.766], [x + s * 0.432, -0.253, -0.878]], 24);
    for (let i = 0; i < 4; i++) b.dial(x + s * (0.143 + 0.064 * i), -0.522, -0.763, 0.019, i === 3 ? amber : light, i - 1.5);
  }
}

function pilotSeat(b: Cabin, x: number, metal: number): void {
  // Seat shell and headrest visible from the other Black Hawk station.
  b.round(rubber, x, -0.675, -0.031, 0.51, 0.145, 0.542, 0.07);
  b.round(graphite, x, -0.36, 0.285, 0.542, 0.84, 0.123, 0.06, -0.092);
  b.round(rubber, x, 0, 0.216, 0.35, 0.354, 0.105, 0.051);
  for (const s of sides) {
    b.box(metal, x + s * 0.145, -0.949, -0.843, 0.035, 0.26, 0.035, 0.3);
    b.round(rubber, x + s * 0.145, -0.827, -0.802, 0.19, 0.12, 0.044, 0.019, -0.3);
    for (let rib = -2; rib <= 2; rib++) b.box(graphite, x + s * 0.145, -0.821 + rib * 0.02, -0.779 - rib * 0.006, 0.167, 0.008, 0.009);
  }
}

function consoleBank(b: Cabin, x: number, light: number): void {
  b.round(graphite, x, -0.8, -0.33, 0.222, 0.57, 1.24, 0.061);
  for (let i = 0; i < 4; i++) {
    const z = -0.609 + i * 0.215;
    b.round(black, x, -0.514, z, 0.191, 0.029, 0.203, 0.013);
    for (let j = 0; j < 3; j++) {
      const u = x - 0.057 + j * 0.057;
      b.shaft(j === 2 ? amber : light, u, -0.498, z - 0.052, 0.021, 0.009);
      b.add(new THREE.CylinderGeometry(0.014, 0.019, 0.025, 12), graphite, u, -0.487, z - 0.052);
      for (const dz of [0.012, 0.059]) {
        b.box(rubber, u, -0.49, z + dz, 0.045, 0.021, 0.039, -0.14);
        b.box(j === i ? light : titanium, u, -0.479, z + dz, 0.023, 0.003, 0.004);
      }
    }
  }
}

export function helicopterCabin(hawk: boolean, low = false): THREE.BufferGeometry {
  const b = new Cabin(low);
  const metal = hawk ? 0x536579 : 0x494f48;
  const light = hawk ? ice : mint;
  canopy(b, hawk, hawk ? 1.062 : 0.572, metal, light);
  if (hawk) {
    consoleBank(b, 0, light);
    b.round(graphite, 0, -0.377, -0.851, 0.241, 0.38, 0.222, 0.063);
    b.round(black, 0, -0.36, -0.741, 0.193, 0.299, 0.039, 0.019);
    b.round(graphite, 0, 0.441, -0.319, 0.288, 0.146, 1.03, 0.066);
    for (const side of sides) {
      for (let row = 0; row < 3; row++) {
        const y = -0.267 - row * 0.092;
        b.dial(side * 0.046, y, -0.721, 0.029, row === 0 ? amber : ice, side * (row + 0.3));
        const z = -0.649 + row * 0.155;
        b.box(black, side * 0.06, 0.367, z, 0.115, 0.018, 0.137);
        for (let i = 0; i < 3; i++) {
          b.shaft(titanium, side * 0.061, 0.347, z - 0.043 + i * 0.043, 0.008, 0.031);
          b.box(i ? ice : amber, side * 0.031, 0.357, z - 0.043 + i * 0.043, 0.009, 0.005, 0.016);
        }
      }
    }
  } else {
    apachePanel(b, metal);
    for (const side of sides) consoleBank(b, side * 0.435, light);
  }
  for (const x of hawk ? [-HAWK_OFFSET, HAWK_OFFSET] : [0]) {
    if (hawk) hawkPanel(b, x, metal, light);
    pilotSeat(b, x, metal);
  }
  return b.build();
}

/** Shared by the linked controls at both Black Hawk stations. */
export function helicopterLever(collective: boolean, low = false): THREE.BufferGeometry {
  const b = new Cabin(low);
  if (collective) {
    b.shaft(graphite, 0, 0, -0.234, 0.021, 0.468, true);
    b.shaft(rubber, 0, 0, -0.31, 0.028, 0.153, true);
    for (let i = 0; i < 9; i++) b.shaft(i === 8 ? titanium : black, 0, 0, -0.25 - i * 0.016, 0.03, 0.007, true);
    b.round(graphite, 0, 0.019, -0.454, 0.106, 0.097, 0.156, 0.038);
    b.round(rubber, 0, 0.058, -0.459, 0.091, 0.039, 0.114, 0.019);
    b.round(amber, 0, 0.079, -0.484, 0.052, 0.018, 0.031, 0.008);
    b.dial(0, 0.028, -0.375, 0.018, ice);
  } else {
    for (let i = 0; i < 7; i++) b.shaft(rubber, 0, i * 0.03, 0, 0.071 - i * 0.008, 0.03, false, 0.09 - i * 0.008);
    b.pipe(titanium, 0.016, [[0, 0.175, 0], [0, 0.286, -0.042], [0, 0.382, -0.008], [0, 0.49, 0]]);
    b.round(rubber, 0, 0.46, -0.002, 0.061, 0.187, 0.066, 0.03, -0.1);
    b.round(graphite, 0, 0.555, 0, 0.129, 0.112, 0.107, 0.049, -0.21, 0.13);
    b.round(black, 0, 0.556, 0.033, 0.109, 0.095, 0.051, 0.025, -0.21, 0.13);
    b.dial(-0.019, 0.565, 0.058, 0.02, titanium);
    b.round(graphite, 0.023, 0.585, 0.056, 0.034, 0.019, 0.02, 0.008);
    b.oval(red, 0.024, 0.552, 0.06, 0.014, 0.014, 0.01);
    b.round(amber, 0, 0.51, -0.04, 0.032, 0.046, 0.024, 0.01, -0.22);
  }
  return b.build();
}
