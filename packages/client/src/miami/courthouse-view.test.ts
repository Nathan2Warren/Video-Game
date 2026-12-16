import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import type { MassingSink } from './freedom-tower';
import { courthouseView } from './courthouse-view';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf('dt-w294683600');
const start = d.buildingPrism[b]!;
const base = 3.2;

function build() {
  const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  const details = courthouseView(out, d, b, base, float(1));
  const stone = new THREE.BufferGeometry();
  stone.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  stone.setIndex(out.idx);
  const wall = new THREE.Mesh(stone, new THREE.MeshBasicMaterial());
  const meshes = [wall, ...details];
  const cleanup = () => {
    for (const m of meshes) {
      m.material.dispose();
      m.geometry.dispose();
    }
  };
  return { out, meshes, details, cleanup };
}

it('retains the single extra draw, the measured silhouette and a static per-vertex crest gradient', () => {
  const { out, details, meshes, cleanup } = build();
  try {
    expect(out.pos.length).toBe(out.nrm.length);
    expect(out.pos.length).toBe(out.col.length);
    expect(details).toHaveLength(1);
    const detail = details[0]!;
    expect((detail.material as THREE.MeshStandardNodeMaterial).emissiveNode).toBeTruthy();
    const pos = detail.geometry.getAttribute('position');
    const ink = detail.geometry.getAttribute('emission');
    let peak = 0, gradients = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) - base;
      peak = Math.max(peak, y);
      if (i && y > 87.55 && pos.getY(i) > pos.getY(i - 1) && ink.getX(i) < ink.getX(i - 1)) gradients++;
    }
    expect(gradients).toBeGreaterThan(60);
    expect(peak).toBeCloseTo(102.4, 3);
    const tops = Array.from(d.prismTop.slice(start, start + 23));
    for (const y of [14.7, 79.6, 81.1, 87.5, 89.45, 96.67, 102.4]) expect(tops.some(t => Math.abs(y - t) < 0.051)).toBe(true);
    expect(tops.slice(7, 21)).toHaveLength(14);
    for (let k = 7; k <= 22; k++) {
      expect(d.prismBottom[start + k]!).toBe(tops[k - 1]);
      expect(tops[k]!).toBeGreaterThan(tops[k - 1]!);
    }
    let triangles = 0;
    for (const { geometry } of meshes) {
      const positions = geometry.getAttribute('position');
      expect(positions.array.every(Number.isFinite)).toBe(true);
      expect(geometry.index!.array.every(i => i < positions.count)).toBe(true);
      triangles += geometry.index!.count / 3;
    }
    expect(triangles).toBeLessThan(11_000);
  } finally {
    cleanup();
  }
});

it('puts the cap, stepped roof, landings and each stair surface at the actual collider height', () => {
  const { meshes, cleanup } = build();
  try {
    for (let p = start + 6; p < d.buildingPrism[b + 1]!; p++) {
      const ring = prismRings(d, p)[0]!;
      const mid = (i: 0 | 1) => ring.reduce((s, q) => s + q[i], 0) / ring.length;
      const x = mid(0);
      // The south face of each receding course has a clear horizontal tread.
      const z = p < start + 22 ? Math.max(...ring.map(q => q[1])) - 0.47 : mid(1);
      const y = d.prismTop[p]!;
      const ray = new THREE.Raycaster(new THREE.Vector3(x, y + base + 0.1, z), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObjects(meshes)[0]?.point.y, 'surface ' + (p - start)).toBeCloseTo(base + y, 3);
    }
  } finally {
    cleanup();
  }
});

it('builds the courthouse with a partial DOM that has no canvas context', () => {
  vi.stubGlobal('document', { createElement: () => ({}) });
  try {
    const { details, cleanup } = build();
    try {
      expect(details).toHaveLength(1);
    } finally {
      cleanup();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
