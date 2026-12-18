import type { EdgeFrame } from '@game/shared/miami-towers';
import { GlassStyle, linear, WallStyle, type PodiumOptions, type PodiumSlot, type PodiumStamp } from './podium-kit';

type Plan = readonly [number, number];
type Point = readonly [number, number, number];
type Look = readonly [number, number, number, number];
interface Surface {
  quad(a: Point, b: Point, c: Point, d: Point, normal: Point, uv: Look, colour: Point, look: Look): void;
}

export const ICON_DECK = 'bk-w300220079';

/** The river elevation has a regular square parking grille, recessed behind a pale frame.
 * Leave the kit's doors, canopy, columns and the whole street storey in place. */
export function iconScreen(wall: Surface, f: EdgeFrame, y: number, foot: number, roof: number) {
  const at = (u: number, v: number, d: number): Point => [f.ax + u * f.dx + d * f.nx, y + v, f.az + u * f.dz + d * f.nz];
  const panel = (l: number, r: number, a: number, b: number, d: number, colour: Point) =>
    wall.quad(at(l, a, d), at(r, a, d), at(r, b, d), at(l, b, d), [f.nx, 0, f.nz], [l, a, r, b], colour, [WallStyle.Panel, 0, 0, 0]);
  const white = linear('#e0e1dc');
  const pitch = (roof - foot - 3) / 10;
  const width = f.len / 12;
  panel(0, f.len, foot, roof, 0, linear('#273039'));
  for (let i = 0; i <= 12; i++) {
    const u = width * i;
    panel(Math.max(0, u - 0.6), Math.min(f.len, u + 0.6), foot, roof, 0.19, white);
  }
  for (let i = 0; i <= 10; i++) {
    const v = foot + 1.5 + pitch * i;
    panel(0, f.len, i === 0 ? foot : v - 0.92, i === 10 ? roof : v + 0.92, 0.23, white);
  }
}

/** Use the long straight north wall of the inner court as the datum. Run the basin
 * from the hotel towards the bay, with two parallel palm walks on the roof. */
export function iconDeck(
  { wall, glass }: { wall: Surface; glass: Surface }, f: EdgeFrame, y: number, opts: PodiumOptions,
  box: (slot: PodiumSlot, centre: Plan, axis: EdgeFrame, w: number, d: number, y: number, h: number, colour: Point, side: Look, top: Look) => void,
  stamp: (s: PodiumStamp, x: number, y: number, z: number, yaw: number, k: number) => void,
) {
  const place = (x: number, z: number): Plan => [f.ax + f.dx * (27 + x) + f.dz * (21 + z), f.az + f.dz * (27 + x) - f.dx * (21 + z)];
  const plain: Look = [WallStyle.Panel, 0, 0, 0];
  const stone = linear('#f3eee0');
  const block = (x: number, z: number, w: number, d: number, h: number, colour = stone, top = plain) =>
    box('wall', place(x, z), f, w, d, y, h, colour, plain, top);
  const corner = (x: number, z: number): Point => {
    const p = place(x, z);
    return [p[0], y + 0.19, p[1]];
  };
  glass.quad(corner(-43, -6), corner(43, -6), corner(43, 6), corner(-43, 6),
    [0, 1, 0], [-43, -6, 43, 6], linear('#27aecc'), [GlassStyle.Water, 0, 0, 0]);
  const yaw = Math.atan2(-f.dz, f.dx);
  for (const side of [-1, 1]) {
    block(side * 43.45, 0, 0.9, 12, 0.25);
    block(0, side * 6.45, 87.8, 0.9, 0.25);
    block(0, side * 9, 84, 3.4, 0.14, linear('#ba9570'), [WallStyle.Deck, 0.16, 0, 0]);
    const spacing = opts.coarse ? 12 : 9;
    for (let i = -36; i <= 36; i += spacing) {
      for (const dx of [-1.15, 1.15]) {
        const [x, z] = place(i + dx, side * 9);
        if (opts.lounger) stamp(opts.lounger, x, y + 0.14, z, yaw - side * Math.PI / 2, 1);
      }
      const [x, z] = place(i, side * 9.6);
      if (opts.umbrella) stamp(opts.umbrella, x, y + 0.14, z, yaw, 1);
    }
    for (let i = -5; i <= 5; i++) {
      const u = i * 8, v = side * 15;
      block(u, v, 6.4, 3.2, 0.42);
      block(u, v, 5.9, 2.7, 0.58, linear('#527f39'), [WallStyle.Lawn, 0, 0, 0]);
      const h = 5.3 + Math.sin(i * 5 + side);
      block(u, v, 0.29, 0.29, h, linear('#766046'));
      const [x, z] = place(u, v);
      for (let j = 0; j < 10; j++) {
        const a = j * 2.4 + i;
        const dx = Math.cos(a), dz = Math.sin(a);
        const length = 2.3 + (j % 4) * 0.32;
        const tip = j % 2 ? -0.97 : 0.3;
        const leaf = (r: number, w: number, dh: number): Point => [x + r * length * dx - w * dz, y + h + dh, z + r * length * dz + w * dx];
        const blade = [leaf(0, 0, -0.08), leaf(0.48, 0.38, 0.87 + tip / 3), leaf(1, 0, tip), leaf(0.48, -0.38, 0.87 + tip / 3)] as const;
        for (const sign of [-1, 1]) wall.quad(...blade, [0, sign, 0], [0, 0, 1, 1], linear(j % 2 ? '#46753a' : '#719648'), plain);
      }
    }
  }
}
