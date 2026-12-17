import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { materialColor, normalView, positionViewDirection, uniform, vec3 } from 'three/tsl';
import { southMiamiFenderParts, southMiamiFork, southMiamiRail } from './south-miami-avenue';
import { closureParts, closureSheet } from './crossings-closure';
import { litPoolMaterial } from '../lit-pool';
import { railPost, brickellFixed, brickellLeaf, gateParts } from './brickell-draw';
import { deckAt, gateLines, LeafPhase, PHASE_TICKS, type BridgeState, hasBarrier, viaductDepth, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, type Land } from '@game/shared';
import { crossingBoxes, GIRDER_DEPTH, noFillAt, spanAt, type MiamiCrossing } from '@game/shared/miami-crossings-code';
import { boxPart, capAt, runs, stationAt, stationsOf, sweep, sweepBy, sweepSection, tint, type Part, type Station } from './crossings-geometry';
import { bedY, drawParts, drawsOf, kindAt, lamps, leafSpan, markings, outerSide, paintedSpan, pierParts, raised, TONE, twoWay, type Buckets } from './crossings-dress';

/**
 * Miami's crossings drawn (docs/MIAMI-ISLAND.md, MI4): the causeways' and bridges' roads, decks, barriers, piers and the
 * causeway fill, swept along the viaducts that shared/world/miami/crossings.ts builds from assets/miami/crossings.json
 * (the very objects the prediction world's colliders come from: miami/coast.ts provideCoast). Part of the lazy Miami
 * chunk. Merged per material
 * per CELL-metre square, so a view down one causeway draws a few meshes, and each square can be culled.
 */

/** Merge squares (m). */
const CELL = 1200;
/** A grassed verge each side of the road on causeway fill (m), before the bank falls to the water. */
export const FILL_VERGE = 4;
/** The fill's bank: run per metre of fall. */
const BANK_RUN = 2.2;
/** Riprap stands this far above the water line (m); grass above it. */
const RIPRAP_TOP = 0.6;
/** An embankment's retaining walls on land go this far into the ground (m), so no seam shows at their foot. */
const WALL_FOOT = -0.25;

/** Tints each strip of a swept section: faces looking down (the soffit) darker. */
function toned(parts: Part[], section: readonly (readonly [number, number])[], top: number, under: number): Part[] {
  return parts.map((p, k) => {
    const [a, b] = [section[k]!, section[k + 1]!];
    // Counter-clockwise sections face out, so a flat edge running toward +u faces down.
    return tint(p, b[0] > a[0] + 0.05 && Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]) ? under : top);
  });
}

interface Context {
  lands: readonly Land[];
  fine: boolean;
  bucket: (x: number, z: number, cell: number) => Buckets;
  /** Every carriageway's stations (lamps and tender houses keep to the side away from a twin). */
  stations: Map<MiamiCrossing, Station[]>;
  /** The road's own stations, closer on land's crests (LAND_SAG): the road and its paint follow these. */
  roads: Map<MiamiCrossing, Station[]>;
  /** Night: lenses under the lamp heads and the pools they throw. */
  night: { lens: Part[]; pools: Part[] };
  closureFaces: Part[];
  /** Crossings whose tender house is placed (a twin pair of river bridges has one). */
  housed: Set<string>;
}

/** One crossing's parts, into the buckets of the square each station falls in. */
function* crossingParts(m: MiamiCrossing, c: Context): Generator<void, void> {
  const { lands, fine } = c;
  const pair = m.crossing.id === 'south-miami-ave-bridge';
  const cell = pair ? 64 : CELL;
  const bucket = (x: number, z: number) => c.bucket(x, z, cell);
  const st = c.stations.get(m)!;
  const rt = c.roads.get(m)!;
  const v = m.viaduct;
  const cut = v.moving;
  const fixed = (a: Station, b: Station) => !cut || b.s <= cut.start || a.s >= cut.end;
  const w = v.width / 2;
  const bw = VIADUCT_BARRIER_WIDTH;
  const end = v.s[v.s.length - 1]!;
  const kindOf = (a: Station, b: Station): string => kindAt(m, (a.s + b.s) / 2);
  const into = (run: Station[], f: (b: Buckets) => Part[], parts: Part[]): void => {
    const mid = run[Math.floor(run.length / 2)]!;
    f(bucket(mid.x, mid.z)).push(...parts);
  };
  const at = (x: number, z: number, k: keyof Buckets, parts: Part[]): void => {
    bucket(x, z)[k].push(...parts);
  };
  // Split each structure run further into pieces no longer than a CELL so they land in the right square.
  const pieces = (rs: Station[][]): Station[][] =>
    rs.flatMap((r) => {
      const out: Station[][] = [];
      let cur: Station[] = [r[0]!];
      for (let i = 1; i < r.length; i++) {
        cur.push(r[i]!);
        if (r[i]!.s - cur[0]!.s > cell / 2 && i + 1 < r.length) {
          out.push(cur);
          cur = [r[i]!];
        }
      }
      out.push(cur);
      return out;
    });
  /** Caps a run's two ends with `section` (relative to the road unless `absolute` gives it per station). */
  const capEnds = (run: Station[], k: keyof Buckets, hex: number, section: (q: Station) => [number, number][], absolute = false, when: (q: Station, facing: 1 | -1) => boolean = () => true): void => {
    const [a, b] = [run[0]!, run[run.length - 1]!];
    // At the MacArthur joints the ends share a cut, but I-395 is 5 cm
    // wider on each side. Close the exposed girder and parapet edges.
    const wider = m.crossing.id === 'i-395';
    if ((a.s > 0.01 || (wider && v.joins?.[0])) && when(a, -1)) at(a.x, a.z, k, [tint(capAt(a, section(a), -1, absolute), hex)]);
    if ((b.s < end - 0.01 || (wider && v.joins?.[1])) && when(b, 1)) at(b.x, b.z, k, [tint(capAt(b, section(b), 1, absolute), hex)]);
  };
  /** Whether the road beyond a run's end (facing along travel or back) is a bridge. */
  const bridgeBeyond = (q: Station, facing: 1 | -1): boolean => kindAt(m, q.s + facing * 0.5) === 'bridge';

  // The road: one strip between the barriers' feet (all the way across where there are none).
  for (const run of pieces(cut ? runs(rt, fixed) : [rt])) into(run, (b) => b.road, [sweep(run, [w, 0], [-w, 0])]);

  // Bridge decks: a box girder (trapezoid), a slab on beams, or a short canal bridge's slab (F7 #1575) under the road,
  // closed where they stop.
  for (const bridge of runs(st, (a, b) => fixed(a, b) && kindOf(a, b) === 'bridge')) {
    const style = pair && !fine ? 'slab' : spanAt(m, bridge[Math.floor(bridge.length / 2)]!.s).girder;
    const d = viaductDepth(v, (bridge[0]!.s + bridge.at(-1)!.s) / 2);
    // The shoulders and median are behind the existing parapets. Draw
    // concrete there, keeping the asphalt and all lane marks on the road.
    const slab = v.pairedDeck;
    const girder: [number, number][] = slab
      ? [[-w, 0], [-slab.leftM, 0], [-slab.leftM, -d], [slab.rightM, -d], [slab.rightM, 0], [w, 0]]
      : style === 'box'
        ? [[-w, 0], [-w, -0.3], [-w + 1.4, -0.4], [-w + 2.6, -d], [w - 2.6, -d], [w - 1.4, -0.4], [w, -0.3], [w, 0]]
        : style === 'slab' || (!fine && (m.data.structures || cut) && style === 'beams')
          ? [[-w, 0], [-w, -d], [w, -d], [w, 0]]
          : [[-w, 0], [-w, -0.35], [-w + 0.6, -0.35], [-w + 0.6, -d], [w - 0.6, -d], [w - 0.6, -0.35], [w, -0.35], [w, 0]];
    for (const run of pieces([bridge])) into(run, (b) => b.concrete, toned(sweepSection(run, girder), girder, TONE.deck, TONE.soffit));
    capEnds(bridge, 'concrete', TONE.soffit, () => girder);
  }
  yield;

  // On land: a kerb-deep edge either side so the road's side doesn't show a raw edge where it stands above the street;
  // where it stands on its embankment, retaining walls down to the ground (and across its end at a bridge, or either
  // side of a street that crosses it where its junction gave way: noFill, F7 #1575, no wall across that street).
  const kerb: [number, number][] = [[-w, 0], [-w, -0.4], [w, -0.4], [w, 0]];
  for (const run of pieces(runs(st, (a, b) => kindOf(a, b) === 'land'))) into(run, (b) => b.concrete, sweepSection(run, kerb).map((p) => tint(p, TONE.wall)));
  const banks = runs(st, (a, b) => kindOf(a, b) === 'land' && raised(m, a, b) && !noFillAt(m.data, a.s, b.s));
  const openBeyond = (q: Station, facing: 1 | -1): boolean => bridgeBeyond(q, facing) || noFillAt(m.data, q.s + facing * 0.5, q.s + facing * 0.5);
  for (const run of pieces(banks)) {
    into(run, (b) => b.concrete, [
      tint(sweepBy(run, () => [w, WALL_FOOT], (q) => [w, q.h - 0.4]), TONE.wall),
      tint(sweepBy(run, (q) => [-w, q.h - 0.4], () => [-w, WALL_FOOT]), TONE.wall),
    ]);
  }
  for (const run of banks) capEnds(run, 'concrete', TONE.wall, (q) => [[-w, WALL_FOOT], [w, WALL_FOOT], [w, q.h - 0.4], [-w, q.h - 0.4]], true, openBeyond);
  yield;

  // Causeway fill: a verge each side, then the bank down to the bed: grass down to just over the water, riprap below.
  // Where it meets a bridge, the abutment: a concrete face across the whole fill.
  for (const whole of runs(st, (a, b) => kindOf(a, b) === 'fill')) {
    const top = -0.15;
    const ripY = WATER_LEVEL + RIPRAP_TOP;
    const mean = whole.reduce((t, q) => t + q.h, 0) / whole.length;
    const e = w + FILL_VERGE;
    const toRip = Math.max(0.5, mean + top - ripY) * BANK_RUN;
    const foot = e + toRip + 3.5 * BANK_RUN;
    const toeY = (q: Station, side: number): number => Math.min(bedY(lands, q.x + q.rx * side * foot, q.z + q.rz * side * foot), WATER_LEVEL - 0.5);
    for (const run of pieces([whole])) {
      for (const side of [-1, 1] as const) {
        // Points ordered so each strip faces out and up (outward from the road on each side).
        const inner = (u: number, y: (q: Station) => number) => (q: Station): [number, number] => [side * u, y(q)];
        const road = inner(w, (q) => q.h + top);
        const edge = inner(e, (q) => q.h + top);
        const rip = inner(e + toRip, (q) => Math.min(q.h + top, ripY));
        const toe = (q: Station): [number, number] => [side * foot, toeY(q, side)];
        const strips = side < 0 ? [sweepBy(run, road, edge), sweepBy(run, edge, rip), sweepBy(run, rip, toe)] : [sweepBy(run, edge, road), sweepBy(run, rip, edge), sweepBy(run, toe, rip)];
        into(run, (b) => b.grass, [strips[0]!, strips[1]!]);
        into(run, (b) => b.wet, [tint(strips[2]!, TONE.riprap)]);
      }
    }
    capEnds(whole, 'wet', TONE.pier, (q) => {
      const y = q.h + top;
      const r = Math.min(y, ripY);
      return [[-foot, toeY(q, -1)], [foot, toeY(q, 1)], [e + toRip, r], [e, y], [-e, y], [-(e + toRip), r]];
    }, true, bridgeBeyond);
    yield;
  }

  // Barriers: a concrete parapet where the side has one (plain wall on Low, the F-shape's lean on Medium and High).
  for (const side of [-1, 1] as const) {
    const section: [number, number][] = !fine
      ? side < 0 ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + bw, VIADUCT_BARRIER], [-w + bw, 0]] : [[w - bw, 0], [w - bw, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]]
      : side < 0
        ? [[-w, -0.3], [-w, VIADUCT_BARRIER], [-w + 0.2, VIADUCT_BARRIER], [-w + bw - 0.17, 0.33], [-w + bw - 0.08, 0.08], [-w + bw, 0]]
        : [[w - bw, 0], [w - bw + 0.08, 0.08], [w - bw + 0.17, 0.33], [w - 0.2, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, -0.3]];
    const walls = runs(st, (a, b) => fixed(a, b) && hasBarrier(v, side, (a.s + b.s) / 2));
    if (cut && side === 1) {
      for (const wall of walls) {
        // The two long faces of each rail and the cap. At distance the centre rail merges into the posts.
        const rails = fine ? [0.12, 0.57, 1.1] : [1.1];
        for (const h of rails) {
          const section: [number, number][] = [[w - bw, h - 0.12], [w - bw, h], [w, h], [w, h - 0.12]];
          into(wall, b => b.concrete, sweepSection(wall, section).map(g => tint(g, TONE.stucco)));
        }
        for (let s = wall[0]!.s; s < wall.at(-1)!.s; s += fine ? 2.05 : 4.8) {
          const q = stationAt(wall, s);
          at(q.x, q.z, 'concrete', railPost(q.x + q.rx * (w - 0.2), q.h + 0.55, q.z + q.rz * (w - 0.2), Math.atan2(-q.rz, q.rx)));
        }
      }
      continue;
    }
    for (const run of pieces(walls)) {
      // On Low the top face is the rail cap, flush with the concrete.
      into(run, (b) => b.concrete, sweepSection(run, [...section].reverse()).map((p, i) => tint(p, pair && !fine && i === 1 ? TONE.galvanised : TONE.barrier)));
    }
    if (pair && fine) for (const run of pieces(walls)) into(run, (b) => b.concrete, southMiamiRail(run, side * (w - 0.1)));
    // Its ends rounded off square, not left open (a step down where the barrier stops at a street).
    for (const run of walls) {
      capEnds(run, 'concrete', TONE.barrier, () => section);
      // On SW 2nd the terminal barriers meet the open street. Unlike a
      // joint between structures their square ends are visible to drivers.
      if (m.crossing.id !== 'sw-2nd-ave-bridge') continue;
      const a = run[0]!, b = run.at(-1)!;
      if (a.s <= 0.01) at(a.x, a.z, 'concrete', [tint(capAt(a, section, -1), TONE.barrier)]);
      if (b.s >= end - 0.01) at(b.x, b.z, 'concrete', [tint(capAt(b, section, 1), TONE.barrier)]);
    }
    yield;
  }

  // Keep the three lanes striped over the two fixed South Miami Avenue
  // leaves. Elsewhere leave the steel clear, including moving bascules.
  const draws = drawsOf(m);
  const leaves = cut ? [[cut.start, cut.end] as const] : pair ? [] : draws.map(leafSpan);
  const span = paintedSpan(m, rt);
  if (span) markings(m, rt, pieces(runs(rt, (a, b) => a.s >= span[0] - 0.01 && b.s <= span[1] + 0.01)), leaves, (run, parts) => into(run, (b) => b.paint, parts));
  yield;

  if (m.data.id === 's-miami-ave-nb') {
    southMiamiFork(m, lands, fine, bucket);
    southMiamiFenderParts(m, lands, fine, bucket);
    yield;
  }

  // The drawbridges' leaves, and the tender's house (one per river crossing; one per draw on the two-way Venetian).
  const siblings = m.crossing.carriageways.length > 1 ? [...c.stations].filter(([o]) => o !== m && o.crossing === m.crossing).map(([, s]) => s) : [];
  if (!cut) for (const dr of draws) {
    const house = !c.housed.has(m.crossing.id) || twoWay(m) ? outerSide(stationAt(st, dr.centre), siblings) : 0;
    c.housed.add(m.crossing.id);
    drawParts(m, st, lands, dr, fine, house, at);
  }

  // Street lamps on the outer barrier (the side away from the twin carriageway).
  lamps(m, st, siblings, fine, (x, z, parts) => at(x, z, 'concrete', parts), c.night);
  yield;

  // Piers: columns or pile bents on the colliders' boxes, and their caps; walls across closed ends.
  pierParts(m, st, lands, fine, at);
  for (const b of crossingBoxes(m)) {
    if (b.kind !== 'end') continue;
    const parts = bucket(b.x, b.z).concrete;
    parts.push(tint(boxPart(b), TONE.barrier));
    if (m.crossing.kind === 'stub') closureParts(b, m.data.ends[0] === 'closed', parts, c.closureFaces);
  }
}

/** The road's and the paint's polygon offsets (factor, units): the road over the ground's paving, the paint over the road. */
export const ROAD_OFFSET = [-2, -4] as const;
export const PAINT_OFFSET = [-3, -8] as const;
/** How far (m) the drawn road's chords may sag under the road on land, where the ground is drawn level with it (stationsOf). */
export const LAND_SAG = 0.015;

export interface CrossingMaterials {
  asphalt: THREE.Material;
  concrete: THREE.Material;
  grass: THREE.Material;
  seawall?: THREE.Material;
}

export class CrossingsView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  /** Ours to free: the concrete and the wet concrete with vertex tints, the paint, the lamps' lenses. */
  private readonly materials: THREE.Material[] = [];
  /** Night: the lamp lenses' glow (0 by day), and the lenses and pools (hidden by day: no draws). */
  private readonly glow = uniform(0);
  private readonly night: THREE.Mesh[] = [];
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  private closureMap?: THREE.Texture;
  private readonly leaves: THREE.Mesh[] = [];
  private readonly gates: THREE.Mesh[] = [];
  private warning: THREE.Mesh | undefined;

  private readonly crossings: readonly MiamiCrossing[];
  private readonly lands: readonly Land[];
  private readonly kit: CrossingMaterials;
  private readonly fine: boolean;

  /**
   * Makes nothing yet: build() does it a step at a time (MiamiView runs it a few milliseconds a frame), buildAll() at
   * once. `lands` only places what's drawn down to the bed (the toe of the fill's bank, the piers' feet).
   */
  constructor(crossings: readonly MiamiCrossing[], lands: readonly Land[], materials: CrossingMaterials, fine: boolean) {
    this.group.name = 'miami-crossings';
    this.crossings = crossings;
    this.lands = lands;
    this.kit = materials;
    this.fine = fine;
    this.poolMaterial = this.own(litPoolMaterial({ name: 'miami-crossings-light-pools' }), 'miami-crossings-light-pools');
  }

  /** Builds it all now (tests). */
  buildAll(): this {
    const job = this.build();
    while (!job.next().done);
    return this;
  }

  /** Give the frame scheduler a turn between paths, layers of a carriageway and merge squares. */
  *build(): Generator<void, void> {
    const { crossings, lands, fine, kit: materials } = this;
    const squares = new Map<string, Buckets>();
    const bucket = (x: number, z: number, cell = CELL): Buckets => {
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      let b = squares.get(key);
      if (!b) squares.set(key, (b = { road: [], concrete: [], wet: [], grass: [], paint: [] }));
      return b;
    };
    // A single step used to prepare every path plus the entire eastbound
    // MacArthur deck. Keep both paths of a twin available when placing lamps.
    const stations = new Map<MiamiCrossing, Station[]>();
    const roads = new Map<MiamiCrossing, Station[]>();
    for (const m of crossings) {
      stations.set(m, stationsOf(m, 0.05));
      roads.set(m, stationsOf(m, 0.05, LAND_SAG));
      yield;
    }
    const context: Context = { lands, fine, bucket, stations, roads, night: { lens: [], pools: [] }, closureFaces: [], housed: new Set() };
    for (const m of crossings) {
      yield* crossingParts(m, context);
      yield;
    }

    const draw = crossings.find(m => m.draw)?.draw;
    if (draw) {
      const f = draw.survey!;
      brickellFixed(draw, bucket(f.x, f.z), fine);
      yield;
    }

    // The kit's concrete with vertex tints (weathered tones, steel, stucco: one draw), the same for the wet concrete.
    const concrete = this.own((materials.concrete as THREE.MeshStandardNodeMaterial).clone(), 'miami-crossings-concrete');
    const wet = this.own(((materials.seawall ?? materials.concrete) as THREE.MeshStandardNodeMaterial).clone(), 'miami-crossings-wet');
    concrete.vertexColors = wet.vertexColors = true;
    // The road, pulled toward the camera as the blockout's streets are (miami-view.ts layered): on land the ground is cut
    // to ROAD_CLEAR (1 cm) under the road and drawn PAVING_LIFT (1 cm) up, so the two lie within a centimetre and the
    // ground's paving showed through the asphalt in jagged patches along every causeway's land run.
    const road = this.own(materials.asphalt.clone(), 'miami-crossings-road');
    Object.assign(road, { polygonOffset: true, polygonOffsetFactor: ROAD_OFFSET[0], polygonOffsetUnits: ROAD_OFFSET[1] });
    // Paint (and the grid decks): matt, pulled further toward the camera so it never fights the road under it.
    const paint = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, polygonOffset: true, polygonOffsetFactor: PAINT_OFFSET[0], polygonOffsetUnits: PAINT_OFFSET[1] }), 'miami-crossings-paint');

    if (draw) {
      const f = draw.survey!, lines = gateLines(draw);
      const pair = crossings.filter(m => m.draw === draw);
      // One face for a thin steel plate or post. The opposite view uses its back face.
      const leafFinish = this.own(paint.clone(), 'brickell-steel');
      leafFinish.side = THREE.DoubleSide;
      for (const side of [1, -1]) {
        const leaf = this.merged(brickellLeaf(draw, pair, side, fine), leafFinish, 'miami-crossings-paint-leaf')!;
        leaf.position.set(f.x + side * draw.openSouth * f.sin, f.baseY, f.z + side * draw.openSouth * f.cos);
        leaf.rotation.set(0, f.yaw, 0, 'YXZ');
        leaf.castShadow = leaf.receiveShadow = true;
        this.group.add(leaf);
        this.leaves.push(leaf);
        yield;
      }
      // Opposite banks share a pivot axis. Each side's two booms are a single draw.
      const warning = this.own(new THREE.MeshBasicNodeMaterial({ color: 0xff2109 }), 'brickell-warning');
      const gate = this.own(new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'brickell-gates');
      const lamps: Part[] = [];
      for (const side of [1, -1]) {
        const x = side * (draw.width / 2 - 0.65);
        const arms = this.merged(gateParts(Math.abs(x), lines, fine), gate, 'brickell-gate')!;
        arms.position.set(f.x + f.cos * x, deckAt(draw, lines.south)!.h + 1.2, f.z - f.sin * x);
        arms.rotation.set(0, f.yaw, 0, 'YXZ');
        this.group.add(arms);
        this.gates.push(arms);
        for (const z of [lines.south, lines.north]) lamps.push(boxPart({ x: arms.position.x + f.sin * z, y: arms.position.y + 0.4,
          z: arms.position.z + f.cos * z, sx: 0.32, sy: 0.34, sz: 0.32, yaw: -f.yaw }));
      }
      this.warning = this.merged(lamps, warning, 'brickell-warning')!;
      this.warning.visible = false;
      this.group.add(this.warning);
      this.group.updateMatrixWorld(true);
    }
    for (const [key, b] of squares) {
      for (const [name, parts, material, shadow] of [
        ['road', b.road, road, false],
        ['concrete', b.concrete, concrete, true],
        ['wet', b.wet, wet, true],
        ['grass', b.grass, materials.grass, false],
        ['paint', b.paint, paint, false],
      ] as const) {
        const mesh = this.merged(parts, material, `miami-crossings-${name}-${key}`);
        if (!mesh) continue;
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
      yield;
    }

    if (context.closureFaces.length) {
      this.closureMap = closureSheet();
      const sheet = this.own(new THREE.MeshStandardNodeMaterial({ map: this.closureMap, roughness: 0.5 }), 'miami-crossings-reflective');
      // Approximate the return from headlights near the viewer. The sheet reads
      // brightest straight on at night, without adding lights or changing keys.
      const facing = normalView.dot(positionViewDirection).clamp(0, 1).pow(4);
      sheet.emissiveNode = materialColor.rgb.mul(facing).mul(this.glow.mul(0.16).add(0.15));
      this.group.add(this.merged(context.closureFaces, sheet, 'miami-crossings-closures')!);
    }

    // The lamps at night (as the highway's): warm lenses, and the pools of light they throw on the road; one mesh each.
    const lensMat = this.own(new THREE.MeshBasicNodeMaterial(), 'miami-crossings-lamp-lens');
    lensMat.colorNode = vec3(1, 0.88, 0.68).mul(this.glow);
    for (const [parts, material, name] of [
      [context.night.lens, lensMat, 'miami-crossings-lamp-lenses'],
      [context.night.pools, this.poolMaterial, 'miami-crossings-light-pools'],
    ] as const) {
      const mesh = this.merged(parts, material, name);
      if (!mesh) continue;
      mesh.visible = this.nightOn;
      this.night.push(mesh);
      this.group.add(mesh);
    }
  }

  private own<M extends THREE.Material>(m: M, name: string): M {
    m.name = name;
    this.materials.push(m);
    return m;
  }

  /** The parts merged into one mesh (normals worked out after the merge: boxes and sweeps alike). */
  private merged(parts: Part[], material: THREE.Material, name: string): THREE.Mesh | null {
    if (!parts.length) return null;
    const merged = mergeGeometries(
      parts.map((p) => {
        const g = p.index ? p.toNonIndexed() : p;
        g.deleteAttribute('normal');
        return g;
      }),
    );
    for (const p of parts) p.dispose();
    if (!merged) return null;
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    this.geometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    return mesh;
  }

  /** After dusk the lamps' lenses glow and their pools light the road (0 day to 1 night, as the skyline's). Nothing to draw by day. */
  setNight(night: number): void {
    this.glow.value = night * 6;
    this.poolMaterial.opacity = night * 0.42;
    this.nightOn = night > 0.05;
    for (const o of this.night) o.visible = this.nightOn;
  }

  /** Only replicated state drives the leaves and the gate signals. */
  updateDraw(state: BridgeState, tick: number, angle: number): void {
    if (!this.warning) return;
    const age = tick - state.since;
    const sweep = PHASE_TICKS[LeafPhase.Clearing];
    const down = state.phase === LeafPhase.Closed ? 0 : state.phase === LeafPhase.Warning ? Math.min(1, Math.max(0, (age - 15) / sweep))
      : state.phase === LeafPhase.Clearing ? Math.max(0, 1 - age / sweep) : 1;
    this.warning.visible = state.phase !== LeafPhase.Closed && Math.floor(tick / 15) % 2 === 0;
    for (let i = 0; i < 2; i++) {
      const sense = i === 0 ? 1 : -1;
      this.leaves[i]!.rotation.x = sense * angle;
      this.gates[i]!.rotation.z = sense * down * Math.PI / 2;
    }
  }

  /** Whether the night meshes show (kept for those made after setNight). */
  private nightOn = false;

  /** Triangles drawn (tests and the budget readout). */
  get triangles(): number {
    return this.geometries.reduce((t, g) => t + g.getAttribute('position').count / 3, 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.closureMap?.dispose();
    this.materials.length = this.leaves.length = this.gates.length = this.night.length = 0;
    this.warning = undefined;
    this.group.clear();
  }
}

export { GIRDER_DEPTH };
