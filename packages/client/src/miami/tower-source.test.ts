import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { MIAMI_GROUND_FIELD, miamiToWorld, tileAt, tileKey } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { readMiamiTable, type Inflate, type MiamiTableEntry, type MiamiTableId } from '@game/shared/miami-tables';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { MiamiBlockoutView } from './miami-blockout-view';
import { MiamiTablesClient, type MiamiTableLookup } from './miami-tables';
import { PodiumView, type PodiumContext } from './podium-view';
import { TableTowers } from './tower-source';

/**
 * The tower kit's towers come from the `miami/<district>-towers` data tables (MI8, #1385): a district's table is
 * fetched the first time one of its tiles is drawn, and read a tile at a time.
 */
const repo = resolve(import.meta.dirname, '../../../..');
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const bytes = new Map(MIAMI_TABLES.filter((s) => /towers$/.test(s.id)).map((s) => [s.id, writeMiamiTable(s.build(repo))]));
const lookup: MiamiTableLookup = (id: MiamiTableId) => {
  const b = bytes.get(id);
  if (!b) return null;
  const f = readMiamiTable(b);
  const entry: MiamiTableEntry = { file: `miami/${id}.bin`, bytes: b.length, records: f.records, schemaVersion: f.schemaVersion, sourceSha256: f.sourceSha256 };
  return { url: `/game-assets/${entry.file}#${id}`, entry };
};
const inflate: Inflate = async (b) => new Uint8Array(inflateRawSync(b));

function client() {
  const urls: string[] = [];
  const c = new MiamiTablesClient(
    lookup,
    async (url) => {
      urls.push(url.split('#')[1]!);
      return { ok: true, arrayBuffer: async () => bytes.get(url.split('#')[1] as MiamiTableId)!.slice().buffer };
    },
    inflate,
  );
  return { c, urls };
}

const tileAtLocal = (x: number, z: number): number => {
  const w = miamiToWorld(x, z);
  const t = tileAt(w.x, w.z);
  return tileKey(t.tx, t.tz);
};
const material = () => new THREE.MeshBasicNodeMaterial();
const ctx: PodiumContext = { kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) }, tier: 'low' };
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 200 && !until(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe("the tower kit's towers, from the district tower tables (MI8, #1385)", () => {
  it("reads a tile's towers from its own district's table, and fetches no other district's", async () => {
    const { c, urls } = client();
    const towers = new TableTowers(d, c, inflate);
    // Panorama Tower's tile, in Brickell.
    const panorama = d.ids.indexOf('bk-w676817045');
    const got = await towers.tile(d.buildingTile[panorama]!);
    expect(got.entries.some((e) => e.key === 'panorama-tower')).toBe(true);
    for (const e of got.entries) expect(d.buildingTile[d.ids.indexOf(e.id)]).toBe(d.buildingTile[panorama]);
    expect(got.texts!.length).toBeGreaterThan(50);
    expect(urls).toEqual(['miami/brickell-downtown-towers']);
    // Asked again (the tile was freed and built again), it answers at once: "build Miami whole" would otherwise wait on
    // the same tiles for ever, each build asking and each answer coming a moment late.
    expect(towers.tile(d.buildingTile[panorama]!)).toBe(got);
    // A second Brickell tile reads the same file; a South Beach tile fetches South Beach's table, with none of Brickell's towers.
    await towers.tile(tileAtLocal(-5900, 1000));
    expect(urls).toEqual(['miami/brickell-downtown-towers']);
    const beach = await towers.tile(tileAtLocal(80, -335));
    expect(urls).toEqual(['miami/brickell-downtown-towers', 'miami/south-beach-towers']);
    expect(beach.entries.every((e) => e.id.startsWith('sb-') || e.id.startsWith('sp-') || e.id.startsWith('ot-'))).toBe(true);
    // A tile out at sea has no district and asks for nothing.
    expect(await towers.tile(tileKey(300, 300))).toEqual({ entries: [] });
    expect(urls.length).toBe(2);
    c.dispose();
  });

  it("fetches no district's towers until that district is streamed in, then names the tiles to ask again (perf: miami-districts, #1834)", async () => {
    const { c, urls } = client();
    const wanted = new Set<string>(['south-beach']);
    const towers = new TableTowers(d, c, inflate, (n) => wanted.has(n));
    const panoramaTile = d.buildingTile[d.ids.indexOf('bk-w676817045')]!;
    // Brickell's skyline seen from South Beach: its massing tile is built, but nothing of Brickell is fetched.
    expect(await towers.tile(panoramaTile)).toEqual({ entries: [] });
    expect(towers.tile(tileAtLocal(-5900, 1000))).toEqual({ entries: [] });
    await towers.tile(tileAtLocal(80, -335));
    expect(urls).toEqual(['miami/south-beach-towers']);
    expect(towers.takeDeferred('south-beach')).toEqual([]);
    // Brickell streams in: its deferred tiles are named once, and asked again they bring its towers.
    wanted.add('brickell-downtown');
    const again = towers.takeDeferred('brickell-downtown');
    expect(again).toContain(panoramaTile);
    expect(towers.takeDeferred('brickell-downtown')).toEqual([]);
    const got = await towers.tile(panoramaTile);
    expect(got.entries.some((e) => e.key === 'panorama-tower')).toBe(true);
    expect(urls).toEqual(['miami/south-beach-towers', 'miami/brickell-downtown-towers']);
    c.dispose();
  });

  it('gives South Beach no tower-sized download: its table is a few kilobytes, Brickell and Downtown hold the rest', () => {
    expect(bytes.get('miami/south-beach-towers')!.byteLength).toBeLessThan(8_000);
    expect(readMiamiTable(bytes.get('miami/brickell-downtown-towers')!).records).toBeGreaterThan(200);
  });

  it('takes podiums over only once a tile\'s towers have come, and drops an answer for a tile freed meanwhile', async () => {
    const { c } = client();
    const blockout = new MiamiBlockoutView(d, { asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });
    const podiums = new PodiumView(d, ctx, MIAMI_GROUND_FIELD, { source: new TableTowers(d, c, inflate), canvas: false, restale: (tile) => blockout.rebuild(tile) });
    blockout.setTakeover(podiums);
    await podiums.ready;
    const at = miamiToWorld(-5900, 1000);
    blockout.update(at.x, at.z, Infinity, 500);
    while (blockout.pending) blockout.update(at.x, at.z, Infinity, 500);
    // The massing is built; the towers are still on their way, so nothing is queued or taken over yet.
    expect(podiums.loading).toBeGreaterThan(0);
    expect(podiums.buildAll()).toBe(false);
    expect(podiums.counts.podiums).toBe(0);
    await settle(() => podiums.loading === 0);
    expect(podiums.counts.towers).toBeGreaterThan(20);
    expect(podiums.buildAll()).toBe(true);
    expect(podiums.counts.podiums).toBe(podiums.counts.towers);
    // Leave: the tiles are freed, and with them every tower known.
    blockout.update(at.x + 9000, at.z, Infinity, 100, 200);
    expect(podiums.counts.towers).toBe(0);
    // Come back and leave again before the answers arrive: they are dropped, nothing is built for a freed tile.
    blockout.update(at.x, at.z, Infinity, 500);
    while (blockout.pending) blockout.update(at.x, at.z, Infinity, 500);
    blockout.update(at.x + 9000, at.z, Infinity, 100, 200);
    await settle(() => podiums.loading === 0);
    expect(podiums.loading).toBe(0);
    expect(podiums.counts.towers).toBe(0);
    expect(podiums.buildAll()).toBe(true);
    expect(podiums.counts.podiums).toBe(0);
    expect(podiums.group.children.filter((o) => (o as THREE.Mesh).isMesh).length).toBe(0);
    podiums.dispose();
    blockout.dispose();
    c.dispose();
  });
});
