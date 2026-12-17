import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { miamiGroundY, miamiToWorld, VOLLEY_BALL_RADIUS, type PedSnapshot } from '@game/shared';
import { BEACH_PROP } from '@game/shared/miami-furniture-physics';
import type { StreetPose } from '../props-view';
import { OCEAN_DRIVE_CAFES, odCafeSeats } from '@game/shared/miami-ocean-drive-cafes';
import { courtPoint, LUMMUS_COURTS } from '@game/shared/miami-lummus-courts';
import { gymPoint } from '@game/shared/miami-lummus-gym';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { PROFILES } from '../quality';
import { ViewShadowTest } from '../shadow-casters';
import { MiamiCrowd } from './crowd';
import { OceanDriveLife, rallyBall } from './ocean-drive-life';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
const cache = resolve(import.meta.dirname, '../../../../assets/crowd-cache');
const height = (p: { x: number; z: number }) => miamiGroundY(p.x, p.z, field);

describe('Ocean Drive activity', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('seats diners in real chairs, facing food on the tabletop, with service along the strip', () => {
    const life = new OceanDriveLife(field, 50);
    const chairs = odCafeSeats(OCEAN_DRIVE_CAFES).map(c => miamiToWorld(c.x, c.z));
    const cast = life['parties'].flatMap(p => p.people);
    const diners = cast.filter(a => a.meal);
    expect(diners.length).toBeGreaterThan(150);
    for (const a of diners) {
      expect(chairs.some(c => c.x === a.x && c.z === a.z)).toBe(true);
      expect(a.y).toBe(height(a));
      expect(a.x - .475 * Math.sin(a.yaw)).toBeCloseTo(a.meal!.x);
      expect(a.z - .475 * Math.cos(a.yaw)).toBeCloseTo(a.meal!.z);
    }
    expect(cast.filter(a => a.act === 'serveTable').length).toBe(OCEAN_DRIVE_CAFES.terraces.length);
    for (const table of life['parties'].filter(p => p.people.some(a => a.meal))) {
      expect(new Set(table.people.map(a => a.model)).size).toBe(table.people.length);
    }
    life.props.dispose();
  });

  it('clears a table when it or an occupied chair is knocked down and restores it on respawn', () => {
    const street = { poses: new Map<number, StreetPose>(), revision: 0 };
    const life = new OceanDriveLife(field, 50, street);
    const table = life['parties'][0]!;
    const camera = new THREE.PerspectiveCamera(70, 1.5, .1, 180);
    camera.position.copy(table.centre).add(new THREE.Vector3(4, 1, 0));
    camera.lookAt(table.centre);
    const view = new ViewShadowTest();
    view.setCamera(camera);
    const present = () => {
      life.prepare(camera.position, view, 50, 0);
      return life['visible'].includes(table);
    };
    expect(present()).toBe(true);
    for (const id of [BEACH_PROP.table, BEACH_PROP.chair]) {
      street.poses.set(id, { x: 1, y: 0, z: 1, qx: 1, qy: 0, qz: 0, qw: 0, settled: true });
      expect(present()).toBe(false);
      street.poses.clear();
      expect(present()).toBe(true);
    }
    life.props.dispose();
  });

  it('keeps the remaining diners through a predicted furniture hit and hands off one actor at a time', async () => {
    const street = { poses: new Map<number, StreetPose>(), revision: 0 };
    const life = new OceanDriveLife(field, 50, street);
    const table = life['parties'].find(p => p.supports && p.people.length === 4)!;
    const people = table.people.map(a => ({ p: { ...a, down: false, running: false, look: 0, health: 40, act: 5 } }));
    const ids = new Set(people.map(({ p }) => p.id));
    const camera = new THREE.PerspectiveCamera(70, 1.5, .1, 180);
    camera.position.copy(table.centre).add(new THREE.Vector3(7, 1, 0));
    camera.lookAt(table.centre);
    const crowd = new MiamiCrowd({ crowdUrl: () => 'test' }, PROFILES.low, null);
    const group = new THREE.Group();
    const file = readdirSync(cache).find(n => n.startsWith('low.'))!;
    vi.stubGlobal('fetch', async () => new Response(Uint8Array.from(readFileSync(resolve(cache, file)))));
    crowd.life = life;
    await crowd.load(group);
    const draw = () => {
      crowd.begin(camera, group, ids, people, 50, 0);
      crowd.finish(camera.position, 50, 0);
      return people.filter(({ p }) => life.drawn.has(p.id)).length;
    };
    expect(draw()).toBe(4);
    const first = people[0]!.p;
    expect(crowd.prepareImpact(first.id, 10, false)).toBe(true);
    expect(crowd.prepareImpact(first.id, 30, true)).toBe(false);
    street.poses.set(table.supports![1]!, { x: 1, y: 0, z: 1, qx: 1, qy: 0, qz: 0, qw: 0, settled: false });
    expect(draw()).toBe(4);
    first.down = true;
    expect(draw()).toBe(3);
    expect(life.drawn.has(first.id)).toBe(false);
    crowd.dispose();
    life.props.dispose();
  });

  it('keeps a vacated chair empty even if its occupant runs outside the camera range', () => {
    const life = new OceanDriveLife(field, 50);
    const id = life['parties'][0]!.people[0]!.id;
    life.sync(new Set([id]), []);
    expect(life['displaced'].has(id)).toBe(true);
    life.sync(new Set(), []);
    expect(life['displaced'].size).toBe(0);
    life.props.dispose();
  });

  it('keeps joggers on the park path at the Ocean Drive start and moves them in the direction they face', () => {
    const life = new OceanDriveLife(field, 50);
    const start = miamiToWorld(80, -335);
    const camera = new THREE.PerspectiveCamera(70, 1.5, .1, 180);
    camera.position.set(start.x, 40, start.z);
    camera.lookAt(start.x, 0, start.z);
    const view = new ViewShadowTest();
    view.setCamera(camera);
    life.prepare(camera.position, view, 80, 0);
    const runners = life['visible'].flatMap(p => p.people).filter(p => p.act === 'jog');
    expect(runners.length).toBeGreaterThan(0);
    const before = runners.map(p => ({ ...p }));
    life.prepare(camera.position, view, 80, .1);
    runners.forEach((p, i) => {
      const a = before[i]!;
      expect(p.y).toBeCloseTo(height(p) + .035);
      expect(-(p.x - a.x) * Math.sin(a.yaw) - (p.z - a.z) * Math.cos(a.yaw)).toBeCloseTo(.304, 2);
    });
    life.props.dispose();
  });

  it('hits all four contacts and clears the actual sloping nets in both directions', () => {
    const life = new OceanDriveLife(field, 50);
    const games = life['parties'].filter(p => p.game);
    expect(games.length).toBeGreaterThan(10);
    const ball = new THREE.Vector3();
    for (const { centre, people, game } of games) {
      const court = LUMMUS_COURTS.find(c => c.x === centre.x && c.z === centre.z)!;
      const along = (p: { x: number; z: number }) => (p.x - court.x) * Math.sin(court.yaw) + (p.z - court.z) * Math.cos(court.yaw);
      const highPost = Math.max(...[-4.5, 4.5].map(x => height(courtPoint(court, x, 0))));
      expect(people.map(a => a.act)).toEqual(['bump', 'jumpSet', 'bump', 'jumpSet']);
      for (let i = 0; i < 4; i++) {
        const a = game!.contacts[i]!, b = game!.contacts[(i + 1) % 4]!;
        expect(rallyBall(game!, i, ball)).toMatchObject(a);
        expect(Math.abs(along(people[i]!))).toBeLessThan(court.halfLength);
        if (i % 2 === 0) continue;
        const crossing = i + along(a) / (along(a) - along(b));
        expect(rallyBall(game!, crossing, ball).y - VOLLEY_BALL_RADIUS).toBeGreaterThan(highPost + 2.4);
      }
    }
    life.props.dispose();
  });

  it.each(['low', 'medium'] as const)('keeps people and attachments together under the %s cap, including without a snapshot', async tier => {
    const profile = PROFILES[tier];
    const life = new OceanDriveLife(field, profile.crowd.limit);
    const crowd = new MiamiCrowd({ crowdUrl: () => 'test' }, profile, null);
    const file = readdirSync(cache).find(n => n.startsWith(tier + '.'))!;
    vi.stubGlobal('fetch', async () => new Response(Uint8Array.from(readFileSync(resolve(cache, file)))));
    crowd.life = life;
    const camera = new THREE.PerspectiveCamera(70, 1.5, .1, 180);
    const group = new THREE.Group();
    await crowd.load(group);
    const mesh = group.getObjectByName('Miami pedestrians') as THREE.InstancedMesh;
    const draw = (p: { x: number; z: number }, seconds: number, reserve = 0, locals: PedSnapshot[] = []) => {
      camera.position.set(p.x + 18, height(p) + 2.8, p.z + 2);
      camera.lookAt(p.x, height(p) + 1, p.z);
      const active = crowd.begin(camera, group, new Set(locals.map(a => a.id)), locals.map(p => ({ p })), 65, seconds);
      for (let i = 0; i < reserve; i++) crowd.reserve();
      if (active) crowd.finish(camera.position, 65, seconds);
      expect(mesh.count + reserve).toBeLessThanOrEqual(profile.crowd.limit);
      expect(crowd.ids).toHaveLength(0);
      for (const obj of life.props.group.children as THREE.InstancedMesh[]) {
        expect(obj.instanceMatrix.array.every(Number.isFinite)).toBe(true);
      }
    };
    const count = (name: string) => (life.props.group.getObjectByName('ocean-drive-' + name) as THREE.InstancedMesh)?.count ?? 0;
    draw(miamiToWorld(82, -448), 0);
    expect(count('tray')).toBeGreaterThan(0);
    expect(count('lunch')).toBeGreaterThan(0);
    expect(count('bite')).toBe(count('lunch'));
    // Stand far enough east to frame both lifters at once.
    draw(gymPoint(0, 0), 1);
    expect(count('weight')).toBe(4);
    expect(count('tray')).toBe(0);
    const weights = life.props.group.getObjectByName('ocean-drive-weight') as THREE.InstancedMesh;
    const before = weights.instanceMatrix.array.slice(0, 64);
    draw(gymPoint(0, 0), 1.5);
    expect(weights.instanceMatrix.array.slice(0, 64)).not.toEqual(before);
    draw(LUMMUS_COURTS[7]!, 2);
    expect(count('ball')).toBeGreaterThan(0);
    const games = count('ball');
    const players = life['parties'].find(p => p.game?.court === 7)!.people;
    const live = players.map(a => ({ ...a, act: 0, health: 100, look: 0, running: true, down: false }));
    // One live game uses exactly four rig slots. Its old scripted ball and four bodies vanish together.
    const beforePlay = mesh.count;
    draw(LUMMUS_COURTS[7]!, 2, 4, live);
    expect(count('ball')).toBe(games - 1);
    expect(mesh.count).toBe(beforePlay - 4);
    expect(crowd.staged(live[0]!)).toBe(false);
    const runner = life['parties'].find(p => p.run !== undefined)!.people[0]!;
    const ped = { ...live[0]!, id: runner.id, look: 123 + runner.body - 19 };
    expect(crowd.choose(ped, 8, true, 5, 60, 'idle')).toBe('rig');
    expect(crowd.pose(ped.id)?.style?.dye).toEqual(runner.dye);
    expect(crowd.staged({ ...live[0]!, act: 4 })).toBe(true);
    expect(crowd.staged({ ...live[0]!, act: 4, health: 0 })).toBe(false);
    life.night = 1;
    draw(LUMMUS_COURTS[7]!, 2);
    expect(count('ball')).toBeLessThan(games);
    expect(count('ball')).toBeGreaterThan(0);
    draw(LUMMUS_COURTS[7]!, 3, profile.crowd.limit - 3);
    expect(count('ball')).toBe(0);
    crowd.lifeEnabled = false;
    draw(gymPoint(0, 0), 4);
    expect(mesh.count).toBe(0);
    expect(life.props.group.children.every(c => !c.visible)).toBe(true);
    life.props.dispose();
    crowd.dispose();
    expect(life.props.group.children).toHaveLength(0);
  });
});
