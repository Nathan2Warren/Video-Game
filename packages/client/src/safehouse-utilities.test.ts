import { afterEach, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector4, type InstancedMesh } from 'three/webgpu';
import {
  benchCost, carCabin, decode, encode, initialCharge, MessageType, serviceAction, SOCKETS, UTILITIES, utilityPowered,
  type FieldGear, type GearKind, type ZombieStateMessage,
} from '@game/shared';
import { gearPrompt, nearbyGear } from './field-equipment';
import { FortSound } from './fort-sound';
import { drawUtility } from './safehouse-models';
import { canWatch, SecurityFeed } from './security-feed';
import { ZombieForts } from './zombie-forts';

const p = { x: 4, y: 0, z: 5, yaw: 0, vx: 0, vz: 0, vehicle: 0, health: 90 };
const item = (kind: GearKind, id = 1): FieldGear => ({
  ...p, kind, id, owner: 1, packed: false, panel: 0, remaining: initialCharge(kind),
});
const state = (...gear: FieldGear[]) => ({
  phase: 'wave', wave: 3, joined: true, scrap: 120, squad: { runId: 4, purchases: 8 }, noticeSeq: 0,
  fort: { cars: [], missing: 0, power: [0, 0, 0], gear },
} as unknown as ZombieStateMessage);
afterEach(() => vi.unstubAllGlobals());

it('offers only valid service interactions and preserves targeting on the wire', () => {
  const station = item('ammoPress');
  const locker = item('locker', 2);
  const s = state(station, locker);
  expect(nearbyGear(s, p).map(q => q.action)).toEqual(['pressAmmo', 'pack', 'stow', 'pack']);
  expect(gearPrompt('pressAmmo', 1, s).detail).toBe('Needs power');
  s.fort!.gear!.push(item('genset', 3));
  expect(gearPrompt('pressAmmo', 1, s).detail).toBe('10 scrap');
  locker.remaining = 1;
  expect(serviceAction(locker)).toBe('retrieve');
  expect(gearPrompt('retrieve', 2, s).detail).toMatch(/carbine/i);
  for (const care of ['fuelKit', 'loadScrap', 'stockMed', 'pressAmmo', 'retrieve', 'stow'] as const) {
    const order = { type: MessageType.ZombieAction, care, target: 2, generation: 2, runId: 4, purchases: 8, renew: false };
    expect(decode(encode(order))).toEqual(order);
  }
});

it('accepts either source of emergency power and applies a single local construction discount', () => {
  const pad = SOCKETS[2]!;
  const site = { x: pad.x, z: pad.z, y: 0 };
  expect(utilityPowered(site, [], [4, 0, 0], 4, 'wave')).toBe(true);
  expect(utilityPowered(site, [], [4, 0, 0], 4, 'breather')).toBe(false);
  const kit = item('genset');
  expect(utilityPowered(p, [kit], [], 2, 'wave')).toBe(true);
  kit.packed = true;
  expect(utilityPowered(p, [kit], [], 2, 'wave')).toBe(false);
  expect(benchCost([item('bench'), item('bench', 2)], p, 15)).toBe(12);
  expect(benchCost([{ ...item('bench'), packed: true }], p, 15)).toBe(15);
});

it('draws each utility in the existing batches and cuts the floodlights with fuel', () => {
  const gear = UTILITIES.map((kind, i) => item(kind, i + 1));
  for (const g of gear) {
    const boxes: number[][] = [];
    drawUtility(g.kind, 1, (...args) => boxes.push(args.slice(0, 7) as number[]));
    expect(boxes.length).toBeGreaterThan(6);
    expect(boxes.length).toBeLessThanOrEqual(28);
    expect(boxes.flat().every(Number.isFinite)).toBe(true);
  }
  const s = state(...gear);
  const view = new ZombieForts((car, m) => m.makeTranslation(car.x, car.y, car.z), c => carCabin(c));
  view.begin(s);
  const panels: [] = [];
  const draw = () => view.draw(s, panels, [], undefined, p, 1, new Vector4(1, 1, 1, 1));
  draw();
  expect(view.group.children).toHaveLength(3);
  const pool = view.group.children[2] as InstancedMesh;
  expect(pool.count).toBe(2);
  const lamps = view.group.getObjectByName('Refuge lamps') as InstancedMesh;
  const first = lamps.instanceMatrix.version;
  draw();
  expect(lamps.instanceMatrix.version).toBe(first);
  gear.find(g => g.kind === 'genset')!.remaining = 0;
  draw();
  expect(pool.visible).toBe(false);
  view.dispose();
});

it('gives a breach priority over motion, then falls back to motor noise', () => {
  const gen = item('genset');
  const alarm = { ...item('alarm', 2), remaining: 1 };
  const sensor = { ...item('sensor', 3), remaining: 1 };
  const sound = new FortSound();
  const update = () => sound.update(undefined, 0, 30, p, [gen, sensor, alarm]);
  update();
  expect(sound.caption).toContain('Barricade breached');
  alarm.remaining = 0;
  update();
  expect(sound.caption).toContain('Motion detected');
  sensor.packed = true;
  update();
  expect(sound.caption).toContain('Generator humming');
  sound.reset();
});

it('uses the camera position and facing, refuses distant viewers and exits the moment power is lost', () => {
  const g = { ...item('camera'), yaw: Math.PI / 2 };
  const fuel = item('genset', 2);
  const s = state(g, fuel);
  expect(canWatch(s, g, { ...p, x: 60 })).toBe(false);
  expect(canWatch(s, g, { ...p, down: true })).toBe(false);
  expect(canWatch(s, g, p)).toBe(true);
  vi.stubGlobal('document', { body: { append() {} }, createElement: () => ({
    open: false, append() {}, setAttribute() {}, remove() {}, showModal() { this.open = true; }, close() { this.open = false; },
  }) });
  const feed = new SecurityFeed();
  const camera = new PerspectiveCamera();
  feed.watch(g.id);
  feed.frame(s, p, camera);
  expect(feed.active).toBe(true);
  expect(camera.position.x).toBeCloseTo(g.x - 0.32);
  expect(camera.getWorldDirection(camera.position.clone()).x).toBeLessThan(-0.95);
  fuel.remaining = 0;
  feed.frame(s, p, camera);
  expect(feed.active).toBe(false);
  feed.dispose();
});
