import type * as THREE from 'three/webgpu';
import { abs, atan, cameraPosition, dot, float, Fn, fract, hash, If, max, min, mix, mx_noise_float, normalGeometry, normalize, positionWorld, reflect, sin, smoothstep, sqrt, vec2, vec3 } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { CityGlass } from './paramoon';

type F = THREE.Node<'float'>;

// The reflected streets stay fixed around the landmark site from
// landmarks.json, even as the camera crosses the head of the oval.
const site = miamiToWorld(-6013.69, -823.24);
type V3 = THREE.Node<'vec3'>;

function cityReflection(code: F, ray: V3, tilt: F, grazing: F, nearby: F, night: F) {
  const gallery = code.lessThan(CityGlass.Gallery + 0.5);
  const cobalt = code.lessThan(CityGlass.Cobalt + 0.5).and(gallery.not());
  const local = positionWorld.xz.sub(vec2(site.x, site.z)).toVar();
  const run = max(ray.xz.length(), 0.001);
  const dir = ray.xz.div(run).toVar();
  const slope = ray.y.div(max(run, 0.16));
  const forward = dot(local, dir);
  const across = dot(local, vec2(dir.y.negate(), dir.x));
  // Intersect the reflected ray with a cylinder around the site. Parallel
  // rays from different panes now hit different windows. In particular,
  // the reflection moves continuously across the flat parts of the wings.
  const project = (radius: number, lots: number) => {
    const distance = sqrt(max(float(radius * radius).sub(across.mul(across)), 0)).sub(forward).toVar();
    const point = local.add(dir.mul(distance));
    const angle = atan(point.y, point.x).mul(0.5 / Math.PI).add(0.5);
    const az = fract(angle.add(tilt.mul(0.00088))).mul(lots).toVar();
    const level = positionWorld.y.add(slope.mul(distance)).add(tilt.mul(radius * 0.011)).toVar();
    return { lot: az.floor(), u: fract(az), level };
  };
  const near = project(106, 21), far = project(312, 53);
  const stripe = (v: F, w: number) => float(1).sub(smoothstep(0, w, abs(v)));
  const block = hash(near.lot.add(38));
  const corner = hash(near.lot.add(12)).mul(0.42).add(0.23);
  const side = smoothstep(corner.sub(0.009), corner.add(0.009), near.u);
  const rim = stripe(near.u.sub(corner), 0.022);
  const roof = block.mul(102).add(74);
  const edge = smoothstep(0.045, 0.065, near.u).mul(float(1).sub(smoothstep(0.73, 0.76, near.u)));
  const wall = edge.mul(float(1).sub(smoothstep(roof.sub(0.7), roof.add(0.7), near.level)))
    .mul(smoothstep(-3, 2, near.level)).toVar();

  // Sunlit concrete fins, shaded glazing and receding balcony floors.
  // Use the same identities for the windows when the rooms light up.
  const row = near.level.div(3.34), col = near.u.mul(19);
  const flat = hash(col.floor().add(row.floor().mul(53)).add(near.lot.mul(841)));
  const floorLine = smoothstep(0.78, 0.93, fract(row));
  const frame = smoothstep(0.81, 0.98, fract(col));
  const lattice = frame.mul(0.42).add(floorLine).mul(nearby);
  const slab = mix(vec3(0.004, 0.011, 0.019), vec3(0.14, 0.25, 0.27), side)
    .mul(flat.mul(0.64).add(0.53)).add(vec3(0.34, 0.37, 0.36).mul(lattice).mul(side.add(0.24)))
    .add(vec3(0.71, 0.73, 0.67).mul(rim));
  const cloud = mx_noise_float(ray.mul(vec3(3.6, 8, 3.6)).add(tilt.mul(0.04)))
    .add(mx_noise_float(ray.mul(15)).mul(0.27));
  const horizon = float(1).sub(smoothstep(0.02, 0.42, ray.y));
  const sky = mix(vec3(0.014, 0.063, 0.14), vec3(0.42, 0.575, 0.715), horizon)
    .add(vec3(0.79, 0.81, 0.77).mul(smoothstep(-0.13, 0.42, cloud)));
  const skyline = hash(far.lot.add(40)).mul(134).add(47);
  const distant = float(1).sub(smoothstep(skyline.sub(1.4), skyline.add(1.4), far.level));
  const tiers = smoothstep(0.72, 0.95, fract(far.level.mul(0.28)));
  const returnWall = smoothstep(0.32, 0.37, far.u);
  const facades = mix(vec3(0.013, 0.032, 0.045), vec3(0.22, 0.29, 0.32), returnWall)
    .add(vec3(0.26, 0.28, 0.32).mul(tiers).mul(nearby));
  const backdrop = mix(sky, facades, distant);
  const tint = cobalt.select(vec3(0.004, 0.187, 0.476), vec3(0.92, 0.98, 1));
  const day = mix(backdrop, slab, wall).mul(tint).mul(grazing.mul(0.69).add(0.93)).mul(tilt.mul(0.25).add(1));

  // Below the skyline, follow the ray down to the street grid. Gold
  // street lights and cool headlights trace opposite sides of each road.
  // Blend out the fine pattern before it can alias at the horizon.
  const ground = local.add(dir.mul(positionWorld.y.div(max(slope.negate(), 0.065))));
  const roads = abs(fract(ground.div(vec2(83, 97))).sub(0.5));
  const lane = min(roads.x, roads.y);
  const tarmac = float(1).sub(smoothstep(0.06, 0.15, lane));
  const lampsAlongRoad = hash(ground.x.div(4.8).floor().add(ground.y.div(4.8).floor().mul(157)));
  const pools = smoothstep(0.38, 0.89, lampsAlongRoad).mul(0.64).add(0.058);
  const streets = smoothstep(0.13, 0.49, slope.negate()).mul(nearby);
  const gold = vec3(2.9, 1.03, 0.18), ice = vec3(0.49, 1.29, 2.8);
  const headlights = mix(gold, ice, smoothstep(0.36, 0.72, hash(far.lot.add(9))));
  const traffic = gold.mul(stripe(lane.sub(0.062), 0.016)).add(headlights.mul(stripe(lane.sub(0.021), 0.012)))
    .add(gold.mul(tarmac).mul(0.11)).mul(streets).mul(pools);
  const address = far.u.mul(21).floor().add(far.level.div(2.9).floor().mul(71)).add(far.lot.mul(1123));
  const farLit = hash(address);
  const dots = smoothstep(0.815, 0.99, farLit).mul(nearby);
  const blues = vec3(0.012, 0.34, 1.54);
  const farHeight = far.level.div(310);
  const band = stripe(farHeight.sub(0.24), 0.39);
  const windows = mix(vec3(1.43, 1.21, 0.94), ice, smoothstep(0.55, 0.94, hash(address.add(17))));
  const neon = mix(blues, gold, smoothstep(0.39, 0.65, hash(far.lot.mul(19))));
  const vertical = stripe(far.u.sub(0.44), 0.055).mul(band);
  const skylineLight = mix(windows, headlights, 0.29).mul(dots.mul(1.26).add(0.009))
    .add(neon.mul(vertical).mul(0.88)).mul(distant);
  const street = float(1).sub(smoothstep(0, 72, near.level));
  const colour = hash(near.lot.mul(499).add(col.floor()).add(row.floor().mul(919)));
  const lamps = mix(gold, ice, smoothstep(0.31, 0.79, colour));
  const pane = stripe(fract(row).sub(0.49), 0.35).mul(float(1).sub(frame));
  const rooms = smoothstep(0.8, 0.99, flat).mul(pane).mul(nearby);
  const strip = rim.mul(0.66).add(lattice.mul(0.019));
  const reflected = lamps.mul(rooms).mul(0.69).add(mix(gold, blues, block).mul(strip))
    .mul(street.add(0.57));
  const glow = mix(skylineLight, reflected, wall).add(traffic.mul(float(1).sub(wall)));
  const foot = float(1).sub(smoothstep(28, 73, positionWorld.y));
  const city = vec3(0.002, 0.005, 0.011).add(glow)
    .add(vec3(0.014, 0.029, 0.05).mul(smoothstep(-0.14, 0.56, cloud)))
    .add(vec3(0.32, 0.224, 0.174).mul(foot).mul(flat.add(0.21)));
  const dusk = cobalt.select(blues.mul(dot(city, vec3(0.027, 0.082, 0.063))), city);
  return mix(day, dusk, night).mul(gallery.select(float(0.18), float(1)));
}


/**
 * View-dependent glass. Reflect a ring of facades, 140 m to the opposite shore
 * or two layers of blocks in the city, as the eye moves round the curve.
 * It needs neither a scene capture nor a texture. Only coated glass runs the projection.
 * The ordinary material still supplies the sun highlight, room lights and ambient sky.
 */
export function silveredGlass(code: F, glass: F, night: F, pane: F) {
  // -1 is the ordinary daytime coating. -2 and -3 are the silver and
  // cobalt city curtains. -4 shades the doors behind the upper galleries.
  const cityGlass = code.lessThan(CityGlass.Silver + 0.5);
  const coat = code.lessThan(-0.5).select(glass, float(0)).mul(cityGlass.select(float(1), float(1).sub(night)));
  const reflection = Fn(() => {
    const light = vec3(0).toVar();
    If(coat.greaterThan(0.001), () => {
      const sight = positionWorld.sub(cameraPosition).toVar();
      const view = normalize(sight).toVar();
      const normal = normalize(normalGeometry).toVar();
      const ray = reflect(view, normal).toVar();
      // A small, stable change of alignment per pane breaks up the reflected edges.
      // Fade the variation before a pane becomes smaller than a pixel.
      const nearby = float(1).sub(smoothstep(220, 490, sight.length()));
      const tilt = pane.sub(0.5).mul(nearby).toVar();
      const grazing = float(1).sub(abs(dot(view, normal))).pow(3);
      If(cityGlass, () => {
        light.assign(cityReflection(code, ray, tilt, grazing, nearby, night).mul(coat));
      }).Else(() => {
        const height = positionWorld.y.add(ray.y.mul(140).div(max(ray.xz.length(), 0.12))).add(tilt.mul(6)).toVar();
        // Separate the sky, the bright returns and shadowed fronts across the water, and the river.
        const angle = atan(ray.z, ray.x).mul(12 / Math.PI).add(12).add(tilt.mul(0.085));
        const sector = fract(angle.div(24)).mul(24).floor();
        const u = fract(angle);
        const block = hash(sector.add(11));
        const top = block.mul(155).add(52);
        const side = hash(sector.add(37)).mul(0.34).add(0.16);
        const edge = smoothstep(0.08, 0.16, u).mul(float(1).sub(smoothstep(0.86, 0.94, u)));
        const wall = edge.mul(float(1).sub(smoothstep(top.sub(4), top.add(4), height)));
        const sunlit = float(1).sub(smoothstep(side.sub(0.05), side.add(0.05), u));
        const floors = sin(height.mul(1.5)).mul(nearby).mul(0.15).add(0.85);
        const rim = float(1).sub(smoothstep(0, 0.09, abs(u.sub(side))));
        const city = mix(vec3(0.006, 0.023, 0.047), vec3(0.53, 0.57, 0.56), sunlit)
          .add(vec3(0.6, 0.56, 0.45).mul(rim)).mul(floors);
        // A bright cloud bank reflects as a slim silver return on the curved glazing.
        const azimuth = ray.x.add(ray.z.mul(0.24)).add(tilt.mul(0.024));
        const sheen = float(1).sub(smoothstep(0, 0.115, abs(azimuth)));
        const sky = mix(vec3(0.12, 0.25, 0.38), vec3(0.007, 0.035, 0.115), smoothstep(0.02, 0.78, ray.y))
          .add(vec3(0.55, 0.62, 0.69).mul(sheen).mul(float(1).sub(smoothstep(0.42, 0.95, ray.y))));
        const river = vec3(0.008, 0.065, 0.085);
        const mirrored = mix(river, mix(sky, city, wall), smoothstep(-5, 5, height));
        light.assign(mirrored.mul(grazing.mul(0.65).add(0.82)).mul(coat));
      });
    });
    return light;
  })();
  return { reflection, transmission: float(1).sub(coat.mul(cityGlass.select(float(0.967), float(0.76)))), coat };
}
