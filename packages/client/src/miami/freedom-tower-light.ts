import * as THREE from 'three/webgpu';
import { abs, attribute, cos, dot, exp, float, floor, Fn, fract, If, max, mix, normalWorld, positionWorld, sin, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl';
import { FREEDOM_TOWER_GLASS, FREEDOM_TOWER_OPENING, type FreedomTowerFrame } from './freedom-tower';

/** The wash's strength at full night (times the wall's own colour), tuned by eye against the tower kit's lit windows. */
const GAIN = 0.6;
/** The box the wash is worked out in round the shaft's centre (m): the whole block and its cornices, nothing next door. */
const REACH = 48;

/**
 * The Freedom Tower's night floodlighting, as the massing material's emissive: the building is drawn in its tile's
 * massing (freedom-tower.ts), so it has no material or draw of its own and the scene's light pool is fixed
 * (ci-perf-traps). The wash is worked out per pixel from where the pixel is in the tower's own frame, only inside the
 * tower's box and only at night, so the rest of Miami's massing pays one box test.
 *
 * Read from the Commons night photos (Freedom Tower at night 01 and 05, September 2016; credits in
 * docs/miami/approximations.md): rings of uplights, each lighting the stage over it and falling off up the wall
 * (the street round the base, the base's roof round the foot of the shaft, the shaft's walkway round the belfry, the
 * balustrades under the octagon and the dome), hot scallops over each fixture that even out higher up, cornice
 * undersides catching the light and roofs left dark, the belfry hotter and yellower than the amber shaft, and a few
 * rooms lit behind the shaft's windows. The colour is the amber wash of those photos (the real fixtures are RGB and
 * change with the calendar).
 */
export class FreedomTowerLight {
  /** 0 by day, 1 at full dark. */
  readonly night = uniform(0);
  /** The shaft's centre on the ground (its base height in y); far below the world until the tower is built. */
  private readonly origin = uniform(new THREE.Vector3(0, -1e6, 0));
  /** The horizontal direction out of the Biscayne Boulevard face, and the shaft's half sizes along and across it. */
  private readonly axis = uniform(new THREE.Vector2(1, 0));
  private readonly half = uniform(new THREE.Vector2(6, 6));
  readonly emissive: THREE.Node<'vec3'>;

  constructor() {
    const { night, origin, axis, half } = this;
    this.emissive = Fn(() => {
      const out = vec3(0).toVar();
      const q = positionWorld.xz.sub(origin.xz);
      const h = positionWorld.y.sub(origin.y);
      If(night.greaterThan(0.01).and(max(abs(q.x), abs(q.y)).lessThan(REACH)).and(h.lessThan(95)).and(h.greaterThan(-2)), () => {
        const albedo = attribute<'vec3'>('color', 'vec3');
        const n = normalWorld;
        const u = dot(q, axis);
        const v = dot(q, vec2(axis.y.negate(), axis.x));
        // Along the wall the pixel is on: across the boulevard face's normal on the faces that look along it.
        const along = mix(u, v, step(0.7, abs(dot(n.xz, axis))));
        const onShaft = step(max(abs(u).sub(half.x), abs(v).sub(half.y)), 1.8).mul(step(16.2, h));
        // Each ring of fixtures takes over from the one below at its own height: [height, strength, reach up the wall].
        const level = float(0.95).mul(exp(h.max(0).div(-15))).add(0.12).toVar();
        const from = float(0).toVar();
        const pitch = float(4.3).toVar();
        for (const [y, gain, reach, on] of [[16.5, 1.15, 19, onShaft], [56, 1.7, 10, step(56.3, h)], [66, 1.5, 9, step(66.2, h)], [73.4, 1.6, 8, step(73.3, h)]] as const) {
          level.assign(mix(level, exp(h.sub(y).max(0).div(-reach)).mul(gain * 0.88).add(gain * 0.12), on));
          from.assign(mix(from, float(y), on));
          pitch.assign(mix(pitch, float(3.3), on));
        }
        // Scallops: a hot pool over each fixture (between the window bays), evening out a few metres up.
        const near = exp(h.sub(from).max(0).div(-5.5));
        const hot = cos(along.div(pitch).mul(Math.PI * 2)).mul(-0.5).add(0.5);
        const scallop = float(1).add(near.mul(hot.mul(2.2).sub(0.6)));
        // Lit from below: undersides catch it, roofs and ledge tops don't.
        const facing = mix(float(1), float(1.4), n.y.negate().clamp(0, 1)).mul(float(1).sub(smoothstep(0.15, 0.6, n.y).mul(0.93)));
        const belfry = step(56.3, h);
        const tint = mix(vec3(1, 0.29, 0.045), vec3(1, 0.56, 0.13), near.mul(hot).mul(0.7).add(belfry.mul(0.3)).clamp(0, 1));
        const wash = albedo.mul(tint).mul(level.mul(scallop).mul(facing).mul(GAIN));
        // A few rooms lit behind the shaft's glass (a floor every 3 m from 17.9 m, a bay every 3.3 m), and the belfry's
        // openings glowing dimly from inside.
        const glass = step(albedo.sub(vec3(...FREEDOM_TOWER_GLASS)).length(), 0.004).mul(onShaft).mul(step(h, 56));
        const room = vec2(floor(h.sub(17.9).div(3)), floor(along.div(3.3).add(0.5))).add(floor(n.xz.mul(1.5).add(0.5)).mul(vec2(7, 13)));
        const lit = step(0.87, fract(sin(dot(room, vec2(12.9898, 78.233))).mul(43758.5453)));
        const opening = step(albedo.sub(vec3(...FREEDOM_TOWER_OPENING)).length(), 0.003).mul(belfry);
        const rooms = vec3(1, 0.74, 0.44).mul(glass.mul(lit).mul(0.8)).add(vec3(1, 0.55, 0.2).mul(opening).mul(0.12));
        out.assign(wash.add(rooms).mul(night));
      });
      return out;
    })();
  }

  /** The tower was built (MiamiBlockoutView.onFreedomTower): light it where it stands. */
  place(f: FreedomTowerFrame): void {
    this.origin.value.set(f.centre[0], f.base, f.centre[1]);
    this.axis.value.set(f.out[0], f.out[1]);
    this.half.value.set(f.half[0], f.half[1]);
  }
}
