import { expect, it, vi } from 'vitest';
import { Group } from 'three/webgpu';
import { TeamGraves } from './team-graves';

const wave = { phase: 'wave', squad: { runId: 7 } } as const;
const body = { id: 2, health: 0, x: 10, y: 4, z: 15, yaw: 1 };
const row = { id: 2, name: 'Sam', deaths: 1 };

function setup() {
  const scene = new Group();
  const make = vi.fn(() => {
    const group = new Group();
    return { group, dispose: vi.fn(() => { group.removeFromParent(); }) };
  });
  return { graves: new TeamGraves(scene, make), scene, make };
}

it('ignores self, revivable patients and living teammates, then marks the final floor once', () => {
  const { graves, scene, make } = setup();
  graves.state(wave);
  graves.roster([{ ...row, id: 1 }, { ...row, deaths: 0 }], 1);
  graves.snapshot([{ ...body, id: 1 }, body]);
  graves.roster([row], 1);
  graves.snapshot([{ ...body, health: 80 }]);
  expect(make).not.toHaveBeenCalled();
  graves.snapshot([body]);
  graves.state({ ...wave, phase: 'breather' });
  graves.roster([row], 1);
  graves.snapshot([{ ...body, x: 40 }]);
  graves.roster([], 1);
  expect(make).toHaveBeenCalledExactlyOnceWith('Sam');
  expect(scene.children[0]!.position.toArray()).toEqual([10, 4, 15]);
  graves.state({ ...wave, phase: 'over' });
  expect(scene.children).toHaveLength(0);
  expect(make.mock.results[0]!.value.dispose).toHaveBeenCalledTimes(1);
});

it('accepts a late roster before the baseline and clears old deaths on a new run', () => {
  const { graves, scene } = setup();
  graves.roster([row], 1);
  graves.snapshot([body]);
  expect(scene.children).toHaveLength(0);
  graves.state(wave);
  graves.snapshot([body]);
  expect(scene.children).toHaveLength(1);
  graves.state({ phase: 'wave', squad: { runId: 8 } });
  graves.snapshot([body]);
  expect(scene.children).toHaveLength(0);
});

it('removes a marker on return and places a new one on a later elimination', () => {
  const { graves, scene, make } = setup();
  graves.state(wave);
  graves.roster([row], 1);
  graves.snapshot([body]);
  graves.roster([{ ...row, deaths: 0 }], 1);
  expect(scene.children).toHaveLength(0);
  graves.roster([row], 1);
  graves.snapshot([{ ...body, x: -45 }]);
  expect(make).toHaveBeenCalledTimes(2);
  expect(scene.children[0]!.position.x).toBe(-45);
});
