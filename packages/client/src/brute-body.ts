import * as THREE from 'three/webgpu';
import { attribute, float, materialColor, mix, positionGeometry, smoothstep as smooth, texture, uv, vec3 } from 'three/tsl';
import { infectedWear } from './infected-wear';

// One replacement for each detail level of civilian-37. The scan supplies the trousers,
// boots and articulated fingers. Everything from the belt to the neck is skinned here.
const bodies = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const bump = (x: number, r: number) => Math.exp(-((x / r) ** 2));
const { smoothstep, lerp } = THREE.MathUtils;

export function dressBrute(mesh: THREE.SkinnedMesh): void {
  const source = mesh.geometry;
  const { bones, boneInverses } = mesh.skeleton;
  const joint = (name: string) => bones.findIndex(b => b.name === 'Bip01_' + name);
  const rest = (i: number) => boneInverses[i]!.clone().invert();
  const pelvis = joint('Pelvis');
  // The asset builder packs each LOD into its own coordinate space. Work in rest metres.
  const bind = rest(pelvis);
  const scale = new THREE.Vector3().setFromMatrixScale(bind).x * 100;
  mesh.bindMatrix.makeScale(scale, scale, scale).copyPosition(bind);
  mesh.bindMatrix.elements[13] -= .8952 * scale;
  let body = bodies.get(source);
  if (!body) {
    const metres = mesh.bindMatrix.clone().invert();
    const point = (i: number) => new THREE.Vector3().setFromMatrixPosition(rest(i)).applyMatrix4(metres);
    body = sculpt(source, metres, joint, point);
    bodies.set(source, body);
    source.addEventListener('dispose', () => { bodies.get(source)?.dispose(); bodies.delete(source); });
  }
  mesh.geometry = body;
  mesh.userData.brute = true;
  if (mesh.boundingBox) mesh.computeBoundingBox();
  if (mesh.boundingSphere) mesh.computeBoundingSphere();
}

function sculpt(source: THREE.BufferGeometry, metres: THREE.Matrix4, joint: (name: string) => number,
  point: (index: number) => THREE.Vector3): THREE.BufferGeometry {
  const positions: number[] = [], coords: number[] = [], shade: number[] = [], indices: number[] = [];
  const bones: number[] = [], weights: number[] = [];
  const pos = source.getAttribute('position');
  const low = pos.count < 2000;
  const p = new THREE.Vector3();
  const copy = new Map<number, number>();
  const src = source.index!;
  const skin = source.getAttribute('skinIndex'), weight = source.getAttribute('skinWeight');
  const map = source.getAttribute('uv');
  const vertex = (i: number) => p.fromBufferAttribute(pos, i).applyMatrix4(metres);
  const wrists = [point(joint('L_Hand')), point(joint('R_Hand'))];
  for (let i = 0; i < src.count; i += 3) {
    // Leave overlap under the waistband and wrist. Discard the entire hoodie, including the hood.
    let hand = false, leg = false;
    for (let j = i; j < i + 3; j++) {
      vertex(src.getX(j));
      if (Math.abs(p.x) > .575) hand = true;
      if (Math.abs(p.x) < .28 && p.y < .91) leg = true;
    }
    if (!hand && !leg) continue;
    for (let j = i; j < i + 3; j++) {
      const k = src.getX(j);
      let id = copy.get(k);
      if (id === undefined) {
        id = positions.length / 3;
        copy.set(k, id);
        vertex(k);
        if (hand) {
          const wrist = wrists[p.x < 0 ? 0 : 1]!;
          p.sub(wrist).multiplyScalar(1.29).add(wrist);
        } else {
          // The simplified scans have long triangles spanning the waist. Keep the
          // crossing faces but tuck the upper row inside the belt on every tier.
          if (p.y > .91) {
            p.y = .91;
            p.x *= .80;
            p.z *= .80;
          }
          // Thicken the thighs without sliding the soles along the ground.
          const muscle = bump(p.y - .66, .20);
          p.x += (p.x - Math.sign(p.x) * .075) * .43 * muscle;
          p.z *= 1 + .42 * muscle;
        }
        positions.push(p.x, p.y, p.z);
        coords.push(map.getX(k), map.getY(k));
        shade.push(hand ? .83 : 0);
        for (let l = 0; l < 4; l++) {
          bones.push(skin.getComponent(k, l));
          weights.push(weight.getComponent(k, l));
        }
      }
      indices.push(id);
    }
  }

  function add(x: number, y: number, z: number, light: number, a: number, b: number, t: number): void {
    positions.push(x, y, z);
    coords.push(x + .18 * z, y + .06 * z);
    shade.push(light);
    bones.push(a, b, 0, 0);
    weights.push(1 - t, t, 0, 0);
  }
  // Wrap each ring onto its first vertex to keep normals smooth across the seam.
  function join(n: number) {
    const row = positions.length / 3 - n * 2;
    for (let j = 0; j < n; j++) {
      const a = row + j, b = row + (j + 1) % n;
      indices.push(a, a + n, b, b, a + n, b + n);
    }
  }

  const spine = [joint('Pelvis'), joint('Spine'), joint('Spine1'), joint('Spine2'), joint('Neck')];
  // Height, half-width, depth toward the chest and depth toward the back, in cm.
  const torso = [
    [74,9,9,8], [81,16,13,12], [88,19,15,14], [92,18.5,15.5,13], [96,17,14,12],
    [101,16,13,12], [109,18,14,12], [117,22,15,14], [125,27,16,17],
    [134,29,17,18], [141,29,16,18], [146,27,14,16], [150,22,12,14],
    [154,14,10,12], [158,9,8,10], [163,6,5,6],
  ] as const;
  const sides = low ? 32 : 64;
  for (let i = 0; i < torso.length - 1; i++) {
    const a = torso[i]!, b = torso[i + 1]!;
    const rows = low ? 2 : 4;
    for (let k = 0; k < rows; k++) {
      const at = (j: 0 | 1 | 2 | 3) => lerp(a[j], b[j], k / rows);
      const y = at(0);
      const pair = y < 101 ? 0 : y < 117 ? 1 : y < 133 ? 2 : 3;
      const blend = smoothstep(y, [89,101,117,144][pair]!, [101,117,133,160][pair]!);
      for (let j = 0; j < sides; j++) {
        const angle = Math.PI * 2 * j / sides;
        const c = Math.cos(angle), s = Math.sin(angle);
        const x = at(1) * s, u = Math.abs(x);
        const front = c > 0;
        let d = (front ? at(2) : at(3)) * Math.abs(c) ** .78;
        let light = 1;
        if (front) {
          // The lower pec crease climbs to the armpit. The two halves meet at a recessed sternum.
          const hem = 123 + .019 * u * u;
          const pec = smoothstep(y, hem - 1.5, hem + 3) * (1 - smoothstep(y, 137, 150));
          const split = bump(x, 1.7);
          const belly = bump(u - 5.1, 4.8) * (bump(y - 119, 3.6) + bump(y - 111, 3.6) + bump(y - 103, 3.8));
          const groove = bump(y - hem, 1.6) * (1 - smoothstep(u, 18, 26));
          const collar = bump(y - 145 - u * .17, 1.6) * bump(u - 11, 9);
          d += (pec * (10.2 + .12 * u - 5.8 * split) + 2.8 * belly + 1.8 * collar - groove) * c ** .45;
          light -= .39 * groove + .41 * split * pec + .22 * bump(x, 1.2) * bump(y - 111, 15);
          light += .16 * belly + .10 * collar;
          const oblique = bump(u - 11 - (y - 102) * .52, 2.6) * bump(y - 112, 11);
          d += 1.7 * oblique;
          light -= .16 * oblique + .26 * bump(x, 1.5) * bump(y - 99, 1.5);
        } else {
          const valley = bump(x, 1.8) * bump(y - 128, 27);
          const shoulderBlade = bump(u - 11 - (y - 130) * .36, 6) * bump(y - 137, 13);
          d += 4 * shoulderBlade - 2 * valley + 1.5 * bump(u - 5, 3) * bump(y - 116, 12);
          light += .13 * shoulderBlade;
          light -= .28 * valley;
        }
        add(x / 100, y / 100, (front ? -d : d) / 100, y < 88 ? -.32 : y < 94 ? -1 : light, spine[pair]!, spine[pair + 1]!, blend);
      }
      if (i || k) join(sides);
    }
  }

  // One continuous sleeve of skin per arm. Blend the elbow through the flexion crease so the
  // biceps, triceps and forearm stay attached as the hands swing up for a stomp.
  const n = low ? 14 : 24;
  for (const side of ['L', 'R']) {
    const upper = joint(side + '_UpperArm'), lower = joint(side + '_Forearm'), hand = joint(side + '_Hand');
    const shoulder = point(upper), elbow = point(lower), wrist = point(hand);
    const dir = wrist.clone().sub(shoulder).normalize();
    const across = new THREE.Vector3(0, 0, -1).cross(dir).normalize();
    const forward = dir.clone().cross(across);
    const rows = low ? 24 : 44;
    for (let i = 0; i <= rows; i++) {
      const t = -0.48 + 2.65 * i / rows;
      const center = t < 1 ? shoulder.clone().lerp(elbow, t) : elbow.clone().lerp(wrist, t - 1);
      const delt = bump(t - .09, .40);
      const bicep = bump(t - .61, .245);
      const fore = bump(t - 1.23, .44);
      const radius = (.069 + .088 * delt + .055 * bicep + .027 * fore - .017 * smoothstep(t, 1.57, 1.98))
        * smoothstep(t, -.51, -.08) * (1 - smoothstep(t, 2.04, 2.19));
      for (let j = 0; j < n; j++) {
        const angle = Math.PI * 2 * j / n;
        const c = Math.cos(angle), s = Math.sin(angle);
        const bulge = 1 + .24 * bicep * c * c + .065 * fore * Math.abs(s);
        p.copy(center).addScaledVector(across, s * radius).addScaledVector(forward, c * radius * bulge);
        const light = .96 - .16 * bump(t - 1, .1) - .17 * bump(t - .37, .06) * Math.max(0, c);
        if (t < .45) add(p.x, p.y, p.z, light, spine[3]!, upper, smoothstep(t, -.46, .21));
        else if (t < 1.5) add(p.x, p.y, p.z, light, upper, lower, smoothstep(t, .79, 1.21));
        else add(p.x, p.y, p.z, light, lower, hand, smoothstep(t, 1.83, 2.12));
        coords[coords.length - 2] = .22 * s + (side === 'L' ? .24 : .77);
        coords[coords.length - 1] = .35 * t + .14;
      }
      if (i) join(n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  g.setAttribute('bruteShade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Share the existing decay texture. Anatomical shading stays in the bind pose with the skin. */
export function bruteMaterial(source: THREE.MeshStandardMaterial, wounds: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ name: 'brute_body', roughness: .78 });
  const shade = attribute('bruteShade', 'float');
  const map = infectedWear();
  const grain = texture(map, uv().mul(.93));
  const patches = texture(map, uv().mul(.076));
  const dirt = texture(map, uv().mul(.34).add(.21));
  const pale = mix(vec3(.13,.108,.092), vec3(.28,.25,.178), smooth(.05,.91,patches.b));
  let skin = pale.mul(grain.b.mul(.48).add(.72)).mul(float(1).sub(grain.a.mul(.49)));
  skin = mix(skin, skin.mul(vec3(.54,.45,.61)), smooth(.60,.97,dirt.b));
  // A flush across the pecs, fading into the collar and ribs. Bind-space coordinates
  // keep it on the chest when the arms cross in front of the body.
  const p = positionGeometry;
  const ribs = smooth(1.03, 1.33, p.y).mul(smooth(-1.62, -1.42, p.y.negate()));
  const front = smooth(-.15, .18, p.z.negate()).mul(smooth(-.51, -.18, p.x.abs().negate()));
  const flush = ribs.mul(front).mul(dirt.b.mul(.56).add(.72)).saturate();
  skin = mix(skin, skin.mul(vec3(1.86, .39, .35)), flush);
  if (wounds) skin = mix(skin, skin.mul(vec3(.44,.21,.19)), smooth(.48,1.25,dirt.r.add(grain.b.mul(.38))));
  const cloth = source.map ? texture(source.map).rgb.mul(vec3(.57,.63,.65)) : vec3(.06);
  const canvas = cloth.mul(grain.b.mul(.42).add(.76)).add(dirt.a.mul(.025));
  const pants = mix(canvas, vec3(.027,.023,.02).mul(grain.b.add(.44)), smooth(.0, .29, shade.negate()));
  m.colorNode = mix(pants, skin.mul(shade), smooth(0, .6, shade)).mul(materialColor.rgb);
  return m;
}
