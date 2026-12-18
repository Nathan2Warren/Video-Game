import * as THREE from 'three/webgpu';
import { abs, attribute, fract, materialColor, mix, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { decayAmount, infectedWear } from './infected-wear';
import skinUrl from './undead-skin.webp?url';

// Landmarks in each 512-unit quadrant, in the order they appear on the sheet.
// Mouth and mandible are longer on the two screaming faces.
const FACES = [
  { centre: 264, eye: 162, nose: 285, bite: 349, chin: 477, width: 1, gape: 0 },
  { centre: 262, eye: 136, nose: 248, bite: 341, chin: 476, width: 0.95, gape: 15 },
  { centre: 264, eye: 154, nose: 288, bite: 347, chin: 475, width: 0.96, gape: 1 },
  { centre: 269, eye: 147, nose: 251, bite: 352, chin: 492, width: 1.09, gape: 18 },
] as const;

// Sections in mm, measured from the eye line. Depth increases toward the nose.
// Each section wraps from one temple around the brow, cheeks or jaw, then around the back of the skull.
const SKULL = [
  // height, half-width, front, side, rear
  [114, 0, -4, -4, -4], [109, 31, 34, -4, -44], [97, 54, 59, -4, -72],
  [78, 69, 78, -3, -88], [58, 77, 91, -1, -98], [36, 79, 99, 1, -101],
  [23, 78, 103, 2, -100], [15, 76, 105, 2, -98], [9, 75, 103, 2, -96],
  [5, 75, 101, 2, -94], [0, 75, 100, 2, -92], [-5, 76, 101, 2, -91],
  [-10, 77, 103, 3, -90], [-18, 78, 105, 4, -87], [-27, 76, 107, 6, -82],
  [-36, 72, 108, 8, -75], [-40, 70, 108, 9, -71], [-44, 68, 109, 10, -67],
  [-50, 66, 112, 11, -60], [-56, 65, 115, 12, -51], [-61, 64, 113, 13, -40],
  [-66, 63, 110, 15, -29], [-71, 62, 107, 17, -19], [-76, 61, 106, 19, -7],
  [-82, 59, 105, 23, 3], [-87, 55, 104, 32, 12], [-96, 46, 107, 53, 30],
  [-104, 36, 104, 69, 48], [-111, 22, 95, 76, 60], [-114, 0, 77, 77, 77],
] as const;

const bump = (x: number, radius: number) => Math.exp(-((x / radius) ** 2));

/** One indexed surface per face, including ears and a two-bone neck under the collar. No attachments per eye or tooth. */
function sculpt(face: number, head: number, neck: number, low: boolean, boomer: boolean): THREE.BufferGeometry {
  const f = FACES[face]!;
  const position: number[] = [], uv: number[] = [], color: number[] = [], glint: number[] = [];
  const scalp: number[] = [];
  const bones: number[] = [], weights: number[] = [], index: number[] = [];
  function vertex(x: number, y: number, depth: number, u: number, v: number, shade: number, eye = 0, blend = 0, angle = 0, wrap = 0): void {
    // Broaden the cheeks and neck continuously below the eyes, keeping the gaze and mouth visible.
    const fullness = boomer ? THREE.MathUtils.smoothstep(-y, -12, 84) : 0;
    const width = boomer ? 1.18 + 0.54 * fullness : 1;
    position.push(-x * f.width * width / 1000, (y + (boomer ? 65 : 89)) / 1000, -(depth + (boomer ? 31 : 0)) / 1000);
    uv.push(((face % 2) + u / 512) / 2, 1 - (Math.floor(face / 2) + v / 512) / 2);
    // Wrap a patch of mottled forehead skin around the cranium and neck. Crossfade into it
    // at the hairline and temples, before facial detail would stretch over the sides.
    // A receding hairline on two faces, with gaps broken up by the same mask as the clothing.
    const hairline = (face === 1 ? 0.55 : 0.74) * depth + (face === 1 ? 12 : 35) + 9 * Math.sin(x / 11);
    const hair = face === 1 || face === 2 ? THREE.MathUtils.smoothstep(y - hairline, -12, 23) : 0;
    scalp.push(angle / Math.PI + 0.25 + y * 0.001, (y + 0.36 * depth) / 81, wrap, hair * wrap);
    color.push(shade * 0.82, shade * 1.09, shade * 1.05);
    glint.push(eye);
    bones.push(head, neck, 0, 0);
    weights.push(1 - blend, blend, 0, 0);
  }
  // Join the last two rows. Separate UVs on the far side let the mottled temples continue around the scalp.
  function join(n: number, flip = false): void {
    const start = position.length / 3 - 2 * (n + 1);
    for (let i = start; i < start + n; i++) {
      const j = i + n + 1;
      if (flip) index.push(i, i + 1, j, j, i + 1, j + 1);
      else index.push(i, j, i + 1, j, j + 1, i + 1);
    }
  }

  const front = low ? 14 : 32, rear = low ? 6 : 12;
  const rows = low ? SKULL.filter(([y]) => ![36, 23, 9, -10, -27, -40, -50, -61, -71, -82, -96, -111].includes(y)) : SKULL;
  for (const back of [false, true]) {
    const n = back ? rear : front;
    for (const [y, w, tip, side, base] of rows) {
      // Project the eyes, nose, mouth and chin independently so the teeth follow the jaw.
      const v = y >= 0 ? Math.max(5, f.eye - 2.04 * y)
        : y >= -44 ? THREE.MathUtils.lerp(f.eye, f.nose, -y / 44)
        : y >= -66 ? THREE.MathUtils.lerp(f.nose, f.bite, (-y - 44) / 22)
        : THREE.MathUtils.lerp(f.bite, f.chin, (-y - 66) / 48);
      for (let i = 0; i <= n; i++) {
        const a = Math.PI * (i / n + (back ? 0.5 : -0.5));
        const x = w * Math.sin(a), t = Math.abs(x), c = Math.cos(a);
        const jaw = Math.max(0, Math.min(1, (-y - 54) / 24));
        const h = y - f.gape * jaw;
        if (back) {
          vertex(x, h, side + (side - base) * c, f.centre, 55, 0.76, 0, 0, a, 1);
          continue;
        }
        const socket = bump(t - 34, 19);
        const eye = bump(t - 34, low ? 8 : 10) * bump(y, 5);
        const brow = socket * (10 * bump(y - 15, 8) - 13 * bump(y, 11)) + eye * 8;
        const nose = bump(x, 11) * (12 * bump(y + 20, 24) + 13 * bump(y + 34, 9))
          + 9 * bump(t - 13, 6) * bump(y + 38, 6);
        const cheek = bump(t - 48, 17) * (9 * bump(y + 23, 12) - 11 * bump(y + 53, 19));
        const mouth = bump(x, 23) * bump(y + 66, 6) * (5 + f.gape);
        const depth = side + (tip - side) * c ** 0.81 + (brow + nose + cheek - mouth) * c;
        const u = f.centre + x * (2.64 - 0.51 * (t / 78) ** 2);
        const wrap = Math.max(1 - THREE.MathUtils.smoothstep(c, 0.26, 0.74), THREE.MathUtils.smoothstep(y, 38, 73));
        vertex(x, h, depth, u, v, 0.76 + 0.57 * c, eye, 0, a, wrap);
      }
      if (y !== 114) join(n);
    }
  }
  // Ear rim, recessed concha and lobe. Curl the tips back toward the skull.
  const ear = low ? 6 : 12;
  for (const sign of [-1, 1]) {
    for (const [ring, r] of [0, 0.58, 0.83, 1, 0.72, 0].entries()) {
      for (let i = 0; i <= ear; i++) {
        const a = Math.PI * 2 * i / ear, dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        const relief = r === 0.83 ? 6 : r === 0.72 ? -7 : 0;
        vertex(sign * (76 + 13 * dx + 4 * dy), -17 + 30 * dy, -6 - dx * 13 + relief,
          256 + sign * (192 + 21 * dx), f.eye + 38 - 60 * dy, 0.92);
      }
      if (ring) join(ear, sign < 0);
    }
  }

  const collar = low ? 10 : 24;
  for (const [y, w, d, centre, blend] of [
    [-32, 47, 50, -8, 0], [-85, 48, 53, -10, 0.15], [-118, 49, 57, -11, 0.54],
    [-146, 56, 61, -13, 0.86], [-171, 69, 66, -22, 1], [-198, 83, 68, -21, 1],
    [-224, 47, 45, -29, 1], [-246, 12, 14, -30, 1],
  ] as const) {
    for (let i = 0; i <= collar; i++) {
      const a = Math.PI * 2 * i / collar;
      const tendon = bump(Math.abs(Math.sin(a)) - (1 - blend * 0.7), 0.18);
      const larynx = bump(Math.sin(a), 0.18) * bump(y + 127, 16);
      const x = (w + 4 * tendon) * Math.sin(a);
      const chin = boomer ? 52 * bump(y + 136, 38) * Math.max(0, Math.cos(a)) : 0;
      const depth = (d + 6 * tendon + 7 * larynx) * Math.cos(a) + centre + chin;
      vertex(x, y, depth, f.centre + x, 54, 0.44 + 0.27 * tendon + 0.18 * blend, 0, blend, a, 1);
    }
    if (y !== -32) join(collar);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('scalp', new THREE.Float32BufferAttribute(scalp, 4));
  geometry.setAttribute('glint', new THREE.Float32BufferAttribute(glint, 1));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.computeVertexNormals();
  // Smooth the two UV seams at the temples.
  const normals = geometry.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let row = 0; row < rows.length; row++) {
    for (const edge of [0, 1]) {
      const a = row * (front + 1) + edge * front;
      const b = rows.length * (front + 1) + row * (rear + 1) + (1 - edge) * rear;
      v.fromBufferAttribute(normals, a).add(new THREE.Vector3().fromBufferAttribute(normals, b)).normalize();
      normals.setXYZ(a, v.x, v.y, v.z);
      normals.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return geometry;
}

/** Reuse the scan's skinned draw, shadow settings and skeleton, including when a pedestrian turns mid-clip. */
export class UndeadHeads {
  private readonly shapes = new Map<string, THREE.BufferGeometry>();
  private atlas?: THREE.Texture;
  private skin?: THREE.MeshStandardNodeMaterial;
  private aged?: THREE.MeshStandardNodeMaterial;

  warm(): void {
    this.material();
  }

  private material(graded = false): THREE.MeshStandardNodeMaterial {
    const existing = graded ? this.aged : this.skin;
    if (existing) return existing;
    const map = this.atlas ?? new THREE.TextureLoader().load(skinUrl);
    map.colorSpace = THREE.SRGBColorSpace;
    this.atlas = map;
    const skin = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 });
    const scalp = attribute('scalp', 'vec4');
    const quadrant = uv().mul(2).floor().mul(0.5);
    const tile = abs(fract(scalp.xy).sub(0.5)).mul(vec2(0.48, 0.136)).add(vec2(0.13, 0.422));
    const stubble = texture(infectedWear(), scalp.xy.mul(vec2(0.84, 0.16)));
    const hair = smoothstep(0.31, 0.67, stubble.b).mul(scalp.w);
    const flesh = mix(texture(map).rgb, texture(map, tile.add(quadrant)).rgb, scalp.z);
    let weathered = flesh;
    if (graded) {
      const mottling = texture(infectedWear(), scalp.xy.mul(vec2(0.063, 0.024)));
      const patches = smoothstep(0.56, 0.88, mottling.b.add(stubble.a.mul(0.32)).add(stubble.b.mul(0.15)));
      weathered = mix(flesh, flesh.mul(vec3(0.48, 0.33, 0.27)), decayAmount().mul(patches));
    }
    skin.colorNode = mix(weathered, weathered.mul(0.09), hair).mul(materialColor.rgb);
    skin.emissiveNode = vec3(0.54, 0.61, 0.49).mul(attribute('glint', 'float'));
    if (graded) this.aged = skin;
    else this.skin = skin;
    return skin;
  }

  dress(model: THREE.Object3D, id: number, brute: boolean, lod = 0, boomer = false): void {
    let headMesh: THREE.SkinnedMesh | undefined;
    const cards: THREE.Mesh[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || Array.isArray(mesh.material)) return;
      if (mesh.material.name.endsWith('_head')) headMesh = mesh;
      if (mesh.material.name.endsWith('_opacity')) cards.push(mesh);
    });
    if (!headMesh) return;
    const { bones, boneInverses } = headMesh.skeleton;
    const head = bones.findIndex((b) => b.name === 'Bip01_Head');
    const neck = bones.findIndex((b) => b.name === 'Bip01_Neck');
    if (head < 0 || neck < 0) return;
    const female = !Array.isArray(headMesh.material) && headMesh.material.name.startsWith('f');
    const variations = female ? [1, 0, 1, 2] : [0, 2, 3, 0, 2, 1];
    const face = brute ? 3 : boomer ? 1 : variations[Math.abs(id) % variations.length]!;
    const low = lod > 0;
    const key = [face, head, neck, low, boomer].join('/');
    let geometry = this.shapes.get(key);
    if (!geometry) {
      geometry = sculpt(face, head, neck, low, boomer);
      this.shapes.set(key, geometry);
    }
    // Each scan has its own packed coordinate space. Place our metre-scale head at the rest joint,
    // even if its *current* pose is a crawl, a lunge, or a civilian turning on a slope.
    const rest = boneInverses[head]!.clone().invert();
    const scale = new THREE.Vector3().setFromMatrixScale(rest).x * 100; // Rocketbox bones are in centimetres.
    const size = scale * (female ? 0.95 : brute ? 0.96 : 1);
    headMesh.bindMatrix.makeScale(size, size, size).copyPosition(rest);
    headMesh.geometry = geometry;
    headMesh.material = this.material(!!headMesh.userData.decay && !headMesh.userData.paletteOnly);
    headMesh.userData.undead = true;
    if (headMesh.boundingBox) headMesh.computeBoundingBox();
    if (headMesh.boundingSphere) headMesh.computeBoundingSphere();
    for (const card of cards) card.visible = false;
  }

  dispose(): void {
    for (const g of this.shapes.values()) g.dispose();
    this.shapes.clear();
    this.atlas?.dispose();
    this.skin?.dispose();
    this.aged?.dispose();
  }
}
