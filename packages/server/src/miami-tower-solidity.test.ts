import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, POLY_INDEX } from '@game/shared';
import { Room } from './room';

const data = (name: string) => JSON.parse(readFileSync(new URL(`../../../assets/miami/${name}.json`, import.meta.url), 'utf8'));

/** AC3 predates F6. Check both the standing tables and eligibility for on-demand fracture.
 * A zero chunk count on arrival alone does not mean that a tower is permanently solid. */
it('starts tower-kit without registered tower chunks and keeps permanent towers out of F6', async () => {
  const kit = data('kit');
  const glass = kit.meta.types.indexOf('glass-tower');
  expect(glass).toBeGreaterThanOrEqual(0);
  const parts = new Map<string, string>(data('buildings').parts.map((p: { id: string; buildingId: string }) => [p.id, p.buildingId]));
  const towers = new Set<string>();
  for (const [id, type] of kit.items) if (type === glass) towers.add(id);
  for (const [id, type] of kit.parts) if (type === glass) towers.add(parts.get(id)!);
  for (const { kind, buildingId } of data('landmarks').items) {
    if (buildingId && (kind === 'tower' || kind === 'complex')) towers.add(buildingId);
  }
  for (const t of data('tower-table').towers) towers.add(t.id);
  await initPhysics();
  const room = new Room(CITY_WITH_BASE, { miamiDestruction: true, traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0 });
  try {
    await room.prepareStart('tower-kit');
    room.addPlayer(room.startAt('tower-kit')!);
    room.step();
    const dest = room.sim.destruction;
    const source = dest.polys!;
    expect(source).toBeTruthy();
    const indices = new Map(source.ids.map((id, i) => [id, i]));
    expect(towers.size).toBeGreaterThan(300);
    expect([...dest.loadedBuildings()].filter(b => towers.has(b.id))).toEqual([]);
    expect(dest.polyCounts.chunks).toBe(0);
    const omitted = [...towers].filter(id => !indices.has(id));
    // The two trace-only Brickell Key parts have no blockout polygon. If either enters
    // the blockout it must pass the same tests. No other missing building is expected.
    expect(omitted.filter(id => !['ot-lt-brickell-key-9', 'ot-lt-brickell-key-10'].includes(id))).toEqual([]);
    const permanent = new Set<string>();
    for (const id of towers) {
      const b = indices.get(id);
      if (b === undefined) continue;
      if (source.destructible[b]) continue;
      permanent.add(id);
      expect(dest.ensureBuilding(POLY_INDEX + b), id).toBeUndefined();
    }
    for (const id of ['dt-w398246359', 'dt-r9396621', 'dt-w992535952', 'dt-w992535953', 'dt-w1459955388']) expect(permanent.has(id), id).toBe(true);
    expect(dest.polyCounts.chunks).toBe(0);
    // Positive control: fracture a nearby two-storey building. Its chunk table must
    // still contain no tower (F6 cuts a single polygon, never a whole district).
    const shop = indices.get('bk-w640369108')!;
    const cut = dest.ensureBuilding(POLY_INDEX + shop)!;
    expect(dest.chunksOf(cut).length).toBeGreaterThan(0);
    expect(dest.polyBuilt().map(b => b.id)).toEqual(['bk-w640369108']);
    expect([...dest.loadedBuildings()].filter(b => towers.has(b.id))).toEqual([]);
  } finally {
    room.dispose();
  }
});
