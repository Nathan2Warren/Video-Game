import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { CITY_WITH_BASE, MIAMI_TILE, miamiToWorld, tileAt, tileKey } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MIAMI_DISTRICT_CHUNKS, type MiamiDistrictChunk } from '@game/shared/miami-tables';
import { PROFILES } from '../quality';
import { DistrictStream, wantedDistricts } from './district-stream';
import type { DistrictOptions, DistrictPlan } from './district';
import { provideCoast } from './coast';

const ocean = miamiToWorld(80, -335);
const brickell = miamiToWorld(-5905, 990);
const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);

function fixture() {
  const root = new THREE.Group();
  const dispose = vi.fn();
  const options: DistrictOptions = {
    root, layout: CITY_WITH_BASE, lookup: () => null, assets: null, field: null, lampNear: 0,
    trees: { profile: PROFILES.low, gltf: async () => null },
    kit: { sand: new THREE.Material(), asphalt: new THREE.Material(), grass: new THREE.Material(), sidewalk: new THREE.Material(), concrete: new THREE.Material() },
  };
  const pending = new Map<MiamiDistrictChunk, () => void>();
  const request = (id: MiamiDistrictChunk) => () => new Promise<{ plan: DistrictPlan }>((resolve) => {
    pending.set(id, () => resolve({ plan: {
      id, models: [],
      *build(d) {
        d.deck = new THREE.MeshStandardMaterial();
        d.deck.addEventListener('dispose', () => dispose(id));
        d.group.add(new THREE.Group());
        yield;
      },
    } }));
  });
  const stream = new DistrictStream(options, PROFILES.low.miamiDistrict, {
    'south-beach': request('south-beach'), 'brickell-downtown': request('brickell-downtown'),
    islands: request('islands'), crossings: request('crossings'),
  });
  provideCoast();
  stream.attach(data, null);
  const camera = new THREE.PerspectiveCamera();
  const move = (p: { x: number; z: number }) => {
    camera.position.set(p.x, 2, p.z);
    stream.update(camera, () => 0);
  };
  const flush = async () => {
    for (const done of pending.values()) done();
    pending.clear();
    await Promise.resolve();
    stream.buildAll();
  };
  return { root, stream, move, flush, dispose };
}

describe('Miami district residency (#1361)', () => {
  it('keeps the first view pending through the import and the local build', async () => {
    const { stream, move, flush } = fixture();
    expect(stream.ready).toBe(false);
    move(ocean);
    expect(stream.ready).toBe(false);
    await flush();
    expect(stream.ready).toBe(true);
    move(brickell);
    expect(stream.ready).toBe(false);
    await flush();
    expect(stream.ready).toBe(true);
    stream.dispose();
  });

  it('draws both sides of each I-395 joint from a cold Low street view (#1233)', async () => {
    for (const p of [miamiToWorld(-6212, -1280), miamiToWorld(-6067, -1166)]) {
      const { stream, move, flush, dispose } = fixture();
      move(p);
      await flush();
      expect(stream.counts.loaded.sort()).toEqual(['brickell-downtown', 'crossings']);
      move(brickell);
      await flush();
      expect(stream.counts.loaded).toEqual(['brickell-downtown']);
      expect(dispose).toHaveBeenCalledWith('crossings');
      stream.dispose();
    }
  });

  it('uses tile edges, the tier reach and departure slack, including disconnected tile sets', () => {
    const { tx, tz } = tileAt(ocean.x, ocean.z);
    const index = new Map([[tileKey(tx, tz), 'south-beach' as const], [tileKey(tx + 20, tz), 'south-beach' as const]]);
    for (const tier of ['low', 'medium', 'high'] as const) {
      const ranges = PROFILES[tier].miamiDistrict;
      expect(ranges).toEqual({ reach: tier === 'low' ? 800 : 1200, slack: 300 });
      const point = (d: number) => ({ x: (tx + 1) * MIAMI_TILE + d, z: ocean.z });
      const at = wantedDistricts(index, point(ranges.reach), ranges, new Set());
      expect([...at]).toEqual(['south-beach']);
      expect(wantedDistricts(index, point(ranges.reach + 1), ranges, new Set()).size).toBe(0);
      expect(wantedDistricts(index, point(ranges.reach + 300), ranges, at)).toEqual(at);
      expect(wantedDistricts(index, point(ranges.reach + 301), ranges, at).size).toBe(0);
    }
  });

  it('removes the old group and its owned material on a crossing, then returns to baseline', async () => {
    const { root, stream, move, flush, dispose } = fixture();
    for (let lap = 0; lap < 2; lap++) {
      move(ocean);
      await flush();
      expect(stream.counts.loaded).toContain('south-beach');
      move(brickell);
      await flush();
      expect(stream.counts.loaded).toContain('brickell-downtown');
      expect(stream.counts.loaded).not.toContain('south-beach');
      expect(root.getObjectByName('miami-south-beach')).toBeUndefined();
      expect(dispose).toHaveBeenCalledWith('south-beach');
      move(miamiToWorld(0, -8000));
      expect(root.children).toHaveLength(0);
      expect(stream.counts).toEqual({ loaded: [], pending: [], children: [], tables: [], predictionTables: [] });
    }
    stream.dispose();
  });

  it('finds Star Island and the bay even in a checkout without the built tables', async () => {
    const { stream, move, flush } = fixture();
    move(miamiToWorld(-1861, -235));
    await flush();
    expect(stream.counts.loaded).toContain('islands');
    stream.dispose();
  });

  it('ignores an import that resolves after departure or room disposal', async () => {
    const { root, stream, move, flush } = fixture();
    move(ocean);
    expect(stream.counts.pending).toContain('south-beach');
    move(brickell);
    await flush();
    expect(stream.counts.loaded).not.toContain('south-beach');
    move(ocean);
    stream.dispose();
    await flush();
    expect(root.children.length).toBe(0);
    expect(stream.counts.loaded).toEqual([]);
  });

  it('implements every generated district entry including the combined mainland slots', async () => {
    const entries = await Promise.all([import('./miami-south-beach'), import('./miami-brickell-downtown'), import('./miami-islands'), import('./miami-crossings')]);
    expect(entries.map(({ plan }) => plan.id)).toEqual(MIAMI_DISTRICT_CHUNKS);
    expect([...new Set(data.districts.map((d) => d.chunk))]).toEqual(entries.map(({ plan }) => 'miami-' + plan.id));
  });
});
