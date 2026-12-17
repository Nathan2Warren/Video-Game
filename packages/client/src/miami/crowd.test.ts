import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LUCERO_BODIES, miamiToWorld, PartyAct, POLICE_LOOK, ZOMBIE_LOOK } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { Locomotion } from '../locomotion';
import { PED_CAST, PedestrianView } from '../pedestrians-view';
import { PROFILES } from '../quality';
import { loopTime, MiamiCrowd, testCount, testPeople, useSkin } from './crowd';
import { CrowdMesh } from './crowd-mesh';

const cache = resolve(import.meta.dirname, '../../../../assets/crowd-cache');
function read(tier: string) {
  const files = readdirSync(cache).filter((n) => n.startsWith(tier + '.'));
  expect(files).toHaveLength(1);
  return Uint8Array.from(readFileSync(join(cache, files[0]!))).buffer;
}
function camera() {
  const p = miamiToWorld(141, -648);
  const c = new THREE.PerspectiveCamera(60, 16 / 9, .1, 180);
  c.position.set(p.x, 2, p.z);
  c.updateMatrixWorld();
  return c;
}
const assets = { crowdUrl: () => 'mock' } satisfies Pick<AssetLibrary, 'crowdUrl'>;
afterEach(() => vi.unstubAllGlobals());

describe('Miami crowd batches', () => {
  it.each(['low', 'medium'] as const)('contains both casts and every loop under the %s GPU limits', (tier) => {
    const mesh = new CrowdMesh(Uint8Array.from(gunzipSync(read(tier))).buffer, PROFILES[tier].crowd.limit);
    const b = mesh.batch;
    const models = new Set(b.looks.map((look) => look.model));
    expect(models).toEqual(new Set([...PED_CAST, ...LUCERO_BODIES].map((look) => look.model)));
    for (const { rig, triangles } of b.looks) {
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThanOrEqual(tier === 'low' ? 800 : 1500);
      expect(Object.keys(b.loops[rig]!)).toEqual(expect.arrayContaining([
        'walk', 'idle', 'idleShift', 'chat', 'drink', 'cheer', 'twist', 'salsa', 'charleston', 'sit', 'lie', 'cowerHold',
      ]));
    }
    const { geometry, material, instanceMatrix } = mesh.mesh;
    // Count each matrix column separately (a conservative upper bound).
    expect(Object.keys(geometry.attributes).length + 4).toBeLessThanOrEqual(8);
    expect(geometry.getAttribute('position').count / 3).toBeLessThanOrEqual(tier === 'low' ? 800 : 1500);
    const buffers = Object.values(geometry.attributes).reduce((sum, a) => sum + a.array.byteLength, instanceMatrix.array.byteLength);
    const textures = mesh['textures'];
    const bytes = textures.reduce((sum, t) => sum + t.image.data!.byteLength, 0);
    expect(bytes + buffers).toBeLessThan(tier === 'low' ? 8e6 : 16e6);
    const freed = vi.fn();
    for (const tex of textures) tex.addEventListener('dispose', freed);
    geometry.addEventListener('dispose', freed);
    material.addEventListener('dispose', freed);
    mesh.mesh.addEventListener('dispose', freed);
    mesh.dispose();
    expect(freed).toHaveBeenCalledTimes(textures.length + 3);
  });

  it('chooses a side at the nominal boundary, then crosses a two metre band', () => {
    for (const radius of [20, 25]) {
      expect(useSkin(radius, radius)).toBe(true);
      expect(useSkin(radius + .01, radius)).toBe(false);
      expect(useSkin(radius + .99, radius, true)).toBe(true);
      expect(useSkin(radius + 1.01, radius, true)).toBe(false);
      expect(useSkin(radius - .99, radius, false)).toBe(false);
      expect(useSkin(radius - 1.01, radius, false)).toBe(true);
    }
  });

  it('samples the same phase on a skinned body as in the texture, including the loop seam', () => {
    const mesh = new CrowdMesh(Uint8Array.from(gunzipSync(read('low'))).buffer, 1);
    const loop = mesh.batch.loops['rocketbox/female']!.walk!;
    const clips = new Map(['idle', 'walk', 'jog', 'sprint'].map((name) => [name, new THREE.AnimationClip(name, loop.duration, [])]));
    const gait = { duration: loop.duration, groundSpeed: 1.3 };
    const loco = new Locomotion(new THREE.Group(), clips, { walk: gait, jog: gait, sprint: gait });
    for (const seconds of [-.01, 0, 1.2, 28.04, 600.55]) {
      const { frame, time } = loopTime(loop, seconds);
      loco.crowdPose = { clip: 'walk', time };
      loco.update(1 / 60, new THREE.Vector3());
      const action = loco['mixer'].existingAction(clips.get('walk')!)!;
      expect(action.getEffectiveWeight()).toBe(1);
      expect(action.time * loop.count / loop.duration).toBeCloseTo(frame - loop.first, 5);
      expect(frame).toBeLessThan(loop.first + loop.count);
    }
    loco.dispose();
    mesh.dispose();
  });

  it.each(['rocketbox/male', 'rocketbox/female'])('passes the %s seat height and stride to a packed skeleton', rig => {
    const mesh = new CrowdMesh(Uint8Array.from(gunzipSync(read('low'))).buffer, 1);
    const model = new THREE.Group(), hips = new THREE.Group(), bone = new THREE.Bone();
    hips.position.y = rig.endsWith('/male') ? .89518 : .92329;
    hips.scale.setScalar(.01);
    model.position.set(4676, 1.22, -9153);
    model.rotation.y = 1.43;
    model.add(hips);
    hips.add(bone);
    // Packed mesh coordinates have a different origin from the animation skeleton.
    const skin = new THREE.SkinnedMesh();
    skin.skeleton = new THREE.Skeleton([bone], [new THREE.Matrix4().makeTranslation(0, .05, -.12)]);
    model.add(skin);
    const { eat, jog } = mesh.batch.loops[rig]!;
    const sample = (frame: number) => {
      mesh.pose(model, frame);
      return model.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    };
    const seat = sample(eat!.first + 9.4);
    expect(seat.y).toBeCloseTo(.57, 2);
    expect(seat.z).toBeCloseTo(.035, 2);
    const a = sample(jog!.first), b = sample(jog!.first + 1);
    expect(a.y).toBeGreaterThan(.7);
    expect(a.distanceTo(b)).toBeGreaterThan(.001);
    expect(sample(jog!.first + .5).distanceTo(a.lerp(b, .5))).toBeLessThan(.001);
    mesh.dispose();
  });

  it('keeps the debug fan opt-in and bounded inside Miami', () => {
    for (const flag of [null, '', '0', '-1', '1.5', 'true']) expect(testCount(flag)).toBe(0);
    const c = camera();
    const crowd = new MiamiCrowd(assets, PROFILES.medium, '999');
    const empty = [] as const;
    expect(new MiamiCrowd(assets, PROFILES.low, null).input(empty, c, () => 0)).toBe(empty);
    expect(crowd.input(empty, c, () => 0)).toHaveLength(300);
    c.position.set(0, 0, 0);
    expect(crowd.input(empty, c, () => 0)).toBe(empty);
  });

  it.each([['low', 50], ['medium', 120], ['high', 200], ['high', 300]] as const)(
    'draws only ranked snapshot ids and no mixers for %s with cap %i', async (tier, cap) => {
      const profile = { ...PROFILES[tier], crowd: { limit: cap, distance: 25 } };
      const crowd = new MiamiCrowd(assets, profile, null);
      const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), 0, 50);
      const c = camera();
      view.miamiCrowd = crowd;
      const fetchBatch = vi.fn(async () => new Response(read(tier === 'low' ? tier : 'medium')));
      vi.stubGlobal('fetch', fetchBatch);
      view.update([], c, .016);
      // A snapshot can contain people on the original map while the camera is in Miami.
      view.update([{ ...testPeople(c, 1, () => 0)[0]!, x: 0, z: 0 }], c, .016);
      expect(fetchBatch).not.toHaveBeenCalled();
      await crowd.load(view.group);
      const people = testPeople(c, 300, () => 0);
      people[20]!.act = PartyAct.Dance;
      view.update(people, c, .016);
      const mesh = view.group.getObjectByName('Miami pedestrians') as THREE.InstancedMesh;
      expect(mesh.count).toBe(cap);
      expect(view.drawnIds()).toEqual(crowd.ids);
      expect(view['views'].size).toBe(0);
      expect(view.drawnIds().every((id) => !view.drawnAs(id))).toBe(true);
      expect(new Set(crowd.ids).size).toBe(cap);
      expect(crowd.ids[0]).toBe(people[20]!.id);
      const dancer = people[20]!;
      expect(crowd.instance(dancer.id)).toMatchObject({
        position: { x: dancer.x, y: dancer.y, z: dancer.z }, yaw: dancer.yaw,
      });
      view.update(people.slice(0, 8), c, .016);
      expect(crowd.instance(dancer.id)).toBeUndefined();
      expect(new Set(crowd.ids)).toEqual(new Set(people.slice(0, 8).map((p) => p.id)));
      view.update([], c, .016);
      expect(mesh.visible).toBe(false);
      expect(mesh.count).toBe(0);
      expect(view.drawnIds()).toEqual([]);
      crowd.dispose();
      expect(mesh.parent).toBeNull();
      view.dispose();
    });

  it('preserves gameplay rigs and accounts for them in the shared cap', async () => {
    const profile = { ...PROFILES.low, crowd: { limit: 3, distance: 20 } };
    const crowd = new MiamiCrowd(assets, profile, null);
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), 1, 50);
    const c = camera();
    view.miamiCrowd = crowd;
    vi.stubGlobal('fetch', async () => new Response(read('low')));
    await crowd.load(view.group);
    const people = testPeople(c, 6, () => 0);
    const down = people[0]!;
    down.down = true;
    down.z = c.position.z - 5;
    view.update(people, c, .016);
    expect(view.drawn).toBe(profile.crowd.limit);
    expect(view.drawnIds()).toContain(down.id);
    expect(crowd.ids).toHaveLength(2);
    expect(crowd.ids).not.toContain(down.id);
    expect(crowd.instance(down.id)).toBeUndefined();
    expect(view['views'].get(down.id)?.root.visible).toBe(true);
    c.position.set(0, 0, 0);
    view.update(people, c, .016);
    expect(view.drawn).toBe(0);
    expect(crowd.ids).toHaveLength(0);
    crowd.dispose();
    view.dispose();
  });

  it.each(['low', 'medium'] as const)('keeps a stable last rig and makes room for a hit on %s', async (tier) => {
    const c = camera();
    const limit = tier === 'low' ? 6 : 12;
    const crowd = new MiamiCrowd(assets, PROFILES[tier], null);
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), limit, 50);
    view.miamiCrowd = crowd;
    vi.stubGlobal('fetch', async () => new Response(read(tier)));
    await crowd.load(view.group);
    const people = testPeople(c, limit + 1, () => 0);
    const left = people[limit - 1]!, right = people[limit]!;
    for (const p of people) {
      p.x = c.position.x + (p === left ? -.75 : p === right ? .75 : 0);
      p.z = c.position.z - (p === left || p === right ? 5.25 : 3);
    }
    left.id = 1023;
    left.look = 4;
    right.id = 1024;
    const x = c.position.x;
    for (const offset of [-.002, .002, -.002]) {
      c.position.x = x + offset;
      c.updateMatrixWorld();
      view.update(people, c, .016);
      expect([...view['views'].keys()]).toContain(left.id);
      expect([...view['views'].keys()]).not.toContain(right.id);
    }
    // A clear lead still wins the slot, then returns it.
    right.z += 1.5;
    view.update(people, c, .016);
    expect(view['views'].has(right.id)).toBe(true);
    right.z -= 3;
    view.update(people, c, .016);
    expect(view['views'].has(right.id)).toBe(false);
    for (const hit of ['down', 'dead', 'burning']) {
      right.down = hit === 'down';
      right.health = hit === 'dead' ? 0 : 40;
      view.burning = (id) => id === right.id && hit === 'burning';
      view.update(people, c, .016);
      expect(view['views'].size).toBe(limit);
      expect(view['views'].get(right.id)?.root.visible).toBe(true);
      expect(crowd.instance(right.id)).toBeUndefined();
      expect(new Set(view.drawnIds())).toEqual(new Set(people.map((p) => p.id)));
      right.down = false;
      right.health = 40;
      view.burning = () => false;
      view.update(people, c, .016);
      expect(view['views'].has(right.id)).toBe(false);
    }
    c.position.y = 45;
    c.lookAt(right.x, right.y, right.z);
    c.updateMatrixWorld();
    view.update([right], c, .016);
    expect(view['views'].size).toBe(0);
    expect(crowd.ids).toEqual([right.id]);
    crowd.dispose();
    view.dispose();
  });

  it.each(['low', 'medium'] as const)('retains an officer when the last instance is hit on %s', async (tier) => {
    const c = camera();
    const limit = tier === 'low' ? 6 : 12;
    const crowd = new MiamiCrowd(assets, PROFILES[tier], null);
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), limit, 70);
    view.miamiCrowd = crowd;
    vi.stubGlobal('fetch', async () => new Response(read(tier)));
    await crowd.load(view.group);
    const bystanders = testPeople(c, limit - 1, () => 0);
    for (const p of bystanders) {
      p.x = c.position.x;
      p.z = c.position.z - 3;
    }
    const officer = { ...bystanders[0]!, id: 61440, look: POLICE_LOOK, x: c.position.x - .75, z: c.position.z - 5.25 };
    const target = { ...officer, id: 1024, look: 16, x: c.position.x + .75 };
    c.position.x -= .002;
    for (const down of [false, true, false]) {
      target.down = down;
      view.update([...bystanders, target, officer], c, .016);
      expect(view['views'].has(officer.id)).toBe(true);
      expect(view['views'].size).toBe(limit);
      if (down) expect(view['views'].has(target.id)).toBe(true);
      expect(view.drawnIds()).toHaveLength(limit + 1);
      expect(view.drawnIds()).toContain(target.id);
    }
    crowd.dispose();
    view.dispose();
  });

  it.each(['low', 'medium'] as const)('puts a visible reaction ahead of previous casualties behind the camera on %s', async (tier) => {
    const c = camera();
    const limit = tier === 'low' ? 6 : 12;
    const crowd = new MiamiCrowd(assets, PROFILES[tier], null);
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), limit, 70);
    view.miamiCrowd = crowd;
    vi.stubGlobal('fetch', async () => new Response(read(tier)));
    await crowd.load(view.group);
    const behind = testPeople(c, limit, () => 0).map((p, i) => ({
      ...p, health: 0, x: c.position.x, z: c.position.z + 3 + Math.floor(i / 4),
    }));
    const target = { ...behind[0]!, id: 1024, health: 40, z: c.position.z - 5.25 };
    c.rotation.y = Math.PI;
    view.update(behind, c, .016);
    expect(view['views'].size).toBe(limit);
    c.rotation.y = 0;
    for (const down of [false, true]) {
      target.down = down;
      view.update([...behind, target], c, .016);
      expect(view.drawnIds()).toContain(target.id);
      expect(view['views'].size).toBeLessThanOrEqual(limit);
      if (down) expect(view['views'].get(target.id)?.root.visible).toBe(true);
    }
    crowd.dispose();
    view.dispose();
  });

  it('does not add a donor head to a native Miami look while loading or crossing into a rig', async () => {
    const c = camera();
    const person = { ...testPeople(c, 1, () => 0)[0]!, id: 1023, look: 4, z: c.position.z - 5 };
    const instantiate = vi.fn(async () => new THREE.Group());
    const library = { has: () => true, instantiate, clipSet: async () => null } as unknown as AssetLibrary;
    const view = new PedestrianView(library, new THREE.MeshBasicMaterial(), 12, 70, 10);
    view.setting = () => 'street';
    const crowd = view.miamiCrowd = new MiamiCrowd(assets, PROFILES.medium, null);
    vi.stubGlobal('fetch', async () => new Response(read('medium')));
    await crowd.load(view.group);
    view.update([person], c, .016);
    expect(instantiate.mock.calls).toEqual([['characters/civilian-5', 0]]);
    view.update([], c, .016);
    c.position.set(0, 2, 0);
    c.updateMatrixWorld();
    instantiate.mockClear();
    view.update([{ ...person, x: 0, z: -5 }], c, .016);
    // The original map still shows this person's usual donor.
    expect(instantiate).toHaveBeenCalledTimes(2);
    crowd.dispose();
    view.dispose();
  });

  it('counts distant infected against the Miami cap without dropping threats', async () => {
    const c = camera();
    const crowd = new MiamiCrowd(assets, PROFILES.low, null);
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), 6, 50);
    view.miamiCrowd = crowd;
    vi.stubGlobal('fetch', async () => new Response(read('low')));
    await crowd.load(view.group);
    const people = testPeople(c, 65, () => 0);
    const infected = people.slice(0, 11);
    for (const p of infected) p.look = ZOMBIE_LOOK;
    infected[10]!.z = c.position.z - 65; // inside the separate infected radius
    view.update(people, c, .016);
    expect(view.drawn).toBe(50);
    expect(view.drawnIds()).toHaveLength(50);
    expect(new Set(view.drawnIds()).size).toBe(50);
    expect(crowd.ids).toHaveLength(39);
    expect(view.drawnIds()).toEqual(expect.arrayContaining(infected.map((p) => p.id)));
    view.update(people.slice(11), c, .016);
    expect(view.drawnIds()).toHaveLength(50);
    expect(crowd.ids).toHaveLength(50);
    crowd.dispose();
    view.dispose();
  });

  it('cannot attach a late response after the Miami owner is released', async () => {
    const group = new THREE.Group();
    const crowd = new MiamiCrowd(assets, PROFILES.low, null);
    let signal: AbortSignal | null | undefined;
    const fetchBatch = vi.fn(async (_url: string, options: RequestInit) => {
      await Promise.resolve();
      signal = options.signal;
      return new Response(read('low'));
    });
    vi.stubGlobal('fetch', fetchBatch);
    const loading = crowd.load(group);
    crowd.dispose();
    await loading;
    expect(signal?.aborted).toBe(true);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(group.children).toHaveLength(0);
  });
});
