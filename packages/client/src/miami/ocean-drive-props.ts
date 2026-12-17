import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VOLLEY_BALL_RADIUS } from '@game/shared';

function kit(...parts: [THREE.BufferGeometry, number][]) {
  const pieces = parts.map(([g, hex]) => {
    const colour = new THREE.Color(hex);
    const attr = new THREE.Float32BufferAttribute(new Float32Array(3 * g.getAttribute('position').count), 3);
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, colour.r, colour.g, colour.b);
    return g.setAttribute('color', attr);
  });
  const merged = mergeGeometries(pieces)!;
  pieces.forEach(p => p.dispose());
  return merged;
}

type Piece = [THREE.BufferGeometry, number];
function disc(r: number, h: number, x: number, y: number, z: number, colour: number): Piece {
  return [new THREE.CylinderGeometry(r, r, h, 12).translate(x, y, z), colour];
}

function cooler(x: number, z: number, juice: number): Piece[] {
  return [
    [new THREE.CylinderGeometry(.035, .026, .128, 10).translate(x, .064, z), juice],
    disc(.036, .007, x, .131, z, 0xfffbe3),
    [new THREE.CylinderGeometry(.004, .004, .1, 5).rotateZ(.24).translate(x, .16, z), 0xd74459],
    [new THREE.CylinderGeometry(.021, .021, .008, 9).rotateX(1.57).translate(x + .025, .14, z), 0xacdf4d],
  ];
}

function cubano(): Piece[] {
  return [0xc46a25, 0x86aa32, 0xd87c62, 0xffd67d, 0xeaa548].map((c, i) =>
    [new THREE.BoxGeometry(.092, i === 4 ? .018 : .01, .063).translate(0, i * .01, 0), c]);
}

function volleyball() {
  const r = VOLLEY_BALL_RADIUS;
  const parts: Piece[] = [];
  const panel = Math.PI / 3;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.SphereGeometry(r, 5, 12, panel * i, panel);
    const p = g.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      const a = p.getY(j) * 6, c = Math.cos(a), s = Math.sin(a);
      p.setXYZ(j, c * p.getX(j) + s * p.getZ(j), p.getY(j), c * p.getZ(j) - s * p.getX(j));
    }
    g.computeVertexNormals();
    parts.push([g, [0xffc82a, 0xfffdf2, 0x1262b7][i % 3]!]);
  }
  return kit(...parts);
}

function dumbbell() {
  const parts: Piece[] = [disc(.016, .34, 0, 0, 0, 0xb8c6cb)];
  for (const s of [-1, 1]) {
    parts.push(disc(.085, .086, 0, s * .117, 0, 0x262831), disc(.056, .009, 0, s * .162, 0, 0xefa333));
  }
  return kit(...parts).rotateZ(Math.PI / 2);
}

// A soft contact patch under nearby people, including on the shadowless tier.
function contact() {
  const g = new THREE.CircleGeometry(.55, 14).rotateX(-Math.PI / 2).scale(1, 1, .63);
  const colour = new THREE.Float32BufferAttribute(new Float32Array(4 * g.getAttribute('position').count), 4);
  colour.setW(0, .33);
  return g.setAttribute('color', colour);
}

/** One draw per visible kind. No loose props when a party loses its crowd slots. */
export class OceanDriveProps {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .65 });
  private readonly shade = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private readonly m = new THREE.Matrix4();
  private readonly angles = new THREE.Euler();
  private readonly recipes = {
    lunch: () => kit(disc(.113, .012, 0, .007, 0, 0x146a7b), disc(.105, .01, 0, .017, 0, 0xfff6e5),
      ...cubano().map(([g, c]): Piece => [g.translate(-.015, .028, .018), c]),
      disc(.032, .032, .044, .037, -.04, 0xe79d31), disc(.024, .035, -.023, .039, -.058, 0x60a338),
      ...cooler(-.14, -.015, 0xff8b32)),
    bite: () => kit(...cubano()),
    tray: () => kit(disc(.183, .018, 0, .035, 0, 0x282330), disc(.18, .005, 0, .046, 0, 0xdb9758),
      ...[...cooler(-.082, 0, 0xfaae27), ...cooler(.072, .04, 0xe6425b), ...cooler(.02, -.085, 0x99cf78)]
        .map(([g, c]): Piece => [g.translate(0, .05, 0), c])),
    weight: dumbbell,
    ball: volleyball,
    contact,
  };

  constructor(private readonly capacity: number) {
    this.group.name = 'ocean-drive-life';
  }

  put(kind: keyof OceanDriveProps['recipes'], x: number, y: number, z: number, yaw: number, spin = 0): void {
    let mesh = this.meshes.get(kind);
    if (!mesh) {
      mesh = new THREE.InstancedMesh(this.recipes[kind](), kind === 'contact' ? this.shade : this.material, this.capacity);
      mesh.name = 'ocean-drive-' + kind;
      mesh.frustumCulled = false;
      mesh.receiveShadow = kind !== 'contact';
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      this.meshes.set(kind, mesh);
      this.group.add(mesh);
    }
    mesh.setMatrixAt(mesh.count++, this.m.makeRotationFromEuler(this.angles.set(spin, yaw, 0, 'YXZ')).setPosition(x, y, z));
    if (mesh.count === 1) {
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    for (const m of this.meshes.values()) {
      m.count = 0;
      m.visible = false;
    }
  }

  dispose(): void {
    for (const m of this.meshes.values()) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
    this.shade.dispose();
    this.meshes.clear();
    this.group.clear();
    this.group.removeFromParent();
  }
}
