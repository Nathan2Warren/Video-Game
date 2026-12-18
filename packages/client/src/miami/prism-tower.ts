import { edgeFrames, offsetRing, type EdgeFrame } from '@game/shared/miami-towers';
import { linear, WallStyle } from './podium-kit';
import type { ShaftPrism } from './shaft-kit';

export const PRISM_ID = 'dt-w300232867';

/** Keep the surveyed chords and sharp returns. Only the shallow bends of
 * each crescent share normals, so the reflected sky rolls around the arc. */
export function prismGlass(p: ShaftPrism) {
  const edges = edgeFrames(p.rings[0]!);
  return edges.map((f, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length]!;
    if (prev.nx * f.nx + prev.nz * f.nz < 0.91) return undefined;
    const x = prev.nx + f.nx, z = prev.nz + f.nz;
    const r = Math.hypot(x, z);
    return [x / r, 0, z / r];
  });
}

/** Roll the pale coping back into the main roof in three short sections.
 * The pad still belongs to the final cap, at the measured roof level. */
export function prismCoping(body: ShaftPrism): ShaftPrism[] {
  const roof = body.top;
  const arc = body.rings[0]!;
  const pad = body.pad;
  body.top = roof - 0.34;
  body.parapetAt = roof;
  body.openTop = true;
  let ring = arc;
  return [1, 2, 3].map(i => {
    const y = (j: number) => roof - 0.34 * (1 - Math.sin(j * Math.PI / 6));
    const next = offsetRing(arc, -0.34 * (1 - Math.cos(i * Math.PI / 6)));
    const lip: ShaftPrism = {
      rings: [ring], topRing: next, from: y(i - 1), top: y(i), openTop: i < 3,
      faces: 'S'.repeat(arc.length), finish: '#c4ccd6', raised: false,
      ...(i === 3 && pad ? { pad } : {}),
    };
    ring = next;
    return lip;
  });
}

type Point = readonly [number, number, number];
type Style = readonly [number, number, number, number];
interface Surface {
  quad(a: Point, b: Point, c: Point, d: Point, n: Point, uv: Style, colour: Point, look: Style): void;
}

/** Continuous slab noses over recessed dark slots. Anchor all courses to
 * the lobby head, including the two wings above the station soffit. */
export function prismParking(wall: Surface, f: EdgeFrame, base: number, bottom: number, roof: number, lobby: number) {
  const at = (u: number, y: number, d: number): Point =>
    [f.ax + u * f.dx + d * f.nx, base + y, f.az + u * f.dz + d * f.nz];
  const normal: Point = [f.nx, 0, f.nz];
  const panel: Style = [WallStyle.Panel, 3.6, 0, 0];
  const pale = linear('#c4ccd6'), shadow = linear('#1a2631'), underside = linear('#79838d');
  const w = f.len;
  const front = (l: number, r: number, a: number, b: number, depth: number, col: Point) =>
    wall.quad(at(l, a, depth), at(r, a, depth), at(r, b, depth), at(l, b, depth), normal, [l, a, r, b], col, panel);
  front(0, w, bottom, roof, -0.24, shadow);
  const bays = Math.round(w / 6.8);
  for (let k = 1; k < bays; k++) {
    const u = w * k / bays;
    front(u - 0.19, u + 0.19, bottom, roof, -0.17, underside);
  }
  for (let y = lobby; y < roof - 0.01; y += 3.4) {
    const a = Math.max(bottom, y), b = Math.min(roof, y + 2.26);
    if (b <= a) continue;
    front(0, w, a, b, 0, pale);
    for (const [h, up] of [[a, -1], [b, 1]] as const) {
      wall.quad(at(0, h, -0.24), at(w, h, -0.24), at(w, h, 0), at(0, h, 0),
        [0, up, 0], [0, 0, w, 0.24], underside, panel);
    }
  }
}
