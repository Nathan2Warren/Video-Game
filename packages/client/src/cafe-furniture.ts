import * as THREE from 'three/webgpu';

/**
 * Caffè Lanterna's café furniture as data (lantern-cafe.ts builds its terrace and room from it): the bistro chair and
 * the marble bistro table, part by part in their own frame (y up from the floor; a chair's local +z faces its table).
 * Ocean Drive's café terraces (miami/ocean-drive-cafes-view.ts) instance the same parts, and the Deco kit's porch café
 * tables (miami/deco-kit.ts) are built from them too, so every café table in the game is this one (#1449 AC4, AC7).
 */

/** Which colour a part takes: the seat's (per café), the frame's, or a fixed one. */
export type CafeColour = 'seat' | 'frame' | number;

export type CafePart =
  | { readonly shape: 'box'; readonly at: readonly [number, number, number]; readonly size: readonly [number, number, number]; readonly colour: CafeColour; readonly metal?: number; readonly rough: number }
  | { readonly shape: 'cyl'; readonly at: readonly [number, number, number]; readonly rTop: number; readonly rBottom: number; readonly h: number; readonly seg: number; readonly colour: CafeColour; readonly metal?: number; readonly rough: number }
  | { readonly shape: 'ball'; readonly at: readonly [number, number, number]; readonly r: number; readonly colour: CafeColour; readonly rough: number };

export const CAFE_MARBLE = 0xf3f1ea;
export const CAFE_DARK = 0x22302f;
export const CAFE_CHAIR_FRAME = 0x2a2a28;
const VASE = 0xe8e3d6;
const BOUGAINVILLEA = 0xd8246f;

/** The bistro chair: seat and back in the seat colour, four legs in the frame's (back on local -z, away from the table). */
export const CAFE_CHAIR: readonly CafePart[] = [
  { shape: 'box', at: [0, 0.45, 0], size: [0.42, 0.04, 0.42], colour: 'seat', rough: 0.55 },
  { shape: 'box', at: [0, 0.72, -0.2], size: [0.4, 0.4, 0.035], colour: 'seat', rough: 0.55 },
  ...([[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const).map(([dx, dz]): CafePart => ({ shape: 'box', at: [dx, 0.22, dz], size: [0.03, 0.44, 0.03], colour: 'frame', rough: 0.45 })),
];

/** The marble bistro table of radius r: top, pedestal and foot, a little vase with a bougainvillea bloom. */
export function cafeTableParts(r: number): CafePart[] {
  return [
    { shape: 'cyl', at: [0, 0.74, 0], rTop: r, rBottom: r, h: 0.035, seg: 18, colour: CAFE_MARBLE, rough: 0.2 },
    { shape: 'cyl', at: [0, 0.37, 0], rTop: 0.035, rBottom: 0.035, h: 0.72, seg: 8, colour: CAFE_DARK, metal: 0.6, rough: 0.4 },
    { shape: 'cyl', at: [0, 0.015, 0], rTop: 0.2, rBottom: 0.2, h: 0.03, seg: 14, colour: CAFE_DARK, metal: 0.6, rough: 0.4 },
    { shape: 'cyl', at: [0, 0.83, 0], rTop: 0.03, rBottom: 0.04, h: 0.14, seg: 8, colour: VASE, rough: 0.3 },
    { shape: 'ball', at: [0, 0.93, 0], r: 0.06, colour: BOUGAINVILLEA, rough: 0.8 },
  ];
}

/** A part's geometry, at its place in the piece's frame (position, normal and uv, like three's primitives). */
export function cafePartGeometry(p: CafePart, seg?: number): THREE.BufferGeometry {
  const [x, y, z] = p.at;
  if (p.shape === 'box') return new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]).translate(x, y, z);
  if (p.shape === 'cyl') return new THREE.CylinderGeometry(p.rTop, p.rBottom, p.h, seg ?? p.seg, 1).translate(x, y, z);
  return new THREE.SphereGeometry(p.r, 9, 6).translate(x, y, z);
}

/** A part's colour, given the seat's and the frame's. */
export function cafePartColour(p: CafePart, seat: number, frame: number): number {
  return p.colour === 'seat' ? seat : p.colour === 'frame' ? frame : p.colour;
}
