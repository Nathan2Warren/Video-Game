import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { initPhysics, MAINLAND, PhysicsWorld, type ShotEvent } from '@game/shared';
import { WoundArt } from './wound-art';
import { infect } from './infected';
import { HitReactions } from './hit-reactions';
import { DamagePreview } from './damage-preview';
import { groupShots } from './damage-events';
import { DISMEMBER, Dismember } from './dismember';
import { GORE, Gore } from './gore';
import { Ragdolls, type PersonState } from './ragdoll/ragdolls';
import { avatar } from './ragdoll/test-avatar';
import { BLEED_SECONDS, holePixels, placeHit, POUR_SECONDS, Wounds, WOUNDS } from './wounds';

const spawn = MAINLAND.spawn;
const person = (over: Partial<PersonState> = {}): PersonState => ({ id: 7, x: spawn.x, y: 0, z: spawn.z, yaw: 0, alive: true, down: false, tick: 100, ...over });

function run(r: Ragdolls, root: THREE.Object3D, s: PersonState, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    r.step(1 / 60);
    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, s.yaw, 0);
    r.track('p7', root, s, 1 / 60);
    r.afterAnimation('p7');
  }
}

/** Where a part's body is now (world). */
function partAt(r: Ragdolls, part: string): THREE.Vector3 {
  const rig = r.rigOf('p7')!;
  const p = rig.parts.find((q) => q.def.name === part)!;
  const k = rig.model.getWorldScale(new THREE.Vector3()).x;
  const q = p.bone.getWorldQuaternion(new THREE.Quaternion()).multiply(p.restInv);
  return p.capsule.center.clone().multiplyScalar(k).applyQuaternion(q).add(p.bone.getWorldPosition(new THREE.Vector3()));
}

describe('bullet wounds', () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(MAINLAND);
  });

  it('draws a hole: dark in the middle, clear in the corners, with blood run down below it', () => {
    const px = holePixels(3, 64);
    const at = (i: number, j: number) => (j * 64 + i) * 4;
    expect(px[at(32, 32) + 3]).toBe(255);
    expect(px[at(32, 32)]).toBeLessThan(60);
    expect(px[at(0, 0) + 3]).toBe(0);
    expect(px[at(63, 63) + 3]).toBe(0);
    // The run: below the hole (row 0 is the bottom of the quad, turned down the world) blood runs straight down; none above.
    let below = 0;
    let above = 0;
    for (let j = 4; j < 16; j++) below += px[at(32, j) + 3]! > 0 ? 1 : 0;
    for (let j = 48; j < 60; j++) above += px[at(32, j) + 3]! > 0 ? 1 : 0;
    expect(below).toBeGreaterThan(6);
    expect(above).toBe(0);
  });

  it('puts the hole on the part the round hit, on the skin facing the shooter, stuck to its bone', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(4);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    const from = [chest.x, chest.y, chest.z - 6];
    const place = placeHit(r.rigOf('p7')!, [], from, [chest.x, chest.y, chest.z])!;
    expect(place.part).toBe('chest');
    // On the near side, facing back at the shooter.
    expect(place.at.z).toBeLessThan(chest.z);
    expect(place.normal.z).toBeLessThan(-0.5);
    const sinks: number[] = [];
    const wounds = new Wounds(WOUNDS.medium, { drip: (_x, y) => sinks.push(y) });
    expect(wounds.hit(r, 'p7', from, [chest.x, chest.y, chest.z])).toBe(true);
    expect(wounds.on('p7')).toEqual([{ part: 'chest', big: false }]);
    const mesh = r.rigOf('p7')!.parts.find((p) => p.def.name === 'chest')!.bone.children.find((c) => c.name === 'wound');
    expect(mesh).toBeDefined();
    // Not drawn: nothing to put it on.
    expect(wounds.hit(r, 'p99', from, [chest.x, chest.y, chest.z])).toBe(false);
    wounds.dispose();
    r.dispose();
  });

  it('a head shot wounds the head, a leg shot the leg; a part already cut off is skipped', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(5);
    run(r, root, person(), 0.05);
    const head = partAt(r, 'head');
    expect(placeHit(r.rigOf('p7')!, [], [head.x - 5, head.y, head.z], [head.x, head.y, head.z])!.part).toBe('head');
    expect(placeHit(r.rigOf('p7')!, ['head'], [head.x - 5, head.y, head.z], head.toArray(), false, true)).toBeNull();
    const calf = partAt(r, 'Lcalf');
    expect(placeHit(r.rigOf('p7')!, [], [calf.x, calf.y, calf.z - 5], [calf.x, calf.y, calf.z])!.part).toMatch(/calf|thigh/);
    expect(placeHit(r.rigOf('p7')!, ['head'], [head.x - 5, head.y, head.z], [head.x, head.y, head.z])!.part).not.toBe('head');
    r.dispose();
  });

  it('bleeds while alive for a while, pours after death, then stops; pools only once the body lies still', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(6);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    let drips = 0;
    const wounds = new Wounds(WOUNDS.medium, { drip: () => drips++ });
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => true);
    expect(drips).toBeGreaterThan(1);
    // Long after: stopped.
    for (let t = 0; t < BLEED_SECONDS; t += 0.05) wounds.update(0.05, () => true);
    const before = drips;
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => true);
    expect(drips).toBe(before);
    expect(wounds.pools(() => true)).toEqual([]);
    // Killed: it pours again, then stops; once lying still, it starts a pool of its own.
    for (let t = 0; t < 2; t += 0.05) wounds.update(0.05, () => false);
    expect(drips).toBeGreaterThan(before);
    for (let t = 0; t < POUR_SECONDS; t += 0.05) wounds.update(0.05, () => false);
    expect(wounds.pools(() => false)).toEqual([]);
    expect(wounds.pools(() => true).map((p) => p.key)).toEqual(['p7~0']);
    // Not drawn: it waits.
    const n = drips;
    wounds.update(5, () => null);
    expect(drips).toBe(n);
    wounds.dispose();
    r.dispose();
  });

  it('attaches a seated wound without the initial burst or ongoing drops on the street', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(7);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    let drips = 0;
    let seated = true;
    const wounds = new Wounds(WOUNDS.medium, { drip: () => drips++ }, () => seated);
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z], true);
    expect(wounds.count).toBe(1);
    for (let i = 0; i < 20; i++) wounds.update(0.05, () => true);
    expect(drips).toBe(0);
    seated = false;
    for (let i = 0; i < 20; i++) wounds.update(0.05, () => true);
    expect(drips).toBeGreaterThan(0);
    wounds.dispose();
    r.dispose();
  });

  it('a close shotgun blast leaves one big torn wound and throws blood at once; the cap drops the oldest', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(7);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    let drips = 0;
    const wounds = new Wounds({ max: 3, drips: 1, pools: 1 }, { drip: () => drips++ });
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z], true);
    expect(wounds.on('p7')).toEqual([{ part: 'chest', big: true }]);
    expect(drips).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z]);
    expect(wounds.count).toBe(3);
    expect(wounds.on('p7').some((w) => w.big)).toBe(false);
    wounds.dispose();
    r.dispose();
  });

  it('a torn chest wraps round the body in pieces, none wider than the part it is on (no flap sticking out of an arm)', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(9);
    run(r, root, person(), 0.05);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    const chest = partAt(r, 'chest');
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 3], [chest.x, chest.y, chest.z], true);
    const rig = r.rigOf('p7')!;
    const on = (part: string) => rig.parts.find((p) => p.def.name === part)!.bone.children.filter((c) => c.name === 'wound');
    expect(on('chest').length).toBeGreaterThan(4);
    const arm = partAt(r, 'Lupperarm');
    wounds.hit(r, 'p7', [arm.x - 3, arm.y, arm.z], [arm.x, arm.y, arm.z], true);
    const k = rig.model.getWorldScale(new THREE.Vector3()).x;
    const radius = rig.parts.find((p) => p.def.name === 'Lupperarm')!.capsule.radius * k;
    const sizes = on('Lupperarm').map((m) => m.getWorldScale(new THREE.Vector3()).x);
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(2.2 * radius + 1e-6);
    wounds.dispose();
    r.dispose();
  });

  it('reacts once with gore off and leaves seated, paused and dead bodies to their own controllers', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar();
    const motions = new HitReactions(false);
    const preview = new DamagePreview(r, null, null, null, () => undefined, () => {}, undefined, motions);
    preview.events.accept({ tick: 1, players: [{ id: 7, vehicle: 0, health: 100 }], peds: [], shots: [] });
    const life = preview.events.body(7)!;
    run(r, root, person(), 0.05);
    const c = partAt(r, 'chest');
    const shot: ShotEvent = { target: 7, shooter: 8, from: [c.x, c.y, c.z - 3], to: c.toArray(), head: false };
    const spray = vi.fn();
    const play = (event: ShotEvent) => preview.hit(life, groupShots(2, [event])[0]!, [0, 0, 1], spray);
    play({ ...shot, seated: true });
    preview.paused = true;
    play(shot);
    expect(motions.count).toBe(0);
    preview.paused = false;
    play(shot);
    expect(preview.counts).toMatchObject({ reactions: 1, wounds: 0, pending: 0, groups: 0 });
    motions.step(0.08);
    motions.apply('p7', root);
    preview.events.accept({ tick: 3, players: [{ id: 7, vehicle: 0, health: 0 }], peds: [], shots: [] });
    play(shot);
    expect(motions.age('p7')).toBe(0.08);
    run(r, root, person({ alive: false }), 1 / 60);
    motions.beforeClips('p7', 'limp');
    expect(motions.count).toBe(0);
    expect(spray).not.toHaveBeenCalled();
    preview.dispose();
    r.dispose();
  });

  it('preview retries only the attachment, freezes during photo mode and rejects a stale surface', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(4);
    const gore = new Gore(GORE.medium, () => null, true);
    const sinks = { drip: vi.fn() };
    const wounds = new Wounds(WOUNDS.medium, sinks);
    const preview = new DamagePreview(r, wounds, gore, null, () => undefined, () => {});
    preview.events.accept({ tick: 1, players: [{ id: 7, vehicle: 0, health: 100 }], peds: [], shots: [] });
    const life = preview.events.body(7)!;
    run(r, root, person(), 0.05);
    const c = partAt(r, 'chest');
    r.forget('p7');
    const shot: ShotEvent = { target: 7, shooter: 8, from: [c.x, c.y, c.z - 3], to: c.toArray(), head: false };
    const group = groupShots(2, [shot, shot, shot, shot])[0]!;
    const spray = vi.fn();
    preview.hit(life, group, [0, 0, 1], spray);
    expect(preview.counts.pending).toBe(1);
    preview.paused = true;
    preview.afterPose(1);
    preview.paused = false;
    run(r, root, person(), 0.05);
    preview.afterPose(0.05);
    preview.afterPose(0.05);
    expect(wounds.on('p7')).toEqual([{ part: 'chest', big: true }]);
    expect(sinks.drip).not.toHaveBeenCalled();
    expect(spray).toHaveBeenCalledOnce();
    expect(gore.hits).toBe(1);
    r.forget('p7');
    preview.hit(life, group, [0, 0, 1], spray);
    run(r, root, person({ x: spawn.x + 5 }), 0.05);
    preview.afterPose(0.05);
    expect(wounds.count).toBe(1);
    expect(preview.counts.pending).toBe(0);
    preview.dispose();
    expect(preview.counts).toMatchObject({ lives: 0, pending: 0, groups: 0, wounds: 0 });
    expect(root.getObjectByName('wound')).toBeUndefined();
    wounds.dispose();
    gore.dispose();
    r.dispose();
  });

  it('moves just one Extreme strip, releases it before the cut and clears the reused model', () => {
    const r = new Ragdolls(physics, 8);
    const { root, model, bones } = avatar(5);
    // Two flat sleeve panels on the stand-in, weighted to the corresponding arms.
    const source = model.children.find(o => o instanceof THREE.SkinnedMesh) as THREE.SkinnedMesh;
    const sleeves = ['L', 'R'].map(side => {
      const x = side === 'L' ? -0.265 : 0.265;
      const g = new THREE.PlaneGeometry(0.19, 0.19).rotateY(Math.PI).translate(x, 1.295, 0.014);
      const joint = source.skeleton.bones.indexOf(bones.get(side + '_UpperArm')!);
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array(4).fill([joint, 0, 0, 0]).flat(), 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array(4).fill([1, 0, 0, 0]).flat(), 4));
      return g;
    });
    // A Rocketbox outfit has one indexed body mesh.
    source.geometry = mergeGeometries(sleeves);
    source.material = new THREE.MeshStandardMaterial({ name: 'sleeves_body' });
    infect(model, undefined, true, { decay: 'mottled' });
    const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
    camera.position.set(spawn.x, 1.3, spawn.z - 2);
    camera.lookAt(spawn.x, 1.3, spawn.z);
    camera.updateMatrixWorld();
    const art = new WoundArt('medium', camera, undefined, undefined, undefined, true);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} }, undefined, art);
    const preview = new DamagePreview(r, wounds, null, null, () => undefined, () => {});
    run(r, root, person(), 0.05);
    const tick = (dt = 0) => wounds.update(dt, () => true);
    for (const side of ['L', 'R']) {
      const at = partAt(r, side + 'upperarm');
      for (let i = 0; i < 3; i++) {
        expect(wounds.hit(r, 'p7', [at.x, at.y, at.z - 2], at.toArray())).toBe(true);
        tick();
        expect(wounds.sites.at(-1)!.stage).toBe(i + 1);
      }
    }
    const active = () => wounds.sites.filter(s => s.angle !== undefined);
    expect(wounds.sites.map(s => s.detail)).toEqual(['tear', 'tear']);
    expect(active().map(s => s.part)).toEqual(['Rupperarm']);
    const angle = active()[0]!.angle;
    tick();
    expect(active()[0]!.angle).toBe(angle);
    tick(1 / 30);
    expect(active()[0]!.angle).not.toBe(angle);
    const moved = active()[0]!.angle;
    camera.position.z -= 13;
    camera.updateMatrixWorld();
    tick();
    expect(active()).toHaveLength(0);
    camera.position.z += 13;
    camera.updateMatrixWorld();
    tick();
    expect(active()[0]!.angle).toBe(moved);
    wounds.detach('p7');
    expect(active()).toHaveLength(0);
    wounds.rebind(r);
    tick();
    expect(active()[0]!.angle).toBe(moved);
    r.stumps = () => {
      expect(active()).toHaveLength(0);
      expect(wounds.on('p7').map(w => w.part)).toEqual(['Lupperarm']);
      return new THREE.Group();
    };
    expect(r.sever('p7', 'Rupperarm', true)).not.toBeNull();
    tick();
    expect(active().map(s => s.part)).toEqual(['Lupperarm']);
    wounds.forget('p7');
    expect(model.getObjectByName('injury')).toBeUndefined();
    preview.dispose();
    wounds.dispose();
    r.dispose();
  });

  it('retires prior patches before a cut, blocks duplicate calls and clears a queued cut on reuse', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(5);
    const gore = new Gore(GORE.medium, () => null, true);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    const cuts = new Dismember(DISMEMBER.medium, () => null, { burst: vi.fn(), gush: vi.fn(), splat: vi.fn(), splash: vi.fn() });
    const preview = new DamagePreview(r, wounds, gore, cuts, () => undefined, () => {});
    const frame = (tick: number, health: number) => ({ tick, players: [{ id: 7, health, vehicle: 0 }], peds: [], shots: [] });
    preview.events.accept(frame(1, 100));
    run(r, root, person(), 0.05);
    const life = preview.events.body(7)!;
    const head = partAt(r, 'head');
    expect(wounds.hit(r, 'p7', [head.x - 5, head.y, head.z], head.toArray())).toBe(true);
    expect(wounds.on('p7')[0]!.part).toBe('head');
    preview.events.accept(frame(2, 0));
    preview.queueCut(life, 'head', [1, 0, 0], 1);
    preview.queueCut(life, 'head', [1, 0, 0], 1);
    expect(cuts.waiting).toBe(1);
    run(r, root, person({ alive: false }), 0.1);
    r.stumps = () => {
      expect(wounds.count).toBe(0);
      return new THREE.Group();
    };
    cuts.settle(r, 0.1);
    expect(cuts.heads).toBe(1);
    expect(wounds.count).toBe(0);
    preview.queueCut(life, 'Rthigh', [1, 0, 0], 1);
    preview.events.accept(frame(3, 100));
    expect(cuts.waiting).toBe(0);
    expect(cuts.counts.bleeders).toBe(0);
    expect(r.severed('p7')).toEqual([]);
    preview.dispose();
    cuts.dispose();
    wounds.dispose();
    gore.dispose();
    r.dispose();
  });

  it('only traces an unseated miss against a visible corpse and never restarts its death timer', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(8);
    const gore = new Gore(GORE.medium, () => null, true);
    const drip = vi.fn();
    const wounds = new Wounds(WOUNDS.medium, { drip });
    const preview = new DamagePreview(r, wounds, gore, null, () => undefined, () => {});
    preview.events.accept({ tick: 1, players: [{ id: 7, vehicle: 0, health: 0 }], peds: [], shots: [] });
    run(r, root, person(), 0.05);
    run(r, root, person({ alive: false }), 0.5);
    const c = partAt(r, 'chest');
    const trace = vi.spyOn(r, 'traceDead');
    const spray = vi.fn();
    const miss: ShotEvent = { shooter: 1, target: 0, from: [c.x, c.y + 3, c.z], to: [c.x, c.y - 3, c.z], head: false };
    const groups = groupShots(3, [{ ...miss, seated: true }, { ...miss, target: 99 }, miss]);
    for (const group of groups) preview.corpse(group!, [0, -1, 0], spray, new Set());
    expect(trace).toHaveBeenCalledOnce();
    expect(spray).toHaveBeenCalledOnce();
    expect(preview.counts).toMatchObject({ contacts: 1, groups: 0, wounds: 1 });
    for (let i = 0; i < 60; i++) wounds.update(1 / 60, () => false);
    expect(drip).not.toHaveBeenCalled();
    preview.dispose();
    wounds.dispose();
    gore.dispose();
    r.dispose();
  });


  it('identifies the wound independently of pool rank and detaches it before a same-life rig reload', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(4);
    run(r, root, person(), 0.05);
    const c = partAt(r, 'chest');
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    const hit = (big: boolean) => wounds.hit(r, 'p7', [c.x, c.y, c.z - 3], c.toArray(), big);
    hit(false);
    wounds.update(0.1, () => false);
    const source = wounds.pools(() => true)[0]!.key;
    hit(true);
    wounds.update(0.1, () => false);
    expect(wounds.pools(() => true)[1]!.key).toBe(source);
    wounds.detach('p7');
    expect(root.getObjectByName('wound')).toBeUndefined();
    expect(wounds.pools(() => true)).toEqual([]);
    const replacement = avatar(4).root;
    run(r, replacement, person(), 0.05);
    wounds.rebind(r);
    expect(replacement.getObjectByName('wound')).toBeDefined();
    expect(wounds.pools(() => true)[1]!.key).toBe(source);
    wounds.forget('p7');
    expect(replacement.getObjectByName('wound')).toBeUndefined();
    wounds.dispose();
    r.dispose();
  });

  it('goes when the body is reset (respawned, or no longer drawn)', () => {
    const r = new Ragdolls(physics, 8);
    const { root } = avatar(8);
    const wounds = new Wounds(WOUNDS.medium, { drip: () => {} });
    r.onReset = (key) => wounds.forget(key);
    run(r, root, person(), 0.05);
    const chest = partAt(r, 'chest');
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    run(r, root, person({ alive: false }), 0.3);
    expect(wounds.count).toBe(1);
    run(r, root, person({ alive: true }), 0.1);
    expect(wounds.count).toBe(0);
    wounds.hit(r, 'p7', [chest.x, chest.y, chest.z - 6], [chest.x, chest.y, chest.z]);
    r.forget('p7');
    expect(wounds.count).toBe(0);
    wounds.dispose();
    r.dispose();
  });
});
