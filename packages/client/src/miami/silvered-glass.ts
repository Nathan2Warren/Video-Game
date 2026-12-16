import type * as THREE from 'three/webgpu';
import { abs, atan, cameraPosition, dot, float, Fn, fract, hash, If, max, mix, normalGeometry, normalize, positionWorld, reflect, sin, smoothstep, vec3 } from 'three/tsl';

type F = THREE.Node<'float'>;

/**
 * A view-dependent reflection for silvered balcony glass. Approximate the opposite shore
 * with a ring of facades 140 m away, so the image moves around the curve with the eye.
 * It needs neither a scene capture nor a texture. Only coated glass runs the projection.
 * The ordinary material still supplies the sun highlight, room lights and ambient sky.
 */
export function silveredGlass(code: F, glass: F, night: F, pane: F) {
  const coat = code.lessThan(-0.5).select(glass, float(0)).mul(float(1).sub(night));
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
      const grazing = float(1).sub(abs(dot(view, normal))).pow(3);
      light.assign(mirrored.mul(grazing.mul(0.65).add(0.82)).mul(coat));
    });
    return light;
  })();
  return { reflection, transmission: float(1).sub(coat.mul(0.76)), coat };
}
