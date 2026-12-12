import { describe, expect, it } from 'vitest';
import { ROD_FISH, RodKind } from './rod-fish';
import { CITY } from './world/city';
import { GLADE_CREEKS, GLADE_ENTRY } from './world/glades-data';
import { GLADE_DOCK } from './world/glades';
import { biteChance, castDistance, CastMode, CAST_MAX, CAST_MIN, fightStep, Ground, GROUND_FISH, groundAt, lureWater, LURE_MIN_WATER, isRecord, isTrolling, lurePoint, rollCatch, runWarning, startFight, type Fight, type FightResult } from './fishing';
import { createRng } from './rng';

const DT = 1 / 30;

/** Plays a fight to the end with a reel policy; returns the result and how long it took. */
function play(fight: Fight, reel: (f: Fight) => boolean, limit = 400): { result: FightResult; seconds: number } {
  for (let i = 0; i < limit * 30; i++) {
    const result = fightStep(fight, reel(fight), DT);
    if (result !== 'on') return { result, seconds: fight.t };
  }
  return { result: 'on', seconds: fight.t };
}

/** A decent angler: reels unless the rod is shaking for a run or the fish is running, or the tension is high. */
const good = (f: Fight): boolean => f.run <= 0 && !runWarning(f) && f.tension < 0.85;

const typical = (kind: RodKind): number => Math.round((ROD_FISH[kind]!.sizeCm[0] + ROD_FISH[kind]!.sizeCm[1]) / 2);

describe('the fight', () => {
  it('a decent angler lands every species, typical and record sized, across seeds', () => {
    for (let kind = 0; kind < ROD_FISH.length; kind++) {
      for (const len of [typical(kind as RodKind), ROD_FISH[kind]!.sizeCm[1]]) {
        for (let seed = 1; seed <= 12; seed++) {
          const { result } = play(startFight(kind as RodKind, len, seed * 7919, 25, 0), good);
          expect(result, `${ROD_FISH[kind]!.id} ${len} cm seed ${seed}`).toBe('landed');
        }
      }
    }
  });

  it('a snapper is a short fight and a marlin a long one', () => {
    const snapper = play(startFight(RodKind.Snapper, typical(RodKind.Snapper), 3, 20, 0), good).seconds;
    const marlin = play(startFight(RodKind.Marlin, typical(RodKind.Marlin), 3, 20, 0), good).seconds;
    expect(snapper).toBeGreaterThan(4);
    expect(snapper).toBeLessThan(20);
    expect(marlin).toBeGreaterThan(45);
    expect(marlin).toBeLessThan(200);
  });

  it('reeling non-stop snaps the line on a big fish', () => {
    for (const kind of [RodKind.Marlin, RodKind.BluefinTuna, RodKind.YellowfinTuna, RodKind.Amberjack]) {
      expect(play(startFight(kind, typical(kind), 11, 25, 0), () => true).result, ROD_FISH[kind]!.id).toBe('snapped');
    }
  });

  it('never reeling loses the fish: the hook pulls or the reel is stripped', () => {
    for (let kind = 0; kind < ROD_FISH.length; kind++) {
      expect(['thrown', 'spooled']).toContain(play(startFight(kind as RodKind, typical(kind as RodKind), 5, 25, 0), () => false).result);
    }
  });

  it('is the same for the same seed and inputs', () => {
    const a = startFight(RodKind.Marlin, 300, 42, 30, 1);
    const b = startFight(RodKind.Marlin, 300, 42, 30, 1);
    for (let i = 0; i < 3000; i++) {
      const reel = i % 7 < 4;
      fightStep(a, reel, DT);
      fightStep(b, reel, DT);
    }
    expect(a).toEqual(b);
  });
});

describe('casting and bites', () => {
  it('casts land between the short and the long throw, ahead along the yaw', () => {
    expect(castDistance(0)).toBe(CAST_MIN);
    expect(castDistance(1)).toBe(CAST_MAX);
    const p = lurePoint(0, 0, 0, 1);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(-CAST_MAX);
  });

  it('finds deep enough water within a cast of the station and all five creek mouths', () => {
    const x = (GLADE_DOCK.west + GLADE_DOCK.east) / 2;
    const z = GLADE_DOCK.south - 1;
    const check = (x: number, z: number) => {
      const depth = lureWater(CITY.lands, x, z);
      expect(depth).toBeGreaterThanOrEqual(LURE_MIN_WATER);
      expect(groundAt(x, z, depth)).toBe(Ground.Sawgrass);
    };
    for (const power of [0, 0.5, 1]) {
      const at = lurePoint(x, z, Math.PI - 0.3, power);
      check(at.x, at.z);
    }
    expect(lureWater(CITY.lands, x, z)).toBe(0);
    for (const { points } of GLADE_CREEKS) {
      const x = points[0]!;
      const z = points[1]!;
      check(x, z);
      const yaw = Math.atan2(x - points[2]!, z - points[3]!);
      const at = lurePoint(x, z, yaw, 0.5);
      check(at.x, at.z);
      expect(groundAt(x, z, 0.4)).toBe(Ground.Shallows);
    }
    const entry = GLADE_ENTRY.points;
    // The outer entry is in the deeper salt water south of the flats.
    const offshore = lureWater(CITY.lands, entry[0]!, entry[1]!);
    expect(offshore).toBeGreaterThanOrEqual(4);
    expect(groundAt(entry[0]!, entry[1]!, offshore)).toBe(Ground.Reef);
  });

  it('draws the two rod-only species at Sawgrass, with more tarpon on the mid-water rig', () => {
    for (const ground of Object.values(Ground)) {
      for (const rig of [CastMode.Bottom, CastMode.Mid]) {
        const rng = createRng(4);
        let tarpon = 0;
        for (let i = 0; i < 500; i++) {
          const { kind } = rollCatch(rng, ground, rig, false, null);
          expect(kind === RodKind.Tarpon || kind === RodKind.Snook).toBe(ground === Ground.Sawgrass);
          if (kind === RodKind.Tarpon) tarpon++;
        }
        if (ground === Ground.Sawgrass) expect(tarpon / 500).toBeCloseTo(rig === CastMode.Bottom ? 1 / 8 : 1 / 4, 1);
      }
    }
  });

  it('grounds follow the depth, and the wrecks are their own', () => {
    expect(groundAt(0, 0, 2)).toBe(Ground.Shallows);
    expect(groundAt(0, 0, 8)).toBe(Ground.Reef);
    expect(groundAt(0, 0, 20)).toBe(Ground.Rim);
    expect(groundAt(0, 0, 80)).toBe(Ground.BlueWater);
    expect(groundAt(-60, -680, 43)).toBe(Ground.Wreck);
  });

  it('no reef fish from blue water mid-water, and no marlin in the shallows', () => {
    const reef = new Set<RodKind>([RodKind.Coral, RodKind.Spadefish, RodKind.Snapper, RodKind.Grouper]);
    for (const [kind] of GROUND_FISH[Ground.BlueWater].mid) expect(reef.has(kind)).toBe(false);
    const rng = createRng(9);
    for (let i = 0; i < 500; i++) {
      const c = rollCatch(rng, Ground.Shallows, CastMode.Bottom, false, null);
      expect(c.kind).not.toBe(RodKind.Marlin);
      const [lo, hi] = ROD_FISH[c.kind]!.sizeCm;
      expect(c.lengthCm).toBeGreaterThanOrEqual(lo);
      expect(c.lengthCm).toBeLessThanOrEqual(hi);
    }
  });

  it('trolling offshore brings more and bigger pelagics', () => {
    const count = (trolling: boolean) => {
      const rng = createRng(4);
      let n = 0;
      for (let i = 0; i < 2000; i++) if ([RodKind.YellowfinTuna, RodKind.BluefinTuna, RodKind.Marlin].includes(rollCatch(rng, Ground.BlueWater, CastMode.Mid, trolling, null).kind as never)) n++;
      return n;
    };
    expect(count(true)).toBeGreaterThan(count(false));
    expect(isTrolling(CastMode.Mid, 6)).toBe(true);
    expect(isTrolling(CastMode.Bottom, 6)).toBe(false);
    expect(biteChance(Ground.BlueWater, CastMode.Mid, 6, 80, false)).toBeGreaterThan(biteChance(Ground.BlueWater, CastMode.Mid, 0, 80, false));
    expect(biteChance(Ground.BlueWater, CastMode.Mid, 15, 80, false)).toBe(0);
  });

  it('records are the top of the size range', () => {
    expect(isRecord(RodKind.Marlin, 450)).toBe(true);
    expect(isRecord(RodKind.Marlin, 300)).toBe(false);
  });
});
