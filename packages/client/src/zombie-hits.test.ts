import { afterEach, expect, it, vi } from 'vitest';
import { MeshBasicMaterial, PerspectiveCamera } from 'three/webgpu';
import { HitZone, ZOMBIE_BRUTE_LOOK, ZOMBIE_LOOK, type PedSnapshot, type ShotEvent } from '@game/shared';
import { PedestrianView } from './pedestrians-view';
import { ZombieHits } from './zombie-hits';

const ped: PedSnapshot = { id: 51, x: 0, y: 0, z: -6, health: 45, yaw: 0, look: ZOMBIE_LOOK, running: true, down: false };
const shot: ShotEvent = { shooter: 1, target: ped.id, from: [0, 1, 0], to: [0, 1, -6], head: false };
const clear = { raycast: () => null };

function setup() {
  const camera = new PerspectiveCamera(90, 4 / 3, 0.1, 100);
  camera.position.y = 1;
  camera.updateMatrixWorld();
  const view = new PedestrianView(null, new MeshBasicMaterial(), 12, 50);
  view.update([ped], camera, 1 / 60);
  const nodes: HTMLElement[] = [];
  const styleRemoved = vi.fn();
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 600);
  vi.stubGlobal('document', {
    createElement: (tag: string) => ({ style: {}, setAttribute() {}, remove: tag === 'style' ? styleRemoved : vi.fn() }),
    head: { append() {} }, body: { append: (node: HTMLElement) => nodes.push(node) },
  });
  return { hits: new ZombieHits(view), camera, view, nodes, styleRemoved };
}

afterEach(() => vi.unstubAllGlobals());

it('only marks local, confirmed zombie hits and keeps a critical pellet over normal ones', () => {
  const { hits, camera, view, nodes } = setup();
  const impact = vi.spyOn(view, 'infectedImpact');
  hits.record(shot, 2, [ped], 0);
  hits.record({ ...shot, target: 0 }, 1, [ped], 0);
  hits.record(shot, 1, [], 0);
  hits.record(shot, 1, [{ ...ped, look: ZOMBIE_LOOK - 1 }], 0);
  hits.record({ kind: 'vehicle', attacker: 1, target: ped.id }, 1, [ped], 0);
  expect(nodes).toHaveLength(0);
  for (const head of [false, true, false]) hits.record({ ...shot, head }, 1, [{ ...ped, health: 0 }], 10);
  hits.frame(20, true, camera, clear);
  expect(nodes).toHaveLength(1);
  expect(nodes[0]!.className).toBe('zb-hit head');
  expect(impact.mock.calls[0]![1]).toBe('head');
  hits.record({ ...shot, zone: HitZone.RForearm }, 1, [ped], 60);
  hits.frame(61, true, camera, clear);
  expect(nodes[0]!.className).toBe('zb-hit');
  expect(impact.mock.calls[1]![1]).toBe('Rforearm');
  hits.dispose();
  view.dispose();
});

it('keeps high Brute shots at their actual height and scales torso zones', () => {
  const { hits, camera, view } = setup();
  const brute = { ...ped, look: ZOMBIE_BRUTE_LOOK, y: 1 };
  const impact = vi.spyOn(view, 'infectedImpact');
  for (const [height, part] of [[3.25, 'head'], [2.6, 'chest'], [1.8, 'abdomen']] as const) {
    hits.record({ ...shot, head: part === 'head', to: [0, brute.y + height, brute.z] }, 1, [brute], height);
    hits.frame(20, true, camera, clear);
    expect(impact.mock.lastCall![1]).toBe(part);
    expect(impact.mock.lastCall![2]).toBeCloseTo(height);
  }
  hits.dispose();
  view.dispose();
});

it('tracks the interpolated position, retires a covered hit and never shows it again', () => {
  const { hits, camera, view, nodes } = setup();
  hits.record(shot, 1, [ped], 5);
  hits.frame(15, true, camera, clear);
  const node = nodes[0]!;
  expect(node.hidden).toBe(false);
  expect(node.style.transform).toContain('translate(400px,300px)');
  view.update([{ ...ped, x: 1 }], camera, 1 / 60);
  hits.frame(75, true, camera, clear);
  expect(node.style.transform).toContain('translate(450px,300px)');
  hits.frame(90, true, camera, { raycast: () => ({ t: 2 }) });
  expect(node.hidden).toBe(true);
  hits.frame(110, true, camera, clear);
  expect(node.hidden).toBe(true);
  hits.dispose();
  view.dispose();
});

it('rejects missing, hidden and off-camera bodies before testing walls', () => {
  const { hits, camera, view, nodes } = setup();
  const physics = { raycast: vi.fn(() => null) };
  for (const drawn of [[], [{ ...ped, z: 6 }], [{ ...ped, x: 15 }], [ped]]) {
    view.update(drawn, camera, 1 / 60);
    view.group.visible = drawn[0] !== ped;
    hits.record(shot, 1, [ped], 1);
    hits.frame(2, true, camera, physics);
    expect(nodes[0]!.hidden).toBe(true);
  }
  expect(physics.raycast).not.toHaveBeenCalled();
  hits.dispose();
  view.dispose();
});

it('caps simultaneous flashes, expires them, and clears the pool and style on disconnect', () => {
  const { hits, camera, view, nodes, styleRemoved } = setup();
  const crowd = Array.from({ length: 10 }, (_, i) => ({ ...ped, id: ped.id + i }));
  view.update(crowd, camera, 1 / 60);
  for (const p of crowd) hits.record({ ...shot, target: p.id }, 1, crowd, p.id);
  hits.frame(70, true, camera, clear);
  expect(nodes).toHaveLength(6);
  expect(nodes.every((n) => !n.hidden)).toBe(true);
  hits.frame(350, true, camera, clear);
  expect(nodes.every((n) => n.hidden)).toBe(true);
  hits.record({ kind: 'person', attacker: 1, target: ped.id }, 1, [ped], 360);
  hits.frame(365, true, camera, clear);
  expect(nodes.filter((n) => !n.hidden)).toHaveLength(1);
  hits.frame(370, false, camera, clear);
  expect(nodes.every((n) => n.hidden)).toBe(true);
  hits.dispose();
  for (const n of nodes) expect(n.remove).toHaveBeenCalledOnce();
  expect(styleRemoved).toHaveBeenCalledOnce();
  view.dispose();
});
