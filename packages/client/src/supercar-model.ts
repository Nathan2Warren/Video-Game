import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Parts } from './cockpit-parts';
import { button, mould, mount, ring, screens, RIM_RADIUS, type CabinModel } from './car-fittings';
import { CHEETAH_STYLE } from './car-styles';

const charcoal = 0x292f39;
const leather = 0x353c48;
const rubber = 0x171a20;
const black = 0x090c10;
const nickel = 0x939eab;
const steel = 0x525c66;
const copper = 0xd17038;
const amber = 0xffae46;
const tau = Math.PI * 2;
const dx = CHEETAH_STYLE.cabin.wheel.x;
const HUB = new THREE.Vector3(dx, 0.592, -0.625);
const WHEEL_TILT = -0.33;

// Both displays use the same atlas, with a separate UV range per piece of glass.
const cluster = { x: dx, y: 0.651, z: -0.735, w: 0.284, h: 0.106, pitch: -0.36, yaw: 0 };
const radio = { x: 0.002, y: 0.615, z: -0.724, w: 0.21, h: 0.091, pitch: -0.32, yaw: -0.26 };

function vent(b: Parts, x: number, y: number, z: number): void {
  button(b, x, y, z, 0.078, rubber);
  button(b, x, y, z + 0.005, 0.066, black);
  ring(b, x, y, z + 0.013, 0.068, 0.005, nickel);
  ring(b, x, y, z + 0.014, 0.06, 0.002, copper);
  for (let i = -3; i <= 3; i++) {
    const w = 2 * Math.sqrt(0.057 ** 2 - (i * 0.015) ** 2);
    b.box(steel, x, y + i * 0.015, z + 0.014, w, 0.005, 0.009, -0.41);
  }
  b.box(nickel, x, y, z + 0.02, 0.034, 0.009, 0.01);
}

function consoleFace(): THREE.BufferGeometry {
  const b = new Parts();
  mould(b, steel, [[-0.144, 0.067], [0.144, 0.067], [0.113, -0.208], [-0.113, -0.208]], -0.015, 0.09, 0.008);
  mould(b, rubber, [[-0.14, 0.064], [0.14, 0.064], [0.109, -0.205], [-0.109, -0.205]], -0.008, 0.012);
  b.box(black, 0, 0, -0.008, 0.219, 0.101, 0.013);
  for (const side of [-1, 1]) {
    const x = side * 0.123;
    button(b, x, 0.028, 0, 0.015, nickel);
    button(b, x, 0.028, 0.007, 0.0125, charcoal);
    b.box(amber, x, 0.035, 0.014, 0.002, 0.007, 0.002);
    for (let i = 0; i < 3; i++) {
      b.box(charcoal, x, -i * 0.017, 0, 0.018, 0.014, 0.008);
      b.box(nickel, x, -i * 0.017, 0.004, 0.007, 0.001, 0.002);
    }
    // Paired vents above the head unit and a bank of toggles below it.
    b.box(black, side * 0.079, 0.09, -0.03, 0.136, 0.042, 0.038);
    for (let i = -1; i <= 1; i++) b.box(steel, side * 0.079, 0.09 + i * 0.011, -0.009, 0.132, 0.004, 0.011, -0.3);
    b.box(nickel, side * 0.081, 0.09, -0.002, 0.021, 0.006, 0.008);
    for (let i = 0; i < 3; i++) {
      const tx = side * (0.037 + i * 0.033);
      b.box(black, tx, -0.076, -0.002, 0.029, 0.032, 0.008);
      b.box(steel, tx, -0.077, 0.005, 0.024, 0.017, 0.014, -0.41);
      b.box(i === 1 ? amber : nickel, tx, -0.065, 0.005, 0.01, 0.002, 0.003);
    }
  }
  for (const i of [-1, 0, 1]) {
    const x = 0.075 * i;
    button(b, x, -0.142, 0, 0.029, black);
    ring(b, x, -0.142, 0.008, 0.024, 0.003, nickel);
    button(b, x, -0.142, 0.009, 0.021, charcoal);
    b.box(i < 0 ? 0x84e2fc : amber, x, -0.127, 0.016, 0.003, 0.008, 0.003);
  }
  for (const i of [-1, 0, 1]) b.box(0xf44628, i * 0.005, -0.075 + (i ? 0.003 : -0.006), 0.001, 0.019, 0.0025, 0.003, 0, 0, -i * Math.PI / 3);
  return mount(b.build(), radio);
}

function dashGeometry(): THREE.BufferGeometry {
  const b = new Parts();
  // Continuous top pad, floating lower shelf and stitched brow over the cluster.
  b.box(rubber, 0, 0.46, -0.922, 1.71, 0.537, 0.216);
  b.box(charcoal, 0, 0.728, -1.016, 1.62, 0.046, 0.398, 0.045);
  // A rolled leading edge and welt above the fascia.
  b.add(new THREE.CylinderGeometry(0.024, 0.024, 1.62, 16), charcoal, 0, 0.721, -0.828, 0, 0, Math.PI / 2);
  b.box(copper, 0, 0.713, -0.804, 1.6, 0.002, 0.002);
  for (const side of [-1, 1]) {
    b.box(black, side * 0.343, 0.758, -1.014, 0.54, 0.007, 0.062, 0.045);
    for (let i = -1; i <= 1; i++) b.box(charcoal, side * 0.343, 0.762, -1.014 + 0.017 * i, 0.528, 0.003, 0.006);
    b.box(rubber, side * 0.669, 0.722, -0.914, 0.16, 0.049, 0.162);
    b.oval(charcoal, side * 0.684, 0.741, -0.914, 0.087, 0.016, 0.138);
  }
  b.box(charcoal, 0, 0.675, -0.895, 1.63, 0.119, 0.108);
  b.box(steel, 0, 0.733, -0.826, 1.61, 0.006, 0.009);
  b.box(copper, 0, 0.607, -0.857, 1.59, 0.005, 0.07);
  b.box(charcoal, 0, 0.48, -0.863, 1.6, 0.202, 0.099);
  // The passenger-side strip carries the same three stripes as the hub.
  b.box(steel, 0.39, 0.614, -0.803, 0.48, 0.012, 0.012);
  b.box(copper, 0.39, 0.622, -0.797, 0.48, 0.003, 0.004);
  for (let i = -1; i <= 1; i++) b.box(i === 1 ? amber : nickel, 0.477 + i * 0.016, 0.656, -0.804, 0.008, 0.033, 0.025, 0, 0, -0.45);
  for (const side of [-1, 1]) {
    const x = side * 0.805;
    vent(b, side * 0.672, 0.651, -0.767);
    b.box(charcoal, x, 0.486, -0.14, 0.144, 0.443, 1.34);
    b.box(leather, x, 0.722, -0.154, 0.145, 0.071, 1.321);
    b.box(copper, x - side * 0.073, 0.65, -0.18, 0.01, 0.005, 1.22);
    b.box(black, x - side * 0.075, 0.588, -0.486, 0.009, 0.055, 0.193, -0.17);
    b.box(nickel, x - side * 0.079, 0.59, -0.486, 0.03, 0.017, 0.156, -0.17);
    b.box(steel, x - side * 0.103, 0.48, -0.51, 0.046, 0.229, 0.04, -0.86);
    b.box(charcoal, side * 0.394, 0.279, -0.113, 0.432, 0.116, 0.538);
    for (const edge of [-1, 1]) b.oval(leather, side * 0.394 + edge * 0.204, 0.325, -0.135, 0.052, 0.07, 0.273);
    b.box(rubber, x - side * 0.095, 0.48, -0.23, 0.078, 0.061, 0.68);
    // Bucket bolsters and a head restraint behind the seated rig.
    const seat = side * -dx;
    b.box(charcoal, seat, 0.531, 0.087, 0.405, 0.504, 0.089, 0.26);
    b.oval(rubber, seat, 0.823, 0.159, 0.154, 0.143, 0.076);
    for (const edge of [-1, 1]) {
      b.oval(leather, seat + edge * 0.195, 0.537, 0.044, 0.063, 0.265, 0.097, 0.26);
      b.box(copper, seat + edge * 0.152, 0.547, -0.018, 0.005, 0.34, 0.008, 0.26);
    }
    // Raked A-pillar lining and the window seal.
    b.box(charcoal, side * 0.642, 0.896, -0.655, 0.073, 0.059, 0.831, -0.404, -side * 0.21);
    b.box(steel, side * 0.614, 0.888, -0.655, 0.005, 0.05, 0.825, -0.404, -side * 0.21);
  }
  const arch = (w: number, y: number): [number, number][] => [
    [-w, -0.10], [-w - 0.024, y - 0.059], [-w + 0.025, y - 0.025], [-0.084, y - 0.005], [0, y],
    [0.084, y - 0.005], [w - 0.025, y - 0.025], [w + 0.024, y - 0.059], [w, -0.10],
  ];
  const hood = new Parts();
  mould(hood, charcoal, arch(0.166, 0.121), -0.019, 0.087, 0.009);
  mould(hood, steel, arch(0.161, 0.114), -0.012, 0.012);
  mould(hood, black, arch(0.156, 0.109), -0.006, 0.01);
  const binnacle = mount(hood.build(), cluster);
  b.box(rubber, dx, 0.523, -0.705, 0.119, 0.106, 0.194, -0.4);
  b.box(black, 0, 0.363, -0.32, 0.223, 0.192, 0.87);
  b.box(steel, 0, 0.455, -0.34, 0.19, 0.016, 0.59);
  b.box(rubber, 0, 0.466, -0.34, 0.167, 0.016, 0.58);
  b.box(steel, 0, 0.49, -0.461, 0.056, 0.047, 0.09, 0.2);
  b.box(charcoal, 0, 0.513, -0.461, 0.063, 0.029, 0.106, 0.2);
  const sections = [b.build(), binnacle, consoleFace()];
  const dash = mergeGeometries(sections);
  for (const g of sections) g.dispose();
  return dash;
}

/** The flat lower arc gives the driver's thighs clearance at full lock. */
function rimPoint(a: number, r = RIM_RADIUS): THREE.Vector3 {
  const y = Math.sin(a);
  return new THREE.Vector3(Math.cos(a) * r, (y < -0.72 ? -0.72 + 0.33 * (y + 0.72) : y) * r, 0);
}

function wheelGeometry(): THREE.BufferGeometry {
  const b = new Parts();
  const rim = (color: number, from: number, to: number, thickness: number, segments: number) => {
    const points = Array.from({ length: segments + 1 }, (_, i) => rimPoint(from + (to - from) * i / segments));
    b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, thickness, 10), color, 0, 0, 0);
  };
  rim(charcoal, 0, tau, 0.018, 64);
  rim(amber, 1.517, 1.625, 0.0188, 4);
  for (const s of [-1, 1]) {
    const a = s === 1 ? 0 : Math.PI;
    rim(rubber, a - 0.62, a + 0.62, 0.021, 16);
    for (const end of [-1, 1]) rim(steel, a + end * 0.613 - 0.018, a + end * 0.613 + 0.018, 0.0213, 2);
    // Cast shift paddle behind each grip.
    mould(b, nickel, [[s * 0.095, 0.045], [s * 0.115, 0.059], [s * 0.131, -0.038], [s * 0.103, -0.061]], -0.039, 0.006);
    b.box(black, s * 0.11, 0.038, -0.033, 0.013, 0.002, 0.002);
    if (s === 1) b.box(black, 0.11, 0.038, -0.033, 0.002, 0.013, 0.002);
    const spoke: [number, number][] = [[s * 0.031, 0.022], [s * 0.155, 0.009], [s * 0.149, -0.035], [s * 0.068, -0.048], [s * 0.031, -0.098]];
    mould(b, steel, spoke, 0.009, 0.021);
    mould(b, black, [[s * 0.04, 0.019], [s * 0.132, 0.009], [s * 0.118, -0.027], [s * 0.04, -0.036]], 0.015, 0.01);
    b.box(nickel, s * 0.086, -0.037, 0.016, 0.077, 0.003, 0.007, 0, 0, s * 0.13);
    for (let i = -1; i <= 1; i++) {
      const x = s * (0.088 + i * 0.019);
      button(b, x, -0.008, 0.019, 0.009, i ? charcoal : steel);
      b.box(i ? 0xe0e6ed : amber, x, -0.008, 0.026, 0.008, 0.0016, 0.001);
      if (i === 1) b.box(0xe0e6ed, x, -0.008, 0.026, 0.0016, 0.008, 0.001);
    }
    b.box(nickel, s * 0.027, -0.098, 0.001, 0.015, 0.074, 0.018, 0, 0, -s * 0.31);
    button(b, s * 0.068, -0.058, 0.013, 0.013, steel);
    button(b, s * 0.068, -0.058, 0.019, 0.011, s === 1 ? 0xd1341c : rubber);
  }
  button(b, 0, 0, 0.021, 0.067, rubber);
  ring(b, 0, 0, 0.026, 0.06, 0.005, steel);
  b.add(new THREE.SphereGeometry(1, 24, 12).scale(0.058, 0.058, 0.014), charcoal, 0, 0, 0.029);
  button(b, 0, 0, 0.04, 0.032, black);
  ring(b, 0, 0, 0.045, 0.031, 0.0018, nickel);
  // Three slashes repeat the instrument face's motif.
  for (let i = -1; i <= 1; i++) b.box(i === 1 ? amber : 0xe6edf5, i * 0.011, 0, 0.047, 0.006, 0.026, 0.002, 0, 0, -0.45);
  return b.build();
}

export function supercarModel(): CabinModel {
  return { hub: HUB, tilt: WHEEL_TILT, dash: dashGeometry(), screens: screens(cluster, radio), wheel: wheelGeometry() };
}
