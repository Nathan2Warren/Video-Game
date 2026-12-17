import * as THREE from 'three/webgpu';
import { attribute, mix, positionGeometry, step, uniform, vec3, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOCK_LADDER_OUT, DOCK_LADDER_RAIL_HALF, DOCK_LADDER_RAIL_Y, DOCK_LADDER_TREADS, SPEEDBOAT, WATER_LEVEL, MIAMI_LANDS, insideLand, ferryBooth, ferryGangway, type FerryDock } from '@game/shared';
import type { AssetLibrary } from './assets';
import { toFloatGeometry } from './car-fleet';
import { DECK_TOP } from './dock-plan';
import { buildDocks } from './dock-view';
import { box, paint } from './rental-shack-view';
import { Signs, type SignPose } from './signs';

const NAVY = 0x103249;
const TEAL = 0x147e7b;
const CREAM = 0xfff2d2;
const GOLD = 0xffbf28;
const STEEL = 0xb4c4c3;
const TAXI = 'boat-speedboat';

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

/**
 * A single painted-metal kit. Work near the origin to keep the trim and signs precise at the far docks.
 * u runs out along the pier, z runs south, y is measured from the top of the planks.
 */
function shelter(dock: FerryDock, out: number, centreZ: number) {
  const parts: THREE.BufferGeometry[] = [];
  const labels: SignPose[] = [];
  const put = (g: THREE.BufferGeometry, glow = 0) => {
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(glow), 1));
    parts.push(g);
  };
  const slab = (u: number, y: number, z: number, w: number, h: number, d: number, tint: number, glow = 0) =>
    put(box(w, h, d, u * out, y, z, tint), glow);
  const post = (u: number, y: number, z: number, radius: number, height: number, tint: number, glow = 0) =>
    put(paint(new THREE.CylinderGeometry(radius, radius, height, 10).translate(u * out, y, z), tint), glow);
  const face = (text: string, u: number, y: number, z: number, w: number, h: number, ink: number, back = false) => {
    labels.push({
      id: dock.id, kind: 'face', text, x: u * out, y, z, yaw: (back ? out : -out) * Math.PI / 2, w, h, paint: ink, glow: 1.25,
    });
  };

  // Fold the gangway and its yellow edge strips into the same draw as the booth.
  for (const b of ferryGangway(dock.deck[0])) {
    const panel = (g: THREE.BufferGeometry) => put(g.rotateZ(b.pitch).translate(b.x - dock.boarding[0].x, b.y, 0));
    panel(box(b.hx * 2, b.hy * 2, b.hz * 2, 0, 0, 0, 0x566973));
    for (const side of [-1, 1]) panel(box(b.hx * 2, 0.008, 0.08, 0, b.hy, side * (b.hz - 0.1), GOLD));
  }

  // Two spans of shallow standing-seam roof over the queues, supported only at the corners.
  const roof = dock.zone ? TEAL : 0x216488;
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const u = side * 1.57;
      const z = end * 3.83;
      post(u, 1.48, z, 0.076, 2.96, CREAM);
      post(u, 0.18, z, 0.104, 0.36, NAVY);
      post(u, 0.38, z, 0.088, 0.04, GOLD);
      post(u, 2.88, z, 0.128, 0.12, NAVY);
    }
    slab(side * 1.62, 2.94, 0, 0.16, 0.17, 8, CREAM);
    slab(side * 1.91, 3.04, 0, 0.08, 0.14, 8.28, NAVY);
    slab(side * 1.91, 2.975, 0, 0.085, 0.035, 8.28, GOLD);
    const pitch = -side * out * 0.14;
    const panel = (y: number, z: number, h: number, d: number, tint: number) =>
      put(paint(new THREE.BoxGeometry(1.96, h, d).rotateZ(pitch).translate(out * side * 0.96, y, z), tint));
    panel(3.20, 0, 0.09, 8.28, roof);
    for (let i = -8; i <= 8; i++) panel(3.26, i * 0.51, 0.035, 0.028, CREAM);
  }
  slab(0, 3.35, 0, 0.13, 0.095, 8.31, CREAM);

  // A roof sign for each approach. The smaller timetable faces the walk from shore.
  for (const side of [-1, 1]) {
    slab(side * 1.87, 3.35, 0, 0.11, 0.9, 3.84, CREAM);
    slab(side * 1.9, 3.35, 0, 0.09, 0.82, 3.75, NAVY);
    face('Water taxi', side * 1.96, 3.49, 0, 3.52, 0.55, CREAM, side > 0);
    face(side < 0 ? 'Every 10 min' : dock.name, side * 1.96, 3.10, 0, 3.46, 0.3, GOLD, side > 0);
  }

  // Ticket window against the seaward edge. A slatted apron, a shelf and a striped sun shade.
  const booth = ferryBooth(dock);
  const boothU = (booth.x - dock.boarding[0].x) * out;
  const bodyHeight = booth.height - 0.2;
  slab(boothU, bodyHeight / 2, 0, booth.width, bodyHeight, booth.depth, TEAL);
  slab(0.95, 1.44, 0, 0.06, 0.88, 1.32, CREAM);
  slab(0.91, 1.44, 0, 0.045, 0.79, 1.2, NAVY);
  slab(0.88, 1.46, 0, 0.04, 0.8, 0.038, STEEL);
  slab(0.8, 1, 0, 0.45, 0.065, 1.5, CREAM);
  for (let i = -4; i <= 4; i++) {
    slab(0.95, 0.5, i * 0.15, 0.045, 0.92, 0.034, 0x115961);
    slab(0.8, 1.96, i * 0.16, 0.49, 0.12, 0.16, i % 2 ? CREAM : GOLD);
  }
  slab(boothU - 0.04, booth.height - 0.14, 0, booth.width + 0.16, 0.28, booth.depth + 0.08, NAVY);
  face('Tickets', 0.836, 2.18, 0, 1.28, 0.24, CREAM);

  for (const [index, spot] of dock.boarding.entries()) {
    const z = spot.z - centreZ;
    const accent = index === 0 ? GOLD : 0x5ce7dc;
    // Place the board above its marked boarding circle. Each has its own pendant and light diffuser.
    slab(0.41, 2.55, z, 0.105, 0.74, 3.29, NAVY);
    slab(0.41, 2.20, z, 0.12, 0.048, 3.29, accent, 0.45);
    face('Ferry to', 0.345, 2.78, z, 2.8, 0.22, accent);
    face(spot.label.replace(/^Ferry to /, ''), 0.345, 2.46, z, 3.08, 0.43, CREAM);
    for (const k of [-1, 1]) post(0.41, 3.055, z + k * 1.35, 0.022, 0.32, STEEL);
    // Keep the pendants clear of the route lettering when seen along the walkway.
    const lampZ = z + Math.sign(z) * 0.95;
    post(-0.94, 2.99, lampZ, 0.03, 0.32, NAVY);
    post(-0.94, 2.85, lampZ, 0.24, 0.07, NAVY);
    post(-0.94, 2.79, lampZ, 0.20, 0.08, 0xffedc4, 2.2);
    put(paint(new THREE.RingGeometry(0.82, 0.90, 32).rotateX(-Math.PI / 2).translate(0, 0.009, z), accent), 0.36);
    // A chevron points to the boat, keeping the route colours distinct underfoot.
    for (const k of [-1, 1]) {
      put(paint(new THREE.BoxGeometry(0.095, 0.012, 0.46).rotateY(-k * out * 0.62).translate(0, 0.014, z + k * 0.165), accent), 0.36);
    }
    const end = Math.sign(z) * 3.27;
    post(1.95, 0.032, end, 0.16, 0.064, STEEL);
    post(1.95, 0.18, end, 0.09, 0.25, NAVY);
    post(1.95, 0.32, end, 0.15, 0.055, GOLD);
  }

  // The open north end. Match the rails and tread targets the swimmer's hands and feet use.
  const edge = dock.deck[1].north - centreZ;
  for (const side of [-1, 1]) {
    const rail = side * DOCK_LADDER_RAIL_HALF;
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rail, -0.05, edge + 0.15),
      new THREE.Vector3(rail, DOCK_LADDER_RAIL_Y, edge + 0.04),
      new THREE.Vector3(rail, DOCK_LADDER_RAIL_Y, edge - 0.18),
      new THREE.Vector3(rail, -0.02, edge - DOCK_LADDER_OUT),
      new THREE.Vector3(rail, WATER_LEVEL - DECK_TOP - 0.16, edge - DOCK_LADDER_OUT),
    ]);
    put(paint(new THREE.TubeGeometry(path, 14, 0.026, 6), STEEL));
  }
  for (const y of DOCK_LADDER_TREADS) slab(0, y - DECK_TOP, edge - DOCK_LADDER_OUT, DOCK_LADDER_RAIL_HALF * 2, 0.05, 0.19, STEEL);
  return { geometry: merged(parts), labels };
}

/** Bake the existing speedboat at LOD 1 into one draw. The GLB's positions are quantised, so
 * expand before applying its node transforms. The asset library keeps the originals. */
function taxiModel(scene: THREE.Object3D) {
  const parts: THREE.BufferGeometry[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const material = (Array.isArray(node.material) ? node.material[0] : node.material) as THREE.MeshStandardMaterial;
    const g = toFloatGeometry(node.geometry).applyMatrix4(node.matrixWorld);
    parts.push(paint(g.deleteAttribute('uv'), material.color.getHex()));
  });
  // A canvas sun top above the passenger seats, and polished supports inboard of the gunwales.
  const fitting = (g: THREE.BufferGeometry) => {
    parts.push(g.deleteAttribute('uv').toNonIndexed());
    g.dispose();
  };
  for (const x of [-1.02, 1.02]) {
    for (const z of [0.14, 3.12]) fitting(paint(new THREE.CylinderGeometry(0.026, 0.026, 1.56, 6).translate(x, 1.82, z), STEEL));
  }
  fitting(box(2.36, 0.1, 3.56, 0, 2.63, 1.63, GOLD));
  fitting(box(2.4, 0.07, 3.6, 0, 2.55, 1.63, NAVY));
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0.09 });
  // Paint the band on the hull surface itself. It follows the taper at the bow without a second skin.
  const y = positionGeometry.y;
  const band = step(0.73, y).sub(step(0.97, y));
  material.colorNode = mix(vertexColor().rgb, vec3(1, 0.56, 0.02), band);
  const taxi = new THREE.InstancedMesh(merged(parts), material, 1);
  taxi.name = 'ferry-taxi';
  taxi.receiveShadow = true;
  return taxi;
}

type Timber = { deck: THREE.Material; timber: THREE.Material };

/** Three timber/fender draws, one fixture draw, one face atlas, one moored speedboat. */
export function buildFerryView(dock: FerryDock, assets: Pick<AssetLibrary, 'has' | 'gltf'> | null = null, materials: Timber | null = null) {
  const group = new THREE.Group();
  group.name = 'ferry-' + dock.id;
  const head = dock.deck[1];
  const x = (head.west + head.east) / 2;
  const z = (head.north + head.south) / 2;
  const out = Math.sign(dock.berth.x - x);
  const timber = materials ?? {
    deck: new THREE.MeshStandardNodeMaterial({ color: 0xc8aa83, vertexColors: true }),
    timber: new THREE.MeshStandardNodeMaterial({ color: 0x946b46, vertexColors: true }),
  };
  // The walk overlaps the quay. Keep supports out of the pavement and away from the ladder.
  const keepPile = (px: number, pz: number) =>
    Math.hypot(px - x, pz - head.north) > 0.65 && (!dock.zone || !MIAMI_LANDS.some((land) => insideLand(land, px, pz)));
  const deck = buildDocks({ lands: dock.deck }, timber, dock.deck, undefined, keepPile);
  group.add(deck.group);
  const { geometry, labels } = shelter(dock, out, z);
  const night = uniform(0);
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.1 });
  material.emissiveNode = vertexColor().rgb.mul(attribute('glow', 'float')).mul(night);
  const kit = new THREE.Mesh(geometry, material);
  kit.name = 'ferry-shelter';
  kit.position.set(x, DECK_TOP, z);
  kit.receiveShadow = true;
  group.add(kit);
  const signs = new Signs(labels);
  signs.group.position.copy(kit.position);
  group.add(signs.group);

  let disposed = false;
  let taxi: ReturnType<typeof taxiModel> | undefined;
  if (assets?.has(TAXI)) {
    void assets.gltf(TAXI, 1).then(({ scene }) => {
      if (disposed) return;
      taxi = taxiModel(scene);
      taxi.position.set(dock.berth.x, SPEEDBOAT.keel, dock.berth.z);
      taxi.rotation.y = dock.berth.yaw;
      group.add(taxi);
    }).catch((error: unknown) => {
      if (!disposed) console.warn('Could not load water taxi', error);
    });
  }
  return {
    group,
    update(timeSeconds: number, darkness = 1): void {
      night.value = darkness;
      signs.setNight(darkness);
      if (taxi) taxi.position.y = SPEEDBOAT.keel + 0.05 * Math.sin(1.3 * timeSeconds);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      deck.dispose();
      signs.dispose();
      material.dispose();
      geometry.dispose();
      if (!materials) {
        timber.deck.dispose();
        timber.timber.dispose();
      }
      if (taxi) {
        taxi.dispose();
        taxi.geometry.dispose();
        taxi.material.dispose();
      }
      group.clear();
    },
  };
}
