import * as THREE from 'three/webgpu';
import { miamiGroundY, netTop, VOLLEY_COURT, type MiamiGroundField } from '@game/shared';
import { groundPending, groundPieces } from '@game/shared/miami-ground';
import { BEACH_VOLLEYBALL, courtPoint, LUMMUS_COURTS, type LummusCourt } from '@game/shared/miami-lummus-courts';
import type { QualityProfile } from '../quality';

const NET_MAP_W = 256, NET_MAP_H = 128;
const WHITE = 0xfffbeb;
const CORD = 0x273032;
const METAL = 0xbac5c7;
const NET_END = 4.28;
const NET_DEPTH = 0.92;
// The blockout's sand layer sits 25 mm above ground. Lift the tape just clear of it.
const TAPE_Y = 0.035;
type Point = readonly [number, number];

/** The same 10 cm square mesh as Harbor Key. One quarter of a net, repeated four
 * times across the span. The remaining strip holds the ten stencilled pad digits
 * and an opaque white patch for everything tinted with vertex colours. */
function netMap(): THREE.DataTexture {
  const pixels = new Uint8Array(NET_MAP_W * NET_MAP_H * 4).fill(255);
  for (let y = 0; y < 76; y++) for (let x = 0; x < NET_MAP_W; x++) {
    if (x % 12 > 1 && y % 8 > 0) pixels[(y * NET_MAP_W + x) * 4 + 3] = 0;
  }
  const digits = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717'];
  digits.forEach((digit, i) => {
    for (let y = 0; y < 30; y++) for (let x = 0; x < 18; x++) {
      const on = Number(digit[4 - Math.floor(y / 6)]) & (4 >> Math.floor(x / 6));
      if (!on) pixels[((88 + y) * NET_MAP_W + i * 20 + x) * 4 + 3] = 0;
    }
  });
  const texture = new THREE.DataTexture(pixels, NET_MAP_W, NET_MAP_H);
  texture.name = 'lummus-volleyball-net';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Indexed vertex colours and UVs, one draw per cluster. Heights are world metres. */
class CourtBatch {
  private readonly pos: number[] = [];
  private readonly rgb: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];
  private readonly colour = new THREE.Color();

  constructor(private readonly field: MiamiGroundField | null, private readonly sides: number, private readonly origin: LummusCourt) {}

  private vertex(x: number, y: number, z: number, hex: number, u = 232, v = 104): number {
    const id = this.pos.length / 3;
    this.pos.push(x - this.origin.x, y, z - this.origin.z);
    this.colour.setHex(hex);
    this.rgb.push(this.colour.r, this.colour.g, this.colour.b);
    this.uv.push(u / NET_MAP_W, v / NET_MAP_H);
    return id;
  }

  private quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  add(c: LummusCourt, number: number, sleeve: number, accent: number): void {
    const pos = (x: number, z: number): Point => {
      const p = courtPoint(c, x, z);
      return [p.x, p.z];
    };
    const ground = (x: number, z: number) => miamiGroundY(...pos(x, z), this.field);
    const v = (x: number, y: number, z: number, colour: number, u?: number, t?: number) => {
      const [wx, wz] = pos(x, z);
      return this.vertex(wx, y, wz, colour, u, t);
    };
    // Cut each 5 cm ribbon against the terrain triangles, including at tile boundaries.
    const tape = (x0: number, z0: number, x1: number, z1: number) => {
      groundPieces(this.field, [pos(x0, z0), pos(x0, z1), pos(x1, z1), pos(x1, z0)], (points, ys) => {
        // A tape exactly on a ground cell's diagonal can get a repeated corner.
        const [ax, az] = points[0]!;
        for (let i = 2; i < points.length; i++) {
          const [bx, bz] = points[i - 1]!, [cx, cz] = points[i]!;
          if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 1e-7) continue;
          for (const j of [0, i - 1, i]) this.index.push(this.vertex(points[j]![0], ys[j]! + TAPE_Y, points[j]![1], sleeve));
        }
      });
    };
    const w = c.halfWidth, l = c.halfLength, pole = w + 0.5;
    tape(-w, -l, -w + 0.05, l);
    tape(w - 0.05, -l, w, l);
    tape(-w + 0.05, -l, w - 0.05, -l + 0.05);
    tape(-w + 0.05, l - 0.05, w - 0.05, l);

    // Leave a short fan of scuffs in the landing and service sand. Change the
    // placement from court to court without adding a second surface to the pitch.
    for (const side of [-1, 1]) {
      for (let k = 0; k < 12; k++) {
        const a = k * 2.4 + number * side;
        const x = 1.6 * Math.sin(a) + 0.8 * Math.cos(number + k);
        const z = side * ((k < 8 ? 1.6 : l - 0.5) + 0.74 * Math.cos(a));
        const scuff = (u: number, t: number, colour: number) => v(u, ground(u, t) + 0.032, t, colour);
        const dx = 0.16 * Math.cos(a), dz = 0.16 * Math.sin(a);
        const light = 0xecd9b8, dark = 0xbfac90;
        this.quad(scuff(x - dx, z - dz, dark), scuff(x - dz * 0.3, z + dx * 0.3, light),
          scuff(x + dx, z + dz, light), scuff(x + dz * 0.24, z - dx * 0.24, dark));
      }
    }

    // Each sleeve has its own shoe on the sand. The cable follows the difference
    // in grade between the two posts and adds Harbor Key's shared net sag.
    const west = ground(-pole, 0), east = ground(pole, 0);
    const top = (x: number) => west + (east - west) * (0.5 + x / (2 * pole)) + netTop(VOLLEY_COURT.x + x) - VOLLEY_COURT.y;
    const strip = (left: number, right: number, lo: number, hi: number, colour: number, u0?: number, u1?: number) => {
      const a = top(left), b = top(right);
      const grid = u0 !== undefined;
      this.quad(v(left, a + lo, 0, colour, u0, grid ? 0.5 : undefined), v(right, b + lo, 0, colour, u1, grid ? 0.5 : undefined),
        v(right, b + hi, 0, colour, u1, grid ? 72.5 : undefined), v(left, a + hi, 0, colour, u0, grid ? 72.5 : undefined));
    };
    for (let i = 0; i < 16; i++) {
      const a = NET_END * (i / 8 - 1), b = NET_END * ((i + 1) / 8 - 1);
      const u = (i % 4) * 63 + 0.5;
      strip(a, b, -NET_DEPTH + 0.035, -0.07, CORD, u, u + 63);
      strip(a, b, -0.07, 0, WHITE);
      strip(a, b, -NET_DEPTH, -NET_DEPTH + 0.035, accent);
    }

    for (const side of [-1, 1]) {
      const x = side * pole, y = side < 0 ? west : east;
      const edge = side * NET_END;
      // Padded vinyl with raised rims, a machined steel upper and a capped socket.
      const band = (lo: number, r0: number, hi: number, r1: number, colour: number) => {
        const start = this.pos.length / 3;
        for (let i = 0; i < this.sides; i++) {
          const a = (2 * Math.PI * i) / this.sides, ca = Math.cos(a), sa = Math.sin(a);
          v(x + r0 * ca, y + lo, r0 * sa, colour);
          v(x + r1 * ca, y + hi, r1 * sa, colour);
        }
        for (let i = 0; i < this.sides; i++) {
          const a = start + 2 * i, b = start + 2 * ((i + 1) % this.sides);
          this.quad(a, a + 1, b + 1, b);
        }
      };
      band(0, 0.11, 0.08, 0.105, CORD);
      band(0.08, 0.105, 1.27, 0.105, sleeve);
      band(1.27, 0.105, 1.31, 0.105, WHITE);
      band(1.31, 0.105, 1.36, 0.105, accent);
      band(1.36, 0.105, 1.4, 0.05, sleeve);
      band(1.4, 0.05, 2.46, 0.05, METAL);
      band(2.46, 0.06, 2.5, 0.06, sleeve);
      const cap = v(x, y + 2.5, 0, sleeve);
      for (let i = 0; i < this.sides; i++) {
        const a = 2 * Math.PI * i / this.sides;
        v(x + 0.06 * Math.cos(a), y + 2.5, 0.06 * Math.sin(a), sleeve);
        this.index.push(cap, cap + 1 + (i + 1) % this.sides, cap + 1 + i);
      }
      for (const h of [2.365, 2.4 - NET_DEPTH + 0.018]) {
        band(h - 0.025, 0.06, h + 0.025, 0.06, CORD);
        strip(Math.min(x, edge), Math.max(x, edge), h - 2.41, h - 2.39, METAL);
      }
      // A bound end to the fabric between the two tension cables.
      strip(Math.min(edge, edge + side * 0.045), Math.max(edge, edge + side * 0.045), -NET_DEPTH, 0, WHITE);
      // Two-digit white stencil on the outward side of the pad.
      for (let i = 0; i < 2; i++) {
        const u = (i ? number % 10 : Math.floor(number / 10)) * 20;
        const z = (0.5 - i) * side * 0.065;
        const vx = x + side * 0.107;
        const z0 = z + side * 0.027, z1 = z - side * 0.027;
        this.quad(v(vx, y + 1.05, z0, WHITE, u + 0.5, 88.5), v(vx, y + 1.05, z1, WHITE, u + 17.5, 88.5),
          v(vx, y + 1.14, z1, WHITE, u + 17.5, 117.5), v(vx, y + 1.14, z0, WHITE, u + 0.5, 117.5));
      }
      if (c === BEACH_VOLLEYBALL) {
        // Striped antennas mark the sidelines of the regulation court.
        for (let k = 0; k < 8; k++) strip(side * w - 0.013, side * w + 0.013, k / 10, (k + 1) / 10, k % 2 ? WHITE : 0xcb372b);
      }
    }
  }

  finish(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// One continuous bank of courts per batch. The two northern sites have their own
// bounds, so travelling to 12th or 16th never draws the nineteen courts to the south.
const BANKS = [
  { from: 0, to: 4, sleeve: 0x2471a6, accent: 0xf2ac38 },
  { from: 4, to: 13, sleeve: 0x126880, accent: 0xff8563 },
  { from: 13, to: 19, sleeve: 0x195697, accent: 0xffc345 },
  { from: 19, to: 21, sleeve: 0xc05e37, accent: 0x74c6ca },
  { from: 21, to: 22, sleeve: 0x177775, accent: 0xffc345 },
].map(({ from, to, sleeve, accent }) => {
  const courts = LUMMUS_COURTS.slice(from, to);
  const xs = courts.map(c => c.x), zs = courts.map(c => c.z);
  return { courts, from, sleeve, accent,
    west: Math.min(...xs) - 10, east: Math.max(...xs) + 10,
    north: Math.min(...zs) - 10, south: Math.max(...zs) + 10 };
});

export class LummusCourts {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, map: netMap(), alphaTest: 0.35, roughness: 0.72,
    side: THREE.DoubleSide, name: 'lummus-court-kit',
  });
  private readonly meshes = new Map<number, THREE.Mesh>();

  constructor(private readonly field: MiamiGroundField | null, private readonly profile: QualityProfile) {
    this.group.name = 'lummus-courts';
  }

  update(x: number, z: number): void {
    const reach = this.profile.tier === 'low' ? 125 : 205;
    // Stream one bank per update. Prioritise the nearest one on a cold sideline arrival.
    let next: typeof BANKS[number] | undefined;
    let nearest = Infinity;
    for (const bank of BANKS) {
      const { west, east, north, south, from } = bank;
      const dx = Math.max(west - x, x - east, 0), dz = Math.max(north - z, z - south, 0);
      const distance = dx * dx + dz * dz;
      const visible = distance < reach * reach;
      const mesh = this.meshes.get(from);
      if (mesh) {
        mesh.visible = visible;
      } else if (visible && distance < nearest && !groundPending(this.field, west, east, north, south)) {
        next = bank;
        nearest = distance;
      }
    }
    if (!next) return;
    const { from, courts, sleeve, accent } = next;
    const origin = courts[0]!;
    const batch = new CourtBatch(this.field, this.profile.tier === 'low' ? 8 : 12, origin);
    courts.forEach((court, i) => batch.add(court, from + i + 1, sleeve, accent));
    const m = new THREE.Mesh(batch.finish(), this.material);
    // Only x and z are local to the bank. The vertices already include terrain heights.
    m.position.x = origin.x;
    m.position.z = origin.z;
    m.name = 'lummus-courts-' + (from + 1);
    m.receiveShadow = true;
    m.castShadow = this.profile.propShadows;
    this.meshes.set(from, m);
    this.group.add(m);
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) mesh.geometry.dispose();
    this.meshes.clear();
    this.material.map?.dispose();
    this.material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
