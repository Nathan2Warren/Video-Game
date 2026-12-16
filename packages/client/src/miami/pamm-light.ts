import { abs, attribute, diffuseColor, dot, exp, float, floor, Fn, fract, If, positionWorld, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import {
  PAMM_BAY_STAIR,
  PAMM_CANOPY_BOTTOM,
  PAMM_CANOPY_TOP,
  PAMM_LENGTH,
  PAMM_LOBBY_TOP,
  PAMM_ORIGIN,
  PAMM_PARK_STAIR,
  PAMM_PLINTH,
  PAMM_U,
  PAMM_V,
  PAMM_WIDTH,
} from '@game/shared/miami-museum-park';
import { PAMM_CANOPY_GRID, PAMM_SURFACES } from './pamm';

/** Strengths at full night, tuned by eye against the Freedom Tower's wash and the street lamps. */
const LOBBY = 0.75;
const PENDANT = 7;
const CANOPY = 0.45;
const COLUMN = 1.3;
const STAIR = 2.6;
const GARDEN = 0.8;
/** The warm white of the museum's lamps. */
const WARM: [number, number, number] = [1, 0.74, 0.46];

/**
 * The Pérez Art Museum's night lighting, as emissive (the scene's light pool is fixed: ci-perf-traps): one node for the
 * tile massing material (the museum is drawn in its tile's massing, pamm.ts, as the Freedom Tower is, beside whose
 * floodlight this one adds) and one for the hanging gardens' leaf cards (pamm-gardens.ts). Worked out per pixel in the
 * museum's own frame (u along the canopy, v across it), only inside its box and only at night: the rest of Miami's
 * massing pays one box test.
 *
 * Read from the Commons night photo (PAMM MRD 20, the bay stair at an evening event; credits in
 * docs/miami/approximations.md): the glazed ground storey glowing warm white from inside; the canopy's underside lit warm
 * from below, its beams and joists catching it, with a grid of bright pendant downlights between the beams; the slender
 * columns uplit at their feet; a light strip under the nose of every step of the bay and park stairs, each throwing a pool
 * onto the tread below; the deck pooled under the pendants; and the hanging gardens uplit from their planters (the photo's
 * colours are that night's event gels; the museum's everyday light is white, as here).
 */
export class PammLight {
  /** 0 by day, 1 at full dark. */
  readonly night = uniform(0);
  /** The museum's base (its ground, ground.ts miamiBaseY); far below the world until it is built. */
  private readonly base = uniform(-1e6);
  readonly massing: THREE.Node<'vec3'>;
  readonly gardens: THREE.Node<'vec3'>;

  constructor() {
    const { night, base } = this;
    const o = miamiToWorld(PAMM_ORIGIN[0], PAMM_ORIGIN[1]);
    const L = PAMM_LENGTH, W = PAMM_WIDTH, S = PAMM_BAY_STAIR, P = PAMM_PARK_STAIR;
    const warm = vec3(...WARM);
    const frame = () => {
      const q = positionWorld.xz.sub(vec2(o.x, o.z));
      return { u: dot(q, vec2(...PAMM_U)), v: dot(q, vec2(...PAMM_V)), h: positionWorld.y.sub(base) };
    };
    // The downlights: under the primary beams (across the canopy every `su` m), every fourth joist bay along them.
    const su = L / PAMM_CANOPY_GRID.beams, bay = W / PAMM_CANOPY_GRID.joists, sv = bay * 4;
    const pendant = (u: THREE.Node<'float'>, v: THREE.Node<'float'>) => {
      const du = fract(u.div(su).add(0.5)).sub(0.5).mul(su);
      const dv = fract(v.sub(bay * 1.5).div(sv).add(0.5)).sub(0.5).mul(sv);
      return vec2(du, dv).length();
    };

    this.massing = Fn(() => {
      const out = vec3(0).toVar();
      const { u, v, h } = frame();
      If(night.greaterThan(0.01).and(u.greaterThan(-1)).and(u.lessThan(L + 1)).and(v.greaterThan(-1)).and(v.lessThan(W + 8)).and(h.greaterThan(-1)).and(h.lessThan(PAMM_CANOPY_TOP + 0.3)), () => {
        const albedo = attribute<'vec3'>('color', 'vec3');
        // (The tile's massing is in world space, identity transform: its own normals, unflipped for faces seen from behind.)
        const n = attribute<'vec3'>('normal', 'vec3');
        const is = (c: readonly [number, number, number]) => step(albedo.sub(vec3(...c)).length(), 0.004);
        const down = smoothstep(0.3, 0.8, n.y.negate());
        const up = smoothstep(0.5, 0.8, n.y);
        const upright = float(1).sub(abs(n.y));
        const inCanopy = step(0, u).mul(step(u, L)).mul(step(0, v)).mul(step(v, W));
        const d = pendant(u, v);

        // The glazed ground storey glowing from inside, brighter toward its ceiling; the gallery windows dimmer.
        const glass = is(PAMM_SURFACES.glass);
        const lobby = glass.mul(step(h, PAMM_LOBBY_TOP + 0.05)).mul(smoothstep(PAMM_PLINTH, PAMM_LOBBY_TOP, h).mul(0.6).add(0.7));
        const gallery = glass.mul(step(PAMM_LOBBY_TOP + 0.05, h)).mul(0.3);
        const glow = vec3(1, 0.86, 0.66).mul(lobby.add(gallery).mul(LOBBY));

        // The canopy: its undersides lit warm, the beams' and joists' sides catching it, the downlights and their halos on
        // the primary beams' undersides; the gallery box's soffit over the lobby lit too.
        const canopy = step(PAMM_CANOPY_BOTTOM - 0.05, h);
        const beam = step(h, PAMM_CANOPY_BOTTOM + 0.05).mul(down).mul(inCanopy);
        // (Not the fascia's outer faces round the edge: the photo's canopy edge is dark against the sky.)
        const inner = step(0.4, u).mul(step(u, L - 0.4)).mul(step(0.4, v)).mul(step(v, W - 0.4));
        const under = albedo.mul(warm).mul(canopy.mul(inner).mul(down.mul(1.1).add(upright.mul(0.45))).mul(CANOPY));
        const lamps = vec3(1, 0.93, 0.8).mul(beam.mul(float(1).sub(smoothstep(0.08, 0.15, d)).mul(PENDANT).add(exp(d.mul(d).div(-0.3)).mul(0.6))));
        const soffit = albedo.mul(warm).mul(down.mul(step(PAMM_LOBBY_TOP - 0.1, h)).mul(step(h, PAMM_LOBBY_TOP + 0.1)).mul(0.9));

        // The deck under the pendants: pools of light, and a little bounce everywhere under the canopy.
        const deck = up.mul(step(h, PAMM_PLINTH + 0.2)).mul(inCanopy);
        const pools = albedo.mul(warm).mul(deck.mul(exp(d.mul(d).div(-2.5)).mul(0.5).add(0.04)));

        // The columns, uplit at their feet.
        const col = is(PAMM_SURFACES.column).add(is(PAMM_SURFACES.columnDark)).mul(step(h, PAMM_CANOPY_BOTTOM - 0.1)).mul(upright);
        const columns = albedo.mul(warm).mul(col.mul(exp(h.sub(PAMM_PLINTH).max(0).div(-2.8)).mul(1.4).add(0.18)).mul(COLUMN));

        // The stairs: a light strip under each step's nose (the riser's top few centimetres), a pool on the tread below.
        const riser = is(PAMM_SURFACES.riser);
        const stair = (along: THREE.Node<'float'>, across: THREE.Node<'float'>, faceDot: THREE.Node<'float'>, from: number, run: number, steps: number, rise: number, a0: number, a1: number) => {
          const zone = step(from, along).mul(step(along, from + run * steps)).mul(step(a0, across)).mul(step(across, a1));
          const k = floor(along.sub(from).div(run).add(0.5)).sub(1);
          const top = float(PAMM_PLINTH).sub(k.add(1).mul(rise));
          const strip = riser.mul(step(0.5, faceDot)).mul(step(top.sub(0.07), h)).mul(zone);
          const tread = up.mul(exp(fract(along.sub(from).div(run)).mul(run).div(-0.22))).mul(zone);
          return vec3(1, 0.9, 0.72).mul(strip.mul(STAIR)).add(albedo.mul(warm).mul(tread.mul(0.9)));
        };
        const bay = stair(u, v, dot(n.xz, vec2(...PAMM_U)), S.u0, (S.u1 - S.u0) / S.steps, S.steps, PAMM_PLINTH / (S.steps + 1), S.v0, S.v1);
        const park = stair(v, u, dot(n.xz, vec2(...PAMM_V)), W, P.depth, P.steps, (PAMM_PLINTH - P.foot) / P.steps, P.u0, P.u1);

        out.assign(glow.add(under).add(lamps).add(soffit).add(pools).add(columns).add(bay).add(park).mul(night));
      });
      return out;
    })();

    // The gardens: uplit from their planters (each card's `glow`, 1 at the tube's foot fading up it), a little of the
    // canopy's warm light on all of them.
    this.gardens = Fn(() => {
      const leaf = diffuseColor.rgb;
      const lift = attribute<'float'>('glow', 'float');
      return leaf.mul(vec3(0.8, 1, 0.82).mul(lift.mul(GARDEN)).add(warm.mul(0.06))).mul(night);
    })();
  }

  /** The museum was built (MiamiBlockoutView.onPamm), its base at y `base`. */
  place(base: number): void {
    this.base.value = base;
  }
}
