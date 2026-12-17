import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cabinFor, type CarStyle } from './car-styles';
import { button, mould, mount, ring, screens, RIM_RADIUS, type CabinModel, type PanelMount } from './car-fittings';
import { Parts } from './cockpit-parts';

const black = 0x0b1017;
const rubber = 0x191d23;
const silver = 0x9da6ae;
const steel = 0x586370;

interface Finish {
  pad: number;
  lower: number;
  strip: number;
  light: number;
}
const finishes: Record<string, Finish> = {
  sedan:   { pad: 0x303844, lower: 0x505969, strip: 0x8798aa, light: 0x6ed3ff },
  wagon:   { pad: 0x353536, lower: 0x926449, strip: 0x75503b, light: 0x65e4bf },
  compact: { pad: 0x252932, lower: 0x383b48, strip: 0xa8272b, light: 0xff4539 },
  pickup:  { pad: 0x353b40, lower: 0x55575b, strip: 0x966042, light: 0xff9d36 },
  taxi:    { pad: 0x33332e, lower: 0x5d584c, strip: 0x7c6941, light: 0xffbf31 },
  police:  { pad: 0x292e37, lower: 0x363d47, strip: 0x495463, light: 0x719ffa },
};

function vent(b: Parts, x: number, y: number, z: number, w: number, h: number, edge: number): void {
  b.box(edge, x, y, z, w, h, 0.021);
  b.box(black, x, y, z + 0.01, w - 0.009, h - 0.009, 0.012);
  const count = Math.max(3, Math.round(h / 0.017));
  for (let i = 0; i < count; i++) {
    b.box(steel, x, y + ((i + 0.5) / count - 0.5) * (h - 0.01), z + 0.017, w - 0.014, 0.004, 0.01, -0.45);
  }
  b.box(silver, x, y, z + 0.022, 0.027, 0.008, 0.011);
}

function stack(id: string, f: Finish): THREE.BufferGeometry {
  const b = new Parts();
  const utility = id === 'pickup' || id === 'wagon';
  const bottom = utility ? 0.149 : 0.117;
  mould(b, f.strip, [[-0.15, 0.065], [0.15, 0.065], [bottom, -0.195], [-bottom, -0.195]], -0.02, 0.104, 0.009);
  mould(b, rubber, [[-0.147, 0.062], [0.147, 0.062], [bottom - 0.003, -0.19], [-bottom + 0.003, -0.19]], -0.011, 0.018);
  b.box(black, 0, 0, -0.006, 0.22, 0.1, 0.01);
  for (const s of [-1, 1]) {
    const x = s * 0.126;
    button(b, x, 0.022, -0.001, 0.016, silver);
    button(b, x, 0.022, 0.006, 0.013, rubber);
    b.box(f.light, x, 0.03, 0.013, 0.002, 0.007, 0.003);
    for (let i = 0; i < 2; i++) {
      b.box(steel, x, -0.016 - 0.02 * i, -0.003, 0.021, 0.016, 0.01);
      b.box(silver, x, -0.016 - 0.02 * i, 0.003, 0.012, 0.002, 0.002);
    }
    if (utility) {
      b.box(f.pad, s * 0.157, -0.063, -0.025, 0.022, 0.287, 0.09);
      b.box(silver, s * 0.157, -0.063, 0.022, 0.008, 0.26, 0.005);
    }
    if (id === 'pickup') for (const y of [-0.18, 0.055]) button(b, s * 0.156, y, 0.024, 0.006, steel);
  }
  for (let i = -3; i <= 3; i++) {
    b.box(i ? f.pad : 0xb12b26, i * 0.033, -0.075, -0.004, 0.029, 0.022, 0.016);
    b.box(i ? f.light : silver, i * 0.033, -0.074, 0.005, 0.011, 0.002, 0.003);
  }
  for (const i of [-1, 0, 1]) {
    const x = 0.077 * i;
    button(b, x, -0.135, -0.003, 0.031, steel);
    ring(b, x, -0.135, 0.003, 0.026, 0.003, silver);
    button(b, x, -0.135, 0.008, 0.023, f.pad);
    b.box(i < 0 ? 0x65c6ff : i ? 0xf74432 : f.light, x, -0.12, 0.015, 0.004, 0.009, 0.002);
  }
  return b.build();
}

function steeringWheel(id: string, f: Finish): THREE.BufferGeometry {
  const b = new Parts();
  const sport = id === 'compact';
  const truck = id === 'pickup';
  const classic = id === 'taxi' || id === 'police';
  const thickness = truck ? 0.023 : classic ? 0.019 : 0.02;
  if (sport) {
    const rim = Array.from({ length: 64 }, (_, i) => {
      const a = i * Math.PI / 32;
      return new THREE.Vector3(Math.cos(a) * RIM_RADIUS, Math.max(-0.82, Math.sin(a)) * RIM_RADIUS, 0);
    });
    b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 64, thickness, 10, true), rubber, 0, 0, 0);
    b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.017, 14), f.light, 0, RIM_RADIUS, 0, 0, 0, Math.PI / 2);
  } else {
    b.add(new THREE.TorusGeometry(RIM_RADIUS, thickness, 10, 56), rubber, 0, 0, 0);
  }
  for (const s of [-1, 1]) {
    // Leather grips and switch banks.
    const a = s > 0 ? -0.58 : Math.PI - 0.58;
    b.add(new THREE.TorusGeometry(RIM_RADIUS, thickness + 0.003, 10, 16, 1.16), f.pad, 0, 0, 0, 0, 0, a);
    const y = classic ? -0.015 : 0;
    mould(b, f.pad, [[s * 0.038, 0.027], [s * 0.16, 0.015 + y], [s * 0.155, y - 0.032], [s * 0.034, -0.058]], 0.016, 0.028);
    b.box(classic ? f.strip : silver, s * 0.105, y / 2 - 0.035, 0.019, 0.098, 0.008, 0.007, 0, 0, s * (classic ? 0.09 : 0.18));
    if (!classic) {
      b.box(black, s * 0.101, -0.009, 0.021, 0.057, 0.035, 0.006);
      for (let j = -1; j <= 1; j++) {
        const x = s * (0.1 + j * 0.017);
        b.box(0x414856, x, -0.009, 0.025, 0.014, 0.023, 0.004);
        b.box(j ? silver : f.light, x, -0.009, 0.028, 0.007, 0.002, 0.002);
      }
    }
    if (sport) b.box(silver, s * 0.115, 0.018, -0.035, 0.025, 0.094, 0.009, 0, 0, -s * 0.16);
    if (truck || id === 'wagon' || sport) {
      b.box(f.pad, s * 0.052, -0.096, 0.001, 0.038, sport ? 0.092 : 0.132, 0.029, 0, 0, s * 0.47);
      b.box(f.strip, s * 0.052, -0.096, 0.017, 0.012, 0.091, 0.005, 0, 0, s * 0.47);
    }
  }
  if (id === 'sedan') {
    mould(b, silver, [[-0.05, -0.041], [0.05, -0.041], [0.019, -0.16], [-0.019, -0.16]], 0.017, 0.022);
    mould(b, rubber, [[-0.027, -0.052], [0.027, -0.052], [0, -0.136]], 0.02, 0.008);
  }
  if (classic || truck) {
    mould(b, f.pad, [[-0.079, 0.033], [0.079, 0.033], [0.065, -0.054], [-0.065, -0.054]], 0.038, 0.042, 0.012);
    b.box(steel, 0, -0.039, 0.051, 0.099, 0.002, 0.003);
  } else {
    button(b, 0, 0, 0.02, 0.071, rubber);
    b.oval(f.pad, 0, 0, 0.026, 0.069, 0.069, 0.024);
  }
  // An inset badge on the padded boss.
  if (truck || classic) {
    const w = truck ? 0.093 : 0.081;
    b.box(truck ? silver : steel, 0, -0.002, 0.051, w, 0.035, 0.005);
    b.box(black, 0, -0.002, 0.054, w - 0.005, 0.03, 0.004);
    for (const i of [-1, 0, 1]) {
      b.box(i && truck ? silver : f.light, i * 0.017, -0.002, 0.057, 0.01, 0.017, 0.002, 0, 0, truck ? -0.28 : 0);
    }
  } else {
    ring(b, 0, 0, 0.052, 0.027, 0.0025, sport ? f.strip : silver);
    button(b, 0, 0, 0.047, 0.025, black);
    if (sport) {
      for (const i of [-1, 0, 1]) b.box(i === 1 ? f.light : silver, i * 0.01, 0, 0.055, 0.005, 0.022, 0.002, 0, 0, -0.42);
    } else {
      for (const s of [-1, 1]) {
        b.box(silver, s * 0.009, 0.005, 0.055, 0.021, 0.005, 0.002, 0, 0, -s * 0.52);
        b.box(silver, s * 0.009, -0.005, 0.055, 0.021, 0.005, 0.002, 0, 0, id === 'sedan' ? s * 0.52 : -s * 0.52);
      }
    }
  }
  return b.build();
}

/** Fit the equipment to the body drawn by this tier, including the sedan fallback. */
export function roadCarModel(style: CarStyle, shell: CarStyle): CabinModel {
  const id = style.id;
  const f = finishes[id]!;
  const c = cabinFor(shell);
  const utility = id === 'wagon' || id === 'pickup';
  const sports = id === 'compact';
  const service = id === 'taxi' || id === 'police';
  const hub = new THREE.Vector3(shell.seat.x, Math.min(c.roof - 0.465, shell.seat.y + 0.41), shell.seat.z - 0.405);
  const { x, y, z } = hub;
  // Extend the column towards the driver in low cabins. Keep the instruments at dash depth.
  if (shell.id === 'pickup' || shell.id === 'taxi' || shell.id === 'police') {
    hub.z += 0.046;
    hub.y += 0.012;
  }
  // Give the thicker pickup rim clearance above the wide shift lights.
  if (id === 'pickup') hub.y += 0.008;
  const tilt = utility ? -0.36 : -0.33;
  const cluster = { x, y: y + 0.06, z: z - 0.119, w: 0.274, h: 0.103, pitch: -0.36, yaw: 0 };
  const radio = { x: sports ? -0.02 : 0, y: y + 0.038, z: z - 0.137, w: 0.21, h: 0.091, pitch: -0.31, yaw: sports ? -0.36 : -0.19 };
  const top = y + 0.14;
  const front = z - 0.214;
  const width = c.halfWidth;
  const depth = Math.max(0.2, front - c.frontLow + 0.07);
  const b = new Parts();
  // Line the footwells below the stock dashboard cutout, also visible from the back seats.
  const floor = shell.cabin.floor;
  const back = shell.seat.z + 0.16;
  const toe = Math.min(front - 0.095, shell.cabin.pedals - 0.045);
  b.box(rubber, 0, floor - 0.005, (toe + back) / 2, width * 2, 0.018, back - toe);
  b.box(rubber, 0, (y + floor) / 2, toe, width * 2, y - floor, 0.035);
  for (const offset of [-0.025, 0.115]) {
    const pedal = offset < 0 ? 0.103 : 0.058;
    b.box(steel, x + offset, floor + 0.098, toe + 0.051, pedal, 0.113, 0.019, -0.27);
    for (let j = -2; j <= 2; j++) {
      b.box(black, x + offset, floor + 0.101 + j * 0.02, toe + 0.061 - j * 0.0055, pedal - 0.01, 0.012, 0.005, -0.27);
    }
  }
  // Recessed defrosters in the padded shelf, and a continuous rolled edge across the doors.
  b.box(f.pad, 0, top - 0.036, front - depth / 2, 2 * width, 0.071, depth);
  b.add(new THREE.CylinderGeometry(0.034, 0.034, width * 2, 12), f.pad, 0, top - 0.035, front, 0, 0, Math.PI / 2);
  b.box(f.lower, 0, top - 0.232, front - 0.065, width * 2, 0.394, 0.152);
  b.box(f.strip, 0, top - 0.091, front + 0.014, width * 2, utility ? 0.058 : 0.023, 0.019);
  b.box(silver, 0, top - 0.106, front + 0.024, width * 2, 0.004, 0.004);
  b.box(f.light, 0, top - 0.128, front + 0.022, width * 2, 0.002, 0.007);
  b.box(rubber, 0.39, y - 0.031, front + 0.014, 0.367, 0.033, 0.012);
  b.box(steel, 0.39, y - 0.031, front + 0.024, 0.141, 0.011, 0.014);
  for (const side of [-1, 1]) {
    const sideX = side * (width - 0.103);
    const slot = front - depth * 0.54;
    b.box(black, side * 0.344, top, slot, 0.464, 0.002, 0.045);
    for (let j = -1; j <= 1; j++) b.box(f.pad, side * 0.344, top + 0.002, slot + j * 0.012, 0.454, 0.003, 0.005);
    if (sports) {
      ring(b, sideX, y + 0.066, front + 0.05, 0.049, 0.007, f.strip);
      button(b, sideX, y + 0.066, front + 0.045, 0.046, black);
      for (let i = -2; i <= 2; i++) b.box(steel, sideX, y + 0.066 + i * 0.015, front + 0.052, i % 2 ? 0.08 : 0.07, 0.004, 0.012);
    } else {
      vent(b, sideX, y + 0.044, front + 0.042, utility ? 0.1 : 0.143, utility ? 0.134 : 0.069, silver);
    }
    // Close the join between the new fascia and the original door and window seal.
    const door = side * (width - 0.016);
    const length = shell.seat.z + 0.285 - front;
    const mid = front + length / 2;
    const sill = Math.min(c.belt, top);
    b.oval(f.pad, side * (width - 0.039), sill - 0.008, front + 0.058, 0.079, 0.032, 0.166);
    b.box(f.pad, door, sill - 0.118, mid, 0.067, 0.229, length);
    b.box(f.lower, door - side * 0.022, sill - 0.187, mid, 0.056, 0.16, length);
    b.box(f.strip, door - side * 0.035, sill - 0.069, mid, 0.012, 0.014, length);
    b.box(silver, door - side * 0.042, sill - 0.097, z + 0.02, 0.018, 0.016, 0.15, -0.15);
    b.box(rubber, door - side * 0.047, sill - 0.19, z + 0.218, 0.092, 0.062, 0.46);
    b.box(rubber, x + side * 0.107, y - 0.019, z - 0.086, 0.201, 0.022, 0.019, 0, 0, side * 0.16);
    b.box(steel, x + side * 0.18, y - 0.004, z - 0.086, 0.061, 0.025, 0.023, 0, 0, side * 0.16);
    if (!service) vent(b, side * 0.077, y + 0.133, front + 0.039, 0.14, utility ? 0.051 : 0.036, steel);
  }
  b.box(black, x, y - 0.052, z - 0.088, 0.108, 0.103, 0.205, tilt);
  b.box(rubber, 0, y - 0.275, z + 0.064, 0.247, 0.276, 0.631);
  b.box(steel, 0, y - 0.151, z + 0.138, 0.202, 0.048, 0.395);
  b.box(black, 0, y - 0.127, z + 0.138, 0.181, 0.012, 0.382);
  // A low visor on the sedan and coupé, with squared shoulders on the trucks.
  const hood = new Parts();
  const slope = utility ? 0.012 : 0.044;
  for (const [w, h, d, color] of [[0.183, 0.113, -0.025, f.pad], [0.174, 0.106, -0.016, f.strip], [0.169, 0.101, -0.009, black]] as const) {
    const arch: [number, number][] = [[-w, -0.09], [-w, h - 0.056], [-w + slope, h - 0.014], [0, h], [w - slope, h - 0.014], [w, h - 0.056], [w, -0.09]];
    mould(hood, color, arch, d, d < -0.02 ? 0.084 : 0.008, 0.005);
  }
  let sign: PanelMount | undefined;
  if (service) {
    sign = { x: 0.012, y: top + 0.003, z: front + 0.042, w: 0.224, h: 0.0392, pitch: -0.24, yaw: -0.17 };
    b.box(rubber, sign.x, sign.y, sign.z - 0.032, 0.246, 0.058, 0.06, sign.pitch, sign.yaw);
    b.box(black, sign.x, sign.y - 0.03, front, 0.195, 0.025, 0.086);
    if (id === 'taxi') {
      for (let i = 0; i < 21; i++) b.box(i % 2 ? black : f.light, 0.202 + i * 0.017, top - 0.091, front + 0.025, 0.017, 0.016, 0.004);
    } else {
      // Emergency switch bank on the passenger side of the two-way radio.
      b.box(rubber, 0.268, y + 0.052, front + 0.028, 0.16, 0.084, 0.05);
      for (let i = 0; i < 5; i++) {
        b.box(i < 2 ? 0xdb4339 : i > 2 ? 0x417ddd : steel, 0.21 + i * 0.029, y + 0.065, front + 0.056, 0.023, 0.024, 0.01);
        b.box(silver, 0.21 + i * 0.029, y + 0.032, front + 0.056, 0.018, 0.003, 0.004);
      }
    }
  }
  const pieces = [b.build(), mount(hood.build(), cluster), mount(stack(id, f), radio)];
  const dash = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  return { hub, tilt, dash, screens: screens(cluster, radio, sign), wheel: steeringWheel(id, f) };
}
