import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { FERRY_DOCKS } from './ferries';
import { PLACES, placeStart, resolvePlace } from './places';
import { mapPois } from './map';
import { BASE_SPAWN, CITY_WITH_BASE } from './military';
import { MIAMI_SPAWNS } from './miami/spawns';
import { fromFirstMiamiFrame, miamiToLocal, miamiToWorld } from './miami/frame';
import { segDistance } from './miami/street-lights';
import TREES from '../../../../assets/miami/street-trees.json';

describe('place links', () => {
  it('faces north along Ocean Drive at 10th by night and keeps the 8th Street day approach', () => {
    const origin = miamiToWorld(141, -648);
    const look = miamiToWorld(155, -850);
    expect(PLACES.find((p) => p.id === 'ocean-drive-night')).toMatchObject({ ...origin, look });
    expect(resolvePlace(CITY_WITH_BASE, 'ocean-drive-night')).toMatchObject({ ...origin, sea: false });
    expect(resolvePlace(CITY_WITH_BASE, 'ocean-drive')).toMatchObject(miamiToWorld(80, -335));
  });

  it('faces Prism Tower from the SE 2nd Street walk at the listed approach', () => {
    const start = miamiToWorld(-5997.2, 263.1);
    expect(PLACES.find(p => p.id === 'miami-tower')).toMatchObject({ ...start, look: miamiToWorld(-5977.5, 301) });
    expect(resolvePlace(CITY_WITH_BASE, 'miami-tower')).toMatchObject({ ...start, sea: false });
  });

  it('looks down the Beachwalk from 17th and out to sea from Lincoln Road', () => {
    const north = resolvePlace(CITY_WITH_BASE, 'beachwalk-north')!;
    const crossing = resolvePlace(CITY_WITH_BASE, 'lincoln-beach')!;
    expect(north).toMatchObject({ ...miamiToWorld(420.97, -1956.06), sea: false });
    expect(-Math.cos(north.yaw)).toBeGreaterThan(0.98);
    expect(crossing).toMatchObject({ ...miamiToWorld(386.7, -1788.01), sea: false });
    expect(-Math.sin(crossing.yaw)).toBeGreaterThan(0.98);
  });

  it.each([
    ['cardoza', 182, -1049.5],
    ['breakwaiter', 102, -585],
    ['coloni', 49, -308],
    ['brooklyner', 100, -674],
  ] as const)('keeps the player and third-person view of %s clear of trees', (id, hotelX, hotelZ) => {
    const start = resolvePlace(CITY_WITH_BASE, id)!;
    const { x, z } = miamiToLocal(start.x, start.z);
    expect(start.yaw).toBeCloseTo(Math.atan2(x - hotelX, z - hotelZ));
    expect(start.pitch).toBeGreaterThanOrEqual(-0.1);
    expect(start.pitch).toBeLessThan(0);
    // Approximate the default camera at 5 m behind the player, along the centre line.
    const eyeX = x + 5 * Math.sin(start.yaw);
    const eyeZ = z + 5 * Math.cos(start.yaw);
    let playerClearance = Infinity;
    let viewClearance = Infinity;
    for (const [tx, tz] of TREES.trees) {
      playerClearance = Math.min(playerClearance, Math.hypot(tx! - x, tz! - z));
      viewClearance = Math.min(viewClearance, segDistance(tx!, tz!, eyeX, eyeZ, hotelX, hotelZ));
    }
    expect(playerClearance).toBeGreaterThanOrEqual(4);
    expect(viewClearance).toBeGreaterThanOrEqual(1.5);
  });

  it('faces both ferry boards from a dry arrival on each walkway', () => {
    expect(FERRY_DOCKS.map((d) => d.place)).toEqual(['isla-ferry', 'city-ferry', 'miami-ferry', 'bayside-ferry']);
    for (const d of FERRY_DOCKS) {
      expect(resolvePlace(CITY_WITH_BASE, d.place)).toMatchObject({ ...d.arrival, sea: false });
      if (d.zone) expect(resolvePlace(CITY, d.place)).toBeNull();
    }
  });

  it('lands at the Downtown respawn facing the bay', () => {
    const { x, z, yaw } = MIAMI_SPAWNS[1];
    expect(resolvePlace(CITY_WITH_BASE, 'bayfront-park')).toMatchObject({ x, z, yaw, sea: false });
  });

  it('looks inland across Pepper Fountain from the waterfront plaza', () => {
    const view = resolvePlace(CITY_WITH_BASE, 'bayfront-skyline')!;
    const fountain = miamiToWorld(-5369.86, 62.1);
    expect(view).toMatchObject({ x: fountain.x + 35, z: fountain.z + 6, sea: false });
    expect(view.yaw).toBeCloseTo(Math.atan2(35, 6));
    expect(view.pitch).toBeGreaterThan(0);
    expect(resolvePlace(CITY_WITH_BASE, 'bayfront-park')!.pitch).toBeUndefined();
  });

  it('accepts the short Brickell perf link at the same position and heading', () => {
    expect(resolvePlace(CITY_WITH_BASE, 'brickell')).toEqual(placeStart(CITY_WITH_BASE, 'brickell-ave'));
  });

  it('resolves every place in the city with the base, and the pinned ones from their map pins', () => {
    const pois = mapPois(CITY_WITH_BASE);
    for (const p of PLACES) {
      const s = placeStart(CITY_WITH_BASE, p.id, pois);
      expect(s, p.id).not.toBeNull();
      expect(Number.isFinite(s!.yaw), p.id).toBe(true);
      if (p.poi) expect(pois.some((q) => q.id === p.poi), p.id).toBe(true);
    }
    expect(placeStart(CITY_WITH_BASE, 'military')).toMatchObject({ x: BASE_SPAWN.x, z: BASE_SPAWN.z, yaw: BASE_SPAWN.yaw });
  });

  it('gives every place its own id (a second one by the same id could never be reached)', () => {
    const ids = PLACES.map((p) => p.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('faces the place: the casino link looks west at its door', () => {
    const s = placeStart(CITY_WITH_BASE, 'casino')!;
    // The sim's forward is (-sin yaw, -cos yaw): west is -x.
    expect(-Math.sin(s.yaw)).toBeCloseTo(-1);
  });

  it('reads x,z and x,z,yaw, and refuses junk, unknown ids and spots off the map', () => {
    expect(resolvePlace(CITY_WITH_BASE, '10,20')).toMatchObject({ x: 10, z: 20, yaw: 0, id: '' });
    expect(resolvePlace(CITY_WITH_BASE, '10,20,7')!.yaw).toBeCloseTo(7 - 2 * Math.PI);
    expect(resolvePlace(CITY_WITH_BASE, 'sawgrass')!.id).toBe('sawgrass');
    for (const bad of ['', 'nowhere', '10', '10,', ',10', '1,2,3,4', 'NaN,1', '1e9,1', '99999,0', '0,-4000', '0,160', '1;2', 'x'.repeat(40)]) expect(resolvePlace(CITY_WITH_BASE, bad), bad).toBeNull();
  });

  it('still reads an x,z link written before Miami moved north of the map (regression: 700 ticket links)', () => {
    // Ocean Drive at 8th Street was world (4580, 3765) while Miami stood south of the map; that spot is outside the
    // world now, and the same street corner is 12,288 m north.
    const now = miamiToWorld(80, -335);
    expect(resolvePlace(CITY_WITH_BASE, '4580,3765,1.5')).toMatchObject({ x: now.x, z: now.z, yaw: 1.5, id: '' });
    // A spot inside today's world is never shifted, and one that was outside the first Miami sea stays refused.
    expect(resolvePlace(CITY_WITH_BASE, `${now.x},${now.z}`)).toMatchObject({ x: now.x, z: now.z });
    expect(resolvePlace(CITY_WITH_BASE, '4580,1000')).toBeNull();
    expect(resolvePlace(CITY_WITH_BASE, '4580,9000')).toBeNull();
    expect(fromFirstMiamiFrame(10, 20)).toBeNull();
  });
});
