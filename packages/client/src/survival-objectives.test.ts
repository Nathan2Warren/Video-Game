import { describe, it, expect } from 'vitest';
import { Texture, Vector3 } from 'three/webgpu';
import {
  ALL_SUPPLIES, BACKUP_PICKUP, CARE_REACH, CROSSING_HOLD, CROSSING_RADIUS, DROP_EXPIRY, DROP_OPEN, DROP_SITES,
  LIFT_BOOTH, MECHANIC, MessageType, POWER_KINDS, POWER_LIFETIME, POWER_REACH, REVIVE_TICKS, SUPPLY_CHANNEL_TICKS,
  SUPPLY_REACH, SUPPLY_SITES, fortTicks, type CareHold, type CrossingState, type PlayerSnapshot, type SimPlayer,
  type ZombieStateMessage,
} from '@game/shared';
import { badges, pool } from './objective-atlas';
import { ObjectiveBeacons } from './objective-beacons';
import { projectObjectives } from './survival-objectives';

const squad = { searched: ALL_SUPPLIES, upgraded: ALL_SUPPLIES, channel: null, runId: 1, purchases: 0,
  guard: 0, recovery: 0, salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0 };
const me = { x: 1, y: 0, z: 3, vehicle: 0 } as SimPlayer;
const peer = { id: 2, x: 2, y: 0, z: 4 } as PlayerSnapshot;
const tick = 600;
const care = (...holds: CareHold[]) => ({ holds, patients: [], protectedUntil: 0 });

function markers(changes: Partial<ZombieStateMessage>) {
  const result: Parameters<ObjectiveBeacons['mark']>[] = [];
  projectObjectives({ mark: (...args) => result.push(args) }, {
    type: MessageType.ZombieState, revision: 1, phase: 'wave', wave: 3, joined: true, left: 12, nextAt: 0, kills: 0,
    board: [], squad, scrap: 0, points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 },
    notice: 0, noticeSeq: 0, ...changes,
  }, tick, 1, me, [peer]);
  return result.map(([kind, at, radius, , , progress]) => ({ kind, at, radius, progress }));
}

describe('Survival world markers', () => {
  it.each(POWER_KINDS)('drains %s on its actual floor and removes it at expiry', kind => {
    const pickup = { id: 1, kind, x: 3, y: 5, z: 7, expiresAt: tick + POWER_LIFETIME / 2 };
    const powers = { pickups: [pickup], effects: [] };
    const live = [{ kind, at: pickup, radius: POWER_REACH, progress: 0.5 }];
    expect(markers({ powers })).toEqual(live);
    expect(markers({ powers, phase: 'breather' })).toEqual(live);
    expect(markers({ powers, phase: 'over' })).toEqual([]);
    expect(markers({ powers, joined: false })).toEqual([]);
    pickup.expiresAt = tick;
    expect(markers({ powers })).toEqual([]);
  });

  it('shows a case, then the same console for the whole squad, then a fresh case after restock', () => {
    const searched = ALL_SUPPLIES ^ 1;
    const first = { at: { ...SUPPLY_SITES[0], y: 0 }, radius: SUPPLY_REACH };
    const channel = { player: 2, site: 0, endsAt: tick + SUPPLY_CHANNEL_TICKS / 2 };
    expect(markers({ squad: { ...squad, searched, upgraded: 0 } })[0]).toMatchObject({ ...first, kind: 'ammo' });
    expect(markers({ squad: { ...squad, upgraded: searched, channel } })).toEqual([{ ...first, kind: 'upgrade', progress: 0.5 }]);
    expect(markers({ squad: { ...squad, upgraded: searched } })[0]?.progress).toBeUndefined();
    expect(markers({ squad })).toEqual([]);
    expect(markers({ squad: { ...squad, searched } })).toEqual([{ ...first, kind: 'ammo' }]);
  });

  it('only fills the landed crate when someone is opening that exact site', () => {
    const drop = { site: 1, landsAt: tick, landed: false, opened: false, rerouted: false };
    const hold = { player: 2, action: 'open', target: 1, endsAt: tick + DROP_OPEN / 2 } as const;
    expect(markers({ drop })).toEqual([]);
    drop.landed = true;
    expect(markers({ drop, care: care(hold) })).toEqual([{ kind: 'drop', at: DROP_SITES[0], radius: CARE_REACH, progress: 0.5 }]);
    expect(markers({ drop, care: care({ ...hold, target: 2 }) })[0]?.progress).toBeUndefined();
    expect(markers({ drop: { ...drop, opened: true } })).toEqual([]);
    expect(markers({ drop: { ...drop, landsAt: tick - DROP_EXPIRY } })).toEqual([]);
  });

  it('keeps the ferry, booth and mechanic independent and follows the escort while boarding', () => {
    const crossing: CrossingState = { job: 'waiting', route: 'plaza', leader: 0, seat: 0, van: false, booth: true,
      delayed: false, roadblock: 0, impact: 0, action: 'help', endsAt: tick + CROSSING_HOLD / 2, members: [] };
    expect(markers({ crossing })).toEqual([
      { kind: 'ferry', at: BACKUP_PICKUP, radius: CROSSING_RADIUS },
      { kind: 'build', at: LIFT_BOOTH, radius: CARE_REACH },
      { kind: 'mechanic', at: MECHANIC, radius: CARE_REACH, progress: 0.5 },
    ]);
    const action = (action: CrossingState['action']) => markers({ crossing: { ...crossing, job: 'follow', action } });
    expect(action('delay')[1]?.progress).toBe(0.5);
    expect(action('leave')[0]?.progress).toBe(0.5);
    expect(action('board')[2]).toEqual({ kind: 'mechanic', at: me, radius: 0, progress: 0.5 });
    expect(markers({ crossing: { ...crossing, route: 'gone' } })).toEqual([]);
  });

  it('shows active work only, skipping untimed drags and the dedicated heart station', () => {
    expect(markers({ care: care(
      { player: 1, action: 'generator', target: 3, endsAt: tick + fortTicks('generator') / 2 },
      { player: 2, action: 'revive', target: 4, endsAt: tick + REVIVE_TICKS / 2 },
    ) })).toEqual([
      { kind: 'build', at: me, radius: 0, progress: 0.5 },
      { kind: 'revive', at: peer, radius: 0, progress: 0.5 },
    ]);
    expect(markers({ care: care(
      { player: 1, action: 'drag', target: 2, endsAt: 0 },
      { player: 2, action: 'recall', target: 1, endsAt: tick + 10 },
    ) })).toEqual([]);
  });
});

describe('Survival projection batch', () => {
  it('gives each emblem its own tile outside the light effects', () => {
    const tiles = [...badges.values()].map(b => b.uv);
    expect(new Set(tiles.map(t => t.left + ',' + t.top)).size).toBe(tiles.length);
    for (const t of tiles) expect(t.right <= pool.left || t.bottom >= pool.top).toBe(true);
  });

  it('shrinks a nearby hologram without changing the interaction radius', () => {
    const view = new ObjectiveBeacons(new Texture());
    const pos = view.mesh.geometry.getAttribute('position');
    const width = (distance: number) => {
      view.begin(new Vector3(me.x, 1, me.z + distance), tick, true);
      view.mark('drop', me, CARE_REACH, 0.84, 1.72);
      view.end();
      expect(pos.getX(1) - pos.getX(0)).toBeCloseTo(2 * CARE_REACH);
      return pos.getX(9) - pos.getX(8);
    };
    expect(width(3)).toBeLessThan(width(6));
    view.dispose();
  });

  it('updates only the drawn range, respects walls and steady mode, and clears stale geometry', () => {
    const view = new ObjectiveBeacons(new Texture());
    const { geometry, material } = view.mesh;
    const eye = new Vector3(0, 1, 6);
    const frame = (now: number, steady: boolean) => {
      view.begin(eye, now, steady);
      view.mark('double', me, POWER_REACH, 0, 1, 0.5);
      view.mark('aid', { ...me, z: 200 }, 1, 1, 1);
      view.end();
      return geometry.getAttribute('position').getY(8);
    };
    expect(frame(5, true)).toBe(frame(25, true));
    expect(frame(5, false)).not.toBe(frame(25, false));
    expect(material.depthTest).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(geometry.drawRange.count).toBe(6 * (3 + 24));
    expect(geometry.getAttribute('position')).toMatchObject({ updateRanges: [{ start: 0, count: 4 * 27 * 3 }] });
    view.begin(eye, tick, true);
    view.end();
    expect(view.mesh.visible).toBe(false);
    expect(geometry.drawRange.count).toBe(0);
    view.dispose();
  });
});
