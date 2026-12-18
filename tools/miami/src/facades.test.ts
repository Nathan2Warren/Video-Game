/**
 * MI5 hero facade records (assets/miami/facades/<key>.json, docs/miami/facades.md): each one passes checkFacade against
 * its real footprint in buildings.json (roof within 0.5 m, edges, bays, colours), and the set of records is exactly
 * MIAMI_FACADE_HEROES. The generated copy of the heroes' footprints (hero-footprints.json) matches buildings.json, and each hero's ?at= place
 * looks at it from across the street. Records and hero footprints are packet-local (docs/miami/ARCHITECTURE.md section 3:
 * a Miami move touches neither); loadBuildings gives world metres, so the records are placed before they meet it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFacade, heroColliders, placeFacade, placeFootprint, type FacadeGeometry, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { cellInTile, tileKey, tileOfCell } from '../../../packages/shared/src/world/miami/grid';
import { MIAMI_HERO_FOOTPRINTS as footprints, MIAMI_HERO_RECORDS as art } from '../../../packages/shared/src/world/miami/hero-data';
import { HERO_DISTRICTS } from '../../../packages/shared/src/world/miami/hero-records';
import { HERO_TILES, MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from '../../../packages/shared/src/world/miami/hero-records/collision';
import { MIAMI_FACADE_HEROES } from '../../../packages/shared/src/world/miami/hero-list';
import { PLACES } from '../../../packages/shared/src/world/places';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { loadBuildings, MIAMI_DATA_DIR, type Pt } from './data';
import { HERO_DATA_FILE, heroDataText, HERO_FOOTPRINTS_COMMAND, HERO_FOOTPRINTS_FILE, heroFootprints, heroFootprintsText, HERO_RECORDS_DIR, heroModules, resolveFacadeRecord, type HeroFootprintDoc } from './hero-footprints';

const DIR = join(MIAMI_DATA_DIR, 'facades');
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const allBuildings = loadBuildings().items;
const buildings = allBuildings.filter((b) => MIAMI_FACADE_HEROES.some((h) => h.buildingId === b.id));
const byId = new Map(buildings.map((b) => [b.id, b]));
const heroFootprintsLocal = new Map(heroFootprints(buildings).items.map(f => [f.id, f.outline]));
const records = files.map((file) => {
  const json = readFileSync(join(DIR, file), 'utf8');
  const { buildingId } = JSON.parse(json) as FacadeRecord;
  const outline = heroFootprintsLocal.get(buildingId);
  return { file, record: resolveFacadeRecord(json, outline ?? []) };
});

describe('Miami hero facade records (MI5)', () => {
  it('names each file after its record, and every record is a hero on its own footprint', () => {
    const heroes = new Map(MIAMI_FACADE_HEROES.map((h) => [h.key, h]));
    for (const { file, record } of records) {
      expect(file).toBe(`${record.key}.json`);
      expect(heroes.get(record.key)?.buildingId, `${record.key} is not in MIAMI_FACADE_HEROES (or has another footprint)`).toBe(record.buildingId);
    }
  });

  it('builds each record to its footprint (checkFacade, roof within 0.5 m)', () => {
    if (!records.length) return;
    for (const { record } of records) {
      const b = byId.get(record.buildingId);
      expect(b, `${record.key}: footprint ${record.buildingId} is not in buildings.json`).toBeDefined();
      expect(checkFacade(placeFacade(record), b!.outline, record.towerParts ? b!.roofTopM! : b!.roofM, 0.5)).toEqual([]);
    }
  });

  it('writes its site and blocks in packet-local metres: placed, each point is on the hero\'s lot', () => {
    // A world coordinate typed into a record (or one left from before a move) lands kilometres away once placed.
    for (const { record } of records) {
      const placed = placeFacade(record);
      if (record.key === 'shelborne') {
        // The Shellborne's detached court has no adjoining bungalow. Check the
        // seven pieces against the independently surveyed water.
        const site = placed.site ?? [];
        const court = record.key === 'shelborne' ? site.slice(-7) : [];
        if (record.key === 'shelborne') {
          const land = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landuse.json'), 'utf8')) as {
            items: { osm: string; class: string; outline: Pt[] }[];
          };
          const water = land.items.find((f) => f.osm === 'w762696897' && f.class === 'swimming_pool')!;
          const ring = water.outline.map(([x, z]): Pt => {
            const p = miamiToWorld(x, z);
            return [p.x, p.z];
          });
          expect(court.map((item) => item.type)).toEqual(['deck', 'pool', 'palm', 'palm', ...Array(3).fill('umbrella')]);
          expect(court[1]).toMatchObject({ outline: ring });
          for (const item of court) {
            for (const [x, z] of 'outline' in item ? item.outline : 'points' in item ? item.points : [[item.x, item.z] as Pt]) {
              expect(distanceTo(ring, x, z)).toBeLessThan(6);
            }
          }
        }
        const pts = [
          ...(placed.volumes ?? []).flatMap((v) => v.outline ?? []),
          ...site.slice(0, site.length - court.length).flatMap((it) => ('outline' in it ? it.outline : 'points' in it ? it.points : [[it.x, it.z] as [number, number]])),
        ];
        const outline = byId.get(record.buildingId)!.outline;
        for (const [x, z] of pts) expect(distanceTo(outline, x, z), `${record.key}: (${x}, ${z}) is off its lot`).toBeLessThan(40);
        continue;
      }
      if (record.key === 'raleigh') {
        // The Rally's detached pool court adjoins its beach pavilions. Check the
        // ten court pieces against both surveys, independently of the tower.
        const site = placed.site ?? [];
        const court = record.key === 'raleigh' ? site.slice(-10) : [];
        if (record.key === 'raleigh') {
          const land = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landuse.json'), 'utf8')) as {
            items: { osm: string; class: string; outline: Pt[] }[];
          };
          const water = land.items.find((f) => f.osm === 'w263592320' && f.class === 'swimming_pool')!;
          const ring = water.outline.map(([x, z]): Pt => {
            const p = miamiToWorld(x, z);
            return [p.x, p.z];
          });
          const lot = [byId.get(record.buildingId)!, ...['sb-w435576057', 'sb-w435807524'].map((id) => allBuildings.find((b) => b.id === id)!)];
          expect(court.map((item) => item.type)).toEqual(['deck', 'pool', 'palm', 'palm', ...Array(4).fill('umbrella'), 'wall', 'wall']);
          expect(court[1]).toMatchObject({ outline: ring });
          for (const item of court) {
            for (const [x, z] of 'outline' in item ? item.outline : 'points' in item ? item.points : [[item.x, item.z] as Pt]) {
              expect(Math.min(...lot.map((b) => distanceTo(b.outline, x, z)))).toBeLessThan(27);
              expect(distanceTo(ring, x, z)).toBeLessThan(8.4);
            }
          }
        }
        const pts = [
          ...(placed.volumes ?? []).flatMap((v) => v.outline ?? []),
          ...site.slice(0, site.length - court.length).flatMap((it) => ('outline' in it ? it.outline : 'points' in it ? it.points : [[it.x, it.z] as [number, number]])),
        ];
        const outline = byId.get(record.buildingId)!.outline;
        for (const [x, z] of pts) expect(distanceTo(outline, x, z), `${record.key}: (${x}, ${z}) is off its lot`).toBeLessThan(40);
        continue;
      }
      // The Delayno's detached pool court adjoins its bungalow wing. Check the
      // fifteen court pieces against both surveys, independently of the tower.
      const site = placed.site ?? [];
      const court = record.key === 'delano' ? site.slice(-15) : [];
      if (court.length) {
        const land = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landuse.json'), 'utf8')) as {
          items: { osm: string; class: string; outline: Pt[] }[];
        };
        const water = land.items.find((f) => f.osm === 'w263592325' && f.class === 'swimming_pool')!;
        const ring = water.outline.map(([x, z]): Pt => {
          const p = miamiToWorld(x, z);
          return [p.x, p.z];
        });
        const wing = allBuildings.find((b) => b.id === 'sb-w435388117')!;
        expect(court.map((item) => item.type)).toEqual(['deck', 'pool', ...Array(7).fill('deck'), ...Array(6).fill('umbrella')]);
        expect(court[1]).toMatchObject({ outline: ring });
        for (const item of court) {
          for (const [x, z] of 'outline' in item ? item.outline : 'points' in item ? item.points : [[item.x, item.z] as Pt]) {
            expect(distanceTo(wing.outline, x, z)).toBeLessThan(20);
            expect(distanceTo(ring, x, z)).toBeLessThan(5.6);
          }
        }
      }
      const pts = [
        ...(placed.volumes ?? []).flatMap((v) => v.outline ?? []),
        ...site.slice(0, site.length - court.length).flatMap((it) => ('outline' in it ? it.outline : 'points' in it ? it.points : [[it.x, it.z] as [number, number]])),
      ];
      const outline = byId.get(record.buildingId)!.outline;
      for (const [x, z] of pts) expect(distanceTo(outline, x, z), `${record.key}: (${x}, ${z}) is off its lot`).toBeLessThan(40);
    }
  });

  it('keeps exactly one record per hero', () => {
    const keys = records.map((r) => r.record.key);
    const ids = records.map((r) => r.record.buildingId);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(keys.sort()).toEqual(MIAMI_FACADE_HEROES.map((h) => h.key).sort());
  });
});

describe('Miami hero footprints (assets/miami/hero-footprints.json)', () => {
  const shipped = readFileSync(HERO_FOOTPRINTS_FILE, 'utf8');
  const doc = JSON.parse(shipped) as HeroFootprintDoc;

  it("is buildings.json's footprint for every hero, unchanged", () => {
    // A re-traced outline or roof must reach the generated files.
    expect(shipped === heroFootprintsText(heroFootprints(buildings)), `assets/miami/hero-footprints.json is stale: run \`${HERO_FOOTPRINTS_COMMAND}\``).toBe(true);
    expect(doc.items.map((f) => f.id)).toEqual(MIAMI_FACADE_HEROES.map((h) => h.buildingId));
  });

  it("keeps the full offline reference for tests and the data hash current", () => {
    expect(readFileSync(HERO_DATA_FILE, 'utf8') === heroDataText(doc), `packages/shared/src/world/miami/hero-data.ts is stale: run \`${HERO_FOOTPRINTS_COMMAND}\``).toBe(true);
  });

  it("puts each hero's ?at= place across the street from it, outside its footprint and facing it", () => {
    const byId = new Map(doc.items.map((f) => [f.id, placeFootprint(f)]));
    for (const h of MIAMI_FACADE_HEROES) {
      if (!h.place) continue;
      const place = PLACES.find((p) => p.id === h.place);
      expect(place, `${h.key}: no place ${h.place} in PLACES`).toBeDefined();
      const { x, z, look } = place!;
      expect(x !== undefined && z !== undefined && look !== undefined, `${h.place} needs x, z and look`).toBe(true);
      const fp = byId.get(h.buildingId)!;
      expect(inside(fp.outline, x!, z!), `${h.place} stands inside ${h.key}'s footprint`).toBe(false);
      const d = distanceTo(fp.outline, x!, z!);
      expect(d, `${h.place} is ${d.toFixed(1)} m from ${h.key}`).toBeGreaterThan(2);
      expect(d, `${h.place} is ${d.toFixed(1)} m from ${h.key}`).toBeLessThan(60);
      // Looking roughly at it: the look direction within 35 degrees of the footprint's centre, and the look point near it.
      const [cx, cz] = fp.outline.reduce(([a, b], [px, pz]) => [a + px / fp.outline.length, b + pz / fp.outline.length], [0, 0]);
      const off = Math.abs(angleBetween(look!.x - x!, look!.z - z!, cx - x!, cz - z!));
      expect(off, `${h.place} looks ${((off * 180) / Math.PI).toFixed(0)} degrees off ${h.key}`).toBeLessThan((35 * Math.PI) / 180);
      expect(distanceTo(fp.outline, look!.x, look!.z), `${h.place}'s look point is far from ${h.key}`).toBeLessThan(15);
    }
  });
});

describe('Miami hero district modules (#1573)', () => {
  const index = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'tiles/index.json'), 'utf8')) as {
    districts: { id: string }[];
    tiles: { t: [number, number]; district: number }[];
  };

  it('regenerates every module from source without stale files', () => {
    const generated = heroModules(buildings);
    const hint = `run \`${HERO_FOOTPRINTS_COMMAND}\``;
    expect(readdirSync(HERO_RECORDS_DIR).filter((file) => file.endsWith('.ts')).sort(), hint).toEqual([...generated.keys()].sort());
    for (const [name, source] of generated) {
      expect(readFileSync(join(HERO_RECORDS_DIR, name), 'utf8') === source, `${name} is stale: ${hint}`).toBe(true);
    }
  });

  it('loads each complete facade exactly once in its owner tile and district', async () => {
    const owners = new Map(index.tiles.map(({ t, district }) => [tileKey(...t), index.districts[district]!.id]));
    const seen: string[] = [];
    for (const district of HERO_DISTRICTS) {
      const entries = await district.load();
      expect(entries.length).toBeGreaterThan(0);
      expect(district.tiles).toEqual([...new Set(entries.map((entry) => entry.tile))].sort((a, b) => a - b));
      for (const { record, footprint, tile } of entries) {
        const id = record.buildingId;
        const { tx, tz } = tileOfCell(...byId.get(id)!.cell!);
        expect(tile).toBe(tileKey(tx, tz));
        expect(owners.get(tile)).toBe(district.id);
        expect(HERO_TILES.get(id)).toBe(tile);
        expect(record).toStrictEqual(art.find((r) => r.buildingId === id));
        expect(footprint).toStrictEqual(footprints.find((f) => f.id === id));
        seen.push(id);
      }
    }
    expect(seen.sort()).toEqual(MIAMI_FACADE_HEROES.map((h) => h.buildingId).sort());
    expect(HERO_TILES.size).toBe(seen.length);
  });

  it('assigns the district by the shipped cell even when the drawing remains in another tile', () => {
    // Change only the owner cell. A centroid or a building district lookup would still return South Beach.
    const h = MIAMI_FACADE_HEROES.find((h) => h.key === 'colony')!;
    const [tx, tz] = index.tiles.find((t) => index.districts[t.district]!.id === 'brickell')!.t;
    const { cx, cz } = cellInTile(tx, tz, 0);
    const changed = heroModules(buildings.map((b) => b.id === h.buildingId ? { ...b, cell: [cx, cz] } : b));
    expect(changed.get('record-colony.ts')).toContain(`tile: ${tileKey(tx, tz)}`);
    expect(changed.get('district-brickell.ts')).toContain("import('./record-colony')");
    expect(changed.get('district-south-beach.ts')).not.toContain('record-colony');
  });

  it('preserves every collision solid and umbrella keep-out without shipping art in the collision module', () => {
    const umbrellas = (r: FacadeGeometry) => (r.site ?? []).flatMap((it) =>
      it.type === 'umbrella' ? [{ x: it.x, z: it.z, r: it.r, table: it.table }] : [],
    );
    expect(MIAMI_HERO_FOOTPRINTS).toStrictEqual(footprints);
    expect(MIAMI_HERO_RECORDS.map((r) => r.buildingId)).toEqual(art.map((r) => r.buildingId));
    expect(JSON.stringify(MIAMI_HERO_RECORDS)).not.toMatch(/"(?:sign|text|colour|colours|windows|windowPattern|neon|litShare|gameName|provenance|refs)"/);
    for (const source of art) {
      const stripped = MIAMI_HERO_RECORDS.find((r) => r.buildingId === source.buildingId)!;
      const fp = placeFootprint(footprints.find((f) => f.id === source.buildingId)!);
      expect(heroColliders(placeFacade(stripped), fp), source.key).toStrictEqual(heroColliders(placeFacade(source), fp));
      expect(umbrellas(placeFacade(stripped)), source.key).toStrictEqual(umbrellas(placeFacade(source)));
    }
  });
});

function inside(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function distanceTo(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

function angleBetween(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}
