import * as THREE from 'three/webgpu';
import { WALDORF_ID } from '@game/shared';
import { lummusMassing } from './lummus-massing';
import { ShaftStyle, type ShaftSkinPart } from './shaft-kit';

// Use the finished glass triangles themselves. Bias the depth test slightly
// so the film stays continuous at steep viewing angles from the Torch.
function charcoalFilm(skin: THREE.BufferGeometry, [start, count]: [number, number], night: { value: number }) {
  const indices = skin.index!;
  const position = skin.getAttribute('position');
  const look = skin.getAttribute('look');
  const vertices: number[] = [];
  for (let i = start; i < start + count; i++) {
    const v = indices.getX(i);
    if (look.getX(v) === ShaftStyle.Curtain) vertices.push(position.getX(v), position.getY(v), position.getZ(v));
  }
  const geometry = new THREE.BufferGeometry();
  const positionCount = vertices.length / 3;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.MeshBasicMaterial({
    // The warm absorption balances the blue sky already present in the reflective skin.
    color: 0x4f3912, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const film = new THREE.Mesh(geometry, material);
  film.name = 'waldorf-astoria:charcoal';
  film.matrixAutoUpdate = false;
  film.onBeforeRender = () => {
    material.opacity = 0.57 * (1 - night.value);
    geometry.setDrawRange(0, material.opacity > 0 ? positionCount : 0);
  };
  return film;
}

/** Downtown's Waldorf only. The district and its tile can arrive or leave in either order. */
export function waldorfGlass(root: THREE.Group, district: THREE.Group, night?: { value: number }): void {
  // Read the existing view-local blockout link without decoding another copy.
  const data = lummusMassing.get(root)?.data;
  const shafts = root.children.find(child => child.name === 'miami-shafts');
  if (!night || !data || !shafts) return;
  const b = data.ids.indexOf(WALDORF_ID);
  if (b < 0) return;
  const mount = ({ child }: { child: THREE.Object3D }) => {
    if (!(child instanceof THREE.Mesh) || child.userData.tile !== data.buildingTile[b]) return;
    const runs: ShaftSkinPart['runs'] | undefined = child.userData.runs;
    const run = runs?.get(b);
    if (!run) return;
    const film = charcoalFilm(child.geometry, run, night);
    child.add(film);
    const release = () => {
      child.removeEventListener('removed', release);
      district.removeEventListener('removed', release);
      film.removeFromParent();
      film.geometry.dispose();
      film.material.dispose();
    };
    child.addEventListener('removed', release);
    district.addEventListener('removed', release);
  };
  for (const child of shafts.children) mount({ child });
  shafts.addEventListener('childadded', mount);
  const stop = () => {
    shafts.removeEventListener('childadded', mount);
    district.removeEventListener('removed', stop);
  };
  district.addEventListener('removed', stop);
}
