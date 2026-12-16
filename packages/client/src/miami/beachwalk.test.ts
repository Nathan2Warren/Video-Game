import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { BEACHWALK_INSET, MiamiBlockoutView } from './miami-blockout-view';
import { curvedRows } from './smooth-outline';

const assets = resolve(import.meta.dirname, '../../../../assets/miami');
const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const walk = Array.from(data.streetKind.keys()).filter((i) => data.streetKind[i] === 2);

describe('Lummus Park and the Beachwalk to 17th Street', () => {
  it('keeps all six ways within 0.5 m and their full 5 or 6 m width through every bend without folding', () => {
    const streets = JSON.parse(readFileSync(resolve(assets, 'streets.json'), 'utf8')) as {
      items: { osm: string; name?: string; points: [number, number][] }[];
    };
    const ways = streets.items.filter((s) => s.name === 'Lummus Park Boardwalk' || s.osm === 'w150750994');
    expect(ways.map((w) => w.osm).sort()).toEqual(['w150749446', 'w150750994', 'w267807193', 'w293375998', 'w293376001', 'w293376003']);
    expect(walk).toHaveLength(ways.length);
    const { streetStart: start, streetWidth: width, streetXz: xz } = data;
    for (const { osm, points } of ways) {
      const trace = points.map(([x, z]) => miamiToWorld(x, z));
      const s = walk.find((i) => start[i + 1]! - start[i]! === trace.length && trace.every(({ x, z }, j) => {
        const k = 2 * (start[i]! + j);
        return Math.hypot(xz[k]! - x, xz[k + 1]! - z) < 0.08;
      }))!;
      const section = osm === 'w150750994' ? 6 : 5;
      expect(width[s], osm).toBe(section);
      const first = start[s]!;
      const last = start[s + 1]! - 1;
      for (let p = first; p < last; p++) {
        const rows = curvedRows(xz, p, first, last, width[s]! / 2, BEACHWALK_INSET);
        for (const [j, [a, b]] of rows.entries()) {
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(section, 5);
          if (j === 0 || j === rows.length - 1) {
            const node = trace[p - first + (j ? 1 : 0)]!;
            expect(Math.hypot((a[0] + b[0]) / 2 - node.x, (a[1] + b[1]) / 2 - node.z), osm).toBeLessThan(0.5);
          }
          if (!j) continue;
          // The ground cutter takes convex strips, including in the hairpin by 13th.
          const [l, r] = rows[j - 1]!;
          const ring = [l, r, b, a, l, r];
          for (let k = 0; k < 4; k++) {
            const [u, v, w] = [ring[k]!, ring[k + 1]!, ring[k + 2]!];
            expect((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]), osm).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('replaces the far paving with one edged path batch on the shipped ground near 10th', () => {
    const field = shippedGround(resolve(assets, 'ground'));
    const m = () => new THREE.MeshBasicNodeMaterial();
    const view = new MiamiBlockoutView(data, { asphalt: m(), paving: m(), grass: m(), sand: m(), massing: m() }, field);
    const paths = () => view.group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.name === 'miami-paths');
    // Across a straight run clear of the side paths. Test the live indices, including the hidden far run.
    const a = miamiToWorld(203.3, -675.64);
    const b = miamiToWorld(208.56, -668.05);
    const [cx, cz] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
    const normal = new THREE.Vector2(a.z - b.z, b.x - a.x).normalize();
    const check = (near: boolean): void => {
      for (const offset of [-2.6, -2.4, -2.1, 0, 2.1, 2.4, 2.6]) {
        const [x, z] = [cx + offset * normal.x, cz + offset * normal.y];
        const ground = miamiGroundY(x, z, field);
        const ray = new THREE.Raycaster(new THREE.Vector3(x, ground + 1, z), new THREE.Vector3(0, -1, 0));
        const hits = ray.intersectObjects(paths(), false);
        expect(hits, String(offset)).toHaveLength(Math.abs(offset) < 2.5 ? 1 : 0);
        if (!near || !hits.length) continue;
        const { point, face, object } = hits[0]!;
        const edge = Math.abs(offset) > 2.28;
        expect(point.y - ground).toBeCloseTo(edge ? 0.032 : 0.035, 3);
        const g = (object as THREE.Mesh).geometry;
        expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
        expect(g.getAttribute('color').getX(face!.a) < 1).toBe(edge);
      }
    };
    view.update(cx + 250, cz, Infinity, 320);
    check(false);
    const edged = () => paths().filter((o) => o.geometry.hasAttribute('color'));
    for (let i = 0; i < 80 && !edged().length; i++) view.update(cx, cz, Infinity, 320);
    expect(edged()).toHaveLength(1);
    check(true);
    view.dispose();
  });
});
