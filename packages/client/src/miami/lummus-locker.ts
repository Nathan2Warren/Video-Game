import * as THREE from 'three/webgpu';

// Original block capitals for the painted locker signs. The coordinate rings
// are read in tenths of the cap height, from the baseline. Inner rings are counters.
const capitals: Record<string, number[][]> = {
  M: [[0, 0, 0, 10, 2.6, 10, 5, 5.6, 7.4, 10, 10, 10, 10, 0, 7.7, 0, 7.7, 6, 5, 1.6, 2.3, 6, 2.3, 0]],
  I: [[0, 0, 0, 10, 2.4, 10, 2.4, 0]],
  A: [[0, 0, 3.6, 10, 6.4, 10, 10, 0, 7.45, 0, 6.8, 2, 3.2, 2, 2.55, 0], [3.8, 4, 5, 7.6, 6.2, 4]],
  B: [[0, 0, 0, 10, 5.4, 10, 7, 9.5, 7.9, 8.2, 7.9, 6.6, 6.8, 5.2, 8.25, 3.9, 8.25, 1.9, 7.25, 0.6, 5.6, 0],
    [2.3, 6, 2.3, 8, 4.9, 8, 5.5, 7.6, 5.5, 6.5, 4.9, 6],
    [2.3, 2, 2.3, 4.1, 5.1, 4.1, 5.85, 3.6, 5.85, 2.5, 5.1, 2]],
  E: [[0, 0, 0, 10, 7.7, 10, 7.7, 8, 2.3, 8, 2.3, 6, 7.1, 6, 7.1, 4, 2.3, 4, 2.3, 2, 7.7, 2, 7.7, 0]],
  C: [[9.1, 8.4, 7.5, 9.6, 5, 10.1, 2.5, 9.5, 0.7, 7.8, 0, 5, 0.7, 2.2, 2.5, 0.5, 5, -0.1, 7.5, 0.4, 9.2, 2,
    7.5, 3.5, 6.4, 2.4, 5, 2.1, 3.5, 2.5, 2.45, 4, 2.45, 6, 3.5, 7.5, 5, 7.9, 6.5, 7.6, 7.5, 6.9]],
  H: [[0, 0, 0, 10, 2.4, 10, 2.4, 6.1, 6.2, 6.1, 6.2, 10, 8.6, 10, 8.6, 0, 6.2, 0, 6.2, 4, 2.4, 4, 2.4, 0]],
  R: [[0, 0, 0, 10, 5, 10, 7.2, 9.4, 8.2, 7.7, 8.2, 5.6, 6.3, 3.7, 8.9, 0, 6.1, 0, 3.9, 3.4, 2.35, 3.4, 2.35, 0],
    [2.35, 5.5, 2.35, 8, 5, 8, 5.9, 7.3, 5.9, 6.2, 5, 5.5]],
  K: [[0, 0, 0, 10, 2.4, 10, 2.4, 5.7, 6.1, 10, 9.1, 10, 5.1, 5.5, 9.4, 0, 6.4, 0, 3.45, 3.85, 2.4, 2.63, 2.4, 0]],
  '-': [[0, 4, 0, 6, 4.5, 6, 4.5, 4]],
};

const white = 0xeaece9, sill = 0xccd2d0, shadow = 0x7b8b90, steel = 0x929fa1;
const iron = 0x303e47, ink = 0x132b39, turquoise = 0x008f99, chalk = 0xfffdf5;
const both = [-1, 1] as const;
type Point = [number, number, number];

/** The 9th Street 20-foot fitness locker. Local metres, rig on +z, doors
 * on +x. The bottom 14 cm extend into the sand. One vertex-coloured batch. */
export function lummusLocker(low: boolean): THREE.BufferGeometry {
  const xyz: number[] = [], rgb: number[] = [];
  const colour = new THREE.Color();
  let c = 1, s = 0;
  const turn = (cos: number, sin: number) => { c = cos; s = sin; };
  const vertex = ([x, y, z]: Point) => {
    xyz.push(c * x + s * z, y, c * z - s * x);
    rgb.push(colour.r, colour.g, colour.b);
  };
  const quad = (hex: number, a: Point, b: Point, end: Point, d: Point) => {
    colour.setHex(hex);
    vertex(a); vertex(b); vertex(end);
    vertex(a); vertex(end); vertex(d);
  };
  const panel = (hex: number, x: number, y: number, z: number, w: number, h: number) => {
    const l = x - w / 2, r = x + w / 2, lo = y - h / 2, hi = y + h / 2;
    quad(hex, [l, lo, z], [r, lo, z], [r, hi, z], [l, hi, z]);
  };
  const box = (hex: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const l = x - w / 2, r = x + w / 2, lo = y - h / 2, hi = y + h / 2, front = z + d / 2, back = z - d / 2;
    panel(hex, x, y, front, w, h);
    panel(hex, x, y, back, -w, h);
    quad(hex, [l, hi, front], [r, hi, front], [r, hi, back], [l, hi, back]);
    quad(hex, [l, lo, back], [r, lo, back], [r, lo, front], [l, lo, front]);
    quad(hex, [l, lo, back], [l, lo, front], [l, hi, front], [l, hi, back]);
    quad(hex, [r, lo, front], [r, lo, back], [r, hi, back], [r, hi, front]);
  };
  // Rods end inside a bracket or a sleeve. Each face is flat shaded.
  const rod = (hex: number, x: number, y: number, z: number, radius: number, length: number, vertical = true) => {
    const count = low ? 6 : 10;
    const at = (k: number, end: number): Point => {
      const a = Math.PI * 2 * k / count;
      const r = Math.cos(a) * radius, depth = Math.sin(a) * radius;
      return vertical ? [x + r, y + end * length / 2, z + depth] : [x + end * length / 2, y - r, z + depth];
    };
    for (let i = 0; i < count; i++) quad(hex, at(i, -1), at(i, 1), at(i + 1, 1), at(i + 1, -1));
  };
  const letters = (word: string, hex: number, x: number, y: number, z: number, width: number) => {
    let u = 0;
    const points: THREE.Vector2[] = [];
    for (const ch of word) {
      if (ch === ' ') { u += 4; continue; }
      const rings = capitals[ch]!.map(ring => Array.from({ length: ring.length / 2 }, (_, i) =>
        new THREE.Vector2(u + ring[i * 2]!, ring[i * 2 + 1]! - 5)));
      const vs = rings.flat();
      const faces = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1));
      for (const face of faces) for (const i of face) points.push(vs[i]!);
      u = Math.max(...vs.map(v => v.x)) + 1.3;
    }
    const scale = width / (u - 1.3);
    colour.setHex(hex);
    for (const p of points) vertex([x + p.x * scale - width / 2, y + p.y * scale, z]);
  };

  // Folded white steel sheet. Sand stains darken the bottom of the flutes.
  const wall = (half: number, count: number, depth: number) => {
    const pitch = 2 * half / count;
    const run = [0, 0.18, 0.31, 0.69, 0.82, 1];
    for (let i = 0; i < count; i++) {
      const at = (j: number, h: number): Point =>
        [-half + (i + run[j]!) * pitch, h, depth - (j === 2 || j === 3 ? 0.041 : 0)];
      for (let k = 0; k < run.length - 1; k++) {
        const tone = [white, 0xc2cbca, 0xd6dcda, 0xe4e8e6, white][k]!;
        const seam = low ? 0.04 : 0.19 + 0.043 * Math.sin(i * 5.3);
        quad(tone, at(k, seam), at(k + 1, seam), at(k + 1, 2.5), at(k, 2.5));
        if (!low) quad(k === 2 ? 0xbdbaac : 0xd8d6c9, at(k, 0.04), at(k + 1, 0.04), at(k + 1, seam), at(k, seam));
      }
    }
  };
  for (const side of both) {
    turn(side, 0);
    wall(2.91, 22, 1.177);
    box(sill, 0, -0.03, 1.153, 5.85, 0.22, 0.108);
    box(white, 0, 2.51, 1.151, 5.85, 0.136, 0.116);
    panel(shadow, 0, 2.433, 1.18, 5.79, 0.023);
    // Lift pockets and louvred metal vents at the two top corners.
    for (const end of both) {
      panel(iron, end * 1.02, 0.006, 1.211, 0.36, 0.103);
      panel(0x13242b, end * 1.02, 0.008, 1.214, 0.315, 0.074);
      box(sill, end * 2.59, 2.139, 1.18, 0.38, 0.232, 0.04);
      for (let i = 0; i < 4; i++) {
        const y = 2.067 + 0.047 * i;
        panel(iron, end * 2.59, y, 1.204, 0.319, 0.018);
        if (!low) box(white, end * 2.59, y + 0.014, 1.206, 0.32, 0.013, 0.012);
      }
    }
    // Rotate the whole broadside, lettering included, so it reads from the beach as well as the path.
    box(chalk, 0, 1.482, 1.184, 5.12, 0.922, 0.032);
    letters('MIAMI BEACH', ink, 0, 1.536, 1.21, 4.65);
    panel(turquoise, 0, 1.137, 1.21, 4.65, 0.065);
    box(ink, 2.212, 0.716, 1.181, 1.045, 0.315, 0.033);
    panel(sill, 2.212, 0.846, 1.202, 1.011, 0.023);
    letters('RE-RACK', chalk, 2.212, 0.704, 1.211, 0.86);
    for (const end of both) {
      // Corner posts, cast lift fittings and the recessed eyes on their two visible faces.
      box(white, end * 2.942, 1.217, 1.126, 0.149, 2.488, 0.146);
      for (const y of [-0.064, 2.524]) {
        box(steel, end * 2.941, y, 1.128, 0.178, 0.152, 0.17);
        panel(iron, end * 2.941, y, 1.219, 0.081, 0.052);
      }
    }
  }
  turn(1, 0);
  // Roof ribs and end rails close the shell, including the view from the hotels.
  box(sill, 0, 2.484, 0, 5.99, 0.096, 2.24);
  for (let i = -10; i <= 10; i++) {
    const x = i * 0.27;
    const rib = [[-0.085, 2.532], [-0.057, 2.566], [0.057, 2.566], [0.085, 2.532]] as const;
    for (let j = 0; j < 3; j++) {
      const [a, h] = rib[j]!, [b, k] = rib[j + 1]!;
      quad(j === 1 ? white : sill, [x + a, h, 1.09], [x + b, k, 1.09], [x + b, k, -1.09], [x + a, h, -1.09]);
    }
  }
  for (const side of both) {
    turn(0, side);
    box(sill, 0, -0.021, 2.934, 2.12, 0.238, 0.17);
    box(white, 0, 2.515, 2.934, 2.12, 0.14, 0.17);
  }
  turn(0, -1);
  wall(1.072, 8, 2.974);

  // Two sealed cargo doors. Raised panels, weather seals, hinge knuckles, cam rods and lock handles.
  turn(0, 1);
  box(iron, 0, 1.273, 2.843, 2.13, 2.37, 0.076);
  for (const side of both) {
    const x = side * 0.524;
    box(sill, x, 1.272, 2.888, 1.014, 2.314, 0.06);
    for (let i = 0; i < 4; i++) {
      const y = 0.43 + i * 0.556;
      box(white, x, y, 2.925, 0.915, 0.448, 0.036);
      panel(0xb6bfbe, x, y - 0.233, 2.924, 0.922, 0.02);
      box(steel, side * 1.006, y, 2.977, 0.161, 0.076, 0.061);
      rod(shadow, side * 1.049, y, 3.002, 0.026, 0.112);
    }
    for (const offset of [-0.255, 0.255]) {
      const axis = x + offset;
      rod(shadow, axis, 1.279, 2.974, 0.024, 2.416);
      for (const y of [0.15, 1.12, 1.89, 2.393]) {
        box(steel, axis, y, 2.958, 0.091, 0.053, 0.096);
        if (!low) panel(iron, axis, y, 3.012, 0.059, 0.029);
      }
      const y = side * offset > 0 ? 0.77 : 0.98;
      box(iron, axis, y, 2.978, 0.073, 0.096, 0.06);
      box(steel, axis - Math.sign(offset) * 0.119, y, 3.011, 0.265, 0.036, 0.029);
    }
    panel(turquoise, x, 1.54, 2.947, 0.302, 0.164);
    panel(chalk, x, 1.54, 2.95, 0.221, 0.04);
  }
  // A roof-edge chin-up rig with four open bays. Cantilevered triangular
  // brackets tie the hand rail to the locker without adding ground supports.
  turn(1, 0);
  const pitch = 1.32;
  for (let i = -2; i <= 2; i++) {
    const x = i * pitch;
    box(iron, x, 2.62, 1.216, 0.109, 0.508, 0.097);
    box(iron, x, 2.468, 1.565, 0.066, 0.073, 0.73);
    box(steel, x, 2.868, 1.216, 0.115, 0.033, 0.102);
    for (const y of [2.398, 2.583]) panel(steel, x, y, 1.269, 0.036, 0.03);
    // Slope from the upright down to the end of the arm.
    const a: Point = [x - 0.027, 2.785, 1.238], b: Point = [x + 0.027, 2.785, 1.238];
    const d: Point = [x - 0.027, 2.446, 1.865], e: Point = [x + 0.027, 2.446, 1.865];
    const top = ([u, y, z]: Point): Point => [u, y + 0.068, z];
    quad(iron, top(a), top(d), top(e), top(b));
    quad(iron, a, b, e, d);
    quad(iron, a, d, top(d), top(a));
    quad(iron, b, top(b), top(e), e);
    if (i === 2) continue;
    const centre = x + pitch / 2;
    rod(iron, centre, 2.468, 1.871, 0.022, pitch, false);
    for (const side of both) {
      rod(0x172127, centre + side * 0.282, 2.468, 1.871, 0.026, 0.29, false);
      rod(turquoise, centre + side * 0.42, 2.468, 1.871, 0.029, 0.032, false);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
