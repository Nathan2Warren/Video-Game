import { describe, expect, it } from 'vitest';
import { POCKET_ZONE } from '@game/shared';
import { minimapPoint, minimapRadius } from './map-math';
import { SquadMap, squadPoint } from './squad-map';

const me = { id: 1, name: 'Me', survivor: true };
const ally = { id: 2, name: 'Bee', survivor: true };
const peer = { id: 2, x: 30, z: -216, health: 100 };
const wave = { phase: 'wave', joined: true } as const;
const care = (id: number) => ({ patients: [{ id, bleedAt: 500, pingUntil: 0 }], holds: [], protectedUntil: 0 });

describe('survivor map membership', () => {
  it('requires a live, connected teammate and never marks the local player', () => {
    const squad = new SquadMap();
    squad.setRoster([me, ally, { id: 3, name: 'Waiting', survivor: false }], me.id);
    expect(squad.member(peer)).toBeUndefined();
    squad.setState(wave, me.id);
    expect(squad.member(peer)).toBe(ally);
    for (const changes of [{ id: 1 }, { id: 3 }, { id: 4 }, { health: 0 }, { x: NaN }, { x: POCKET_ZONE.west, z: POCKET_ZONE.north }]) {
      expect(squad.member({ ...peer, ...changes })).toBeUndefined();
    }
    squad.setRoster([me], me.id);
    expect(squad.member(peer)).toBeUndefined();
  });

  it('tracks a downed survivor outside the standing roster until rescue, elimination or disconnect', () => {
    const squad = new SquadMap();
    const patient = { ...ally, survivor: false };
    const down = { ...peer, health: 1 };
    squad.setRoster([patient], me.id);
    squad.setState({ ...wave, care: care(patient.id) }, me.id);
    expect(squad.member(down)).toBe(patient);
    squad.setRoster([], me.id);
    expect(squad.member(down)).toBeUndefined();
    squad.setRoster([patient], me.id);
    squad.setState(wave, me.id);
    expect(squad.member(down)).toBeUndefined();
    squad.setRoster([ally], me.id);
    expect(squad.member(peer)).toBe(ally);
  });

  it('allows a patient to find their rescuer and clears the map when out of the run', () => {
    const squad = new SquadMap();
    squad.setRoster([ally], me.id);
    squad.setState({ ...wave, joined: false, care: care(me.id) }, me.id);
    expect(squad.member(peer)).toBe(ally);
    squad.setState({ ...wave, joined: false }, me.id);
    expect(squad.member(peer)).toBeUndefined();
    for (const phase of ['countdown', 'wave', 'breather', 'over', 'idle'] as const) {
      squad.setState({ phase, joined: true }, me.id);
      expect(!!squad.member(peer)).toBe(phase !== 'idle' && phase !== 'over');
    }
    squad.setState(wave, me.id);
    squad.setState(null, me.id);
    expect(squad.member(peer)).toBeUndefined();
  });
});

describe('teammate minimap indicators', () => {
  it('keeps passengers and nearby players clear of the local arrow', () => {
    expect(squadPoint({ x: 0, z: 0 }, 46, 1)).toEqual({ pt: { x: 0, z: 14 }, clamped: false });
    expect(squadPoint({ x: -1, z: 0 }, 112, 2)).toEqual({ pt: { x: -28, z: 0 }, clamped: false });
    expect(squadPoint({ x: 15, z: 20 }, 56, 1)).toEqual({ pt: { x: 15, z: 20 }, clamped: false });
  });

  it('rotates the rim arrow with the camera and uses the current driving range', () => {
    const project = (driving: boolean) => minimapPoint(-100, 0, 0, 0, Math.PI / 2, 112 / minimapRadius(30, driving));
    const edge = squadPoint(project(false), 112, 2);
    expect(edge.clamped).toBe(true);
    expect(edge.pt.x).toBeCloseTo(0);
    expect(edge.pt.z).toBeCloseTo(-86);
    const visible = squadPoint(project(true), 112, 2);
    expect(visible.clamped).toBe(false);
    expect(visible.pt.z).toBeCloseTo(-70);
  });
});

it('separates names at the same location and labels a rescue without covering the local arrow', () => {
  const labels: { text: string; y: number }[] = [];
  const c = new Proxy({
    measureText: () => ({ width: 100 }),
    fillText: (text: string, _x: number, y: number) => labels.push({ text, y }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) }) as unknown as CanvasRenderingContext2D;
  const squad = new SquadMap();
  squad.setRoster([ally, { id: 3, name: 'Jo', survivor: false }], me.id);
  squad.setState({ ...wave, care: care(3) }, me.id);
  const view = { cx: peer.x, cz: peer.z + 23, scale: 1 };
  squad.full(c, [peer, { ...peer, id: 3, health: 1 }], view, 800, 400, { x: view.cx, z: view.cz });
  expect(labels.map(l => l.text)).toEqual(['Bee · 23 m', 'Revive Jo · 23 m']);
  expect(Math.abs(labels[0]!.y - labels[1]!.y)).toBeGreaterThan(20);
  for (const label of labels) expect(Math.abs(label.y - 200)).toBeGreaterThan(20);
});
