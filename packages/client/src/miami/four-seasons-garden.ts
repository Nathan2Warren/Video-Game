import { linear, WallStyle } from './podium-kit';

type V = readonly [number, number, number];
type Look = readonly [number, number, number, number];
interface Surface {
  quad(a: V, b: V, c: V, d: V, n: V, uv: Look, colour: V, look: Look): void;
}
// The shared podium masks the lower portions of the two raised plans.
// Their exposed south edges retain the survey starts below the roof deck.
export function seasonsTerrace(part?: string) {
  if (part === 'pt-w933174534') return { edge: 2, from: 12 };
  if (part === 'pt-w933174535') return { edge: 1, from: 21 };
  return undefined;
}

const up: V = [0, 1, 0], down: V = [0, -1, 0];

/** The east pool's circular islands, with a lower planting layer in the
 * stone rims. A smaller pair of pots flanks the lobby. All in existing slots. */
export function seasonsPalm(surface: Surface, x: number, y: number, z: number, height: number, seed: number, low: boolean) {
  const uv: Look = [0, 0, 1, 1], plain: Look = [WallStyle.Panel, 0, 0, 0];
  const pot = height < 3;
  const radius = pot ? 0.63 : 1.62;
  const rim = pot ? 0.98 : 0.65;
  const at = (a: number, r: number, h: number, side = 0): V =>
    [x + Math.cos(a) * r - Math.sin(a) * side, y + h, z + Math.sin(a) * r + Math.cos(a) * side];
  function drum(r: number, bottom: number, h: number, colour: string, lip: string, sides: number, inner = r * 0.05) {
    for (let i = 0; i < sides; i++) {
      const a = i * 2 * Math.PI / sides, b = (i + 1) * 2 * Math.PI / sides;
      const n = (a + b) / 2;
      surface.quad(at(a, r, bottom), at(b, r, bottom), at(b, r, h), at(a, r, h),
        [Math.cos(n), 0, Math.sin(n)], uv, linear(colour), plain);
      surface.quad(at(a, r, h), at(b, r, h), at(b, inner, h), at(a, inner, h), up, uv, linear(lip), plain);
    }
  }
  drum(radius, pot ? -0.45 : 0, rim, pot ? '#986a51' : '#63acb1', '#f6eedc', low ? 12 : 16, radius * 0.82);
  drum(radius * 0.83, rim - 0.18, rim - 0.02, '#484030', '#556a22', 8);
  const trunk = pot ? 0.1 : 0.23;
  drum(trunk, rim - 0.1, height, '#89796a', '#647632', 6);
  const leaf = (a: V, b: V, c: V, d: V, colour: V) => {
    for (const normal of [up, down]) surface.quad(a, b, c, d, normal, uv, colour, plain);
  };
  for (let i = 0; i < (pot ? 10 : 16); i++) {
    const a = i * 2.4 + seed, r = radius * (0.32 + i % 7 * 0.105);
    const h = rim + (i % 4 + 2) * radius * 0.086;
    leaf(at(a, r * 0.55, rim - 0.08), at(a, r, h, 0.14), at(a, r * 1.15, h - 0.12),
      at(a, r, h, -0.14), linear(i % 2 ? '#a6bf37' : '#538030'));
  }
  for (let i = 0; i < (pot ? 7 : 12); i++) {
    const angle = i * 2.4 + seed;
    const span = (pot ? 1.24 : 3.8) * (0.78 + i % 5 * 0.06);
    const green = linear(['#306326', '#4b852e', '#76a340'][i % 3]!);
    const tip = (t: number, side: number): V => {
      const bend = 1.6 * t - (1.18 + i % 4 * 0.3) * t * t;
      return at(angle, span * t, height + span * (bend - 0.09 * Math.abs(side)), side * span * 0.13);
    };
    const steps = pot ? 2 : 3;
    for (let k = 0; k < steps; k++) {
      const t = k / steps, end = (k + 1) / steps;
      const w = Math.sin(Math.PI * t) + 0.02, next = Math.sin(Math.PI * end) + 0.02;
      for (const sign of [-1, 1]) leaf(tip(t, 0), tip(end, 0), tip(end + 0.07, sign * next), tip(t + 0.07, sign * w), green);
    }
  }
}
