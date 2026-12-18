import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiBaseY, MIAMI_GROUND_FIELD, miamiToWorld } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { prismRings } from '@game/shared/miami-blockout-code';
import { CANOPY_OVER_PODIUM_M, CANOPY_SHAFT_SHARE, edgeFrames, LOBBY_GLASS_MIN_M, offsetRing, pointInRing, shaftStarts, type TowerEntry } from '@game/shared/miami-towers';
import { MiamiBlockoutView } from './miami-blockout-view';
import { CORE_IN, GlassStyle, PODIUM_SLOTS, PodiumBuilder, podiumStyle, SIGN_LETTER_M, type PodiumPart } from './podium-kit';
import { PodiumView, poolStamps, type PodiumContext } from './podium-view';

/** The towers as they ship: the tower tables' source (tests may read it; game code reads the built tables by id). */
const MIAMI_TOWERS = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] }).towers;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const index = new Map(d.ids.map((id, b) => [id, b]));
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });
const ctx = (tier: PodiumContext['tier'] = 'low', detail?: PodiumContext['detail']): PodiumContext => ({ kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) }, tier, ...(detail ? { detail } : {}) });
const entryOf = (key: string) => MIAMI_TOWERS.find((e) => e.key === key)!;
const brickell = miamiToWorld(-5900, 1000);

/** The blockout and the podiums wired as MiamiView wires them. */
function wired(tier: PodiumContext['tier'] = 'low', detail?: PodiumContext['detail']) {
  const blockout = new MiamiBlockoutView(d, materials());
  const podiums = new PodiumView(d, ctx(tier, detail), MIAMI_GROUND_FIELD, { entries: MIAMI_TOWERS, canvas: false, restale: (tile) => blockout.rebuild(tile) });
  blockout.setTakeover(podiums);
  return { blockout, podiums };
}

/** The lowest and highest y of building `b`'s triangles in its tile's massing (null: none drawn). */
function massingSpan(blockout: MiamiBlockoutView, b: number): [number, number] | null {
  const run = blockout.massingRun(b);
  if (!run || !run[1]) return null;
  const mesh = (blockout.group.children as THREE.Mesh[]).find((m) => m.name === 'miami-massing' && m.userData.tile === d.buildingTile[b]);
  const [pos, idx] = [mesh!.geometry.getAttribute('position'), mesh!.geometry.index!];
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = run[0]; i < run[0] + run[1]; i++) {
    const y = pos.getY(idx.getX(i));
    [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
  }
  return [lo, hi];
}

/** The lowest and highest y of building `b`'s triangles in its tile's shaft skin (null: none). */
function skinSpan(podiums: PodiumView, b: number): [number, number] | null {
  const mesh = (podiums.shafts.group.children as THREE.Mesh[]).find((m) => m.name === 'miami-shafts:skin' && m.userData.tile === d.buildingTile[b]);
  const run = (mesh?.userData.runs as Map<number, [number, number]> | undefined)?.get(b);
  if (!mesh || !run) return null;
  const [pos, idx] = [mesh.geometry.getAttribute('position'), mesh.geometry.index!];
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = run[0]; i < run[0] + run[1]; i++) {
    const y = pos.getY(idx.getX(i));
    [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
  }
  return [lo, hi];
}

describe("real Miami's tower podiums (MI8, #1422)", () => {
  it('builds every tower podium through the kit: at most four meshes a tile (one a material), five vertex buffers each', () => {
    const { blockout, podiums } = wired();
    blockout.buildAll();
    podiums.buildAll();
    expect(podiums.pending).toBe(0);
    expect(podiums.counts.towers).toBe(MIAMI_TOWERS.length);
    expect(podiums.counts.podiums).toBe(MIAMI_TOWERS.length);
    const perTile = new Map<number, string[]>();
    podiums.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // WebGPU's limit is eight vertex buffers a mesh.
      expect(Object.keys(m.geometry.attributes).sort()).toEqual(['color', 'look', 'normal', 'position', 'uv']);
      const tile = m.userData.tile as number;
      perTile.set(tile, [...(perTile.get(tile) ?? []), m.name]);
    });
    expect(perTile.size).toBe(podiums.counts.tiles);
    for (const names of perTile.values()) {
      expect(names.length).toBeLessThanOrEqual(4);
      expect(new Set(names).size).toBe(names.length);
    }
    expect(podiums.counts.draws).toBe([...perTile.values()].reduce((n, names) => n + names.length, 0));
    // A podium is at most its four slots' draws (#1422 AC7), and no podium is drawn by a mesh of its own.
    for (const s of podiums.stats.values()) expect(PODIUM_SLOTS.filter((k) => s.triangles[k] > 0).length).toBeLessThanOrEqual(4);
    // Night is emissive: nothing here is a light (#1422 AC8).
    podiums.group.traverse((o) => expect((o as THREE.Light).isLight ?? false).toBe(false));
    // Low's whole-Miami podium geometry: every tower in the blockout, under 400k triangles (the massing's own are under 400k).
    expect(podiums.counts.triangles).toBeLessThan(400_000);
    podiums.dispose();
    blockout.dispose();
  });

  it('takes its prisms over from the massing in the frame its meshes join: never both, never neither, the shaft from the podium roof', () => {
    const { blockout, podiums } = wired();
    const panorama = index.get(entryOf('panorama-tower').id)!;
    const oneBrickell = MIAMI_TOWERS.find((e) => e.podium.tiers[0]!.basis === 'lobby')!;
    const lobby = index.get(oneBrickell.id)!;
    const tile = d.buildingTile[panorama]!;
    const base = miamiBaseY(d, panorama, MIAMI_GROUND_FIELD);
    // The massing first, whole: the podium's prism from the ground, and no podium yet.
    blockout.update(brickell.x, brickell.z, Infinity, 1200);
    while (blockout.pending) blockout.update(brickell.x, brickell.z, Infinity, 1200);
    expect(blockout.has(tile)).toBe(true);
    const whole = blockout.massingTriangles(panorama);
    expect(massingSpan(blockout, panorama)![0]).toBeLessThan(base);
    expect(podiums.stats.has(panorama)).toBe(false);
    expect(podiums.prism(panorama, 0)).toBeUndefined();
    expect(podiums.counts.draws).toBe(0);
    // Nothing is taken until the materials' shaders are built (no compile here: at once).
    podiums.activate();
    const massingMeshes = () => (blockout.group.children as THREE.Mesh[]).filter((m) => m.name === 'miami-massing' && m.userData.tile === tile);
    const before = massingMeshes();
    expect(before.length).toBe(1);
    const freed = vi.spyOn(before[0]!.geometry, 'dispose');
    // A building at a time: until the tile's podiums are whole the massing draws on, untouched.
    let steps = 0;
    while (podiums.pending && !podiums.stats.has(panorama)) {
      podiums.update(brickell.x, brickell.z, 0);
      steps++;
    }
    while (podiums.pending) podiums.update(brickell.x, brickell.z, 0);
    expect(steps).toBeGreaterThan(0);
    // Whole: the massing was merged again without the podium (its old mesh freed, one mesh still), and the podium is drawn.
    expect(freed).toHaveBeenCalled();
    expect(massingMeshes().length).toBe(1);
    expect(massingMeshes()[0]).not.toBe(before[0]);
    expect(podiums.prism(panorama, 0)).toBeNull();
    const entry = entryOf('panorama-tower');
    const top = entry.podium.tiers[0]!.y1;
    // The massing draws nothing of Panorama now: its podium and its shaft are both the kit's (#1385), and the shaft's
    // skin starts at the podium's roof, where the massing's own wall did.
    expect(blockout.massingTriangles(panorama)).toBe(0);
    expect(whole).toBeGreaterThan(0);
    expect(massingSpan(blockout, panorama)).toBeNull();
    for (const [k] of shaftStarts(entry)) expect(podiums.prism(panorama, k)).toBeNull();
    expect(skinSpan(podiums, panorama)![0]).toBeCloseTo(base + top, 3);
    // The podium's walls stop where the shaft starts.
    const wall = (podiums.group.children as THREE.Mesh[]).find((m) => m.name === 'miami-podiums:wall' && m.userData.tile === tile)!;
    expect(wall).toBeDefined();
    // A tower with no podium in the data: the kit takes its foot, and its shaft's skin starts at the lobby base's top.
    const lobbyBase = miamiBaseY(d, lobby, MIAMI_GROUND_FIELD);
    expect(podiums.prism(lobby, 0)).toBeNull();
    expect(massingSpan(blockout, lobby)).toBeNull();
    expect(skinSpan(podiums, lobby)![0]).toBeCloseTo(lobbyBase + oneBrickell.podium.tiers[0]!.y1, 3);
    // Every tower in a built tile is either the massing's or the kit's, prism by prism.
    for (const e of MIAMI_TOWERS) {
      const b = index.get(e.id)!;
      if (!blockout.has(d.buildingTile[b]!)) continue;
      expect(podiums.stats.has(b), e.id).toBe(true);
      const first = d.buildingPrism[b]!;
      const taken = new Set([...e.podium.tiers.flatMap((t) => [t.prism, ...(t.also ?? [])]), ...shaftStarts(e).map(([k]) => k)]);
      for (const k of taken) expect(podiums.prism(b, k), `${e.id} prism ${k}`).toBeNull();
      const span = massingSpan(blockout, b);
      const kept = d.buildingPrism[b + 1]! - first - taken.size;
      expect(span === null, e.id).toBe(kept === 0);
    }
    podiums.dispose();
    blockout.dispose();
  });

  it('streams both Vizcayne shafts from one terrace without duplicate massing on return', () => {
    const { blockout, podiums } = wired();
    const entry = entryOf('vizcayne-north-tower'), b = index.get(entry.id)!;
    const base = miamiBaseY(d, b, MIAMI_GROUND_FIELD);
    const here = miamiToWorld(-5690.63, -221.71);
    const move = ({ x, z }: { x: number; z: number }) => {
      do {
        blockout.update(x, z, Infinity, 1000);
        podiums.update(x, z, Infinity);
      } while (blockout.pending || podiums.pending);
    };
    podiums.activate();
    for (let visit = 0; visit < 2; visit++) {
      move(here);
      expect(massingSpan(blockout, b)).toBeNull();
      expect(podiums.stats.get(b)?.tierTops).toEqual([37.4, 42.4, 42.4]);
      expect(podiums.shafts.stats.get(b)?.shafts).toHaveLength(2);
      const [foot, top] = skinSpan(podiums, b)!;
      expect(foot).toBeCloseTo(base + entry.podium.tiers[0]!.y1, 3);
      expect(Math.abs(top - base - 168.32)).toBeLessThan(0.1);
      move(miamiToWorld(80, -335));
      expect(blockout.has(d.buildingTile[b]!)).toBe(false);
      expect(podiums.stats.has(b)).toBe(false);
      expect(podiums.shafts.has(b)).toBe(false);
    }
    podiums.dispose();
    blockout.dispose();
  });

  it('frees a tile\'s podiums with its massing, builds them again on return, and frees everything on dispose', () => {
    const ranges: THREE.Object3D[] = [];
    const { blockout, podiums } = wired('low', { add: (o) => ranges.push(o), remove: (o) => ranges.splice(ranges.indexOf(o), 1) });
    expect(ranges).toEqual([podiums.detail]);
    const near = (x: number, z: number) => {
      do {
        blockout.update(x, z, Infinity, 1000);
        podiums.update(x, z, Infinity);
      } while (blockout.pending || podiums.pending);
    };
    podiums.activate();
    near(brickell.x, brickell.z);
    const here = { ...podiums.counts };
    expect(here.podiums).toBeGreaterThan(40);
    expect(here.tiles).toBeGreaterThan(5);
    const meshes: THREE.Mesh[] = [];
    podiums.group.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
    expect(meshes.length).toBe(here.draws);
    const freed = meshes.map((m) => vi.spyOn(m.geometry, 'dispose'));
    // Ocean Drive, 6 km off: Brickell's tiles are freed, and their podiums with them.
    const ocean = miamiToWorld(80, -335);
    near(ocean.x, ocean.z);
    for (const f of freed) expect(f).toHaveBeenCalledTimes(1);
    for (const m of meshes) expect(m.parent).toBeNull();
    expect(podiums.counts.podiums).toBeLessThan(here.podiums);
    expect([...podiums.stats.keys()].every((b) => blockout.has(d.buildingTile[b]!))).toBe(true);
    // Back: built again, the same.
    near(brickell.x, brickell.z);
    expect({ ...podiums.counts }).toEqual(here);
    const again: THREE.Mesh[] = [];
    podiums.group.traverse((o) => void ((o as THREE.Mesh).isMesh && again.push(o as THREE.Mesh)));
    const freedAgain = again.map((m) => vi.spyOn(m.geometry, 'dispose'));
    podiums.dispose();
    for (const f of freedAgain) expect(f).toHaveBeenCalledTimes(1);
    expect(podiums.group.parent).toBeNull();
    expect(podiums.counts).toMatchObject({ podiums: 0, tiles: 0, triangles: 0, draws: 0 });
    expect(ranges).toEqual([]);
    blockout.dispose();
  });

  it('leaves a building cut into chunks out of the podiums too, and puts it back at its rebuild', () => {
    const { blockout, podiums } = wired();
    const b = index.get(entryOf('four-seasons').id)!;
    const tile = d.buildingTile[b]!;
    podiums.activate();
    do {
      blockout.update(brickell.x, brickell.z, Infinity, 1500);
      podiums.update(brickell.x, brickell.z, Infinity);
    } while (blockout.pending || podiums.pending);
    const drawn = () => {
      let n = 0;
      podiums.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.tile !== tile) return;
        const live = m.geometry.index!.array;
        for (let i = 0; i < live.length; i += 3) if (live[i] !== live[i + 1] || live[i + 1] !== live[i + 2]) n++;
      });
      return n;
    };
    const whole = drawn();
    const s = podiums.stats.get(b)!;
    const own = PODIUM_SLOTS.reduce((n, k) => n + s.triangles[k], 0);
    expect(own).toBeGreaterThan(500);
    blockout.setCut(b, true);
    expect(drawn()).toBe(whole - own);
    expect(blockout.massingTriangles(b)).toBe(0);
    blockout.setCut(b, false);
    expect(drawn()).toBe(whole);
    // Cut while its tile is away: built without it.
    const ocean = miamiToWorld(80, -335);
    blockout.setCut(b, true);
    const go = (x: number, z: number) => {
      do {
        blockout.update(x, z, Infinity, 1500);
        podiums.update(x, z, Infinity);
      } while (blockout.pending || podiums.pending);
    };
    go(ocean.x, ocean.z);
    expect(blockout.has(tile)).toBe(false);
    go(brickell.x, brickell.z);
    expect(drawn()).toBe(whole - own);
    blockout.setCut(b, false);
    expect(drawn()).toBe(whole);
    podiums.dispose();
    blockout.dispose();
  });

  it('builds what the records say: tier decks at their heights, lobby glazing at least 6 m, canopies under the towers (PKT-VIS-14)', () => {
    const builder = new PodiumBuilder({ coarse: true });
    let lobbies = 0;
    const short = new Set<string>();
    for (const e of MIAMI_TOWERS) {
      const b = index.get(e.id)!;
      const s = builder.add(d, b, e, 0);
      expect(s.tierTops, e.id).toEqual(e.podium.tiers.map((t) => t.y1));
      // AC5: glazing of at least 6 m at grade on every lobby front of a tower whose ground floor is a lobby.
      if (/lobby/i.test(e.podium.use ?? '')) {
        const fronts = s.lobbyGlass.filter((g) => g.role === 'L' || g.role === 'G');
        if (/[LG]/.test(e.podium.tiers.filter((t) => t.y0 === 0).map((t) => t.faces).join(''))) {
          expect(fronts.length, e.id).toBeGreaterThan(0);
          lobbies++;
        }
        for (const g of fronts) {
          expect(g.y0, e.id).toBeLessThan(0.5);
          if (g.y1 - g.y0 < LOBBY_GLASS_MIN_M) short.add(e.key ?? e.id);
        }
      }
      // AC4, on what was built: every canopy's highest point.
      const podiumTop = Math.max(...e.podium.tiers.filter((t) => !t.canopy).map((t) => t.y1));
      for (const top of s.canopyTops) {
        expect(top, e.id).toBeLessThanOrEqual(CANOPY_SHAFT_SHARE * e.podium.shaftM);
        expect(top, e.id).toBeLessThanOrEqual(podiumTop + CANOPY_OVER_PODIUM_M);
      }
    }
    expect(lobbies).toBeGreaterThan(20);
    // The one lobby front under 6 m of glass: Avant at Met Square's ground tier is a measured 5.1 m (LiDAR), and the
    // measured roof wins (AC1). Listed in docs/miami/approximations.md.
    expect([...short]).toEqual(['avant-at-met-square']);
    // Brickell City Centre: its Climate Ribbon and retail front stay under 62.4 m (0.4 of EAST's 156.06 m).
    const bcc = entryOf('brickell-city-centre');
    expect(bcc.podium.shaftM).toBeCloseTo(156.06, 2);
    const s = new PodiumBuilder({ coarse: true }).add(d, index.get(bcc.id)!, bcc, 0);
    expect(s.canopyTops.length).toBeGreaterThan(0);
    expect(Math.max(...s.canopyTops)).toBeLessThan(62.4);
  });

  it('keeps a podium light: the five reference podiums and the heaviest, on Low and on Medium', () => {
    const stamps = poolStamps();
    expect(stamps.lounger.index.length / 3).toBeLessThan(100);
    for (const [coarse, cap] of [[true, 7_000], [false, 8_000]] as const) {
      let worst = 0;
      for (const e of MIAMI_TOWERS) {
        const builder = new PodiumBuilder({ coarse, ...stamps });
        const s = builder.add(d, index.get(e.id)!, e, 0);
        const total = PODIUM_SLOTS.reduce((n, k) => n + s.triangles[k], 0);
        worst = Math.max(worst, total);
        expect(total, `${e.key ?? e.id} ${coarse ? 'low' : 'medium'}`).toBeLessThan(cap);
        for (const p of builder.finish().values()) expect(p.position.length / 3).toBe(p.look.length / 4);
      }
      expect(worst).toBeGreaterThan(1000);
    }
  });

  // ---- the review's findings (PR #1834) ----

  /** The nearest hit of a ray on a part's triangles (either side of them), or Infinity. */
  function cast(parts: Iterable<PodiumPart>, o: readonly [number, number, number], dir: readonly [number, number, number]): number {
    let best = Infinity;
    for (const p of parts) {
      const [pos, idx] = [p.position, p.index];
      for (let i = 0; i < idx.length; i += 3) {
        const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
        const [e1x, e1y, e1z] = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!];
        const [e2x, e2y, e2z] = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
        const [px, py, pz] = [dir[1] * e2z - dir[2] * e2y, dir[2] * e2x - dir[0] * e2z, dir[0] * e2y - dir[1] * e2x];
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const [tx, ty, tz] = [o[0] - pos[a]!, o[1] - pos[a + 1]!, o[2] - pos[a + 2]!];
        const u = (tx * px + ty * py + tz * pz) / det;
        if (u < 0 || u > 1) continue;
        const [qx, qy, qz] = [ty * e1z - tz * e1y, tz * e1x - tx * e1z, tx * e1y - ty * e1x];
        const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (t > 1e-4 && t < best) best = t;
      }
    }
    return best;
  }

  const built = (key: string, opts: ConstructorParameters<typeof PodiumBuilder>[0] = { coarse: true }) => {
    const e = MIAMI_TOWERS.find((t) => t.key === key || t.id === key)!;
    const b = index.get(e.id)!;
    const builder = new PodiumBuilder(opts);
    const stats = builder.add(d, b, e, 0);
    return { e, b, stats, parts: builder.finish(), rings: (k: number) => prismRings(d, d.buildingPrism[b]! + k) as [number, number][][] };
  };

  it('shows no sky through a corner: looking in at every corner of every tier, convex or concave, nothing lets a ray past the line of the core wall', () => {
    // Keep the original one-in-eight sample by id. Inserting the Knight
    // Center garage in the sorted table would drop every later sample.
    const keys = [
      'panorama-tower', 'brickell-city-centre', 'four-seasons', 'miamicentral', 'dt-r6719022',
      'miami-tower', 'dt-w300232869',
      'bk-r14861543', 'bk-w117631360', 'bk-w1363671582', 'bk-w255188209', 'bk-w299469144', 'bk-w300204849',
      'bk-w300211769', 'bk-w300246054', 'bk-w300486578', 'bk-w300510113', 'bk-w300757100', 'bk-w301776791',
      'bk-w301823539', 'bk-w400594464', 'bk-w435532183', 'bk-w436126957', 'bk-w483321589', 'bk-w708556106',
      'bk-w933174532', 'bk-w954745216', 'dt-w1198194479', 'dt-w300232868', 'dt-w376446921', 'dt-w435576934',
      'dt-w435845688', 'dt-w436126818', 'dt-w463472254', 'dt-w467880483', 'dt-w467885115', 'dt-w467891269',
      'dt-w468023478', 'dt-w617152577', 'dt-w919062007', 'dt-w992535952', 'dt-w995059976', 'ot-w119562630',
      'sb-w262990034', 'sp-w117915438',
    ];
    let [corners, concave, rays] = [0, 0, 0];
    /** How far inside an outline a point is (0: outside it). */
    const depth = (ring: readonly (readonly [number, number])[], x: number, z: number): number => {
      if (!pointInRing(ring, x, z)) return 0;
      let best = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const [[ax, az], [bx, bz]] = [ring[i]!, ring[(i + 1) % ring.length]!];
        const [ex, ez] = [bx - ax, bz - az];
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
      }
      return best;
    };
    for (const key of keys) {
      const { e, parts, rings } = built(key);
      const solid = [parts.get('wall')!, ...(parts.get('glass') ? [parts.get('glass')!] : [])];
      e.podium.tiers.forEach((t, ti) => {
        if (t.canopy) return;
        const ring = rings(t.prism)[0]!;
        const frames = edgeFrames(ring);
        const n = ring.length;
        for (let i = 0; i < n; i++) {
          const [a, b] = [frames[(i + n - 1) % n]!, frames[i]!];
          if (a.len < 1 || b.len < 1) continue;
          let [mx, mz] = [a.nx + b.nx, a.nz + b.nz];
          const m = Math.hypot(mx, mz);
          // A fold back on itself has no outside to look in from.
          if (m < 0.5) continue;
          [mx, mz] = [mx / m, mz / m];
          const turn = a.dx * b.dz - a.dz * b.dx;
          if (Math.abs(turn) < 0.1) continue;
          const [x, z] = ring[i]!;
          const out = 1.2;
          // Not from inside another part of the same outline (a deep notch).
          if (pointInRing(ring, x + mx * out, z + mz * out)) continue;
          corners++;
          if (pointInRing(ring, x + mx * 0.05 + b.dx * 0.05, z + mz * 0.05 + b.dz * 0.05) === false && pointInRing(ring, x - mx * 0.2, z - mz * 0.2) && a.nx * b.dx + a.nz * b.dz > 0) concave++;
          // A garage's way in is a throat five metres deep: on a short face it is at the corner.
          if ([i, (i + n - 1) % n].some((k) => t.faces[k] === 'P' && frames[k]!.len < 25)) continue;
          const lo = t.y0 > 0 ? t.y0 : 0;
          for (const y of [lo + 0.9, (lo + t.y1) / 2, t.y1 - 0.4]) {
            if (y <= lo || y >= t.y1) continue;
            for (const yaw of [-0.3, 0, 0.3]) {
              const [dx, dz] = [-mx * Math.cos(yaw) + mz * Math.sin(yaw), -mz * Math.cos(yaw) - mx * Math.sin(yaw)];
              const [ox, oz] = [x + mx * out, z + mz * out];
              // How far the ray goes before it is deeper inside the outline than the core wall stands (its mitre at
              // a concave right angle is 1.41 times its inset from the corner): it must be stopped by then, by a
              // pier, glass, a screen, or the core behind them.
              let deep = Infinity;
              for (let q = 0.05; q < 14 && deep === Infinity; q += 0.05) if (depth(ring, ox + dx * q, oz + dz * q) > CORE_IN * 1.5 + 0.15) deep = q;
              if (deep === Infinity) continue;
              rays++;
              const hit = cast(solid, [ox, y, oz], [dx, 0, dz]);
              expect(hit, `${e.key ?? e.id} tier ${ti} corner ${i} at ${y.toFixed(1)} m, yaw ${yaw}`).toBeLessThan(deep);
            }
          }
        }
      });
    }
    expect(corners).toBeGreaterThan(300);
    expect(rays).toBeGreaterThan(2000);
    expect(concave).toBeGreaterThan(20);
  });

  it('walls a courtyard: a tier with a hole in its outline has walls looking into it, and a coping round it', () => {
    const { e, parts, rings } = built('dt-r6719022');
    let holes = 0;
    for (const t of e.podium.tiers) {
      const [, ...inner] = rings(t.prism);
      for (const hole of inner) {
        holes++;
        const [cx, cz] = hole.reduce(([x, z], [px, pz]) => [x + px / hole.length, z + pz / hole.length], [0, 0]);
        for (const f of edgeFrames(hole)) {
          if (f.len < 2) continue;
          const [mx, mz] = [f.ax + (f.dx * f.len) / 2, f.az + (f.dz * f.len) / 2];
          const dist = Math.hypot(mx - cx, mz - cz);
          const y = (Math.max(t.y0, 0) + t.y1) / 2;
          expect(cast([parts.get('wall')!], [cx, y, cz], [(mx - cx) / dist, 0, (mz - cz) / dist])).toBeLessThan(dist + 0.2);
        }
      }
    }
    expect(holes).toBeGreaterThan(0);
  });

  it('adds a podium whole or not at all: one that throws part-way leaves the builder as it stood', () => {
    const [first, bad, after] = [entryOf('panorama-tower'), entryOf('brickell-city-centre'), entryOf('four-seasons')];
    let calls = 0;
    const atlas = {
      sign: (text: string) => {
        // The third name of Brickell City Centre's is the one that fails: geometry of every slot is already in.
        if (text !== 'PARK' && ++calls === 3) throw new Error('no such sign');
        return { uv: [0, 0, 1, 1] as const, aspect: text.length * 0.6 };
      },
    };
    const builder = new PodiumBuilder({ coarse: true, atlas });
    builder.add(d, index.get(first.id)!, first, 0);
    const sizes = () => [...builder.finish()].map(([slot, p]) => [slot, p.position.length, p.normal.length, p.uv.length, p.color.length, p.look.length, p.index.length]);
    const before = sizes();
    expect(() => builder.add(d, index.get(bad.id)!, bad, 0)).toThrow('no such sign');
    expect(sizes()).toEqual(before);
    expect(builder.podiums).toBe(1);
    for (const p of builder.finish().values()) expect(p.runs.has(index.get(bad.id)!)).toBe(false);
    // And it goes on: the next podium's indices point at its own vertices.
    builder.add(d, index.get(after.id)!, after, 0);
    for (const p of builder.finish().values()) {
      expect(Math.max(...p.index)).toBeLessThan(p.position.length / 3);
      expect(p.look.length / 4).toBe(p.position.length / 3);
    }
  });

  it('takes podiums over even when the shader warm-up fails: tiles the massing built meanwhile are queued', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const blockout = new MiamiBlockoutView(d, materials());
    let fail!: (e: Error) => void;
    const compile = () => new Promise<unknown>((_, reject) => (fail = reject));
    const podiums = new PodiumView(d, { ...ctx(), compile }, MIAMI_GROUND_FIELD, { entries: MIAMI_TOWERS, canvas: false, restale: (tile) => blockout.rebuild(tile) });
    blockout.setTakeover(podiums);
    // The massing builds Brickell while the shaders are still compiling.
    blockout.update(brickell.x, brickell.z, Infinity, 600);
    while (blockout.pending) blockout.update(brickell.x, brickell.z, Infinity, 600);
    podiums.update(brickell.x, brickell.z, Infinity);
    expect(podiums.pending).toBe(0);
    expect(podiums.stats.size).toBe(0);
    fail(new Error('device lost'));
    await podiums.ready;
    expect(warn).toHaveBeenCalled();
    expect(podiums.pending).toBeGreaterThan(0);
    while (podiums.pending) podiums.update(brickell.x, brickell.z, Infinity);
    expect(podiums.stats.has(index.get(entryOf('panorama-tower').id)!)).toBe(true);
    expect(podiums.counts.draws).toBeGreaterThan(0);
    warn.mockRestore();
    podiums.dispose();
    blockout.dispose();
  });

  it("draws Brickell City Centre's Climate Ribbon as an open trellis: most of it is open to the sky or clear glass, never a slab", () => {
    const { e, parts, rings } = built('brickell-city-centre');
    const tiers = e.podium.tiers.filter((t) => t.canopy);
    expect(tiers.length).toBe(1);
    const t = tiers[0]!;
    const ring = rings(t.prism)[0]!;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
    // Looking straight down through its top metre: steel, glass or nothing.
    const top = (part: PodiumPart): PodiumPart => {
      const keep: number[] = [];
      for (let i = 0; i < part.index.length; i += 3) {
        const ys = [0, 1, 2].map((k) => part.position[part.index[i + k]! * 3 + 1]!);
        if (Math.min(...ys) > t.y1 - 1.05 && Math.max(...ys) <= t.y1 + 0.01) keep.push(part.index[i]!, part.index[i + 1]!, part.index[i + 2]!);
      }
      return { ...part, index: Uint32Array.from(keep) };
    };
    const [steel, glass] = [top(parts.get('wall')!), top(parts.get('glass')!)];
    let [n, solid, glazed] = [0, 0, 0];
    for (let x = x0 + 0.37; x < x1; x += 2.3) {
      for (let z = z0 + 0.41; z < z1; z += 2.3) {
        if (!pointInRing(ring, x, z)) continue;
        n++;
        if (cast([steel], [x, t.y1 + 2, z], [0, -1, 0]) < 3.1) solid++;
        else if (cast([glass], [x, t.y1 + 2, z], [0, -1, 0]) < 3.1) glazed++;
      }
    }
    expect(n).toBeGreaterThan(500);
    expect(solid / n).toBeLessThan(0.25);
    expect(solid / n).toBeGreaterThan(0.03);
    expect(glazed / n).toBeGreaterThan(0.2);
    expect(glazed / n).toBeLessThan(0.6);
    // Its glass is the clear kind (no lit room behind it), in the glass slot: not the opaque wall.
    const g = parts.get('glass')!;
    const clear = new Set<number>();
    for (const i of glass.index) clear.add(Math.floor(g.look[i * 4]!));
    expect([...clear]).toEqual([GlassStyle.Clear]);
  });

  it('letters every sign band at one height, and no taller than the kit says', () => {
    const atlas = { sign: (text: string) => ({ uv: [0, 0, 1, 1] as const, aspect: text.length * 0.62 }) };
    let bands = 0;
    for (const e of MIAMI_TOWERS) {
      if (!e.podium.signs.length) continue;
      const { stats, parts } = built(e.id, { coarse: true, atlas });
      bands += stats.signHeights.length;
      for (const h of stats.signHeights) {
        expect(h, e.id).toBeGreaterThan(0.25);
        expect(h, e.id).toBeLessThanOrEqual(SIGN_LETTER_M);
      }
      // What was built: the names on one face (one normal, one plane) are all as tall as each other.
      const sign = parts.get('sign')!;
      const tall = new Map<string, Set<string>>();
      for (let v = 0; v < sign.position.length / 3; v += 4) {
        const [nx, nz] = [sign.normal[v * 3]!, sign.normal[v * 3 + 2]!];
        const plane = sign.position[v * 3]! * nx + sign.position[v * 3 + 2]! * nz;
        const ys = [0, 1, 2, 3].map((k) => sign.position[(v + k) * 3 + 1]!);
        const y0 = Math.min(...ys);
        // The names over the shop canopy, not a garage's word over its way in.
        if (y0 < 4.05) continue;
        const key = `${nx.toFixed(3)},${nz.toFixed(3)},${plane.toFixed(1)}`;
        (tall.get(key) ?? tall.set(key, new Set()).get(key)!).add((Math.max(...ys) - y0).toFixed(3));
      }
      for (const [face, heights] of tall) expect([...heights].length, `${e.id} ${face}`).toBe(1);
    }
    expect(bands).toBeGreaterThan(40);
  });

  it('locates the submerged lights on the long sides of the Paramoon court only', () => {
    const lit = new Set<string>();
    for (const e of MIAMI_TOWERS) {
      if (!e.podium.tiers.some((t) => t.roof === 'pool')) continue;
      const glass = built(e.id, { coarse: true }).parts.get('glass');
      if (!glass) continue;
      for (let i = 0; i < glass.look.length; i += 4) {
        if (glass.look[i] !== GlassStyle.Water || !glass.look[i + 3]) continue;
        lit.add(e.id);
        expect(glass.look[i + 3]).toBeCloseTo(Math.abs(glass.uv[i / 2 + 1]!), 3);
      }
    }
    expect([...lit]).toEqual(['dt-w992535953']);
  });

  it('lays nothing flat within 12 cm over a deck: pool surrounds, water, timber and lawns are raised slabs, not sheets fighting the deck', () => {
    let pools = 0;
    for (const e of MIAMI_TOWERS) {
      const decks = e.podium.tiers.filter((t) => !t.canopy && t.roof !== 'plain');
      if (!decks.length) continue;
      const { parts, rings } = built(e.id, { coarse: true, ...poolStamps() });
      // Each deck's own plan, clear of its parapet.
      const plans = decks.map((t) => offsetRing(rings(t.prism)[0]!, -0.5));
      const water = parts.get('glass');
      if (water && [...water.look].some((v, i) => i % 4 === 0 && Math.floor(v) === GlassStyle.Water)) pools++;
      for (const slot of ['wall', 'glass'] as const) {
        const p = parts.get(slot);
        if (!p) continue;
        for (let v = 0; v < p.position.length / 3; v++) {
          if (p.normal[v * 3 + 1]! < 0.9) continue;
          const y = p.position[v * 3 + 1]!;
          decks.forEach((t, k) => {
            if (y > t.y1 + 0.004 && y < t.y1 + 0.12) expect(pointInRing(plans[k]!, p.position[v * 3]!, p.position[v * 3 + 2]!), `${e.key ?? e.id} ${slot} at ${y.toFixed(3)} over a deck at ${t.y1}`).toBe(false);
          });
        }
      }
    }
    expect(pools).toBeGreaterThan(10);
  });

  it("gives each default base its own look by its seed, and an adjoining podium its tower's", () => {
    const styles = MIAMI_TOWERS.filter((e) => !e.of).map((e) => podiumStyle(e.id));
    expect(new Set(styles.map((s) => s.bayM)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(styles.map((s) => s.pier))).toEqual(new Set(['pier', 'heavy', 'fin']));
    expect(new Set(styles.map((s) => s.finish)).size).toBe(3);
    expect(new Set(styles.map((s) => s.glassShade)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(MIAMI_TOWERS.map((e) => e.podium.colours.glass)).size).toBeGreaterThanOrEqual(8);
    expect(new Set(MIAMI_TOWERS.flatMap((e) => e.podium.canopies.map((c) => `${c.shape}:${c.out}:${c.thick}`))).size).toBeGreaterThanOrEqual(5);
    // No look takes more than half of the towers.
    for (const pick of [(s: (typeof styles)[number]) => s.pier, (s: (typeof styles)[number]) => String(s.bayM), (s: (typeof styles)[number]) => String(s.finish)]) {
      const counts = new Map<string, number>();
      for (const s of styles) counts.set(pick(s), (counts.get(pick(s)) ?? 0) + 1);
      expect(Math.max(...counts.values())).toBeLessThanOrEqual(styles.length * 0.55);
    }
    const adjoining = MIAMI_TOWERS.filter((e) => e.of);
    expect(adjoining.length).toBeGreaterThan(30);
    for (const e of adjoining) {
      const host = MIAMI_TOWERS.find((t) => t.id === e.of)!;
      expect(host, e.id).toBeDefined();
      expect(e.podium.colours, e.id).toEqual(host.podium.colours);
    }
  });
});
