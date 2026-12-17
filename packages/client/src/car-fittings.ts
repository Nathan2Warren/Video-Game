import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Parts } from './cockpit-parts';

export const RIM_RADIUS = 0.167;
export interface PanelMount {
  x: number; y: number; z: number; w: number; h: number; pitch: number; yaw: number;
}

export interface CabinModel {
  hub: THREE.Vector3;
  tilt: number;
  dash: THREE.BufferGeometry;
  screens: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
}

export function mount(g: THREE.BufferGeometry, panel: PanelMount): THREE.BufferGeometry {
  return g.rotateX(panel.pitch).rotateY(panel.yaw).translate(panel.x, panel.y, panel.z);
}

export function screens(cluster: PanelMount, radio: PanelMount, service?: PanelMount): THREE.BufferGeometry {
  const height = service ? 592 : 480;
  const panels = service ? [cluster, radio, service] : [cluster, radio];
  const panes = panels.map((panel, i) => {
    const g = new THREE.PlaneGeometry(panel.w, panel.h);
    const uv = g.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) uv.setY(j, 1 - (i * 240 + 1 + (1 - uv.getY(j)) * (i === 2 ? 110 : 238)) / height);
    return mount(g, panel);
  });
  const screen = mergeGeometries(panes);
  for (const pane of panes) pane.dispose();
  return screen;
}

/** Extruded cross sections facing the occupants, chamfered along the leading edge. */
export function mould(b: Parts, color: number, outline: [number, number][], z: number, depth: number, bevel = 0.004): void {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  b.add(new THREE.ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }), color, 0, 0, z - depth);
}

export function button(b: Parts, x: number, y: number, z: number, r: number, color: number): void {
  b.add(new THREE.CylinderGeometry(r, r, 0.012, r >= 0.025 ? 32 : 12), color, x, y, z, Math.PI / 2);
}

export function ring(b: Parts, x: number, y: number, z: number, r: number, tube: number, color: number): void {
  b.add(new THREE.TorusGeometry(r, tube, 6, 32), color, x, y, z);
}
