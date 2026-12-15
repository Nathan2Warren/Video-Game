import { Matrix4, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { DamageReceiver } from './damage-receiver';
import { enableContact } from './damage-contacts';
import { bridgeOn } from '@game/shared';
import { BridgeSupports, groundTags } from './contact-receivers';
import { Gore, resolveGore, type CastRay } from './gore';
import type { QualityTier } from './quality';
import { WetPools } from './wet-pools';
import { transferAtlas } from './transfer-marks';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const forward = v(1);
const floor: DamageReceiver = { material: 'concrete', owner: 'floor', generation: 0, localToWorld: null };
const flat: CastRay = (_x, y, _z, _dx, dy, _dz, max) =>
  dy === -1 && y >= 0 && y <= max ? { t: y, nx: 0, ny: 1, nz: 0 } : null;
const source = { key: 'n1@1', x: 0, y: 0.02, z: 0 };
function fixture(tier: QualityTier = 'high', setting = 'extreme', cast = flat) {
  const policy = resolveGore(tier, '?gore=' + setting);
  const gore = new Gore(policy.profile!, cast, true);
  const t = enableContact(gore, policy, () => floor)!;
  const frame = (act: () => void, dt = 0.1, used = 0) => gore.update(dt, [], act, used);
  return { gore, t, frame };
}

describe('contact transfer', () => {
  it('allocates nothing below Medium Full and generates five distinct masks', () => {
    expect(fixture('low').t).toBeUndefined();
    expect(fixture('high', 'reduced').t).toBeUndefined();
    const pixels = transferAtlas(64);
    const sums = [0, 0, 0, 0, 0];
    for (let i = 3; i < pixels.length; i += 4) {
      const tile = Math.floor(i / 256) % 5;
      sums[tile] = sums[tile]! + pixels[i]!;
    }
    expect(new Set(sums).size).toBe(5);
    expect(Math.min(...sums)).toBeGreaterThan(0);
  });

  it('indexes visible pixels of the clipped plane, resolves overlap once, and rejects the wrong floor', () => {
    const mask = new Uint8Array(128 * 128 * 4);
    mask[(64 * 128 + 64) * 4 + 3] = 255;
    const index = new WetPools(() => floor, mask, 420);
    const m = new Matrix4().makeScale(0.3, 0.3, 1);
    index.add(m, 0, 60, 4);
    index.add(m, 0, 0, 5);
    expect(index.sample(v(), floor)?.id).toBe(5);
    expect(index.sample(v(0.03))).toBeUndefined();
    expect(index.sample(v(0, 0, 0.051))).toBeUndefined();
    expect(index.sample(v(), { ...floor, generation: 1 })).toBeUndefined();
    index.clear();
    expect(index.sample(v())).toBeUndefined();
  });

  it.each([['medium', 'full', 60], ['medium', 'extreme', 180], ['high', 'full', 120], ['high', 'extreme', 420]] as const)(
    'cuts off pickup on the normalized %s %s clock', (tier, setting, life) => {
      const { gore, t } = fixture(tier, setting);
      gore.update(0, [source]);
      gore.update(life * 120 / 420 - 0.01, [source]);
      expect(t.pools.count).toBe(1);
      gore.update(0.02, [source]);
      expect(t.pools.count).toBe(0);
      gore.update(500, [source]);
      expect(gore.marks.pools).toBe(0);
      gore.update(1, [source]);
      expect(gore.marks.pools).toBe(0);
    });

  it('retires the opening of a moving drawbridge while keeping the fixed approaches', () => {
    const bridge = bridgeOn({ name: 'drawbridge', kind: 'bridge', west: -6, east: 6, north: -50, south: 50 });
    const angles = [0];
    const supports = new BridgeSupports([bridge], angles);
    expect(supports.changes()).toEqual([]);
    const { gore, t } = fixture();
    gore.update(0, [source, { ...source, key: 'n2', z: 24 }]);
    expect(t.pools.count).toBe(2);
    angles[0] = 0.5;
    expect(supports.moving(0, 0)).toBe(true);
    expect(supports.moving(0, 24)).toBe(false);
    gore.invalidateSupport(supports.changes());
    gore.update(0.05, []);
    expect(t.pools.count).toBe(1);
    expect(t.pools.sample(v(0, 0, 24))).toBeDefined();
    expect(supports.changes()).toEqual([]);
  });

  it('will not load from a clipped ledge, transfer across a gap or print without matching support', () => {
    const cast: CastRay = (x, ...args) => x < -0.28 || (x > 1 && x < 2) ? null : flat(x, ...args);
    const { t, gore, frame } = fixture('high', 'full', cast);
    gore.update(0, [source]);
    gore.update(12, [source]);
    expect(t.pools.sample(v())).toBeDefined();
    expect(t.pools.sample(v(-0.31))).toBeUndefined();
    frame(() => t.wheel('FR', v(), 0.22));
    frame(() => t.wheel('FR', v(4), 0.22));
    expect(t.counts.tracks).toBeGreaterThan(0);
    expect(t.marks.items.every(d => v().setFromMatrixPosition(d.matrix).x < 1)).toBe(true);
    frame(() => { t.splash([0, 1, 0], [1, 0, 0]); t.hand('hand', v(), true); });
    expect(t.counts).toMatchObject({ hands: 0, splashes: 0, loads: 0 });
  });

  it('uses tagged sand for five real seconds and rejects water while preserving a deck above it', () => {
    const lookup = groundTags([{ name: 'beach', kind: 'sand', west: -1, east: 1, north: -1, south: 1 }], [], (_x, y) => y < 0);
    const index = new WetPools(lookup, new Uint8Array(128 * 128 * 4).fill(255), 420);
    index.add(new Matrix4(), 0, 4.99, 1);
    index.add(new Matrix4(), 0, 5, 2);
    index.add(new Matrix4().makeTranslation(0, -1, 0), 0, 0, 3);
    index.add(new Matrix4().makeTranslation(0, 2, 0), 0, 0, 4);
    expect(index.count).toBe(2);
    expect(index.sample(v())?.id).toBe(1);
    expect(index.sample(v(0, 2))?.id).toBe(4);
  });

  it('loads a single foot and prints only four actual landings, never supplying another foot', () => {
    const { gore, t, frame } = fixture();
    gore.update(12, [source]);
    const prints: number[] = [];
    t.onPrint = at => prints.push(at.x);
    const step = (x: number, down = true) => frame(() => t.foot('n1@1/L', v(x), forward, down));
    step(0);
    step(0);
    expect(t.counts).toMatchObject({ soles: 0, loads: 1 });
    for (let i = 1; i <= 6; i++) {
      step(i - 0.5, false);
      step(i);
      step(i);
    }
    expect(t.marks.items.map(d => d.strength)).toEqual([1, 0.65, 0.35, 0.15]);
    frame(() => t.foot('other', v(1), forward));
    expect(t.counts.loads).toBe(0);
    expect(prints).toEqual([1, 2, 3, 4]);
  });

  it('emits once at landing and counts dropped requests separately from pending ones', () => {
    const { gore } = fixture();
    let sounds = 0;
    gore.onDrop = () => sounds++;
    for (let i = 0; i < 66; i++) gore.drop(0, 1, 0);
    expect(gore.resources).toMatchObject({ falling: 64, skippedDrops: 2 });
    gore.update(0.05, []);
    expect(sounds).toBe(0);
    gore.update(1, []);
    gore.update(1, []);
    expect(sounds).toBe(64);
    gore.drop(0, 1, 0);
    gore.reset();
    gore.update(1, []);
    expect(sounds).toBe(64);
    expect(gore.resources.skippedDrops).toBe(0);
  });

  it('catches a fast crossing between frames and exhausts one wheel after six metres', () => {
    const { gore, frame, t } = fixture();
    gore.update(10, [source]);
    for (const x of [-3, 3, 5, 8, 11]) frame(() => t.wheel('FL', v(x), 0.24));
    expect(t.counts.tracks).toBe(16);
    expect(t.counts.loads).toBe(0);
    const first = t.marks.items[0]!;
    const last = t.marks.items[15]!;
    expect(first.strength).toBeCloseTo(1 - 0.375 / 12);
    expect(last.strength).toBeCloseTo(0.375 / 12);
    expect(v().setFromMatrixColumn(last.matrix, 0).length()).toBeCloseTo(0.24);
    expect(v().setFromMatrixPosition(last.matrix).x - v().setFromMatrixPosition(first.matrix).x + 0.375).toBeCloseTo(6);
    for (const x of [-3, 3]) frame(() => t.wheel('air', v(x, 1), 0.24));
    expect(t.counts.tracks).toBe(16);
  });

  it('stops immediately on lost contact and fades over ten 15 cm intervals', () => {
    const { t, frame } = fixture();
    const drag = (x: number, fresh = true, y = 0) => frame(() => t.drag('body', v(x, y), fresh));
    drag(0);
    drag(0);
    drag(0.15);
    drag(0.3, true, 0.17);
    drag(0.45);
    expect(t.counts.smears).toBe(1);
    for (let i = 1; i <= 12; i++) drag(0.45 + i * 0.15, false);
    expect(t.counts.smears).toBe(11);
    expect(t.marks.items[1]!.strength).toBeCloseTo(0.95);
    expect(t.marks.items[10]!.strength).toBeCloseTo(0.05);
  });

  it('keeps one partial print in a moving panel frame, drops broken glass and forgets removed owners', () => {
    const { t, frame } = fixture();
    const move = (x: number, glass = true) => {
      t.panels.register('door', 'metal', new Matrix4().makeTranslation(x, 1, 0), 1, 1);
      if (glass) t.panels.register('pane', 'glass', new Matrix4().makeTranslation(x, 2, 0), 1, 1);
    };
    frame(() => { move(0); t.hand('L', v(0, 1, 0.2), true); });
    frame(() => {
      move(0);
      t.hand('L', v(0, 1, 0.01), false);
      t.splash([0, 2, 1], [0, 0, -1]);
    });
    expect(t.counts).toMatchObject({ hands: 1, splashes: 1, loads: 0 });
    frame(() => { move(3, false); t.hand('L', v(0, 1, 0), false); });
    expect(t.counts).toMatchObject({ hands: 1, splashes: 0 });
    const m = new Matrix4();
    t.marks.mesh.getMatrixAt(0, m);
    expect(v().setFromMatrixPosition(m).x).toBe(3);
    frame(() => {});
    frame(() => move(0));
    expect(t.counts.marks).toBe(0);
  });

  it('drops stale, retired, interrupted and teleported loads and respects the shared query budget', () => {
    const { frame, t, gore } = fixture('medium');
    const load = () => frame(() => t.hand('p1@2/L', v(), true));
    load();
    for (let i = 0; i < 33; i++) frame(() => t.hand('p1@2/L', v(), false), 0.25);
    expect(t.counts.loads).toBe(0);
    load();
    gore.retire('p1@2');
    expect(t.counts.loads).toBe(0);
    load();
    frame(() => t.hand('p1@2/L', v(), false), 0.251);
    expect(t.counts.loads).toBe(0);
    load();
    frame(() => t.hand('p1@2/L', v(6), false));
    expect(t.counts.loads).toBe(0);
    load();
    frame(() => {});
    expect(t.counts.loads).toBe(0);
    frame(() => t.drag('spill', v(), true), 0.1, 12);
    expect(t.counts).toMatchObject({ queries: 12, skipped: 1, marks: 0 });
  });

  it.each([
    ['medium', 96, 32], ['high', 256, 80],
  ] as const)('shares %s splat capacity and rejects invalid, lower or upstairs supports', (tier, capacity, transfers) => {
    const { t, frame, gore } = fixture(tier, 'full');
    gore.update(0, [{ ...source, y: 1.2 }, { ...source, y: -0.15 }]);
    expect(gore.marks.pools).toBe(0);
    for (let i = 0; i < capacity; i++) gore.mark(0, 0, 0, 0, 1, 0, 0.3);
    for (let i = 0; i < transfers + 18; i++) frame(() => t.drag('stump', v(i * 0.15), true));
    expect(t.counts.smears).toBe(transfers);
    expect(gore.marks.splats + t.counts.smears).toBe(capacity);
    gore.invalidateSupport([{ x: 8, y: 0, z: 0, hx: 9, hy: 0.05, hz: 1 }]);
    expect(t.counts.marks).toBe(0);
    gore.reset();
    expect(t.counts).toMatchObject({ wet: 0, panels: 0, queries: 0, loads: 0 });
  });
});
