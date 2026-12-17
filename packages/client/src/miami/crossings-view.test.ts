import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { LeafPhase, LEAF_OPEN, toWorld, CITY_WITH_BASE, LANE_WIDTH, miamiGroundY, miamiToWorld, viaductDepth, VIADUCT_BARRIER_WIDTH } from '@game/shared';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { crossingBoxes, measuredY } from '@game/shared/miami-crossings-code';
import { stationAt, stationsOf, type Part } from './crossings-geometry';
import { drawsOf, laneLines, LANE_TAPER, paintedSpan, pierParts } from './crossings-dress';
import { CrossingsView, LAND_SAG } from './crossings-view';
import { provideCoast, provideCoastZone } from './coast';

const lands = CITY_WITH_BASE.lands;
const crossings = provideCoast();
const byId = (id: string) => crossings.filter((m) => m.data.id === id || m.crossing.id === id);

describe("Miami's crossings drawn (docs/MIAMI-ISLAND.md, MI4)", () => {
  it.each([false, true])('keeps the rendered interstate girders and pier caps above traffic, fine=%s (#1233)', (fine) => {
    // Street samples hit by the old boxes or the tips of the old hammerheads.
    // Packet metres and minimum headroom (BH13 in feet, or the 4.1 m floor).
    const probes = [
      [-6476.37, -1268.86, 4.1], // NW 1st Avenue
      [-5747.46, -1217.18, 4.1], // Biscayne Boulevard
      [-7042.39, -1084.82, 21.1 * 0.3048], // NW 11th Terrace
      [-6805.71, 1557.23, 14.1 * 0.3048], // SW 3rd Avenue
      [-6812.24, 1959.47, 24.9 * 0.3048], // SW 1st Avenue
      [-7330.74, -1824.41, 4.1], // NW 17th Street
      [-6795.27, 1946.3, 25.1 * 0.3048], // SW 1st Avenue
      [-6782.85, 1540.56, 15.1 * 0.3048], // SW 3rd Avenue
    ] as const;
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    const roads = crossings.filter((m) => ['i-95', 'i-395', 'macarthur'].includes(m.crossing.id));
    const view = new CrossingsView(roads, lands, { asphalt: mat, concrete: mat, grass: mat }, fine).buildAll();
    try {
      const solids = view.group.children.filter((o) => /^miami-crossings-(concrete|wet|road)-/.test(o.name));
      for (const [u, v, required] of probes) {
        const { x, z } = miamiToWorld(u, v);
        const ray = new THREE.Raycaster(new THREE.Vector3(x, miamiGroundY(x, z, field), z), new THREE.Vector3(0, 1, 0));
        const hit = ray.intersectObjects(solids, false)[0];
        expect(hit?.distance, [u, v].join(',')).toBeGreaterThanOrEqual(required);
      }
      // Looking along the narrower MacArthur box, the exposed 5 cm lip on
      // each sloping face of I-395 used to show daylight through the joint.
      for (const [id, facing] of [['i-395-wb', -1], ['i-395-eb', 1]] as const) {
        const m = byId(id)[0]!;
        const q = stationsOf(m, 0.05).at(facing === 1 ? -1 : 0)!;
        const y = q.h - (0.4 + viaductDepth(m.viaduct, q.s)) / 2;
        const toward = new THREE.Vector3(-q.rz * facing, 0, q.rx * facing);
        for (const side of [-1, 1]) {
          const u = side * (m.viaduct.width / 2 - 2 - 0.025);
          const origin = new THREE.Vector3(q.x + u * q.rx, y, q.z + u * q.rz).addScaledVector(toward, -0.1);
          const ray = new THREE.Raycaster(origin, toward, 0, 0.15);
          expect(ray.intersectObjects(solids, false)[0]?.distance, id).toBeCloseTo(0.1, 2);
        }
      }
    } finally {
      view.dispose();
      mat.dispose();
    }
  });

  it.each([false, true])('closes the concrete ends of both SW 2nd Avenue dividers, fine=%s (#1221)', (fine) => {
    const pair = byId('sw-2nd-ave-bridge');
    expect(pair).toHaveLength(2);
    const mat = new THREE.MeshStandardNodeMaterial();
    const view = new CrossingsView(pair, lands, { asphalt: mat, concrete: mat, grass: mat }, fine).buildAll();
    try {
      const concrete = view.group.children.filter((o) => o.name.startsWith('miami-crossings-concrete'));
      for (const m of pair) {
        const northbound = m.data.id.endsWith('-nb');
        const q = stationsOf(m, 0.05).at(northbound ? 0 : -1)!;
        const u = -m.viaduct.width / 2 + 0.1; // The divider is on the left in each direction.
        const dir = new THREE.Vector3(q.rz, 0, -q.rx).multiplyScalar(northbound ? 1 : -1);
        const end = new THREE.Vector3(q.x + q.rx * u, q.h + 0.4, q.z + q.rz * u);
        const ray = new THREE.Raycaster(end.sub(dir), dir, 0, 1.01);
        expect(ray.intersectObjects(concrete, false)[0]?.distance, m.data.id).toBeCloseTo(1, 2);
      }
    } finally {
      view.dispose();
      mat.dispose();
    }
  });

  it('finds each drawbridge at the crest of its measured deck', () => {
    const [brickell] = byId('brickell-ave-bridge');
    const draws = drawsOf(brickell!);
    expect(draws).toHaveLength(1);
    // The deck crests at about 160 m along (LiDAR): the leaves' joint is there.
    expect(Math.abs(draws[0]!.centre - 160)).toBeLessThan(5);
    expect(draws[0]!.leaf).toBe(brickell!.crossing.bascule!.leafM);
    for (const id of ['s-miami-ave-nb', 's-miami-ave-sb']) {
      const [m] = byId(id);
      const [d] = drawsOf(m!);
      // Within a leaf of the highest point of the deck.
      const top = Math.max(...m!.data.profile.map((p) => p[1]));
      expect(measuredY(m!.data, d!.centre)).toBeGreaterThan(measuredY(m!.data, 0) + 2);
      expect(top - m!.data.profile.find((p) => Math.abs(p[0] - d!.centre) <= 10)![1]).toBeLessThan(0.3);
    }
    // The Venetian's two draws, where its deck humps over the channels; its fixed spans are plain.
    const [venetian] = byId('venetian');
    expect(drawsOf(venetian!)).toHaveLength(2);
    expect(drawsOf(byId('macarthur-eb')[0]!)).toHaveLength(0);
  });

  it('stops two roads that run on into each other on one cut (regression: a see-through slit where MacArthur meets I-395)', () => {
    let joints = 0;
    for (const m of crossings) {
      const a = stationsOf(m, 0.05).at(-1)!;
      for (const o of crossings) {
        const b = stationsOf(o, 0.05)[0]!;
        if (o === m || Math.hypot(b.x - a.x, b.z - a.z) > 1) continue;
        joints++;
        // The same point and the same square across: the road, its barriers and its paint end edge to edge.
        expect(Math.hypot(b.x - a.x, b.z - a.z), `${m.data.id} into ${o.data.id}`).toBeLessThan(1e-6);
        expect(Math.hypot(b.rx - a.rx, b.rz - a.rz), `${m.data.id} into ${o.data.id}`).toBeLessThan(1e-6);
        expect(Math.abs(b.h - a.h), `${m.data.id} into ${o.data.id}`).toBeLessThan(0.01);
      }
    }
    expect(joints).toBe(2);
  });

  it('paints a causeway all the way from its first structure to its last, across the islands between', () => {
    const eb = crossings.find((m) => m.data.id === 'macarthur-eb')!;
    const span = paintedSpan(eb, stationsOf(eb, 0.05));
    // Watson Island (about 2,000 to 5,000 m, the road down on the island) is painted too; the downtown approach's end too.
    expect(span![0]).toBeLessThan(5);
    expect(span![1]).toBeGreaterThan(5600);
    // Where a crossing ends on a city street, the paint stops with its structure.
    const bab = crossings.find((m) => m.data.id === 'brickell-ave-bridge')!;
    const end = paintedSpan(bab, stationsOf(bab, 0.05))!;
    expect(end[1]).toBeLessThan(bab.viaduct.s[bab.viaduct.s.length - 1]! - 5);
  });

  it('keeps the edge lines on the pavement edge and tapers every lane added or dropped (regression: the edge line jumped a lane)', () => {
    for (const m of crossings) {
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      const first = laneLines(m, 0);
      let prev = first;
      for (let s = 0; s <= len; s += 2) {
        const at = laneLines(m, s);
        // The edge lines never move.
        expect(at.edges, `${m.data.id} at ${s}`).toEqual(first.edges);
        // No lane line beside an edge line.
        for (const u of at.dashed) expect(Math.min(...at.edges.map((e) => Math.abs(e - u))), `${m.data.id} at ${s}`).toBeGreaterThan(0.5);
        // Each line drifts at most 1 m in 40 along (a lane change's taper), never jumps.
        if (at.dashed.length === prev.dashed.length)
          at.dashed.forEach((u, i) => expect(Math.abs(u - prev.dashed[i]!), `${m.data.id} at ${s}`).toBeLessThan(2 / 40));
        else {
          // A line appears or goes only at the right edge line (merging), never mid-road.
          const [more, fewer] = at.dashed.length > prev.dashed.length ? [at, prev] : [prev, at];
          const extra = more.dashed.filter((u) => !fewer.dashed.some((v) => Math.abs(u - v) < 0.1));
          for (const u of extra) expect(Math.abs(u - more.edges[0]!), `${m.data.id} at ${s}`).toBeLessThan(0.8);
        }
        prev = at;
      }
    }
    // The MacArthur's widened west bridge has 4 lanes (3 lane lines), 3 beyond its tapers.
    const [eb] = byId('macarthur-eb');
    expect(laneLines(eb!, 1000).dashed).toHaveLength(3);
    expect(laneLines(eb!, 1428.7 + LANE_TAPER + 10).dashed).toHaveLength(2);
  });

  it('paints three one-way lanes on each South Miami Avenue prediction deck (#1228)', () => {
    const pair = byId('south-miami-ave-bridge');
    expect(pair).toHaveLength(2);
    for (const m of pair) {
      expect(provideCoastZone().viaducts).toContain(m.viaduct);
      for (const [a, b] of m.data.bridges) {
        const paint = laneLines(m, (a + b) / 2);
        expect(paint.centre).toEqual([]);
        expect(paint.dashed).toHaveLength(2);
        const lines = [paint.edges[1]!, ...paint.dashed, paint.edges[0]!];
        for (let i = 1; i < lines.length; i++) expect(lines[i]! - lines[i - 1]!).toBeCloseTo(LANE_WIDTH);
      }
    }
  });

  it('draws each pier on its collider, within a metre', () => {
    for (const m of crossings) {
      const cols = crossingBoxes(m).filter((b) => b.kind === 'pier');
      const parts: Part[] = [];
      pierParts(m, stationsOf(m, 0.05), lands, true, (_x, _z, b, p) => {
        if (b === 'wet') parts.push(...p);
      });
      for (const p of parts) {
        p.computeBoundingBox();
        const box = p.boundingBox!;
        const c = box.getCenter(new THREE.Vector3());
        const near = cols.reduce((best, b) => (Math.hypot(b.x - c.x, b.z - c.z) < Math.hypot(best.x - c.x, best.z - c.z) ? b : best));
        const reach = Math.hypot(near.sx, near.sz) / 2;
        expect(Math.hypot(near.x - c.x, near.z - c.z)).toBeLessThan(1);
        expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2).toBeLessThan(reach + 1);
        p.dispose();
      }
    }
  });

  it('can pause inside a single long carriageway and resume without losing geometry', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    const make = () => new CrossingsView(byId('macarthur-eb'), lands,
      { asphalt: material, concrete: material, grass: material, seawall: material }, true);
    const view = make();
    const whole = make().buildAll();
    try {
      const job = view.build();
      let steps = 0;
      while (!job.next().done && view.group.children.length === 0) steps++;
      expect(steps).toBeGreaterThan(1);
      while (!job.next().done);
      expect(view.triangles).toBeGreaterThan(0);
      expect(view.triangles).toBe(whole.triangles);
      expect(view.group.children.map((o) => o.name)).toEqual(whole.group.children.map((o) => o.name));
    } finally {
      view.dispose();
      whole.dispose();
      material.dispose();
    }
  });

  it('keeps a continuous strip inside both Brickell parapets, including across the moving leaves', () => {
    const pair = ['brickell-ave-bridge', 'brickell-ave-bridge-sb'].map((id) => byId(id)[0]!);
    const mat = new THREE.MeshStandardNodeMaterial();
    const view = new CrossingsView(pair, lands, { asphalt: mat, concrete: mat, grass: mat }, false).buildAll();
    try {
      const paint = view.group.children.filter((o) => o.name.startsWith('miami-crossings-paint'));
      for (const [i, m] of pair.entries()) {
        const st = stationsOf(m, 0.05, LAND_SAG);
        const inner = m.viaduct.width / 2 - VIADUCT_BARRIER_WIDTH;
        const lines = laneLines(m, 120);
        const lanes = [lines.edges[1]!, ...lines.dashed, lines.edges[0]!];
        expect(lanes.length - 1).toBe(i ? 2 : 3);
        for (let k = 1; k < lanes.length; k++) expect(lanes[k]! - lanes[k - 1]!).toBeGreaterThanOrEqual(2.9);
        expect(inner - lanes.at(-1)!).toBeGreaterThan(1.8);
        // Sample the actual merged meshes on both sides of the walking line. The deck itself is asphalt,
        // so a break shows up as no paint hit. Check the steel too, where the road has a darker grid.
        const colour = (s: number, u: number) => {
          const q = stationAt(st, s);
          const origin = new THREE.Vector3(q.x + q.rx * u, q.h + 1, q.z + q.rz * u);
          const hit = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0), 0, 2).intersectObjects(paint)[0];
          expect(hit, `${m.data.id} at ${s} across ${u}`).toBeDefined();
          return (hit!.object as THREE.Mesh).geometry.getAttribute('color').getX(hit!.face!.a);
        };
        for (let s = i ? 56 : 4.5; s < (i ? 248.3 : 262); s += 1) {
          colour(s, inner - 0.4);
          colour(s, inner - 1.4);
        }
        // Southern landings touch the edge of the asphalt beyond the ends of the barriers.
        colour(i ? 248 : 4.5, inner + 0.22);
        if (!i) {
          // The asphalt extends over the first three stripes on the SE 5th Street side.
          for (const s of [0.46, 1.66, 2.86]) {
            expect(colour(s, inner - 1.2)).toBeGreaterThan(colour(5, inner - 1.2));
            colour(s, inner + 0.22);
          }
        }
        const leaf = drawsOf(m)[0]!.centre + 5;
        expect(colour(leaf, inner - 0.9)).toBeGreaterThan(colour(leaf, 0));
      }
      const b = pair[0]!.draw!;
      const [x, z] = toWorld(b, 5, 0.5);
      const roadHit = () => new THREE.Raycaster(new THREE.Vector3(x, 25, z), new THREE.Vector3(0, -1, 0), 0, 20)
        .intersectObject(view.group, true)[0];
      expect(roadHit()).toBeDefined();
      view.updateDraw({ phase: LeafPhase.Open, since: 0 }, 120, LEAF_OPEN);
      view.group.updateMatrixWorld(true);
      expect(roadHit()).toBeUndefined();
      expect(view.group.getObjectByName('brickell-warning')!.visible).toBe(true);
      view.updateDraw({ phase: LeafPhase.Closed, since: 121 }, 121, 0);
      view.group.updateMatrixWorld(true);
      expect(roadHit()).toBeDefined();
    } finally {
      view.dispose();
      mat.dispose();
    }
  });

  it('faces both Rickenbacker signs, reflectors and stripes toward Brickell in one draw (#1231)', () => {
    const roads = byId('rickenbacker-stub');
    const kit = new THREE.MeshStandardNodeMaterial();
    const view = new CrossingsView(roads, lands, { asphalt: kit, concrete: kit, grass: kit }, false).buildAll();
    try {
      const panels = view.group.getObjectByName('miami-crossings-closures') as THREE.Mesh;
      expect(panels).toBeDefined();
      expect(roads).toHaveLength(2);
      for (const m of roads) {
        const wall = crossingBoxes(m).find((b) => b.kind === 'end')!;
        const from = m.data.ends[0] === 'closed' ? 1 : -1;
        const approach = new THREE.Vector3(Math.cos(wall.yaw), 0, Math.sin(wall.yaw)).multiplyScalar(from);
        const right = new THREE.Vector3(approach.z, 0, -approach.x);
        const top = new THREE.Vector3(wall.x, wall.y + wall.sy / 2, wall.z);
        // A ray from the road only hits the front of the sheet. Check each
        // feature against its own region of the atlas, including both edges.
        const hit = (across: number, up: number) => {
          const eye = top.clone().addScaledVector(approach, 10).addScaledVector(right, across);
          eye.y += up;
          return new THREE.Raycaster(eye, approach.clone().negate()).intersectObject(panels)[0]!;
        };
        const sign = hit(0, 1).uv!;
        expect(sign.x).toBeCloseTo(0.5);
        expect(sign.y).toBeGreaterThan(0.375);
        for (const side of [-1, 1]) {
          const button = hit(side * 1.65, 0.14).uv!;
          expect(button.x).toBeCloseTo(1 / 16); // centre of the first eighth of the sheet
          expect(button.y).toBeGreaterThan(0.25);
          expect(button.y).toBeLessThan(0.375);
          const stripe = hit(side * (wall.sz / 2 - 1), -0.26);
          expect(stripe.uv!.y).toBeLessThan(0.25);
          expect(stripe.distance).toBeCloseTo(10 - wall.sx / 2, 1);
        }
      }
    } finally {
      view.dispose();
      kit.dispose();
    }
  });

  it('builds every square in a bounded number of triangles, and frees it all', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    for (const [fine, cap] of [[false, 120_000], [true, 170_000]] as const) {
      const view = new CrossingsView(crossings, lands, { asphalt: mat(), concrete: mat(), grass: mat(), seawall: mat() }, fine).buildAll();
      const names = new Set<string>();
      view.group.traverse((o) => names.add(o.name.replace(/-[-\d]+,[-\d]+$/, '')));
      for (const n of ['road', 'concrete', 'wet', 'grass', 'paint']) expect(names.has(`miami-crossings-${n}`)).toBe(true);
      expect(view.triangles).toBeLessThan(cap);
      view.dispose();
      expect(view.triangles).toBe(0);
    }
  });

  it("draws the road over the ground's paving and the paint over the road (owner's causeway drive, 2026-12-15)", () => {
    // On land the ground is cut a centimetre under the road and drawn a centimetre up, so the two are coplanar: without
    // its own offset the asphalt lost to the paving in jagged patches along the MacArthur on Watson Island.
    const kit = new THREE.MeshStandardNodeMaterial();
    const view = new CrossingsView(byId('macarthur-wb'), lands, { asphalt: kit, concrete: kit, grass: kit, seawall: kit }, true).buildAll();
    try {
      const of = (name: string) => {
        let m: THREE.Material | undefined;
        view.group.traverse((o) => { if (!m && o.name.startsWith(`miami-crossings-${name}-`)) m = (o as THREE.Mesh).material as THREE.Material; });
        return m!;
      };
      const [road, paint] = [of('road'), of('paint')];
      expect(road).not.toBe(kit);
      expect(kit.polygonOffset).toBe(false);
      for (const m of [road, paint]) expect(m.polygonOffset).toBe(true);
      // The ground (miami-view.ts mottled) has none: the road must pull ahead of it, the paint further still.
      expect(road.polygonOffsetFactor).toBeLessThan(0);
      expect(road.polygonOffsetUnits).toBeLessThan(0);
      expect(paint.polygonOffsetFactor).toBeLessThan(road.polygonOffsetFactor);
      expect(paint.polygonOffsetUnits).toBeLessThan(road.polygonOffsetUnits);
    } finally {
      view.dispose();
      kit.dispose();
    }
  });
});
