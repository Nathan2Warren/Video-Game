import { mooringPieces } from './harbour';
import { beforeAll, describe, expect, it } from 'vitest';
import { bridgeSurface, clearanceAt, deckAt, gateLines, LeafPhase, LEAF_OPEN, toLocal, toWorld } from '../../bridge';
import { TICK_DT } from '../../constants';
import { initPhysics, PhysicsWorld, zonePieces } from '../../physics';
import { crossingPieces, fenderLine, zoneCrossings } from './crossings-physics';
import { stationPieces } from './stations';
import { playgroundPieces } from './lummus-playground-physics';
import { gymPieces, weightPieces } from './lummus-gym-physics';
import { promenadePieces } from './lummus-promenade-physics';
import { lummusWallPieces } from './lummus-wall';
import { Predictor } from '../../prediction';
import { Simulation } from '../../sim';
import { aircraftSpec, createAircraft, farLandEdge, stepAircraft } from '../../aircraft';
import { boatSpec, createBoat, DESTROYER, underDeck, VehicleModel } from '../../boat';
import { CHEETAH, carSpec, createVehicle } from '../../vehicle';
import { coastGrid } from '../coast-grid';
import { coastWalls, SEA_BOUNDS, SEAWALL_TOP, WATER_LEVEL } from '../../water';
import { LANE_WIDTH } from '../isla-highway';
import { CITY_WITH_BASE } from '../military';
import { SUPERCAR_SPOT_PLACES } from '../supercar-spots';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders } from './blockout-physics';
import { shippedHeroParts } from './hero-solids';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { controlError, resample, crossingBoxes, crossingPose, decodeCrossings, lanesAt, measuredY, miamiCrossings, noFillAt, ON_STREET, PIER, piersOf, roadY, sectionAt, type CarriagewayData, type CrossingBox, type CrossingsData, type MiamiCrossing } from './crossings';
import { miamiPlaceExact, miamiToWorld, navd88ToGameY } from './frame';
import { MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK } from './residency';
import CROSSINGS_JSON from '../../../../../assets/miami/crossings.json';
import { MIAMI_LANDS } from './lands';
import { miamiGroundY, withMiamiGround } from './ground';
import { shippedGround as shippedField } from './shipped-ground.fixture';
import { provideMiamiCoast } from './coast-provide';
import { crossingLookup } from './crossings';
import { hasBarrier, ViaductIndex, viaductDepth, viaductRuns } from '../../viaduct';
import { viaductColliders } from '../../viaduct-physics';

describe('physical deck lookups (#1339)', () => {
  const records = new Map(CROSSINGS_JSON.crossings.map((c) => [c.id, {
    axis: new Float32Array(c.axis.flatMap(([x, z]) => miamiPlaceExact(x!, z!))),
    profile: new Float32Array(c.deck.flatMap((p) => [p.s, p.deckTopNavd88])),
  }]));
  const { crossingAxis, deckNavd88At } = crossingLookup(records);

  it('queries the same world line without allocating, and interpolates three MacArthur stations', () => {
    const id = 'macarthur-wb';
    expect(crossingAxis(id)).toBe(records.get(id)!.axis);
    const deck = CROSSINGS_JSON.crossings.find((c) => c.id === id)!.deck;
    for (const i of [1, 17, 33]) {
      const a = deck[i]!, b = deck[i + 1]!;
      expect(deckNavd88At(id, (a.s + b.s) / 2)).toBeCloseTo((a.deckTopNavd88 + b.deckTopNavd88) / 2, 4);
    }
    expect(deckNavd88At(id, -1)).toBeCloseTo(deck[0]!.deckTopNavd88);
    expect(deckNavd88At(id, 10_000)).toBeCloseTo(deck.at(-1)!.deckTopNavd88);
    expect(deckNavd88At('missing', 1)).toBeUndefined();
    expect(crossingAxis('missing')).toBeUndefined();
  });

  it('retains the William Powell peak in NAVD88 metres', () => {
    const peak = CROSSINGS_JSON.crossings.find((c) => c.id === '874545')!.deck.reduce((a, b) => a.deckTopNavd88 > b.deckTopNavd88 ? a : b);
    expect(deckNavd88At('874545', peak.s)).toBeCloseTo(26.97, 2);
  });
});

/** Miami's shipped ground (#1338), which the crossings are baked on and the game stands everything on. */
const shippedGround = () => shippedField(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);

/** The shipped data with everything (crossings.json: the controls the runtime copy leaves out). */
// crossings.json is packet-local (#1644); the runtime copy is placed through the frame (crossings_bake.py).
const FULL = placeCrossings(CROSSINGS_JSON.drivable as unknown as CrossingsData);
const FULL_CW = new Map(FULL.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, cw] as const)));
/** The low bridges' carriageways (F7 #1575): the river's and the canals' street bridges. */
const isLow = (m: MiamiCrossing): boolean => (m.data.deckProfile ?? m.crossing.deckProfile) === 'low';
const DATA = decodeCrossings(MIAMI_CROSSINGS_DATA);

/** crossings.json's carriageway centrelines placed in the world, as crossings_bake.py places them (miamiPlaceExact). */
function placeCrossings(d: CrossingsData): CrossingsData {
  return { ...d, crossings: d.crossings.map((c) => ({ ...c, carriageways: c.carriageways.map((cw) => ({ ...cw, points: cw.points.map(([x, z]) => miamiPlaceExact(x, z)) })) })) };
}
const layout = CITY_WITH_BASE;

/** Every height and box the crossings make (what server and client must agree on). */
const fingerprint = (cs: readonly MiamiCrossing[]): string =>
  JSON.stringify(cs.map((m) => [m.data.id, m.viaduct.points.map((p) => [p.x, p.z, p.h]), m.viaduct.gaps, m.sections, crossingBoxes(m)]));

beforeAll(async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
});

const crossings = (): readonly MiamiCrossing[] => miamiCrossings(DATA);
/**
 * The street (Miami's shipped ground, #1338) under carriageway `id` `s` m along, as crossings_bake.py read it there
 * (crossings.json's record-only `street`: [s, game y] at each station on land and at both ends); 0 (the datum) off land.
 */
const streetAt = (id: string, s: number): number => {
  const st = (FULL_CW.get(id) as unknown as { street?: readonly (readonly [number, number])[] } | undefined)?.street ?? [];
  let best: readonly [number, number] | undefined;
  for (const r of st) if (!best || Math.abs(r[0] - s) < Math.abs(best[0] - s)) best = r;
  return best && Math.abs(best[0] - s) <= 4.5 ? best[1] : 0;
};
const byId = (id: string): MiamiCrossing => crossings().find((c) => c.data.id === id)!;

describe('Miami crossings data (MI4, baked F2 #1570)', () => {
  it('has every crossing the phase lists', () => {
    const ids = DATA.crossings.map((c) => c.id);
    for (const id of ['macarthur', 'brickell-ave-bridge', 'south-miami-ave-bridge', 'brickell-key-bridge', 'venetian', 'rickenbacker-stub', 'i-395', 'i-95']) expect(ids).toContain(id);
  });

  it('ships the runtime copy of crossings.json unchanged but for the record-only fields', () => {
    const RECORD = new Set(['controls', 'osmWays', 'widthSource', 'deckOffsetM', 'deckSamples', 'junctions', 'junctionsDropped', 'street']);
    const strip = (d: CrossingsData) => d.crossings.map((c) => ({ ...c, carriageways: c.carriageways.map((cw) => Object.fromEntries(Object.entries(cw).filter(([k]) => !RECORD.has(k)))) }));
    expect(strip(DATA)).toEqual(strip(FULL));
  });

  it('holds every deck within 0.3 m of the independent LiDAR deck samples (the MI4 gate)', () => {
    let checked = 0;
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        expect(controlError(cw), cw.id).toBeLessThan(0.3);
        checked += cw.controls?.length ?? 0;
      }
    expect(checked).toBeGreaterThan(200);
  });

  it("peaks the MacArthur's west bridge where the LiDAR has it (22.3 m NAVD88, the packet's highest sample)", () => {
    const top = Math.max(...byId('macarthur-eb').viaduct.points.map((p) => p.h));
    expect(Math.abs(top - navd88ToGameY(22.2))).toBeLessThan(0.4);
  });

  it('ships no county-derived geometry: plan from OSM, heights from NOAA, controls only as distance along our line', () => {
    const text = JSON.stringify(FULL);
    expect(text).not.toMatch(/"x_m"|"z_m"|objectid|county_axis/i);
    for (const c of FULL.crossings) for (const cw of c.carriageways) for (const [s] of cw.controls ?? []) expect(s).toBeGreaterThanOrEqual(0);
    expect(String((FULL.meta!['sources'] as Record<string, unknown>)['plan'])).toMatch(/OpenStreetMap/);
  });

  /**
   * The ramp cap an open end, or a low bridge's street junction on land (F7 #1575, crossings.json `junctions`), puts on
   * the road at s (crossings_bake.py END_GRADE), or Infinity.
   */
  const rampCap = (id: string, ends: CarriagewayData['ends'], joined: readonly boolean[], len: number, s: number, junctions: readonly number[] = []): number =>
    Math.min(...ends.map((e, k) => (e === 'open' && !joined[k] ? streetAt(id, k ? len : 0) + 0.03 + 0.079 * (k ? len - s : s) : Infinity)), ...junctions.map((j) => streetAt(id, j) + 0.03 + 0.079 * Math.abs(s - j)));
  /** Whether each end of c meets another carriageway's end (one road, end to end). */
  const joinedEnds = (c: MiamiCrossing): boolean[] =>
    [0, c.viaduct.points.length - 1].map((i) => {
      const p = c.viaduct.points[i]!;
      return crossings().some((o) => o !== c && [o.viaduct.points[0]!, o.viaduct.points[o.viaduct.points.length - 1]!].some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1));
    });



  it('follows the measured profile off the land within the design pass\'s reach, and every control within 0.3 m', () => {
    for (const c of crossings()) {
      const v = c.viaduct;
      const len = v.s[v.s.length - 1]!;
      const joined = joinedEnds(c);
      v.points.forEach((p, i) => {
        const s = v.s[i]!;
        expect(Math.abs(p.h - roadY(c.data, s))).toBeLessThan(1e-9);
        // I-395's stack is estimated where the 2021 LiDAR caught it without a deck (profile E): what the design makes of
        // it is checked by the grade tests below.
        // The river's drawbridges: their ends come down to MI3's flat streets (y 0 until #1571) steeper than the measured
        // decks allow, so the ramps and the curves into them lower the decks (docs/miami/approximations.md).
        // The low bridges (F7 #1575): their own test below bounds what the flat streets lower each by.
        if (c.crossing.kind === 'scenery' || isLow(c)) return;
        // (A station on a land section's end belongs to it: the bake eases it.)
        if (c.data.sections.some(([a, b, k]) => k === 'land' && s >= a - 0.02 && s <= b + 0.02)) return;
        // Within half a metre of the measured deck (vertical curves through it), but where an open end's ramp brings it
        // down to the street (docs/miami/approximations.md), or a LiDAR pit is bridged (above it).
        if (measuredY(c.data, s) > rampCap(c.data.id, c.data.ends, joined, len, s, FULL_CW.get(c.data.id)!.junctions) - 0.01) return;
        expect(p.h - measuredY(c.data, s), `${c.data.id} at ${s.toFixed(0)}`).toBeGreaterThan(-0.5);
      });
    }
    // The decks as built against the independent samples (the MI4 gate, on what's driven, not only the profile), but
    // where an open end's ramp brings a deck down to the street (docs/miami/approximations.md: the land is flat at y 0
    // until #1571, a metre or two under the real streets those bridges land on).
    let held = 0;
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        const len = cw.profile[cw.profile.length - 1]![0];
        const m = byId(cw.id);
        for (const [s, navd] of cw.controls ?? []) {
          if (navd88ToGameY(navd) > rampCap(cw.id, cw.ends, joinedEnds(m), len, s, cw.junctions) - 0.01) continue;
          expect(Math.abs(roadY(cw, s) - navd88ToGameY(navd)), `${cw.id} control at ${s}`).toBeLessThan(0.3);
          held++;
        }
      }
    expect(held).toBeGreaterThan(600);
  });

  it.each(['sw-2nd-ave-nb', 'sw-2nd-ave-sb', 'sw-1st-st', 'w-flagler'])('keeps the fixed %s ramps within 6% and the channel open (#1221)', (id) => {
    const c = byId(id);
    const v = c.viaduct;
    let approaches = 0;
    for (const { s0, s1, kind } of c.sections) {
      if (kind === 'bridge') {
        const mid = (s0 + s1) / 2;
        expect(roadY(c.data, mid) - v.depth - WATER_LEVEL).toBeGreaterThan(3.45);
        continue;
      }
      if (kind !== 'land') continue;
      approaches++;
      for (let i = 1; i < v.s.length; i++) {
        const start = v.s[i - 1]!, end = v.s[i]!;
        if ((start + end) / 2 < s0 || (start + end) / 2 > s1) continue;
        const rise = Math.abs(v.points[i]!.h - v.points[i - 1]!.h);
        expect(rise / (end - start), id + ' at ' + start).toBeLessThanOrEqual(0.06);
      }
    }
    expect(approaches).toBe(2);
  });

  it('never steps: the road rises and falls smoothly, the ease onto the street included', () => {
    for (const c of crossings()) {
      const v = c.viaduct;
      for (let i = 1; i < v.points.length; i++) {
        const run = v.s[i]! - v.s[i - 1]!;
        if (run < 0.5) continue;
        // What's driven stays under a steep ramp's 8 %.
        expect(Math.abs(v.points[i]!.h - v.points[i - 1]!.h) / run, `${c.data.id} at ${v.s[i]!.toFixed(0)}`).toBeLessThan(0.08);
      }
    }
  });

  it('lays every grade change on a vertical curve: no dip and rise, no hump, no kink (F2 #1570, the owner\'s drive)', () => {
    // AASHTO K (m per % of grade change): 45 mph away from the street (crest 18.6, sag 24.1), 30 mph near it and on the
    // city's bridges (crest 5.8, sag 5.0 by the comfort rule). Over 20 m, with slack for the solver and the centimetre
    // the road keeps its measured height within.
    const CITY = new Set(['drawbridge']);
    for (const c of crossings()) {
      const v = c.viaduct;
      const city = CITY.has(c.crossing.kind) || c.crossing.id === 'venetian' || c.crossing.id === 'brickell-key-bridge';
      const street = v.points.map((p, i) => i).filter((i) => v.points[i]!.h <= streetAt(c.data.id, v.s[i]!) + 0.041);
      const grade = (s: number) => {
        const [a, b] = [crossingPose(v, Math.max(0, s - 4)), crossingPose(v, Math.min(v.s[v.s.length - 1]!, s + 4))];
        return (b.h - a.h) / 8;
      };
      const len = v.s[v.s.length - 1]!;
      for (let s = 12; s < len - 12; s += 4) {
        const change = (grade(s + 10) - grade(s - 10)) * 100;
        const nearStreet = street.some((i) => Math.abs(v.s[i]! - s) <= 210);
        const [crest, sag] = city || nearStreet ? [5.8, 5.0] : [18.6, 24.1];
        const k = 20 / Math.abs(change || 1e-9);
        expect(k, `${c.data.id} at ${s} (${change.toFixed(2)} %)`).toBeGreaterThan((change < 0 ? crest : sag) * 0.75);
      }
    }
  });

  it('meets at one height where two carriageways join end to end, and every open end comes down to its street', () => {
    let joints = 0;
    for (const c of crossings()) {
      const v = c.viaduct;
      const joined = joinedEnds(c);
      [0, v.points.length - 1].forEach((i, k) => {
        const p = v.points[i]!;
        if (joined[k]) {
          joints++;
          for (const o of crossings()) {
            if (o === c) continue;
            for (const q of [o.viaduct.points[0]!, o.viaduct.points[o.viaduct.points.length - 1]!])
              if (Math.hypot(q.x - p.x, q.z - p.z) < 1) expect(Math.abs(q.h - p.h), `${c.data.id} meets ${o.data.id}`).toBeLessThan(0.05);
          }
        } else if (c.data.ends[k] === 'open') expect(p.h - streetAt(c.data.id, v.s[i]!), `${c.data.id} end ${k}`).toBeLessThan(0.05);
      });
    }
    // MacArthur runs on into I-395 both ways (regression: westbound dropped 5.5 m onto it).
    expect(joints).toBe(4);
  });

  it('closes the joint where two carriageways meet end to end: no slit to see or drop through (MacArthur into I-395)', () => {
    // Regression: MacArthur westbound met I-395 westbound 0.3 m short and 5 degrees round, each deck cut square to its
    // own line, which left a wedge open across the road (up to 1.5 m wide at one barrier) with the ground 8 m below.
    const all = crossings();
    const index = new ViaductIndex(all.map((m) => m.viaduct));
    let joints = 0;
    for (const m of all) {
      const v = m.viaduct;
      const last = v.points.length - 1;
      const p = v.points[last]!;
      for (const o of all) {
        if (o === m || Math.hypot(o.viaduct.points[0]!.x - p.x, o.viaduct.points[0]!.z - p.z) > 1) continue;
        joints++;
        const q = o.viaduct.points[0]!;
        expect(Math.hypot(q.x - p.x, q.z - p.z), `${m.data.id} meets ${o.data.id}`).toBeLessThan(0.01);
        // Across the whole road, a few centimetres to a metre either side of the joint, a deck at the joint's height.
        const into = crossingPose(o.viaduct, 0.5);
        const from = crossingPose(v, v.s[last]! - 0.5);
        const [dx, dz] = [into.dx + from.dx, into.dz + from.dz];
        const l = Math.hypot(dx, dz);
        const w = Math.min(v.width, o.viaduct.width) / 2;
        for (const along of [-1, -0.3, -0.05, -0.01, 0.01, 0.05, 0.3, 1])
          for (let f = -0.97; f <= 0.97; f += 0.097) {
            const [x, z] = [p.x + (dx / l) * along - (dz / l) * w * f, p.z + (dz / l) * along + (dx / l) * w * f];
            const road = index.surfaceAt(x, z, p.h + 0.5);
            expect(road && Math.abs(road.h - p.h), `${m.data.id} into ${o.data.id}: ${along} m along, ${(f * w).toFixed(1)} m across`).toBeLessThan(0.05);
          }
      }
    }
    expect(joints).toBe(2);
  });

  it('eases each road round onto a joint\'s line: no kink in the road, its barriers or its lane lines', () => {
    const all = crossings();
    const turns = (v: MiamiCrossing['viaduct'], from: number, to: number): number[] => {
      const out: number[] = [];
      for (let i = Math.max(1, from); i < Math.min(v.points.length - 1, to); i++) {
        const [a, b, c] = [v.points[i - 1]!, v.points[i]!, v.points[i + 1]!];
        out.push(Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z))));
      }
      return out;
    };
    let joints = 0;
    for (const m of all) {
      const v = m.viaduct;
      const p = v.points[v.points.length - 1]!;
      const o = all.find((r) => r !== m && Math.hypot(r.viaduct.points[0]!.x - p.x, r.viaduct.points[0]!.z - p.z) < 0.01);
      if (!o) continue;
      joints++;
      // Over the last and first 40 m either side, and across the joint itself (one road's last stretch to the other's
      // first), no station turns more than 1.4 degrees (a rounded corner's stations turn up to ARC_STEP, 1.1 degrees);
      // the two lines' ends meet 5 degrees round from each other.
      const near = v.s.findIndex((s) => s > v.s[v.s.length - 1]! - 40);
      const far = o.viaduct.s.findIndex((s) => s > 40);
      const [a, b] = [v.points[v.points.length - 2]!, o.viaduct.points[1]!];
      const across = Math.abs(Math.atan2((p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x), (p.x - a.x) * (b.x - p.x) + (p.z - a.z) * (b.z - p.z)));
      for (const turn of [...turns(v, near, v.points.length), ...turns(o.viaduct, 0, far), across]) expect(turn, `${m.data.id} into ${o.data.id}`).toBeLessThan(0.025);
    }
    expect(joints).toBe(2);
  });

  it('supports one FHWA-width Brickell Key slab behind the original barriers and limits the ramps (#1230)', () => {
    const roads = ['brickell-key-in', 'brickell-key-out'].map((id) => byId(id).viaduct);
    const index = new ViaductIndex(roads);
    for (const v of roads) {
      const slab = v.pairedDeck!;
      expect(v.width).toBe(6);
      expect(slab.soffit).toBeCloseTo(navd88ToGameY(2.438 + 0.060), 3);
      expect(v.passage).toBeUndefined();
      for (let i = 1; i < v.points.length; i++) {
        const s = (v.s[i - 1]! + v.s[i]!) / 2;
        const p = v.points[i - 1]!, q = v.points[i]!;
        if (s < slab.start || s > slab.end) {
          expect(Math.abs(q.h - p.h) / Math.hypot(q.x - p.x, q.z - p.z), v.id + ' ' + s).toBeLessThanOrEqual(0.027);
          continue;
        }
        const pose = crossingPose(v, s);
        const support = (d: number) => index.surfaceAt(pose.x + d * pose.dz, pose.z - d * pose.dx);
        if (s < slab.start + 5 || s > slab.end - 5) continue;
        for (let d = 3; d < 9; d += 0.2) expect(support(d), v.id + ' median at ' + s).toBeDefined();
        let width = slab.rightM;
        while (width < 22 && support(width - slab.rightM)) width += 0.05;
        expect(Math.abs(width - 20.117)).toBeLessThan(0.5);
      }
      const solids = viaductColliders([v], 0.04, 0.08).filter((b) => b.kind === 'deck' && b.hz > v.width / 2);
      expect(solids.length).toBeGreaterThan(5);
      for (const b of solids) expect(b.hz * 2).toBeCloseTo(slab.leftM + slab.rightM);
    }
  });

  it('keeps the full skewed MacArthur windows clear of footings and pitched deck boxes (#1227)', () => {
    for (const [id, grade] of [['macarthur-eb', 0.061], ['macarthur-wb', 0.053]] as const) {
      const m = byId(id), v = m.viaduct;
      const runs = viaductRuns(v, 0.04, 0.08);
      const boxes = viaductColliders([v], 0.04, 0.08).filter((b) => b.kind === 'deck');
      expect(m.data.structures).toHaveLength(2);
      expect(v.width).toBe(13.1);
      for (const r of m.data.structures!) {
        const east = r.surveyId === 'macarthur-east';
        const survey = CROSSINGS_JSON.crossings.find((x) => x.id === r.surveyId)!;
        expect(r.outerWidthM).toBe(survey.widthM);
        expect(Math.abs(r.end - r.start - survey.lengthM!)).toBeLessThan(5);
        const [a, b] = r.opening;
        expect(b - a).toBeGreaterThanOrEqual(r.horizontalM);
        expect(lanesAt(m.data, a)).toBe(east ? 3 : 4);
        expect(r.soffitNavd88).toBeCloseTo(survey.localMhwNavd88! + survey.navClearanceM!, 3);
        const piers = m.piers.filter((s) => s > r.start && s < r.end);
        expect(piers).toHaveLength(east ? 21 : 16);
        for (const s of piers) expect(Math.max(a - s, s - b)).toBeGreaterThan(PIER.along / 2 + 0.3);
        for (let i = 1; i < v.s.length; i++) {
          if (![r.start, r.end].some((s) => v.s[i]! >= s - 50 && v.s[i - 1]! <= s + 50)) continue;
          const p = v.points[i - 1]!, q = v.points[i]!;
          expect(Math.abs(q.h - p.h) / Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThanOrEqual(grade);
        }
        let checked = 0;
        for (const [i, run] of runs.entries()) {
          if (v.s[run.i1]! < a - 0.2 || v.s[run.i0]! > b + 0.2) continue;
          const box = boxes[i]!;
          const slope = Math.atan2(v.points[run.i1]!.h - v.points[run.i0]!.h, v.s[run.i1]! - v.s[run.i0]!);
          const bottom = box.y - box.hy * Math.cos(slope) - box.hx * Math.abs(Math.sin(slope));
          expect(2 * box.hy).toBe(east ? 1.3 : 2.2);
          expect(bottom).toBeGreaterThanOrEqual(navd88ToGameY(r.soffitNavd88));
          checked++;
        }
        expect(checked).toBeGreaterThan(4);
      }
      const [first, last] = m.data.structures!;
      expect(m.sections).toContainEqual({ s0: first!.end, s1: last!.start, kind: 'land' });
    }
  });

  it("carries the lane counts the bridges' records publish (assets/miami/water/bridges.json)", () => {
    // MacArthur's west (ICW) bridge was widened to 4 each way in 2013; its east bridge has 3; Port Boulevard 3 each way.
    const crest = (id: string) => byId(id).viaduct.s[byId(id).viaduct.points.reduce((a, p, i, ps) => (p.h > ps[a]!.h ? i : a), 0)]!;
    expect(lanesAt(byId('macarthur-eb').data, crest('macarthur-eb'))).toBe(4);
    expect(lanesAt(byId('macarthur-wb').data, crest('macarthur-wb'))).toBe(4);
    expect(lanesAt(byId('macarthur-eb').data, 5400)).toBe(3);
    expect(lanesAt(byId('macarthur-wb').data, 300)).toBe(3);
    expect(byId('port-blvd-eb').data.lanes).toBe(3);
    expect(byId('port-blvd-wb').data.lanes).toBe(3);
    // Every lane at least 2.9 m wide between the barriers.
    for (const c of crossings()) {
      const most = Math.max(c.data.lanes, ...(c.data.laneRuns ?? []).map((r) => r[2]));
      expect((c.viaduct.width - 1) / most, c.data.id).toBeGreaterThan(2.9);
    }
  });

  it('keeps twin carriageways barrier to barrier on their divider, never one deck over the other\'s lanes', () => {
    const cs = crossings();
    // Plan boxes, so pairs (and segments) further apart than any twin could be are skipped: same checks, a fraction of
    // the work (the full pairwise sweep ran past the 20 s timeout on CI with F7's 15 low bridges).
    const box = (pts: readonly { x: number; z: number }[]) => {
      let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of pts) [x0, z0, x1, z1] = [Math.min(x0, p.x), Math.min(z0, p.z), Math.max(x1, p.x), Math.max(z1, p.z)];
      return { x0, z0, x1, z1 };
    };
    const boxes = new Map(cs.map((c) => [c, box(c.viaduct.points)]));
    let close = 0;
    for (const a of cs)
      for (const b of cs) {
        if (a === b) continue;
        const need = (a.data.widthM + b.data.widthM) / 2;
        const [ba, bb] = [boxes.get(a)!, boxes.get(b)!];
        const lim = need + 1;
        if (ba.x0 > bb.x1 + lim || bb.x0 > ba.x1 + lim || ba.z0 > bb.z1 + lim || bb.z0 > ba.z1 + lim) continue;
        const ends = [b.viaduct.points[0]!, b.viaduct.points[b.viaduct.points.length - 1]!];
        for (let i = 0; i < a.viaduct.points.length; i += 2) {
          const p = a.viaduct.points[i]!;
          // Joined end to end: one road.
          if (ends.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 45)) continue;
          const n = a.viaduct.points[Math.min(i + 1, a.viaduct.points.length - 1)]!;
          const o = a.viaduct.points[Math.max(0, Math.min(i + 1, a.viaduct.points.length - 1) - 1)]!;
          for (let j = 0; j < b.viaduct.points.length - 1; j++) {
            const [q, r] = [b.viaduct.points[j]!, b.viaduct.points[j + 1]!];
            // Further than `lim` in plan: the distance check below would skip it anyway.
            if (p.x < Math.min(q.x, r.x) - lim || p.x > Math.max(q.x, r.x) + lim || p.z < Math.min(q.z, r.z) - lim || p.z > Math.max(q.z, r.z) + lim) continue;
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            // A low bridge crossing another road over or under it, at an angle (NW 14th St and I-95), isn't its twin
            // (crossings_bake.py TWIN_HEADING); the clearance test below holds those apart in height.
            if ((isLow(a) || isLow(b)) && Math.abs((n.x - o.x) * vx + (n.z - o.z) * vz) < 0.866 * Math.hypot(n.x - o.x, n.z - o.z) * Math.hypot(vx, vz)) continue;
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            const d = Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t);
            if (d > lim || Math.abs(p.h - (q.h + (r.h - q.h) * t)) >= 6) continue;
            close++;
            expect(d, `${a.data.id} at ${a.viaduct.s[i]!.toFixed(0)} by ${b.data.id}`).toBeGreaterThan(need - 0.15);
          }
        }
      }
    // MacArthur, Rickenbacker, Port Blvd and I-95 all run as twins somewhere.
    expect(close).toBeGreaterThan(500);
  });

  /**
   * How far below its LiDAR samples each low bridge is built (m, F7 #1575), where its streets on Miami's ground (#1338)
   * bring its ends and junctions down and the vertical curves into them lower the deck: docs/miami/approximations.md
   * lists each. The rest are held within 0.3 m. A regression guard: raise one only with the doc. (On the flat streets at
   * y 0 before the ground came: NW 7th Avenue 3.1 m, the flyover 2.5, SW 2nd Avenue 1.85, Brickell Avenue's 1.35.)
   */
  const LOWERED: Readonly<Record<string, number>> = {
    // NW 5th Street's one deck: both halves' street junctions (North River Drive, a slip and two service roads, 15 to
    // 40 m off the river) held at street level, the halves level with each other.
    'nw-7th-ave-nb': 2.95,
    'nw-7th-ave-sb': 2.95,
    'nw-7th-st': 1.75,
    'alton-flyover': 1.2,
    // The Collins Canal bridges: Dade Boulevard's junction 11 to 13 m off the canal held at street level.
    'alton-rd-sb': 1.55,
    'west-ave': 1.5,
    'alton-rd-nb': 1.45,
    'nw-11th-st': 0.4,
  };

  it('holds each low bridge within 0.3 m of its own LiDAR deck samples, and flags every deck the LiDAR misses (F7 #1575)', () => {
    let held = 0;
    let bridges = 0;
    const low = new Set<string>();
    for (const c of FULL.crossings)
      for (const cw of c.carriageways) {
        if ((cw.deckProfile ?? c.deckProfile) !== 'low') continue;
        low.add(cw.id);
        let worst = 0;
        for (const [s, navd] of cw.deckSamples ?? []) {
          const y = navd88ToGameY(navd);
          // The measured profile reads them...
          expect(Math.abs(measuredY(cw, s) - y), `${cw.id} profile at ${s}`).toBeLessThan(0.3);
          // ...and what's driven keeps to them, never above by 0.3 m and below by no more than LOWERED says (NW 7th
          // Street's hump: the city curve over it lifts its shoulders 0.5 m).
          expect(roadY(cw, s) - y, `${cw.id} deck at ${s}`).toBeLessThan(cw.id === 'nw-7th-st' ? 0.6 : 0.3);
          worst = Math.max(worst, y - roadY(cw, s));
          held++;
        }
        expect(worst, cw.id).toBeLessThan(LOWERED[cw.id] ?? 0.3);
        // Every bridge has LiDAR samples on it or its stations are flagged L (flat at its approaches: an estimate).
        for (const [a, b] of cw.bridges) {
          const read = (cw.deckSamples ?? []).some(([s]) => s >= a && s <= b);
          const flagged = cw.profile.some(([s, , code]) => s >= a && s <= b && code === 'L');
          expect(read || flagged, `${cw.id} bridge ${a}-${b}`).toBe(true);
          bridges++;
        }
      }
    for (const id of Object.keys(LOWERED)) expect(low.has(id), id).toBe(true);
    expect(low.size).toBe(15);
    expect(bridges).toBeGreaterThanOrEqual(15);
    expect(held).toBeGreaterThan(250);
  });

  it('keeps a shared bridge\'s halves level across its median: no step between them on the bridge (F7 #1575)', () => {
    const decks = DATA.crossings.filter((c) => c.oneDeck);
    expect(decks.map((c) => c.id).sort()).toEqual(['brickell-key-bridge', 'nw-5th-st-bridge', 'sw-2nd-ave-bridge']);
    let side = 0;
    for (const c of decks) {
      const [a, b] = c.carriageways.map((cw) => byId(cw.id));
      for (const [m, o] of [[a!, b!], [b!, a!]] as const)
        m.viaduct.points.forEach((p, i) => {
          if (sectionAt(m.data, m.viaduct.s[i]!) !== 'bridge') return;
          let best = Infinity;
          let h = 0;
          for (let j = 0; j + 1 < o.viaduct.points.length; j++) {
            const [q, r] = [o.viaduct.points[j]!, o.viaduct.points[j + 1]!];
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            const d = Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t);
            if (d < best) [best, h] = [d, q.h + (r.h - q.h) * t];
          }
          // Side by side (barrier to barrier on the median): level within the bake's tolerance.
          if (!c.pairedDeck && best > (m.data.widthM + o.data.widthM) / 2 + 1) return;
          expect(Math.abs(p.h - h), `${m.data.id} at ${m.viaduct.s[i]!.toFixed(0)}`).toBeLessThan(0.1);
          side++;
        });
    }
    expect(side).toBeGreaterThan(80);
  });

  it("keeps the low bridges' piers out of every road under them, and every pier out of a low bridge's road (F7 #1575)", () => {
    const strips = mi3Strips();
    // A column's footprint (PIER 1.6 x 1.8) reaches about 1.2 m from its centre.
    const REACH = 1.2;
    let piers = 0;
    for (const m of crossings())
      for (const b of crossingBoxes(m)) {
        if (b.kind !== 'pier') continue;
        const top = b.y + b.sy / 2;
        for (const o of crossings()) {
          if (o === m || !(isLow(m) || isLow(o))) continue;
          const v = o.viaduct;
          for (let j = 0; j + 1 < v.points.length; j++) {
            const [p, q] = [v.points[j]!, v.points[j + 1]!];
            const lim = v.width / 2 + REACH;
            if (b.x < Math.min(p.x, q.x) - lim || b.x > Math.max(p.x, q.x) + lim || b.z < Math.min(p.z, q.z) - lim || b.z > Math.max(p.z, q.z) + lim) continue;
            if (toSeg(b.x, b.z, p.x, p.z, q.x, q.z) >= lim) continue;
            expect(Math.min(p.h, q.h), `${m.data.id} pier at ${b.x.toFixed(0)},${b.z.toFixed(0)} in ${o.data.id}`).toBeGreaterThan(top);
          }
        }
        if (!isLow(m)) continue;
        piers++;
        // The bake's rule (crossings_bake.py pier_clear, PIER_HEADROOM): wherever the deck's soffit is half a metre or more
        // over the street, a car could pass under it there, so no column stands in it.
        if (top <= PIER_HEADROOM) continue;
        for (const [ax, az, bx, bz, half] of strips) {
          const lim = half + REACH;
          // Further than `lim` in plan on either axis: not in this strip (a cheap reject; the strips are thousands).
          if (b.x < Math.min(ax, bx) - lim || b.x > Math.max(ax, bx) + lim || b.z < Math.min(az, bz) - lim || b.z > Math.max(az, bz) + lim) continue;
          if (toSeg(b.x, b.z, ax, az, bx, bz) < lim) expect.fail(`${m.data.id} pier at ${b.x.toFixed(0)},${b.z.toFixed(0)} on a street`);
        }
      }
    expect(piers).toBeGreaterThan(10);
  });

  it('keeps the complete columns clear of the asphalt below the interstates and all four I-95 ends closed (#1233)', () => {
    const strips = mi3Strips();
    for (const id of ['i-95-nb', 'i-95-sb', 'i-395-eb', 'i-395-wb', 'macarthur-eb', 'macarthur-wb']) {
      const m = byId(id);
      const boxes = crossingBoxes(m);
      expect(boxes.filter((b) => b.kind === 'end')).toHaveLength(id.startsWith('i-95') ? 2 : 0);
      const columns = boxes.filter((b) => b.kind === 'pier' && !m.data.structures?.some((r) => r.start <= b.station! && b.station! <= r.end));
      expect(columns.length).toBeGreaterThan(5);
      for (const b of columns) {
        const reach = Math.hypot(b.sx, b.sz) / 2;
        for (const [ax, az, bx, bz, half] of strips) {
          const limit = half + reach;
          if (b.x < Math.min(ax, bx) - limit || b.x > Math.max(ax, bx) + limit || b.z < Math.min(az, bz) - limit || b.z > Math.max(az, bz) + limit) continue;
          expect(toSeg(b.x, b.z, ax, az, bx, bz), id + ' at ' + b.station).toBeGreaterThan(limit);
        }
      }
    }
  });

  it('stands one pier where two move out of a clear stretch to its same end (F7 #1575)', () => {
    // Piers every 10 m; 20 and 30 are both nearer the clear stretch's start (15) than its end (50).
    const piers = piersOf([{ s0: 0, s1: 100, kind: 'bridge' }], 10, [[15, 50]]);
    expect(piers.filter((s) => s === 15).length).toBe(1);
    expect(piers.some((s) => s > 15 && s < 50)).toBe(false);
    // And no two piers of any carriageway within a pier's length of each other.
    for (const m of crossings()) {
      const at = [...m.piers].sort((a, b) => a - b);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!, m.data.id).toBeGreaterThanOrEqual(PIER.along);
    }
  });

  it("clears every road a low bridge crosses over or under by a car's headroom (F7 #1575)", () => {
    // (MI3's streets under the low bridges are tools/miami/src/crossings-junctions.test.ts's.)
    const HEADROOM = 2.9;
    let crossed = 0;
    for (const a of crossings())
      for (const b of crossings()) {
        if (a === b || !(isLow(a) || isLow(b))) continue;
        const va = a.viaduct;
        const vb = b.viaduct;
        for (let i = 0; i < va.points.length; i++) {
          const p = va.points[i]!;
          for (let j = 0; j + 1 < vb.points.length; j++) {
            const [q, r] = [vb.points[j]!, vb.points[j + 1]!];
            const lim = (va.width + vb.width) / 2;
            if (p.x < Math.min(q.x, r.x) - lim || p.x > Math.max(q.x, r.x) + lim || p.z < Math.min(q.z, r.z) - lim || p.z > Math.max(q.z, r.z) + lim) continue;
            const [vx, vz] = [r.x - q.x, r.z - q.z];
            const t = Math.max(0, Math.min(1, ((p.x - q.x) * vx + (p.z - q.z) * vz) / (vx * vx + vz * vz || 1)));
            if (Math.hypot(p.x - q.x - vx * t, p.z - q.z - vz * t) > lim) continue;
            const h = q.h + (r.h - q.h) * t;
            // a over b: its underside over b's road; level with it, they're one road (a junction or a twin, tested above).
            if (p.h - va.depth > h) {
              expect(p.h - va.depth - h, `${a.data.id} at ${va.s[i]!.toFixed(0)} over ${b.data.id}`).toBeGreaterThan(HEADROOM);
              crossed++;
            }
          }
        }
      }
    expect(crossed).toBeGreaterThan(10);
  });

  it('bakes its sections against the shipped coast: land on land, fill over water', () => {
    // Away from a section's ends (a station either side, and the bake's 30 m join rule), each kind is what the coast says.
    let checked = 0;
    for (const c of crossings()) {
      for (const r of c.sections) {
        if (r.kind === 'bridge' || r.s1 - r.s0 < 20) continue;
        for (let s = r.s0 + 8; s < r.s1 - 8; s += 25) {
          const p = crossingPose(c.viaduct, s);
          const on = MIAMI_LANDS.some((l) => insideRing(l.outline!, p.x, p.z));
          expect(on, `${c.data.id} ${r.kind} at ${s.toFixed(0)}`).toBe(r.kind === 'land');
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('brings every open end on land down to its street (on Miami\'s ground, #1338)', () => {
    let ends = 0;
    for (const c of crossings()) {
      const len = c.viaduct.s[c.viaduct.s.length - 1]!;
      c.data.ends.forEach((e, k) => {
        const s = k ? len : 0;
        if (e !== 'open' || sectionAt(c.data, s) !== 'land') return;
        expect(roadY(c.data, s) - streetAt(c.data.id, s), `${c.data.id} end ${k}`).toBeLessThan(0.1);
        ends++;
      });
    }
    expect(ends).toBeGreaterThan(15);
  });

  it('puts piers under the bridges and fill under the Rickenbacker causeway', () => {
    const eb = byId('macarthur-eb');
    expect(eb.piers.length).toBeGreaterThan(10);
    expect(crossingBoxes(eb).filter((b) => b.kind === 'pier').length).toBeGreaterThan(10);
    expect(crossingBoxes(byId('rickenbacker-eb')).filter((b) => b.kind === 'fill').length).toBeGreaterThan(5);
    for (const c of crossings()) for (const b of crossingBoxes(c)) expect(Number.isFinite(b.y) && b.sy > 0).toBe(true);
  });

  it('stands a solid box behind every retaining wall and fill face, from the street up to the deck', () => {
    // Inside a (pitched) box: the point in its own frame (+x along at its grade, +y square to that, +z across).
    const inside = (b: CrossingBox, x: number, y: number, z: number): boolean => {
      const [dx, dz, g] = [Math.cos(b.yaw), Math.sin(b.yaw), b.grade ?? 0];
      const k = Math.hypot(1, g);
      const [px, py, pz] = [x - b.x, y - b.y, z - b.z];
      const lx = (px * dx + py * g + pz * dz) / k;
      const ly = (-px * dx * g + py - pz * dz * g) / k;
      const lz = -px * dz + pz * dx;
      return Math.abs(lx) <= b.sx / 2 && Math.abs(ly) <= b.sy / 2 && Math.abs(lz) <= b.sz / 2 + 1e-6;
    };
    let walls = 0;
    for (const m of crossings()) {
      const v = m.viaduct;
      const boxes = crossingBoxes(m).filter((b) => b.kind === 'fill');
      for (let i = 0; i + 1 < v.points.length; i++) {
        const [p, q] = [v.points[i]!, v.points[i + 1]!];
        const mid = (v.s[i]! + v.s[i + 1]!) / 2;
        const kind = sectionAt(m.data, mid);
        // The view walls a road on land ON_STREET or more up (crossings-dress raised) and banks causeway fill.
        if (!((kind === 'land' && Math.min(p.h, q.h) > ON_STREET + 1.2) || (kind === 'fill' && Math.min(p.h, q.h) > 2))) continue;
        // (No embankment across a dropped junction's street: crossings.ts noFillAt.)
        if (noFillAt(m.data, v.s[i]!, v.s[i + 1]!)) continue;
        // The street beside it (Miami's ground, #1338), or the water (0 for the fill's test).
        const street = kind === 'land' ? streetAt(m.data.id, mid) : 0;
        const pose = crossingPose(v, mid);
        // Just inside each side's wall, a car's height over the street (or the water), and just under the slab.
        for (const side of [-1, 1]) {
          const [x, z] = [pose.x - pose.dz * side * (v.width / 2 - 0.3), pose.z + pose.dx * side * (v.width / 2 - 0.3)];
          for (const y of [street + 0.6, pose.h - v.depth - 0.1]) {
            // (the deck's own slab, v.depth deep, is the wall above its underside)
        if (y < (kind === 'fill' ? 1 : street + 0.3) || y > pose.h - v.depth - 0.05) continue;
            expect(boxes.some((b) => inside(b, x, y, z)), `${m.data.id} at ${mid.toFixed(0)} side ${side} y ${y.toFixed(1)}`).toBe(true);
            walls++;
          }
        }
      }
    }
    expect(walls).toBeGreaterThan(500);
  });
});

/** crossings_bake.py PIER_HEADROOM: a deck's soffit this far over a street has room for a road under it. */
const PIER_HEADROOM = 0.5;
/** MI3's asphalt strips (y 0) as segments [ax, az, bx, bz, half width]. */
function mi3Strips(): [number, number, number, number, number][] {
  const blockout = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const strips: [number, number, number, number, number][] = [];
  for (let i = 0; i + 1 < blockout.streetStart.length; i++) {
    if (blockout.streetKind[i] !== 0) continue;
    for (let k = blockout.streetStart[i]!; k + 1 < blockout.streetStart[i + 1]!; k++)
      strips.push([blockout.streetXz[2 * k]!, blockout.streetXz[2 * k + 1]!, blockout.streetXz[2 * k + 2]!, blockout.streetXz[2 * k + 3]!, blockout.streetWidth[i]! / 2]);
  }
  return strips;
}

/** Distance in plan from (x, z) to the segment a-b. */
function toSeg(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [vx, vz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
}

/** Even-odd point in ring. */
function insideRing(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

describe('Miami crossings: the same on server and client, in any load order (AC4)', () => {
  // crossings.ts reads the data alone, never a land (Miami's lands are read-only since F10 #1651, so the old test that
  // swapped their rings for the hulls can't run; nothing here could see the swap anyway).
  it('makes the same decks, gaps, sections and boxes from a fresh parse of the same data', () => {
    // A fresh parse of the same text each time (the caches are per data object), so nothing is shared between the two.
    const fresh = () => fingerprint(miamiCrossings(decodeCrossings({ json: MIAMI_CROSSINGS_DATA.json })));
    const first = fresh();
    expect(first.length).toBeGreaterThan(1000);
    expect(fresh()).toBe(first);
  });

  it('works the data out once a process: parse, viaducts, boxes and collider pieces are shared (AC3)', () => {
    expect(decodeCrossings(MIAMI_CROSSINGS_DATA)).toBe(DATA);
    expect(miamiCrossings(DATA)).toBe(crossings());
    const m = crossings()[0]!;
    expect(crossingBoxes(m)).toBe(crossingBoxes(m));
    expect(crossingPieces(crossings())).toBe(crossingPieces(crossings()));
    // Two rooms opening their zones share the pieces and the combined road index.
    const [a, b] = [new PhysicsWorld(layout), new PhysicsWorld(layout)];
    a.openZone('miami', zoneCrossings(crossings()));
    b.openZone('miami', zoneCrossings(crossings()));
    expect(a.viaducts).toBe(b.viaducts);
    expect(a.viaducts.viaducts.length).toBe((layout.viaducts?.length ?? 0) + crossings().length);
    a.freeZone('miami');
    b.freeZone('miami');
    expect(a.viaducts.viaducts.length).toBe(layout.viaducts?.length ?? 0);
    a.dispose();
    b.dispose();
  });
});

describe('Miami crossings in the zone (sliced fill)', () => {
  it('rides the MacArthur only while the zone is open, builds it in budgeted pieces, and frees every collider', () => {
    const physics = new PhysicsWorld(layout);
    const eb = byId('macarthur-eb');
    const crest = eb.viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    const before = physics.colliderCount;
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    physics.openZone('miami', zoneCrossings(crossings()));
    // The road is in the index at once (cars ride its profile through carGround) though nothing is built yet.
    expect(physics.colliderCount).toBe(before);
    const v = physics.viaductUnder(crest.x, crest.z);
    expect(v && Math.abs(v.h - crest.h)).toBeLessThan(0.05);
    // Every piece small enough that a frame's fill stays near its budget (AC1/AC2: never all ~5,600 at once).
    const pieces = crossingPieces(crossings());
    const most = Math.max(...pieces.map((p) => p.cost));
    expect(most).toBeLessThanOrEqual(60);
    expect(pieces.reduce((t, p) => t + p.cost, 0)).toBeGreaterThan(3000);
    // The client's per-frame fill (80, nothing forced): each call makes at most its budget plus one piece (MI3's ground
    // pieces are in the same queue).
    const biggest = Math.max(most, ...zonePieces(layout.lands, 'miami').map((p) => p.cost));
    let calls = 0;
    do {
      const n0 = physics.colliderCount;
      physics.fillZone('miami', [{ x: crest.x, z: crest.z }], 80, 0);
      expect(physics.colliderCount - n0).toBeLessThanOrEqual(80 + biggest);
      calls++;
    } while (physics.zonePending('miami') > 0);
    expect(calls).toBeGreaterThan(50);
    expect(Math.abs(physics.carGround(crest.x, crest.z, crest.h + 0.5).y - crest.h)).toBeLessThan(0.05);
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(before);
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    expect(physics.carGround(crest.x, crest.z, crest.h + 0.5).y).toBeLessThan(0);
    physics.dispose();
  });

  it('the zone without crossings has the same ground pieces (the crossings add, never change, MI3\'s)', () => {
    const ground = zonePieces(layout.lands, 'miami');
    const physics = new PhysicsWorld(layout);
    physics.openZone('miami', zoneCrossings(crossings()));
    // Take every tile, make nothing (a zero budget): all of them wait.
    physics.fillZone('miami', [], 0);
    // Docks, rescue stations and park fixtures share this queue with the crossings.
    const park = playgroundPieces().length + gymPieces().length + weightPieces().length + promenadePieces().length + lummusWallPieces().length;
    expect(physics.zonePending('miami')).toBe(ground.length + crossingPieces(crossings()).length + mooringPieces().length + stationPieces().length + park);
    physics.freeZone('miami');
    physics.dispose();
  });

  it('loads and frees the crossings per tile with the rest (F4 #1572): only near a player, all gone once they leave', () => {
    const physics = new PhysicsWorld(layout);
    const eb = byId('macarthur-eb');
    const crest = eb.viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    const before = physics.colliderCount;
    physics.openZone('miami', zoneCrossings(crossings()));
    const at = [{ x: crest.x, z: crest.z }];
    while (physics.fillZone('miami', at, 400, 0, MIAMI_PREDICT_REACH) > 0);
    const { loaded, total } = physics.zoneTiles('miami');
    expect(loaded).toBeGreaterThan(0);
    expect(loaded).toBeLessThan(total);
    expect(byId('s-miami-ave-nb').viaduct.passage!.soffit).toBeCloseTo(navd88ToGameY(6.461), 3);
    expect(physics.viaducts.lowestSoffit).toBeLessThan(navd88ToGameY(6.461));
    // The crest's deck is solid (a car rests on it) though far crossings aren't made.
    expect(Math.abs(physics.carGround(crest.x, crest.z, crest.h + 0.5).y - crest.h)).toBeLessThan(0.05);
    const all = crossingPieces(crossings()).reduce((t, p) => t + p.cost, 0);
    expect(physics.zoneBuilt('miami')).toBeLessThan(all);
    // The player leaves for the far west of Miami: the MacArthur's tiles are freed.
    const away = [{ x: crest.x - 6000, z: crest.z }];
    while (physics.trimZone('miami', away, MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK) > 0);
    expect(physics.zoneBuilt('miami')).toBe(0);
    expect(physics.colliderCount).toBe(before);
    physics.freeZone('miami');
    expect(physics.viaducts.lowestSoffit).toBe(Infinity);
    physics.dispose();
  });
});

describe("Miami's seawall at the crossings' landings (F2 #1570)", () => {
  /** The road's centreline as segments with their height, for every carriageway. */
  const segments = () =>
    crossings().flatMap((c) =>
      c.viaduct.points.slice(1).map((b, i) => ({ c, a: c.viaduct.points[i]!, b, depth: c.viaduct.depth })),
    );

  it('leaves no invisible rail across any road: wherever a deck passes a walled edge, it clears the rail or the edge has none', () => {
    // The segments by the 50 m squares their box (grown by the reach) touches, so each wall checks only its own.
    const CELL = 50;
    const bins = new Map<string, ReturnType<typeof segments>>();
    for (const s of segments()) {
      const r = s.c.viaduct.width / 2 + 0.5;
      for (let cx = Math.floor((Math.min(s.a.x, s.b.x) - r) / CELL); cx <= Math.floor((Math.max(s.a.x, s.b.x) + r) / CELL); cx++)
        for (let cz = Math.floor((Math.min(s.a.z, s.b.z) - r) / CELL); cz <= Math.floor((Math.max(s.a.z, s.b.z) + r) / CELL); cz++) {
          const k = `${cx},${cz}`;
          (bins.get(k) ?? bins.set(k, []).get(k)!).push(s);
        }
    }
    let gaps = 0;
    for (const l of MIAMI_LANDS) {
      if (!l.outline || l.kind === 'sand') continue;
      const walls = coastWalls(layout.lands, l);
      const g = coastGrid(l.outline);
      for (let i = 0; i < walls.length; i++) {
        if (l.seawallGaps?.has(i)) gaps++;
        if (walls[i] !== 1) continue;
        const near = new Set<ReturnType<typeof segments>[number]>();
        for (let cx = Math.floor(Math.min(g.ax[i]!, g.bx[i]!) / CELL); cx <= Math.floor(Math.max(g.ax[i]!, g.bx[i]!) / CELL); cx++)
          for (let cz = Math.floor(Math.min(g.az[i]!, g.bz[i]!) / CELL); cz <= Math.floor(Math.max(g.az[i]!, g.bz[i]!) / CELL); cz++)
            for (const s of bins.get(`${cx},${cz}`) ?? []) near.add(s);
        for (const s of near) {
          const reach = s.c.viaduct.width / 2 + 0.5;
          if (segDistance(s.a.x, s.a.z, s.b.x, s.b.z, g.bx[i]!, g.bz[i]!, g.ax[i]!, g.az[i]!) > reach) continue;
          // The rail stands 20 m over the parapet: the deck's underside must be over it.
          expect(Math.min(s.a.h, s.b.h) - s.depth, `${l.name} edge ${i} across ${s.c.data.id}`).toBeGreaterThan(SEAWALL_TOP + 20);
        }
      }
    }
    expect(gaps).toBeGreaterThan(20);
  });

  it('opens the wall where a road comes down onto a land: no parapet under a low deck', () => {
    for (const l of MIAMI_LANDS) {
      if (!l.outline || !l.seawallGaps) continue;
      const walls = coastWalls(layout.lands, l);
      for (const [i, mode] of l.seawallGaps) expect(walls[i], `${l.name} edge ${i}`).toBe(mode === 0 ? 0 : walls[i] === 0 ? 0 : 2);
    }
  });
});

/** Least distance between segments ab and cd. */
function segDistance(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) => (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
  const [d1, d2, d3, d4] = [cross(ax, az, bx, bz, cx, cz), cross(ax, az, bx, bz, dx, dz), cross(cx, cz, dx, dz, ax, az), cross(cx, cz, dx, dz, bx, bz)];
  if (d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0) return 0;
  const pt = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => {
    const [vx, vz] = [rx - qx, rz - qz];
    const l2 = vx * vx + vz * vz;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - qx) * vx + (pz - qz) * vz) / l2));
    return Math.hypot(px - (qx + vx * t), pz - (qz + vz * t));
  };
  return Math.min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz));
}

describe("the crossings' place-link cars (F2 #1570)", () => {
  // Regression: MacArthur's Cheetah stood 24 degrees across its deck, 3 m off centre, and ran into the parapet 24 m on
  // (found driving it in game); Brickell Avenue's 12 degrees. Each now sits on its deck, square to it, so a tester who
  // gets in and holds the throttle drives along the crossing.
  it('parks each one on its carriageway, square to the road', () => {
    const near: Record<string, string> = { macarthur: 'macarthur-eb', venetian: 'venetian', 'brickell-bridge': 'brickell-ave-bridge', rickenbacker: 'rickenbacker-eb' };
    for (const [place, id] of Object.entries(near)) {
      const at = SUPERCAR_SPOT_PLACES.find((e) => e.place === place)!.at!;
      const m = crossings().find((c) => c.data.id === id)!;
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      let best = { d: Infinity, dx: 0, dz: 0 };
      for (let s = 0; s <= len; s += 0.5) {
        const p = crossingPose(m.viaduct, s);
        const d = Math.hypot(p.x - at.x, p.z - at.z);
        if (d < best.d) best = { d, dx: p.dx, dz: p.dz };
      }
      expect(best.d, place).toBeLessThan(m.viaduct.width / 2 - 2);
      const along = Math.abs(-Math.sin(at.yaw) * best.dx - Math.cos(at.yaw) * best.dz);
      expect(along, place).toBeGreaterThan(Math.cos((3 * Math.PI) / 180));
    }
  });
});

describe('driving the crossings end to end (AC5)', () => {
  /** Every carriageway with a street at one end at least (I-395 and I-95 are scenery, seen and not driven). */
  const open = () => crossings().filter((c) => c.crossing.kind !== 'scenery' && c.data.ends.includes('open'));
  /** Cruising speed (m/s): ~110 km/h, the speed someone takes a causeway at. */
  const CRUISE = 30;

  /** Preview the tightest bend in the next 40 m. A change in unit tangent over 10 m
   * estimates curvature, so v² times that curvature is lateral acceleration. Aim for
   * 9 m/s², keeping at least 20 m/s even on the Venetian's sharp street turns. */
  function cornerSpeed(road: MiamiCrossing['viaduct'], s: number): number {
    let previous = crossingPose(road, Math.max(0, s - 10));
    let bend = 0;
    for (let q = s; q <= s + 40; q += 10) {
      const next = crossingPose(road, q);
      bend = Math.max(bend, Math.hypot(next.dx - previous.dx, next.dz - previous.dz));
      previous = next;
    }
    return bend === 0 ? CRUISE : Math.max(20, Math.min(CRUISE, Math.sqrt((9 * 10) / bend)));
  }

  let sim: Simulation;
  beforeAll(() => {
    // On Miami's shipped ground (#1338), as a room has it: the roads on land come down to that.
    sim = new Simulation(withMiamiGround(layout, shippedGround()));
    // The zone whole, as a player's arrival makes it: ground, seawalls, crossings and every building.
    sim.physics.buildZone('miami', zoneCrossings(crossings()));
    new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA), shippedHeroParts(), shippedGround()).build(sim.physics, [], Infinity, Infinity);
  }, 120_000);

  /**
   * Drives a Cheetah along the carriageway from `s0` to `s1`, steering for a point ahead on its centreline (or `aim`
   * metres right of it: past a barrier, it keeps pressing into it).
   */
  function drive(m: Pick<MiamiCrossing, 'viaduct'>, s0: number, s1: number, aim = 0, city = false) {
    const v0 = m.viaduct;
    const p = crossingPose(v0, s0);
    const yaw = Math.atan2(-p.dx, -p.dz);
    // Pressing into a barrier, it starts at cruising speed (a scrape at speed is the test).
    // Use a reserved supercar id. The traffic hash gives id 900 the compact's chassis.
    const car = { ...createVehicle(1, p.x, p.z, yaw), y: p.h, ...(aim ? { speed: CRUISE } : {}) };
    expect(carSpec(car).id).toBe('cheetah');
    sim.setVehicle(car);
    const v = sim.vehicles.get(car.id)!;
    const trace: { s: number; y: number; road: number; lateral: number; speed: number }[] = [];
    let s = s0;
    const limit = Math.ceil((s1 - s0) / (city ? 5 : 8) / TICK_DT) + 600;
    for (let t = 0; t < limit && s < s1; t++) {
      // Where along the line the car is: the nearest point, searched forward from the last.
      let best = Infinity;
      for (let q = s; q <= s + 12; q += 0.5) {
        const r = crossingPose(v0, q);
        const d = Math.hypot(r.x - v.x, r.z - v.z);
        if (d < best) [best, s] = [d, q];
      }
      const here = crossingPose(v0, s);
      const lateral = (v.x - here.x) * -here.dz + (v.z - here.z) * here.dx;
      trace.push({ s, y: v.y, road: here.h, lateral, speed: v.speed });
      const ahead = crossingPose(v0, Math.min(s1 + 20, s + (city ? 3 : 10) + Math.abs(v.speed) * 0.6));
      const want = Math.atan2(-(ahead.x - ahead.dz * aim - v.x), -(ahead.z + ahead.dx * aim - v.z));
      let err = want - v.yaw;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      // The barrier scrape still attacks the wall at full cruise. On a normal run, ease off and brake before turns.
      const throttle = aim ? (v.speed < CRUISE ? 1 : 0) : Math.max(-1, Math.min(1, ((city ? 8 : cornerSpeed(v0, s)) - v.speed) * 0.5));
      sim.driveAI(v, { throttle, steer: Math.max(-1, Math.min(1, -err * 3)) }, TICK_DT);
    }
    sim.removeVehicle(car.id);
    return { trace, reached: s };
  }

  const brickell = () => byId('brickell-ave-bridge').draw!;

  it('matches FHWA 870759 and all 13 independent closed-deck returns on both ways (#1229)', () => {
    const b = brickell();
    expect(b.width).toBeCloseTo(30.4, 1);
    expect(b.south - b.north).toBeCloseTo(127.7, 1);
    expect(b.survey!.channel).toBeCloseTo(27.432, 3);
    const [x, z] = toWorld(b, 0, 0);
    expect(clearanceAt([b], x, z) + WATER_LEVEL - navd88ToGameY(0.06)).toBeCloseTo(6.98, 3);
    // County z for matching the six cross-sections only, then handoff-2 OSM stations. No county plan ships.
    const samples = [[625.76, 7.591], [605.76, 8.791], [585.76, 9.511], [565.76, 9.671], [535.76, 9.281], [505.76, 7.751],
      [630.72, 7.351], [611.59, 8.481], [592.47, 9.321], [573.35, 9.641], [554.23, 9.621], [535.12, 9.261], [516.02, 8.341]] as const;
    for (const [id, lanes] of [['brickell-ave-bridge', 3], ['brickell-ave-bridge-sb', 2]] as const) {
      const m = byId(id), v = m.viaduct;
      expect(m.data.lanes).toBe(lanes);
      expect(m.draw).toBe(b);
      expect(Math.sign(v.points.at(-1)!.z - v.points[0]!.z)).toBe(lanes === 3 ? -1 : 1);
      for (const [localZ, navd] of samples) {
        const z = miamiPlaceExact(0, localZ)[1];
        const i = v.points.findIndex((p, k) => k && (p.z - z) * (v.points[k - 1]!.z - z) <= 0);
        const a = v.points[i - 1]!, c = v.points[i]!;
        const x = a.x + (c.x - a.x) * (z - a.z) / (c.z - a.z);
        const actual = sim.physics.carGround(x, z).y;
        expect(Math.abs(actual - navd88ToGameY(navd)), id + ' sample ' + localZ).toBeLessThan(0.3);
        // The southbound pavement shifts west to meet the median. Check the raw OSM way
        // against the whole inventory width and the shifted lanes against their own edges.
        const way = m.data.points;
        const j = way.findIndex((q, k) => k > 0 && (q[1] - z) * (way[k - 1]![1] - z) <= 0);
        const [ax, az] = way[j - 1]!, [cx, cz] = way[j]!;
        const centre = ax + (cx - ax) * (z - az) / (cz - az);
        expect(Math.abs(toLocal(b, centre, z)[0]) + 9.9 / 2 + 1).toBeLessThan(b.width / 2 - 0.45);
        expect(v.width / 2 - 0.45 - lanes * 3.3 / 2).toBeGreaterThan(1);
      }
    }
  });

  it('drives Brickell north and south from street to street without a joint impact or jump (#1229)', () => {
    for (const id of ['brickell-ave-bridge', 'brickell-ave-bridge-sb']) {
      const m = byId(id), end = m.viaduct.s.at(-1)!;
      const { trace, reached } = drive(m, 0, end);
      expect(reached, id).toBeGreaterThanOrEqual(end - 1);
      for (const p of trace) {
        expect(Math.abs(p.lateral)).toBeLessThan(m.viaduct.width / 2 - 1);
        expect(Math.abs(p.y - p.road)).toBeLessThan(0.3);
        if (p.s > 75 && p.s < 220) expect(p.speed).toBeGreaterThan(15);
      }
    }
  });

  it('keeps the lower level below the approaches and water under the leaves separate from the roadway (#1229)', () => {
    const b = brickell();
    for (const s of [-42, 0, 42]) {
      const [x, z] = toWorld(b, 5, s);
      const top = deckAt(b, s)!.h;
      expect(sim.physics.slopeAt(x, z, top)).toBeCloseTo(top, 3);
      expect(sim.physics.slopeAt(x, z, WATER_LEVEL)).toBeUndefined();
      expect(sim.physics.carGround(x, z, WATER_LEVEL).y).toBeLessThan(top - b.survey!.depth);
      expect(sim.physics.walkNpc(x, WATER_LEVEL, z, 0.05, 0).y).toBeLessThan(top - b.survey!.depth);
    }
  });

  it('walks both outside sidewalks through the closed hinges with the player capsule (#1229)', () => {
    const b = brickell(), f = b.survey!, physics = sim.physics;
    const id = 60_001;
    for (const side of [-1, 1]) {
      const lane = side * (b.width / 2 - 1.35);
      const [x, z] = toWorld(b, lane, side * 41);
      physics.addCharacter(id, x, physics.carGround(x, z).y, z);
      try {
        let farthest = 0;
        for (let step = 0; step < 500; step++) {
          const p = physics.moveCharacter(id, -side * f.sin / 6, -side * f.cos / 6);
          const [across, along] = toLocal(b, p.x, p.z);
          expect(Math.abs(across - lane)).toBeLessThan(0.45);
          expect(Math.abs(p.y - deckAt(b, along)!.h)).toBeLessThan(0.25);
          farthest = -side * along;
        }
        expect(farthest).toBeGreaterThan(40);
      } finally {
        physics.removeCharacter(id);
      }
    }
  });

  it('stops walkers and car noses at both Brickell gates, lets a trapped driver launch and leaves no phantom slab (#1229)', () => {
    const b = brickell(), physics = sim.physics, index = physics.bridges.indexOf(b);
    expect(index).toBe(4);
    sim.bridgeStates[index] = { phase: LeafPhase.Open, since: 0 };
    sim.setBridgeTick(1);
    try {
      for (const side of [1, -1]) {
        const line = gateLines(b).south;
        const [x, z] = toWorld(b, side * 6, side * (line + 8));
        const yaw = b.survey!.yaw + (side < 0 ? Math.PI : 0);
        const y = physics.carGround(x, z).y;
        sim.setVehicle({ ...createVehicle(1, x, z, yaw), y, speed: 20 });
        const car = sim.vehicles.get(1)!;
        for (let t = 0; t < 45; t++) sim.driveAI(car, { throttle: 1, steer: 0 }, TICK_DT);
        const along = () => side * toLocal(b, car.x, car.z)[1];
        expect(along()).toBeGreaterThan(line + 1.8);
        expect(along()).toBeLessThan(line + 4);
        expect(car.speed).toBe(0);
        sim.removeVehicle(1);
        let p = { x, y, z };
        for (let t = 0; t < 90; t++) p = physics.walkNpc(p.x, p.y, p.z, -Math.sin(yaw) / 6, -Math.cos(yaw) / 6);
        expect(side * toLocal(b, p.x, p.z)[1]).toBeGreaterThanOrEqual(line);
        expect(side * toLocal(b, p.x, p.z)[1]).toBeLessThan(line + 1);
        const [cx, cz] = toWorld(b, side * 6, side * 12);
        sim.setVehicle({ ...createVehicle(1, cx, cz, yaw), y: deckAt(b, side * 12, LEAF_OPEN)!.h, speed: 34 });
        const fast = sim.vehicles.get(1)!;
        let airborne = false;
        for (let i = 0; i < 30; i++) {
          sim.driveAI(fast, { throttle: 1, steer: 0 }, TICK_DT);
          if ((fast.vy ?? 0) > 0) airborne = true;
        }
        expect(airborne).toBe(true);
        expect(side * toLocal(b, fast.x, fast.z)[1]).toBeLessThan(-3);
        sim.removeVehicle(1);
      }
      const [x, z] = toWorld(b, 4, 0);
      expect(bridgeSurface(physics.bridges, x, z, physics.bridgeAngles)).toBeNull();
      expect(physics.carGround(x, z).y).toBeLessThan(0);
      expect(physics.raycast(x, 20, z, 0, -1, 0, 15)).toBeFalsy();
    } finally {
      sim.removeVehicle(1);
      sim.bridgeStates[index] = { phase: LeafPhase.Closed, since: 0 };
      sim.setBridgeTick(2);
    }
  });

  it('predicts a driver past both Brickell hinges on the streamed client and stops on a warning (#1229)', () => {
    const b = brickell(), f = b.survey!;
    const client = new Simulation(withMiamiGround(layout, shippedGround()));
    const zone = zoneCrossings(crossings());
    client.physics.openZone('miami', zone);
    while (client.physics.fillZone('miami', [f], 80, 0, MIAMI_PREDICT_REACH) > 0);
    try {
      expect(client.physics.bridges[4]).toBe(b);
      for (const phase of [LeafPhase.Closed, LeafPhase.Warning]) {
        const [x, z] = toWorld(b, 6, 40);
        const yaw = f.yaw;
        for (const world of [sim, client]) {
          world.bridgeStates[4] = { phase, since: 0 };
          world.setBridgeTick(0);
          world.setVehicle({ ...createVehicle(1, x, z, yaw), y: deckAt(b, 40)!.h, speed: 20, driver: 1 });
          world.setPlayer(1, { x, y: world.vehicles.get(1)!.y, z, vx: 0, vz: 0, yaw, vehicle: 1 });
        }
        const predict = new Predictor(client, 1);
        for (let tick = 1; tick <= 100; tick++) {
          const input = { seq: tick, moveX: 0, moveZ: -1, yaw, buttons: 0 };
          sim.setBridgeTick(tick);
          sim.applyInput(1, input, TICK_DT);
          predict.apply(input);
          const car = sim.vehicles.get(1)!;
          expect(predict.vehicle).toMatchObject({ x: car.x, y: car.y, z: car.z, speed: car.speed });
          if (tick % 10 === 0) predict.reconcile({ ...sim.players.get(1)! }, [{ ...car }], tick, { states: sim.bridgeStates, tick });
        }
        const car = predict.vehicle!;
        const along = toLocal(b, car.x, car.z)[1];
        if (phase === LeafPhase.Warning) expect(along).toBeGreaterThan(gateLines(b).south);
        else expect(along).toBeLessThan(b.openNorth);
      }
    } finally {
      sim.removePlayer(1);
      sim.removeVehicle(1);
      sim.bridgeStates[4] = { phase: LeafPhase.Closed, since: 0 };
      sim.setBridgeTick(0);
      client.dispose();
    }
  });

  it('stops jet skis and speedboats at the piles and between them on both Brickell fenders (#1229)', () => {
    const b = brickell();
    for (const side of [1, -1]) for (const model of [VehicleModel.JetSki, VehicleModel.Speedboat]) {
      for (const across of [0, 5.4, 16.2, -12.6]) {
        const [x, z] = toWorld(b, across, 0);
        const yaw = b.survey!.yaw + (side === 1 ? Math.PI : 0);
        sim.setVehicle(createBoat(1, x, z, yaw, model));
        const v = sim.vehicles.get(1)!;
        try {
          for (let i = 0; i < 120; i++) {
            sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
            const [q, s] = toLocal(b, v.x, v.z);
            expect(side * s).toBeLessThan(fenderLine(b, q));
          }
          expect(side * toLocal(b, v.x, v.z)[1]).toBeGreaterThan(7);
        } finally {
          sim.removeVehicle(1);
        }
      }
    }
  });

  it('passes a cruiser both ways under closed Brickell and requires an opening for an 8 m mast (#1229)', () => {
    const b = brickell();
    for (const sign of [1, -1]) {
      const [x, z] = toWorld(b, 34 * sign, 0);
      const boat = createBoat(1, x, z, b.survey!.yaw + sign * Math.PI / 2);
      const mast = { ...boatSpec(boat), airDraft: 8 };
      const f = b.survey!;
      expect(underDeck([b], mast, f.x, f.z, boat.yaw, [0], sim.physics.viaducts)).toBe(true);
      expect(underDeck([b], mast, f.x, f.z, boat.yaw, [LEAF_OPEN], sim.physics.viaducts)).toBe(false);
      sim.setVehicle(boat);
      const v = sim.vehicles.get(1)!;
      for (let t = 0; t < 18 / TICK_DT && sign * toLocal(b, v.x, v.z)[0] > -32; t++) sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
      sim.removeVehicle(1);
      expect(sign * toLocal(b, v.x, v.z)[0]).toBeLessThanOrEqual(-32);
    }
  });

  it('drives a continuous round trip from Brickell Avenue around the island entry circle (#1230)', () => {
    // OSM street ids in travel order. This is only the steering guide.
    // All surfaces, buildings and collisions are from the live zone.
    const proc = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(path: string, enc: string): string } } }).process;
    const { items } = JSON.parse(proc.getBuiltinModule('node:fs').readFileSync(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/streets.json`, 'utf8')) as {
      items: { id: string; points: [number, number][] }[];
    };
    const route = ['8b3ed51b', '2513baa6', '9b9991bf', '99c8148b', '8706aac7', '62133d9c', '22507870', '12516378', '5ea52fbc', 'e81f70fe', '77d108ff'];
    const guide = resample(route.flatMap((id) => items.find((s) => s.id.startsWith(id))!.points.map(([x, z]) => miamiPlaceExact(x, z))));
    const points = guide.map((p) => ({ ...p, h: sim.physics.viaducts.surfaceAt(p.x, p.z)?.h ?? miamiGroundY(p.x, p.z, shippedGround()) }));
    const end = guide.at(-1)!.s;
    const { reached, trace } = drive({ viaduct: { id: 'guide', points, s: guide.map((p) => p.s), width: 6, depth: 0, gaps: [] } }, 1, end - 2, 0, true);
    expect(reached).toBeGreaterThan(end - 4);
    for (const p of trace) expect(Math.abs(p.lateral), 'at ' + p.s).toBeLessThan(3);
  }, 60_000);

  it('applies Brickell Key headroom to the full slab without declaring a navigation station (#1230)', () => {
    const road = byId('brickell-key-in').viaduct;
    const p = crossingPose(road, 235);
    const yaw = Math.atan2(p.dz, -p.dx);
    const test = (model: number, off: number) => {
      const boat = createBoat(1, p.x, p.z, yaw, model);
      return underDeck([], boatSpec(boat), p.x - p.dz * off, p.z + p.dx * off, yaw, [], sim.physics.viaducts);
    };
    expect(test(VehicleModel.Paloma, 0)).toBe(true);
    expect(test(VehicleModel.Paloma, 24)).toBe(false);
    expect(test(VehicleModel.JetSki, 0)).toBe(false);
  });

  it('sails all civilian hulls through the two NOAA MacArthur openings and stops an overheight bow (#1227)', () => {
    const eb = byId('macarthur-eb'), wb = byId('macarthur-wb');
    for (const r of eb.data.structures!) {
      const other = wb.data.structures!.find((q) => q.horizontalM === r.horizontalM)!;
      const centre = (m: MiamiCrossing, [a, b]: readonly number[]) => crossingPose(m.viaduct, (a! + b!) / 2);
      const p = centre(eb, r.opening), q = centre(wb, other.opening);
      const yaw = Math.atan2(p.x - q.x, p.z - q.z);
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const blocked = (s: number) => underDeck([], DESTROYER, p.x + fx * (s - DESTROYER.halfLength), p.z + fz * (s - DESTROYER.halfLength), yaw, [], sim.physics.viaducts);
      expect(blocked(-12)).toBe(false);
      expect(blocked(0)).toBe(true);
      for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib, VehicleModel.Airboat]) {
        const boat = createBoat(1, p.x - 30 * fx, p.z - 30 * fz, yaw, model);
        expect(boatSpec(boat).airDraft + 1).toBeLessThan(CROSSINGS_JSON.crossings.find((x) => x.id === r.surveyId)!.navClearanceM!);
        sim.setVehicle(boat);
        const v = sim.vehicles.get(boat.id)!;
        const past = () => (v.x - q.x) * fx + (v.z - q.z) * fz;
        for (let i = 0; i < 25 / TICK_DT && past() < 25; i++) sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
        sim.removeVehicle(boat.id);
        expect(past(), r.surveyId + ' model ' + model).toBeGreaterThanOrEqual(25);
      }
    }
  });

  it('drives South Miami Avenue south on the west deck and north on the east deck, street to street (#1228)', () => {
    // The original carriageway keys have reversed suffixes. Travel follows the OSM points.
    const west = byId('s-miami-ave-nb'), east = byId('s-miami-ave-sb');
    expect(west.viaduct.points[0]!.x).toBeLessThan(east.viaduct.points.at(-1)!.x);
    for (const [road, direction, limit] of [[west, 1, 0.063], [east, -1, 0.066]] as const) {
      const { points, s } = road.viaduct;
      for (let i = 1; i < points.length; i++) {
        expect((points[i]!.z - points[i - 1]!.z) * direction).toBeGreaterThan(0);
        expect(Math.abs(points[i]!.h - points[i - 1]!.h) / (s[i]! - s[i - 1]!)).toBeLessThanOrEqual(limit);
      }
      const end = s.at(-1)!;
      const { trace, reached } = drive(road, 0, end);
      expect(reached).toBeGreaterThanOrEqual(end - 1);
      for (const p of trace) expect(Math.abs(p.y - p.road)).toBeLessThan(0.3);
    }
  });

  it('keeps the paving on South River Drive clear of the SW 1st Street deck (#2064)', () => {
    const field = shippedGround();
    const v = byId('sw-1st-st').viaduct;
    // The old terrain reached the road surface at station 122.7. Include
    // both verges and reserve 10 cm for the kerb above the ground mesh.
    let clearance = Infinity;
    for (let s = 108; s <= 142; s += 0.5) {
      const p = crossingPose(v, s);
      for (let offset = -v.width / 2; offset <= v.width / 2; offset += 0.5) {
        const ground = miamiGroundY(p.x - p.dz * offset, p.z + p.dx * offset, field);
        clearance = Math.min(clearance, p.h - v.depth - ground - 0.1);
      }
    }
    expect(clearance).toBeGreaterThan(4.5);
  });

  it('walks the South River Drive sidewalk under SW 1st Street and back (#2064)', () => {
    const field = shippedGround();
    const world = sim.physics;
    const route = [
      miamiPlaceExact(-6958.8, 214), miamiPlaceExact(-6948.9, 230.2),
      miamiPlaceExact(-6943.7, 240.8), miamiPlaceExact(-6939.2, 254),
    ];
    const [x, z] = route[0]!;
    world.addCharacter(1, x, miamiGroundY(x, z, field), z);
    try {
      let error = 0, lift = 0;
      for (const path of [route, [...route].reverse()]) {
        for (let i = 1; i < path.length; i++) {
          const [ax, az] = path[i - 1]!, [bx, bz] = path[i]!;
          const steps = Math.ceil(Math.hypot(bx - ax, bz - az) * 10);
          const dx = (bx - ax) / steps, dz = (bz - az) / steps;
          for (let j = 1; j <= steps; j++) {
            const p = world.moveCharacter(1, dx, dz);
            error = Math.max(error, Math.hypot(p.x - ax - dx * j, p.z - az - dz * j));
            lift = Math.max(lift, Math.abs(p.y - miamiGroundY(p.x, p.z, field)));
          }
        }
      }
      expect(error).toBeLessThan(0.3);
      expect(lift).toBeLessThan(0.1);
    } finally {
      world.removeCharacter(1);
    }
  });

  it.each([
    { ids: ['sw-2nd-ave-nb', 'sw-2nd-ave-sb'], a: miamiPlaceExact(-6612, 665), b: miamiPlaceExact(-6545, 697) },
    { ids: ['sw-1st-st'], a: miamiPlaceExact(-6909, 193), b: miamiPlaceExact(-6871, 249) },
    { ids: ['w-flagler'], a: miamiPlaceExact(-6956, 65), b: miamiPlaceExact(-6925, 128) },
  ])('takes a civilian boat through the river under $ids in both directions (#1221)', ({ ids, a, b }) => {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const dx = to[0] - from[0], dz = to[1] - from[1];
      const boat = createBoat(1, from[0], from[1], Math.atan2(-dx, -dz), VehicleModel.Speedboat);
      sim.setVehicle(boat);
      const v = sim.vehicles.get(boat.id)!;
      const seen = new Set<string>();
      const left = () => (to[0] - v.x) * dx + (to[1] - v.z) * dz;
      for (let i = 0; i < 20 / TICK_DT && left() > 0; i++) {
        sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
        const index = sim.physics.viaducts;
        const road = index.surfaceAt(v.x, v.z);
        if (road) seen.add(index.viaducts[road.viaduct]!.id);
      }
      sim.removeVehicle(boat.id);
      expect(left(), [v.x, v.z].join(',')).toBeLessThanOrEqual(0);
      for (const id of ids) expect(seen).toContain(`miami:${id}`);
    }
  });

  it('hits the I-95 river parapet in low flight and clears it above the deck without a far-land push (#1233)', () => {
    const road = byId('i-95-nb').viaduct;
    const p = crossingPose(road, 3065);
    // From open water on the east, fly across the road normal at the same speed.
    const heading = Math.atan2(-p.dz, p.dx);
    for (const low of [true, false]) {
      const heli = createAircraft(901, p.x - p.dz * 40, p.z + p.dx * 40, heading, VehicleModel.Apache, p.h + (low ? -2 : 15));
      Object.assign(heli, { speed: 30, vy: 0, steer: 1 });
      sim.setVehicle(heli);
      const v = sim.vehicles.get(heli.id)!;
      let impact = 0;
      const distance = () => (v.z - p.z) * p.dx - (v.x - p.x) * p.dz;
      try {
        for (let i = 0; i < 3 / TICK_DT && !impact && distance() > -10; i++) {
          expect(farLandEdge(v.x, v.z)).toBeNull();
          stepAircraft(v, { forward: 1, side: 0, lift: 0, heading, aim: 0 }, TICK_DT, true, sim.physics, {
            crash: (_, speed) => { impact = speed; },
          }, SEA_BOUNDS);
        }
        if (low) {
          expect(impact).toBeGreaterThan(aircraftSpec(v).safeLanding);
          expect(distance()).toBeGreaterThan(road.width / 2);
          expect(distance()).toBeLessThan(road.width / 2 + 12);
        } else {
          expect(impact).toBe(0);
          expect(distance()).toBeLessThan(-road.width / 2);
        }
      } finally {
        sim.removeVehicle(heli.id);
      }
    }
  });

  it('runs all civilian hulls both ways beneath the two modeled I-95 river decks (#1233)', () => {
    // A game route within the river, independent of the unresolved position of the 22.8 m opening.
    const a = miamiPlaceExact(-6795, 450), b = miamiPlaceExact(-6718, 540);
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib, VehicleModel.Airboat]) {
      for (const [from, to] of [[a, b], [b, a]] as const) {
        const dx = to[0] - from[0], dz = to[1] - from[1];
        const boat = createBoat(1, from[0], from[1], Math.atan2(-dx, -dz), model);
        const seen = new Set<string>();
        sim.setVehicle(boat);
        const v = sim.vehicles.get(boat.id)!;
        const left = () => (to[0] - v.x) * dx + (to[1] - v.z) * dz;
        for (let i = 0; i < 25 / TICK_DT && left() > 0; i++) {
          sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
          const index = sim.physics.viaducts;
          const road = index.surfaceAt(v.x, v.z);
          if (!road) continue;
          const deck = index.viaducts[road.viaduct]!;
          seen.add(deck.id);
          expect(underDeck([], boatSpec(boat), v.x, v.z, v.yaw, [], index)).toBe(false);
          expect(road.h - viaductDepth(deck, road.along) - WATER_LEVEL).toBeGreaterThanOrEqual(Math.max(3.6, boatSpec(boat).airDraft) + 1);
        }
        sim.removeVehicle(boat.id);
        expect(left()).toBeLessThanOrEqual(0);
        expect([...seen].sort()).toEqual(['miami:i-95-nb', 'miami:i-95-sb']);
      }
    }
  });

  it('keeps both charted soffits and stops an overheight bow at the opening (#1228)', () => {
    const west = byId('s-miami-ave-nb'), east = byId('s-miami-ave-sb');
    const crest = (m: MiamiCrossing) => m.viaduct.points.reduce((a, b) => a.h > b.h ? a : b);
    const z = (crest(west).z + crest(east).z) / 2;
    const yaw = -Math.PI / 2;
    const { viaducts } = sim.physics;
    for (const m of [west, east]) {
      const survey = CROSSINGS_JSON.crossings.find((s) => s.id === (m === west ? '874663' : '874664'))!;
      const span = m.viaduct.passage!;
      expect(span.soffit).toBeCloseTo(navd88ToGameY(survey.localMhwNavd88! + survey.navClearanceM!), 3);
      for (const b of crossingBoxes(m).filter((b) => b.kind === 'pier')) {
        expect(Math.abs(b.z - z) - PIER.along / 2).toBeGreaterThanOrEqual(survey.horizontalClearanceM! / 2);
      }
      // Approach the outer edge from open water, never from inside the neighbouring span.
      const sign = m === west ? 1 : -1;
      const edge = crest(m).x - sign * m.viaduct.width / 2;
      const blocked = (offset: number) => underDeck([], DESTROYER, edge + sign * (offset - DESTROYER.halfLength), z, sign * yaw, [], viaducts);
      expect(blocked(-1)).toBe(false);
      expect(blocked(1)).toBe(true);
    }
  });

  it('lands both through lanes on a49587bf without a step at the skew cut (#1228)', () => {
    // Follow the bend in the outer white line. The square end used to
    // drop a quarter metre at the outside wheel, between two paint rows.
    for (const lane of [0.5, 1.5]) {
      for (const wheel of [-0.85, 0, 0.85]) {
        let previous = 0;
        for (let i = 0; i <= 200; i++) {
          const z = 730 + i * 0.05;
          const x = -6190.06 - 0.49 * (z - 734.5) + (lane * LANE_WIDTH + wheel) * Math.hypot(1, 0.49);
          const p = miamiToWorld(x, z);
          const { y } = sim.physics.carGround(p.x, p.z, 4);
          if (i) expect(Math.abs(y - previous), 'at ' + x + ',' + z).toBeLessThan(0.02);
          previous = y;
        }
      }
    }
    const ramp = byId('s-miami-ave-nb').viaduct;
    // Continue beyond the last deck sample onto the through street.
    for (const shift of [0, 0.65]) {
      const path = resample([
        miamiPlaceExact(-6181.6 - shift, 708), miamiPlaceExact(-6182.6 - shift, 718),
        miamiPlaceExact(-6185.2 - shift, 728), miamiPlaceExact(-6188 - shift, 734.5),
        miamiPlaceExact(-6192.3 - shift, 742.14), miamiPlaceExact(-6196.8 - shift, 748.85),
        miamiPlaceExact(-6202.2 - shift, 755.37),
      ]);
      const points = path.map((p) => ({ ...p, h: sim.physics.carGround(p.x, p.z, 5).y }));
      const end = path.at(-1)!.s - 1;
      const { trace, reached } = drive({ viaduct: { ...ramp, points, s: path.map((p) => p.s) } }, 0, end, 0, true);
      expect(reached).toBeGreaterThanOrEqual(end - 1);
      for (const [j, p] of trace.entries()) {
        if (p.s < 20) continue;
        expect(p.speed).toBeGreaterThan(5);
        expect(Math.abs(p.y - trace[j - 1]!.y)).toBeLessThan(0.04);
      }
    }
  });

  it('drives the southbound turn lane from the north bank to w756213847 without striking the island (#1228)', () => {
    const road = byId('s-miami-ave-nb').viaduct;
    // Steering guide only. Take the left lane into OSM 8fbc754b after
    // the shared bridge interval. No teleport or reset at the routing node.
    const approach = road.points.flatMap((p, i) => {
      if (p.z > miamiToWorld(-6176.87, 673.22).z) return [];
      const q = crossingPose(road, road.s[i]!);
      return [[p.x + q.dz * LANE_WIDTH, p.z - q.dx * LANE_WIDTH] as [number, number]];
    });
    const guide = resample([...approach, miamiPlaceExact(-6172.61, 695.29), miamiPlaceExact(-6171.89, 717.25),
      miamiPlaceExact(-6172.23, 722.77), miamiPlaceExact(-6173.32, 727.78), miamiPlaceExact(-6175.64, 732.75), miamiPlaceExact(-6180.2, 739.82)]);
    const points = guide.map((p) => ({ ...p, h: sim.physics.viaducts.surfaceAt(p.x, p.z)?.h ?? miamiGroundY(p.x, p.z, shippedGround()) }));
    const end = guide.at(-1)!.s;
    const { trace, reached } = drive({ viaduct: { id: 'turn', points, s: guide.map((p) => p.s), width: LANE_WIDTH, depth: 0, gaps: [] } }, 0, end - 1, 0, true);
    expect(reached).toBeGreaterThanOrEqual(end - 2);
    for (const p of trace) {
      expect(Math.abs(p.lateral), 'at ' + p.s).toBeLessThan(1);
      expect(Math.abs(p.y - p.road), 'at ' + p.s).toBeLessThan(0.3);
      if (p.s > 20) expect(p.speed, 'at ' + p.s).toBeGreaterThan(5);
    }
  });

  // NOAA BRIDGE 725: opening measured perpendicular to its diagonal,
  // between the fitted inside faces, including the four curved wings.
  const a = miamiToWorld(-6188.237, 609.2555), b = miamiToWorld(-6157.988, 581.2775);
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / distance, dz = (b.z - a.z) / distance;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };

  it('fits every rotated pier and both entire fenders outside the 27.4 m opening (#1228)', () => {
    const pair = [byId('s-miami-ave-nb'), byId('s-miami-ave-sb')];
    const boxes = pair.flatMap(crossingBoxes);
    expect(boxes.filter((q) => q.kind === 'fender')).toHaveLength(26);
    for (const m of pair) expect(crossingBoxes(m).some((q) => q.kind === 'pier')).toBe(true);
    let nearest = Infinity;
    for (const q of boxes) {
      if (q.kind !== 'pier' && q.kind !== 'fender') continue;
      const side = (q.z - mid.z) * dx - (q.x - mid.x) * dz;
      const along = Math.sin(q.yaw) * dx - Math.cos(q.yaw) * dz;
      const across = Math.cos(q.yaw) * dx + Math.sin(q.yaw) * dz;
      const edge = Math.abs(side) - (Math.abs(along) * q.sx + Math.abs(across) * q.sz) / 2;
      expect(edge, q.kind + ' at ' + q.z).toBeGreaterThanOrEqual(13.7);
      nearest = Math.min(nearest, edge);
    }
    expect(nearest).toBeLessThan(13.8);
  });

  it('holds a destroyer under throttle at the outer edge of each approach (#1228)', () => {
    // A destroyer is longer than the river bend. Isolate the real decks in
    // open water so a bank or an earlier grounding cannot pass this test.
    const viaducts = [byId('s-miami-ave-nb').viaduct, byId('s-miami-ave-sb').viaduct];
    const test = new Simulation({
      bounds: layout.bounds, spawn: layout.spawn, sidewalk: layout.sidewalk,
      roads: [], buildings: [], vehicles: [], lands: [], lamps: [], viaducts,
    });
    try {
      for (const sign of [1, -1]) {
        const fx = sign * dx, fz = sign * dz;
        const yaw = Math.atan2(-fx, -fz);
        const entry = sign > 0 ? a : b;
        const start = -20 - DESTROYER.halfLength;
        const boat = createBoat(1, entry.x + start * fx, entry.z + start * fz, yaw, VehicleModel.Destroyer);
        boat.speed = 6;
        test.setVehicle(boat);
        const v = test.vehicles.get(boat.id)!;
        const blocked = (s: number) => underDeck([], DESTROYER, v.x + s * fx, v.z + s * fz, yaw, [], test.physics.viaducts);
        for (let i = 0; i < 12 / TICK_DT; i++) {
          test.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
          expect(blocked(0)).toBe(false);
        }
        expect(blocked(0.25)).toBe(true);
        expect(Math.abs(v.speed)).toBeLessThan(0.5);
        test.removeVehicle(boat.id);
      }
    } finally {
      test.dispose();
    }
  });

  it('passes civilian boats diagonally both ways and stops an overheight bow at both outer edges (#1228)', () => {
    const { viaducts } = sim.physics;
    for (const sign of [1, -1]) {
      const fx = sign * dx, fz = sign * dz;
      const yaw = Math.atan2(-fx, -fz);
      const entry = sign > 0 ? a : b;
      const blocked = (s: number) => underDeck([], DESTROYER, entry.x + fx * (s - DESTROYER.halfLength),
        entry.z + fz * (s - DESTROYER.halfLength), yaw, [], viaducts);
      expect(blocked(-15)).toBe(false);
      expect(blocked(2)).toBe(true);
      for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib, VehicleModel.Airboat]) {
        const boat = createBoat(1, mid.x - 38 * fx, mid.z - 38 * fz, yaw, model);
        sim.setVehicle(boat);
        const v = sim.vehicles.get(boat.id)!;
        const progress = () => (v.x - mid.x) * fx + (v.z - mid.z) * fz;
        const seen = new Set<string>();
        for (let i = 0; i < 25 / TICK_DT && progress() < 38; i++) {
          sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
          const p = viaducts.surfaceAt(v.x, v.z);
          if (!p) continue;
          const deck = viaducts.viaducts[p.viaduct]!;
          seen.add(deck.id);
          const limit = Math.min(deck.passage!.soffit, p.h - deck.depth);
          expect(limit - WATER_LEVEL - boatSpec(boat).airDraft).toBeGreaterThanOrEqual(0.5);
        }
        sim.removeVehicle(boat.id);
        expect(progress(), 'model ' + model + ' sign ' + sign).toBeGreaterThanOrEqual(38);
        expect(seen).toEqual(new Set(['miami:s-miami-ave-nb', 'miami:s-miami-ave-sb']));
        expect(Math.abs((v.z - mid.z) * dx - (v.x - mid.x) * dz)).toBeLessThan(1);
      }
    }
  });

  it('stops a Paloma aimed directly at either fender (#1228)', () => {
    for (const side of [-1, 1]) {
      const boat = createBoat(1, mid.x, mid.z, Math.atan2(dz * side, -dx * side), VehicleModel.Paloma);
      sim.setVehicle(boat);
      const v = sim.vehicles.get(boat.id)!;
      let furthest = 0;
      for (let t = 0; t < 5 / TICK_DT; t++) {
        sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
        furthest = Math.max(furthest, side * ((v.z - mid.z) * dx - (v.x - mid.x) * dz));
      }
      sim.removeVehicle(boat.id);
      expect(furthest).toBeGreaterThan(6);
      expect(furthest + boatSpec(boat).halfLength).toBeLessThan(14.5);
    }
  });

  it('the Cheetah drives every open carriageway from end to end: never stopped by a wall, on the deck all the way', () => {
    expect(CHEETAH.maxSpeed).toBeGreaterThan(CRUISE);
    const report: string[] = [];
    for (const m of open()) {
      const len = m.viaduct.s[m.viaduct.s.length - 1]!;
      // From a street end; a closed end (the Rickenbacker's at the sea's wall) is stopped short of.
      const [s0, s1] = [m.data.ends[0] === 'open' ? 2 : 30, m.data.ends[1] === 'open' ? len - 2 : len - 40];
      const { trace, reached } = drive(m, s0, s1);
      report.push(`${m.data.id} ${reached.toFixed(0)}/${s1.toFixed(0)}`);
      expect(reached, `${m.data.id} reached`).toBeGreaterThanOrEqual(s1 - 1);
      // Up to speed after the start, it stays there (a wall or a lip would stop it).
      const moving = trace.filter((r) => r.s > s0 + 120);
      for (const r of moving) expect(r.speed, `${m.data.id} at ${r.s.toFixed(0)}`).toBeGreaterThan(CRUISE * 0.6);
      for (const r of trace) {
        expect(Math.abs(r.y - r.road), `${m.data.id} height at ${r.s.toFixed(0)}`).toBeLessThan(0.3);
        // Stay on the carriageway even where the barriers open onto a street.
        expect(Math.abs(r.lateral), `${m.data.id} lateral at ${r.s.toFixed(0)}`).toBeLessThan(m.viaduct.width / 2);
      }
    }
    // MI4's 12 and the 15 low bridges' carriageways (F7 #1575).
    expect(report.length).toBe(27);
    expect(open().filter(isLow).length).toBe(15);
  }, 300_000);

  it('keeps Venetian open and sets just the Rickenbacker closures back from the edge (#1231)', () => {
    expect(byId('venetian').data.ends).toEqual(['open', 'open']);
    expect(crossingBoxes(byId('venetian')).some((b) => b.kind === 'end')).toBe(false);
    for (const id of ['rickenbacker-eb', 'rickenbacker-wb']) {
      const m = byId(id);
      const road = m.viaduct;
      const walls = crossingBoxes(m).filter((b) => b.kind === 'end');
      expect(walls).toHaveLength(1);
      const b = walls[0]!;
      const edge = crossingPose(road, id === 'rickenbacker-eb' ? road.s.at(-1)! : 0);
      expect(Math.hypot(b.x - edge.x, b.z - edge.z) - b.sx / 2).toBeGreaterThanOrEqual(10);
      expect(b.sz).toBe(road.width);
      for (const side of [-1, 1] as const) {
        for (const s of road.s) if (sectionAt(m.data, s) !== 'land') expect(hasBarrier(road, side, s)).toBe(true);
      }
    }
  });

  // Approach both walls from Brickell. The westbound alignment is stored in reverse.
  function approach(id: string, fromEdge: number, lateral: number, speed: number) {
    const road = byId(id).viaduct;
    const dir = id === 'rickenbacker-eb' ? 1 : -1;
    const p = crossingPose(road, dir === 1 ? road.s.at(-1)! - fromEdge : fromEdge);
    const dx = p.dx * dir, dz = p.dz * dir;
    const yaw = Math.atan2(-dx, -dz);
    sim.setVehicle({ ...createVehicle(1, p.x - dz * lateral, p.z + dx * lateral, yaw), y: p.h, speed });
    const car = sim.vehicles.get(1)!;
    const along = () => (car.x - p.x) * dx + (car.z - p.z) * dz;
    const across = () => (car.z - p.z) * dx - (car.x - p.x) * dz;
    return { car, along, across, yaw, height: p.h };
  }

  it.each(['rickenbacker-eb', 'rickenbacker-wb'])('stops a speeding car across the entire %s barricade (#1231)', (id) => {
    const side = byId(id).viaduct.width / 2 - 1.7;
    for (const offset of [-side, 0, side]) {
      const { car, along, height } = approach(id, 60, offset, CRUISE);
      let closest = Infinity;
      for (let t = 0; t < 3 / TICK_DT; t++) {
        sim.driveAI(car, { throttle: 0, steer: 0 }, TICK_DT);
        closest = Math.min(closest, 60 - along());
        expect(Math.abs(car.y - height)).toBeLessThan(0.3);
      }
      // The nose reaches the wall, never passes it, and the car loses its forward speed.
      expect(Math.abs(closest - CHEETAH.halfLength - 12.25)).toBeLessThan(0.3);
      expect(car.speed).toBeLessThan(1);
      sim.removeVehicle(car.id);
    }
  });

  it.each(['rickenbacker-eb', 'rickenbacker-wb'])('has room for a U-turn before the %s barricade (#1231)', (id) => {
    const { car, along, across, yaw, height } = approach(id, 24, -4, 4);
    const halfWidth = byId(id).viaduct.width / 2;
    let turning = true;
    for (let t = 0; t < 6 / TICK_DT; t++) {
      if (Math.cos(car.yaw - yaw) < -0.99) turning = false;
      sim.driveAI(car, { throttle: car.speed < 4 ? 0.4 : 0, steer: turning ? 1 : 0 }, TICK_DT);
      expect(Math.abs(car.y - height)).toBeLessThan(0.3);
      expect(Math.abs(across())).toBeLessThan(halfWidth);
      expect(car.speed).toBeGreaterThan(2);
    }
    expect(Math.cos(car.yaw - yaw)).toBeLessThan(-0.95);
    expect(along()).toBeLessThan(-6);
    sim.removeVehicle(car.id);
  });

  it('drives a car across the MacArthur\'s joints with I-395 along either barrier: no gap to drop into, no end to catch on', () => {
    // Regression: the wedge left open where MacArthur westbound met I-395 (1.5 m wide at one barrier) left the car with
    // no road under it; eastbound, MacArthur's barrier stands 5 cm inside I-395's (13.1 m wide against 13.2) and a car
    // brushing the barrier stopped dead on its end.
    for (const [from, to] of [['macarthur-wb', 'i-395-wb'], ['i-395-eb', 'macarthur-eb']] as const) {
      const [a, b] = [byId(from), byId(to)];
      const len = a.viaduct.s[a.viaduct.s.length - 1]!;
      for (const side of [-1, 1]) {
        const off = side * (a.viaduct.width / 2 - 1.5);
        const p = crossingPose(a.viaduct, len - 25);
        const car = { ...createVehicle(902, p.x - p.dz * off, p.z + p.dx * off, Math.atan2(-p.dx, -p.dz)), y: p.h, speed: 20 };
        sim.setVehicle(car);
        const v = sim.vehicles.get(902)!;
        let past = 0;
        for (let t = 0; t < 75; t++) {
          sim.driveAI(v, { throttle: 0.3, steer: 0 }, TICK_DT);
          const road = sim.physics.viaducts.surfaceAt(v.x, v.z, v.y + 0.5);
          expect(road, `${from} side ${side} tick ${t}: a road under the car`).toBeDefined();
          expect(Math.abs(v.y - road!.h), `${from} side ${side} tick ${t}`).toBeLessThan(0.3);
          if (road!.viaduct === sim.physics.viaducts.viaducts.indexOf(b.viaduct)) past++;
        }
        sim.removeVehicle(902);
        expect(past, `${from} side ${side} reached ${to}`).toBeGreaterThan(10);
      }
    }
  }, 120_000);

  it('slides a car pressed into the barrier round the bends without catching on a joint', () => {
    // The bends: Port Boulevard westbound's S at the port bridge, the MacArthur's curve down to the Venetian, I-395's
    // bend; each side.
    for (const [id, s0, s1] of [['port-blvd-wb', 620, 860], ['macarthur-wb', 4200, 4480], ['macarthur-eb', 500, 700]] as const) {
      const m = byId(id);
      for (const side of [-1, 1]) {
        const { trace, reached } = drive(m, s0, s1, side * (m.viaduct.width / 2 + 0.5));
        expect(reached, `${id} side ${side} reached`).toBeGreaterThanOrEqual(s1 - 1);
        // Against the barrier from early on, it keeps most of its speed: a scrape slows it, a joint would stop it.
        for (const r of trace.filter((q) => q.s > s0 + 30)) {
          expect(r.speed, `${id} side ${side} at ${r.s.toFixed(0)}`).toBeGreaterThan(CRUISE * 0.5);
          expect(Math.abs(r.lateral), `${id} side ${side} at ${r.s.toFixed(0)}`).toBeLessThan(m.viaduct.width / 2);
        }
        expect(Math.max(...trace.map((q) => Math.abs(q.lateral))), `${id} side ${side} touched`).toBeGreaterThan(m.viaduct.width / 2 - 1.6);
      }
    }
  }, 300_000);

  it('stops a car driven at an embankment\'s retaining wall from the street beside it', () => {
    let walls = 0;
    for (const m of crossings()) {
      const v0 = m.viaduct;
      for (let s = 20; s < v0.s[v0.s.length - 1]! - 20; s += 150) {
        const p = crossingPose(v0, s);
        if (sectionAt(m.data, s) !== 'land' || p.h - streetAt(m.data.id, s) < 3.5) continue;
        for (const side of [-1, 1]) {
          // 12 m out on the street, square to the wall, driving at it.
          const [rx, rz] = [-p.dz * side, p.dx * side];
          const [x, z] = [p.x + rx * (v0.width / 2 + 12), p.z + rz * (v0.width / 2 + 12)];
          // On the street there (Miami's ground, #1338).
          const street = miamiGroundY(x, z, shippedGround());
          const car = { ...createVehicle(901, x, z, Math.atan2(rx, rz)), y: street };
          sim.setVehicle(car);
          const v = sim.vehicles.get(901)!;
          if (Math.abs(v.y - street) > 0.3) {
            sim.removeVehicle(901);
            continue;
          }
          let closest = Infinity;
          for (let t = 0; t < 90; t++) {
            sim.driveAI(v, { throttle: 1, steer: 0 }, TICK_DT);
            closest = Math.min(closest, (v.x - p.x) * rx + (v.z - p.z) * rz);
          }
          sim.removeVehicle(901);
          // Something else in the way first (a building, another road's embankment): not this wall's test.
          if (closest > v0.width / 2 + 5) continue;
          // Its nose (2.3 m ahead of its centre) never gets past the wall's face.
          expect(closest, `${m.data.id} at ${s} side ${side}`).toBeGreaterThan(v0.width / 2 + 1.5);
          walls++;
        }
      }
    }
    expect(walls).toBeGreaterThan(10);
  }, 300_000);
});
