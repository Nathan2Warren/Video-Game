import { describe, expect, it } from 'vitest';
import { HitZone, ZOMBIE_LOOK, type ShotEvent } from '@game/shared';
import { DamageEvents, groupShots } from './damage-events';

const shot = (extra: Partial<ShotEvent> = {}): ShotEvent => ({
  shooter: 1, target: 7, head: false, from: [0, 1, 0], to: [0, 1, 6], ...extra,
});
const frame = (tick: number, shots: ShotEvent[] = [], health = 40, look = 4) => ({
  tick, shots, peds: [{ id: 7, health, look }], players: [{ id: 1, health: 100, vehicle: 0 }],
});

describe('damage intake', () => {
  it('keeps seeded decay per life and preserves the civilian outfit only through conversion', () => {
    const events = new DamageEvents();
    const peds = Array.from({ length: 40 }, (_, i) => ({ id: i + 7, health: 40, look: ZOMBIE_LOOK }));
    const choices = () => peds.map(({ id }) => events.body(id)?.decay);
    events.accept({ ...frame(1), peds });
    const first = choices();
    expect(new Set(first)).toEqual(new Set(['fresh', 'mottled', 'heavy']));
    events.reset();
    events.accept({ ...frame(2), peds: [...peds].reverse() });
    expect(choices()).toEqual(first);
    events.accept(frame(3));
    const human = events.body(7);
    events.accept(frame(4, [], 40, ZOMBIE_LOOK));
    events.accept(frame(5, [], 30, ZOMBIE_LOOK));
    expect(events.body(7)).toBe(human);
    expect(human).toMatchObject({ decay: 'fresh', convertedFrom: 4 });
    events.accept(frame(6, [], 0, ZOMBIE_LOOK));
    events.accept(frame(7, [], 40, ZOMBIE_LOOK));
    expect(events.body(7)?.convertedFrom).toBeUndefined();
    expect(events.body(7)?.decay).toBe(first[0]);
  });

  it('consumes only the original indices in a close torso group, retaining head, limb, other shooter and raw feedback', () => {
    const shots = [shot(), shot({ head: true }), shot(), shot({ zone: HitZone.LCalf, sever: true }),
      shot({ shooter: 2 }), shot(), shot({ to: [0, 1, 4] })];
    const raw = structuredClone(shots);
    const groups = groupShots(55, shots);
    expect(groups.map((g) => g?.index ?? null)).toEqual([0, 1, null, 3, 4, null, null]);
    expect(groups[0]).toMatchObject({ big: true, shot: { to: [0, 1, 5.5] } });
    expect(groups[3]!.shot.sever).toBe(true);
    expect(shots).toEqual(raw);
    expect(groups.filter(Boolean)).toHaveLength(4);
  });

  it('does not group by position, across distant hits, on misses, or on traffic drivers', () => {
    for (const event of [shot({ target: 0 }), shot({ target: 0, seated: true }), shot({ to: [0, 1, 8.01] })]) {
      expect(groupShots(1, Array(5).fill(event)).filter(Boolean)).toHaveLength(5);
    }
    expect(groupShots(1, [shot(), shot(), shot()]).filter(Boolean)).toHaveLength(3);
  });

  it('treats joins and reconnects as baselines, rejects stale frames and keeps art seeds independent of generation', () => {
    const events = new DamageEvents();
    const fixture = frame(21, [shot(), shot()]);
    expect(events.accept(frame(20, [shot()]))!.live).toBe(false);
    const first = events.accept(fixture)!;
    expect(first.live).toBe(true);
    expect(first.groups[0]!.seed).not.toBe(first.groups[1]!.seed);
    expect(events.accept(fixture)).toBeNull();
    expect(events.accept(frame(19, [], 0))).toBeNull();
    const life = events.body(7)!;
    expect(life.alive).toBe(true);
    events.reset();
    expect(events.accept(frame(20, [shot()]))!.live).toBe(false);
    const second = events.accept(fixture)!;
    expect(second.generation).not.toBe(first.generation);
    expect(second.groups[0]!.seed).toBe(first.groups[0]!.seed);
    expect(events.body(7)!.id).toBeGreaterThan(life.id);
  });

  it('rejects absent targets and retires removed and respawned lives even without a rig', () => {
    const released: string[] = [];
    const events = new DamageEvents((life) => released.push(life.source));
    events.accept(frame(1));
    expect(events.body(99)).toBeUndefined();
    expect(events.body(1)!.key).toBe('p1');
    const first = events.body(7)!;
    events.accept(frame(2, [], 0));
    expect(events.body(7)).toBe(first);
    events.accept(frame(3));
    expect(events.body(7)).not.toBe(first);
    events.accept({ ...frame(4), peds: [] });
    expect(released).toHaveLength(2);
    expect(events.body(7)).toBeUndefined();
    events.accept({ ...frame(5), dogs: [{ id: 60001, health: 8 }] });
    expect(events.body(60001)?.key).toBe('d60001');
    expect(events.body(7)!.source).not.toBe(first.source);
    events.reset();
    expect(events.counts).toMatchObject({ lives: 0, pending: 0 });
  });

  it('keeps a continuous conversion, clears ambiguous reuse, and takes only one cut per life and part', () => {
    const events = new DamageEvents();
    events.accept(frame(1));
    const original = events.body(7)!;
    events.accept(frame(2, [], 30, ZOMBIE_LOOK));
    expect(events.body(7)).toBe(original);
    expect(original.kind).toBe('infected');
    expect(events.cut(original, 'Lcalf')).toBe(true);
    expect(events.cut(original, 'Lcalf')).toBe(false);
    events.accept(frame(3, [], 0, ZOMBIE_LOOK));
    events.accept(frame(4));
    expect(events.body(7)).not.toBe(original);
    expect(events.cut(events.body(7)!, 'Lcalf')).toBe(true);
  });

  it('keeps the newest delayed attachment, expires it at 250 ms and cancels on a cut or model change', () => {
    const events = new DamageEvents();
    events.accept(frame(1));
    const life = events.body(7)!;
    const hits = groupShots(3, [shot(), shot()]);
    const attached: number[] = [];
    const attach = (_life: typeof life, group: NonNullable<typeof hits[number]>) => { attached.push(group.index); return true; };
    events.defer(life, hits[0]!);
    events.defer(life, hits[1]!);
    events.retry(0.249, attach);
    events.retry(0.01, attach);
    expect(attached).toEqual([1]);
    events.defer(life, hits[0]!);
    events.retry(0.25, attach);
    events.defer(life, hits[1]!);
    events.cut(life, 'Lcalf');
    events.retry(0.02, attach);
    events.defer(life, hits[0]!);
    events.detach(life.key);
    events.retry(0.01, attach);
    events.defer(life, hits[0]!);
    events.accept(frame(4, [], 0));
    events.accept(frame(5));
    events.retry(0.01, attach);
    expect(attached).toEqual([1]);
    expect(events.counts.pending).toBe(0);
  });
});
