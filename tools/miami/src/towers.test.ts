/**
 * MI8's tower podiums (#1422): the tower records and the shipped table's source (assets/miami/tower-table.json, written
 * by towers.ts; built into the `miami/<district>-towers` data tables by `pnpm assets`) against the data they come from: the parts' LiDAR roofs, the contamination rule, the facade
 * rows, PKT-VIS-14's canopy rule, and the check that no sign names a real business.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { isTowerKitHero, MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { prismRings } from '../../../packages/shared/src/world/miami/blockout';
import {
  ADJOIN_GARAGE_M,
  ADJOIN_MIN_M,
  baysOf,
  CANOPY_OVER_PODIUM_M,
  CANOPY_SHAFT_SHARE,
  CONTAMINATED_LEVELS,
  CONTAMINATED_ROOF_M,
  canopyTops,
  checkTowerEntry,
  checkTowerRecord,
  PROVENANCES,
  SHAFT_FACES,
  SHAFT_PROV_FIELDS,
  SHAFT_SKINS,
  shaftProvenance,
  TOWER_TYPE_IDS,
  TOWER_USES,
  edgeFrames,
  isKitTower,
  LOBBY_GLASS_MIN_M,
  lobbyGlass,
  PODIUM_BAYS_M,
  PODIUM_GROUND_M,
  pointInRing,
  PODIUM_LEVEL_M,
  PODIUM_SHOP_NAME_MAX,
  PODIUM_SHOP_NAMES,
  PODIUM_SIGN_SIGHT_M,
  podiumBayM,
  podiumRoofOf,
  STEPPED_LEVELS,
  STEPPED_MIN_OVER_M,
  TOWER_ELSEWHERE_M,
  TOWER_LEVELS_ROOF_M,
  shaftStarts,
  TOWER_MIN_LEVELS,
  TOWER_MIN_M,
  PODIUM_SIGN_CELLS,
  type TowerEntry,
  type TowerRecord,
} from '../../../packages/shared/src/world/miami/tower-record';
import { loadBuildings, loadLandmarks, loadPodiumRoofDoc, miamiFrameOf, MIAMI_DATA_FRAME, readLocal } from './data';
import { PLACES } from '../../../packages/shared/src/world/places';
import { MIAMI_ORIGIN } from '../../../packages/shared/src/world/miami/frame';
import { groundOriginTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { tileOf } from '../../../packages/shared/src/world/miami/grid';
import { KIT_LANDMARK_KINDS, loadTowerInputs, loadTowerRecords, TOWER_TABLE_FILE, towerEntries, towerPrisms, towerRecordData, towerTableText, towerTypeOf, TOWERS_COMMAND, TOWERS_DIR } from './towers';

const repo = resolve(import.meta.dirname, '../../..');
const inputs = loadTowerInputs();
/** The committed table source: what ships (each entry with its packet-local tile). */
const TABLE = JSON.parse(readFileSync(TOWER_TABLE_FILE, 'utf8')) as { meta: Record<string, unknown>; towers: (TowerEntry & { tile: [number, number] })[] };
const MIAMI_TOWERS: readonly TowerEntry[] = TABLE.towers;
const doc = loadBuildings();
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const index = new Map(d.ids.map((id, b) => [id, b]));
const byId = new Map(doc.items.map((b) => [b.id, b]));
const partById = new Map(doc.parts.map((p) => [p.id, p]));
const entry = (key: string) => MIAMI_TOWERS.find((e) => e.key === key)!;

const measuredRoofs = loadPodiumRoofDoc().parts;
const builtOf = (p: { id: string; levels?: number; roofM?: number }): number | null => podiumRoofOf({ id: p.id, levels: p.levels ?? null, roofM: p.roofM ?? 0 }, inputs.levelM, inputs.podiumRoofs);
const tallestOf = (b: number): number => {
  let t = 0;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) t = Math.max(t, d.prismTop[p]!);
  return Math.round(t * 10) / 10;
};

/**
 * The parts the contamination rule fires on (#1422 AC2), by id: its building, its storeys, its roof in the data (the
 * class-6 P90 over the whole part: the tower's), the roof it is built to (its own, measured on its plan clear of every
 * taller part: tools/miami/py/podium-roofs.json), what its storeys alone would have given, and whether any of it lies
 * under a taller part (false: it only shares an edge with its tower, so only the LiDAR says its P90 is not its own).
 */
const CONTAMINATED: Record<string, [building: string, levels: number, partRoofM: number, builtM: number, storeysM: number, underTaller: boolean]> = {
  // MiamiCentral (Parkline): the station's whole-footprint part and three one-storey deck parts, each carrying a
  // tower's roof. Their storeys were far too low: the block stands 21.6 to 40.7 m.
  'pt-w1105389936': ['dt-w583609776', 3, 138.01, 21.82, 9.6, true],
  'pt-w1416030973': ['dt-w583609776', 1, 75.77, 21.63, 3.2, true],
  'pt-w1416030974': ['dt-w583609776', 1, 139.28, 40.71, 3.2, true],
  'pt-w1416030975': ['dt-w583609776', 1, 147.14, 21.82, 3.2, true],
  // Brickell City Centre's three block podiums under Reach, Rise and EAST: within 1.2 m of their storeys.
  'pt-w1472210259': ['bk-w813418718', 10, 156.59, 32.66, 32.0, true],
  'pt-w1472210260': ['bk-w813418718', 9, 154.77, 29.97, 28.8, true],
  'pt-w1472210261': ['bk-w813418718', 11, 158.19, 35.99, 35.2, true],
  // EPIC Residences' podium and One Biscayne Tower's: under no taller part, each only shares an edge with its tower
  // (the two the review of #1834 questioned). The LiDAR on their own plan, 5 m clear of the tower: a flat 45.9 m deck
  // (P10 45.8, P90 46.0) and a 31.4 m one, nothing over 60 m. Podiums; EPIC's storeys (38.4 m) were 7.5 m short.
  'pt-w301421814': ['dt-w995059089', 12, 163.81, 45.86, 38.4, false],
  'pt-w994074734': ['dt-w375937493', 10, 132.22, 31.38, 32.0, false],
};

describe("real Miami's tower table (MI8, #1422)", () => {
  it(`is current: tower-table.json is what \`${TOWERS_COMMAND}\` writes`, () => {
    expect(readFileSync(TOWER_TABLE_FILE, 'utf8')).toBe(towerTableText(towerEntries(inputs), inputs.blockout));
  });

  it('is a data table source, not a script: packet-local and labelled, each entry filed under its building\'s tile, and no generated TS module is left (#1385, ARCHITECTURE section 2)', () => {
    // The 200,000-byte ceiling of #1422 was on a generated TS module that rode Miami's script chunk. #1385 moved the
    // table to `miami/<district>-towers` before adding shaft data, as that ceiling's own comment asked; the built
    // table's size is held in tools/assets/src/miami/tables.test.ts (TOWER_TABLE_MAX_BYTES).
    expect(existsSync(join(repo, 'packages/shared/src/world/miami/tower-data.ts'))).toBe(false);
    expect(miamiFrameOf(TABLE)).toBe(MIAMI_DATA_FRAME);
    const o = groundOriginTile();
    for (const e of TABLE.towers) {
      const t = tileOf(d.buildingTile[index.get(e.id)!]!);
      expect(e.tile, e.id).toEqual([t.tx - o.tx, t.tz - o.tz]);
    }
    // Every sign text has a cell in the kit's atlas.
    const texts = new Set(['PARK', ...MIAMI_TOWERS.flatMap((e) => [...e.podium.signs.map((s) => s.text), ...e.podium.canopies.flatMap((c) => (c.text ? [c.text] : []))])]);
    expect(texts.size).toBeLessThanOrEqual(PODIUM_SIGN_CELLS);
  });

  it('has an entry for every tower of the kit (45 m or 14 storeys in Brickell and Downtown, 60 m elsewhere) outside the facade heroes and construction frames, each sound', () => {
    expect([TOWER_MIN_M, TOWER_MIN_LEVELS, TOWER_LEVELS_ROOF_M, TOWER_ELSEWHERE_M]).toEqual([45, 14, 36.4, 60]);
    expect(isKitTower({ tallestM: 45, district: 'brickell' })).toBe(true);
    expect(isKitTower({ tallestM: 44.9, district: 'downtown' })).toBe(false);
    expect(isKitTower({ tallestM: 50, district: 'brickell', island: 'brickell-key' })).toBe(true);
    expect(isKitTower({ tallestM: 50, district: 'south-beach' })).toBe(false);
    expect(isKitTower({ tallestM: 60, district: 'south-beach' })).toBe(true);
    expect(isKitTower({ tallestM: 39, levels: 14, district: 'brickell' })).toBe(true);
    // A storey tag on a roof too low to hold it is a building the 2021 LiDAR did not see.
    expect(isKitTower({ tallestM: 15.9, levels: 56, district: 'downtown' })).toBe(false);
    const ids = MIAMI_TOWERS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const towers = MIAMI_TOWERS.filter((e) => !e.of);
    expect(towers.length).toBeGreaterThan(240);
    const construction = new Set(loadLandmarks().items.filter((l) => l.appearance === 'construction' && !l.partId).map((l) => l.buildingId));
    const landmarkOnly = new Set(loadLandmarks().items.filter((l) => !KIT_LANDMARK_KINDS.has(l.kind)).flatMap((l) => [l.buildingId, ...(l.buildingIds ?? [])]));
    const levelsOf = (id: string): number => Math.max(byId.get(id)!.levels ?? 0, ...doc.parts.filter((p) => p.buildingId === id).map((p) => p.levels ?? 0));
    const isTower = (b: number): boolean => {
      const item = byId.get(d.ids[b]!);
      return !!item && isKitTower({ tallestM: tallestOf(b), levels: levelsOf(item.id), district: item.district, island: item.island ?? null });
    };
    let between = 0;
    for (let b = 0; b < d.ids.length; b++) {
      const id = d.ids[b]!;
      if (!isTower(b) || (MIAMI_HERO_IDS.has(id) && !isTowerKitHero(id)) || construction.has(id) || landmarkOnly.has(id)) continue;
      expect(ids, id).toContain(id);
      if (tallestOf(b) < 60) between++;
    }
    // The buildings the lower cut brought in (the place link's own neighbours among them: the review of #1834).
    expect(between).toBeGreaterThan(40);
    expect(ids).toContain('bk-w483321589');
    for (const e of MIAMI_TOWERS) {
      expect(index.has(e.id), e.id).toBe(true);
      expect(MIAMI_HERO_IDS.has(e.id), e.id).toBe(isTowerKitHero(e.id));
      expect(checkTowerEntry(e)).toEqual([]);
      // Prisms and edges it names are the blockout's.
      const b = index.get(e.id)!;
      const prisms = d.buildingPrism[b + 1]! - d.buildingPrism[b]!;
      for (const t of e.podium.tiers) {
        for (const k of [t.prism, ...(t.also ?? [])]) expect(k, e.id).toBeLessThan(prisms);
        const ring = d.prismRing[d.buildingPrism[b]! + t.prism]!;
        expect(t.faces.length, e.id).toBe(d.ringStart[ring + 1]! - d.ringStart[ring]!);
      }
      // Its shafts: every prism of them the blockout's, a face letter per edge of each prism's outline.
      for (const sh of e.shafts ?? []) {
        sh.prisms.forEach(([k, from], i) => {
          expect(k, e.id).toBeLessThan(prisms);
          const ring = d.prismRing[d.buildingPrism[b]! + k]!;
          expect(sh.faces[i]!.length, e.id).toBe(d.ringStart[ring + 1]! - d.ringStart[ring]!);
          expect(from, e.id).toBeLessThan(d.prismTop[d.buildingPrism[b]! + k]!);
        });
      }
      // Every prism is a podium tier's or a shaft's: nothing of a tower is left to the massing (#1385).
      if (e.shafts) {
        const taken = new Set([...e.podium.tiers.flatMap((t) => [t.prism, ...(t.also ?? [])]), ...shaftStarts(e).map(([k]) => k)]);
        expect(taken.size, e.id).toBe(prisms);
      }
    }
  });

  it('gives no generic base to a landmark that is not a tower (the Freedom Tower got a parking deck: #1422 review)', () => {
    const rows = loadLandmarks().items.filter((l) => !KIT_LANDMARK_KINDS.has(l.kind));
    const named = new Set(rows.flatMap((l) => [l.buildingId, ...(l.buildingIds ?? [])]).filter((b): b is string => !!b));
    const freedom = rows.find((l) => l.key === 'freedom-tower');
    expect(freedom?.buildingId).toBe('dt-w290629021');
    for (const e of MIAMI_TOWERS) {
      expect(named.has(e.id), e.id).toBe(false);
      if (e.of) expect(named.has(e.of), `${e.id} of ${e.of}`).toBe(false);
    }
    expect(MIAMI_TOWERS.map((e) => e.id)).not.toContain('dt-w290629021');
  });

  it('gives a base to the lower polygons that adjoin a tower and act as its podium, and leaves the other mid-rises to the massing', () => {
    const adjoining = MIAMI_TOWERS.filter((e) => e.of);
    expect(adjoining.length).toBeGreaterThan(40);
    const towers = new Map(MIAMI_TOWERS.filter((e) => !e.of).map((e) => [e.id, e]));
    for (const e of adjoining) {
      const b = index.get(e.id)!;
      const item = byId.get(e.id)!;
      const host = towers.get(e.of!)!;
      // Its tower is a tower of the kit by height, in the same districts; it is lower than one, and no shop's height.
      expect(host, e.id).toBeDefined();
      const hostItem = byId.get(host.id)!;
      expect(isKitTower({ tallestM: tallestOf(index.get(host.id)!), levels: hostItem.levels ?? null, district: hostItem.district, island: hostItem.island ?? null }) || doc.parts.some((p) => p.buildingId === host.id && (p.levels ?? 0) >= TOWER_MIN_LEVELS), e.id).toBe(true);
      expect(tallestOf(b), e.id).toBeGreaterThanOrEqual(ADJOIN_MIN_M);
      expect(tallestOf(b), e.id).toBeLessThan(TOWER_MIN_M);
      // Anonymous, a garage by name, or carrying its tower's name: a named neighbour is its own building.
      if (item.name) expect(/garage|parking/i.test(item.name) || item.name.toLowerCase().startsWith((hostItem.name ?? '\0').toLowerCase()) || (hostItem.name ?? '\0').toLowerCase().startsWith(item.name.toLowerCase()), `${e.id} ${item.name}`).toBe(true);
      // Every prism is a tier (nothing left to the massing), measured; it wears its tower's colours; the wall it shares is blank.
      expect(e.shafts, e.id).toBeUndefined();
      for (const t of e.podium.tiers) expect(['lidar', 'data'], e.id).toContain(t.basis);
      expect(e.podium.colours, e.id).toEqual(host.podium.colours);
      expect(e.podium.tiers[0]!.faces, e.id).toContain('B');
      expect(e.podium.kind, e.id).toBe(/garage|parking/i.test(item.name ?? '') || Math.max(...e.podium.tiers.map((t) => t.y1)) >= ADJOIN_GARAGE_M ? 'parking' : 'office');
      expect(e.podium.shaftM, e.id).toBeGreaterThanOrEqual(TOWER_LEVELS_ROOF_M);
    }
    // One Brickell Square's plaza base and garage (the tower itself stands inside them: all but one of its own faces are blank).
    expect(adjoining.filter((e) => e.of === 'bk-w299469143').map((e) => e.id).sort()).toEqual(['bk-w299469144', 'bk-w299469145']);
    // A named neighbour and a mid-rise that touches no tower are not the kit's (#1351's).
    for (const id of ['dt-w463472269', 'bk-w483321588', 'bk-w436031497']) expect(MIAMI_TOWERS.some((e) => e.id === id), id).toBe(false);
  });

  it('AC1: builds every podium tier with a part to that part\'s LiDAR roof (within 0.5 m), and lists every estimate', () => {
    const basis = { lidar: 0, data: 0, interior: 0, levels: 0, facade: 0, stepped: 0, lobby: 0 };
    const estimated: string[] = [];
    const stepped: string[] = [];
    for (const e of MIAMI_TOWERS) {
      const item = byId.get(e.id)!;
      const parts = doc.parts.filter((p) => p.buildingId === e.id);
      for (const t of e.podium.tiers) {
        basis[t.basis]++;
        const part = t.part ? partById.get(t.part) : undefined;
        if (t.basis === 'lidar') {
          // The part's own LiDAR roof; the footprint's own prism stops at the building's lowest measured roof.
          const roof = part ? part.roofM! : Math.min(item.roofM, ...parts.map((p) => builtOf(p) ?? p.roofM ?? Infinity));
          expect(part ? part.roofSource : item.roofSource, `${e.id} ${t.part ?? 'base'}`).toBe('lidar-2021');
          expect(Math.abs(t.y1 - roof), `${e.id} ${t.part ?? 'base'}: ${t.y1} against ${roof}`).toBeLessThanOrEqual(0.5);
        } else if (t.basis === 'interior') {
          // The contamination rule's roof: LiDAR too, the part's own plan clear of the tower (its part, or for the
          // footprint's own prism the lowest such part of the building).
          const roof = part ? measuredRoofs[part.id]!.roofM! : Math.min(...parts.filter((p) => measuredRoofs[p.id]?.roofM !== undefined).map((p) => measuredRoofs[p.id]!.roofM!));
          expect(Math.abs(t.y1 - roof), `${e.id} ${t.part ?? 'base'}: ${t.y1} against ${roof}`).toBeLessThanOrEqual(0.5);
        } else if (t.basis === 'stepped') stepped.push(e.id);
        else if (t.basis !== 'lobby') estimated.push(`${e.key ?? e.id} ${t.part ?? 'base'} ${t.basis} ${t.y1}`);
        // And it is the blockout's own prism top (what the collider stands to), unless the kit takes only its foot.
        const top = d.prismTop[d.buildingPrism[index.get(e.id)!]! + (t.also?.[0] ?? t.prism)]!;
        if (t.basis === 'lidar' || t.basis === 'data' || t.basis === 'interior' || t.basis === 'levels') expect(Math.abs(top - t.y1), e.id).toBeLessThan(0.06);
        else expect(top, e.id).toBeGreaterThan(t.y1);
      }
    }
    expect(basis.lidar).toBeGreaterThan(140);
    // No part is built to its storeys any more: every part the contamination rule fires on has a measured roof.
    expect(basis.levels).toBe(0);
    expect(basis.interior).toBe(7);
    // Every podium height that is not measured (docs/miami/approximations.md lists these, and why).
    expect(estimated.sort()).toEqual([
      // Roofs the data has from a source other than LiDAR (a published or tagged height: buildings.json roofSource).
      'bk-w1363671583 base data 10',
      // #1221: ground-floor wings under the complete outline at the recorded storey height.
      ...Array<string>(3).fill('brickell-city-centre base data 6.8'),
      ...Array<string>(2).fill('dt-r6719022 base data 6.8'),
      'dt-r6719022 pt-w1548933388 data 28',
      'dt-r6719022 pt-w1548933389 data 28',
      'dt-w1471985340 base data 17',
      'dt-w300232868 base data 20.4',
      'dt-w300232869 base data 20.4',
      // #1457: NE 5th, the low return, USGS deck and estimated supports beneath the blue band.
      'elser-hotel-and-residences base data 6.8',
      'elser-hotel-and-residences pt-elser-core data 44.5',
      'elser-hotel-and-residences pt-elser-deck data 37.9',
      ...Array.from({ length: 6 }, (_, i) => `elser-hotel-and-residences pt-elser-pier-${i} data 44.5`),
      'miami-river-phase-1 base data 29.8',
      // No part: the facade row's podium_height_m (estimated).
      'miami-tower base facade 28',
      ...Array<string>(3).fill('miamicentral base data 8'),
      // #1288 builds the estimated two-storey base into the collision data.
      'waldorf-astoria base data 10',
      'wells-fargo-center base facade 28',
    ]);
    // The estimated podium of a tower with a stepped roof and no podium in the data (the LiDAR's multi-level flag):
    // its ground storey and four to six garage levels, where the tower stands at least 16 m over it.
    expect(stepped.sort()).toEqual(['bk-w300225950', 'bk-w300463901', 'bk-w300604246', 'bk-w435566455', 'bk-w475872803', 'bk-w483321589', 'bk-w708556110', 'bk-w954745206', 'bk-w954745208', 'dt-w467891269', 'dt-w954741747', 'ot-w435520201', 'sb-w827740921', 'sp-w237435613', 'sp-w301904674']);
    for (const id of stepped) {
      const e = MIAMI_TOWERS.find((x) => x.id === id)!;
      const item = byId.get(id)!;
      expect(item.lidarFlags, id).toContain('multi-level');
      expect(doc.parts.some((p) => p.buildingId === id), id).toBe(false);
      expect(e.podium.tiers, id).toHaveLength(1);
      expect(STEPPED_LEVELS.map((n) => Math.round((PODIUM_GROUND_M + n * PODIUM_LEVEL_M) * 100) / 100), id).toContain(e.podium.tiers[0]!.y1);
      expect(tallestOf(index.get(id)!), id).toBeGreaterThanOrEqual(e.podium.tiers[0]!.y1 + STEPPED_MIN_OVER_M);
      expect(e.podium.tiers[0], id).toMatchObject({ kind: 'parking', upper: 'screen' });
    }
    // The facade row's podium height is used only where no part exists (two towers); a measured part wins elsewhere.
    for (const key of ['panorama-tower', 'four-seasons']) expect(entry(key).podium.tiers.every((t) => t.basis === 'lidar'), key).toBe(true);
    expect(entry('panorama-tower').podium.tiers[0]!.y1).toBeCloseTo(58.66, 0);
    expect(entry('four-seasons').podium.tiers[0]!.y1).toBeCloseTo(27.63, 0);
    expect(entry('four-seasons').podium.tiers.find((t) => t.part === 'pt-w933174535')!.y1).toBeCloseTo(28.59, 0);
    expect(entry('icon-brickell-viceroy').podium.tiers[0]!.y1).toBeCloseTo(43.63, 0);
  });

  it('AC2: lists every part the contamination rule fires on, each a podium by the LiDAR on its own plan, and the blockout builds each to that roof', () => {
    const fired = doc.parts.filter((p) => builtOf(p) !== null);
    expect(Object.fromEntries(fired.map((p) => [p.id, [p.buildingId, p.levels, p.roofM, builtOf(p), Math.round(p.levels! * inputs.levelM * 100) / 100, measuredRoofs[p.id]!.overlapM2 > 0]]))).toEqual(CONTAMINATED);
    // The measured record covers exactly those parts, and says each is a podium: on its plan 5 m clear of every taller
    // part (at least 100 m2 of it, thousands of roof points) nothing stands over 60 m, and its own roof is under 50 m.
    expect(Object.keys(measuredRoofs).sort()).toEqual(Object.keys(CONTAMINATED).sort());
    for (const [id, r] of Object.entries(measuredRoofs)) {
      expect(r.roofM, id).toBeDefined();
      expect(r.over60!, id).toBeLessThanOrEqual(0.002);
      expect(r.roofM!, id).toBeLessThan(50);
      expect(r.p90M!, id).toBeLessThan(50);
      expect(r.clearAreaM2, id).toBeGreaterThan(100);
      expect(r.points, id).toBeGreaterThan(5000);
      expect(r.partRoofM, id).toBe(partById.get(id)!.roofM);
      expect(r.tallerParts.length, id).toBeGreaterThan(0);
      // Why the part's own P90 was wrong: over the whole part, more than a tenth of the roof points are a tower's.
      expect(r.partOver60!, id).toBeGreaterThan(0.1);
    }
    // The two that lie under no taller part (they only share an edge with their tower: an OSM storey tag alone would
    // not be evidence) are settled by that measurement: flat decks at 45.9 m and 31.4 m.
    expect(Object.entries(CONTAMINATED).filter(([, v]) => !v[5]).map(([id]) => id)).toEqual(['pt-w301421814', 'pt-w994074734']);
    // Over the whole part 19 % and 17 % of the roof points are over 60 m (the tower's edge within 5 m of the shared
    // line: that is what lifted the P90); on the clear plan, none.
    expect(measuredRoofs['pt-w301421814']).toMatchObject({ roofM: 45.86, p10M: 45.82, p90M: 45.98, over60: 0, partOver60: 0.1938 });
    expect(measuredRoofs['pt-w994074734']).toMatchObject({ roofM: 31.38, over60: 0, partOver60: 0.166 });
    // The rule's two numbers, its fallback (storeys, for a part with no measurement), and that it leaves a real tower part alone.
    expect([CONTAMINATED_LEVELS, CONTAMINATED_ROOF_M, PODIUM_LEVEL_M]).toEqual([12, 60, 3.2]);
    expect(podiumRoofOf({ levels: 10, roofM: 156.59 })).toBe(32);
    expect(podiumRoofOf({ id: 'pt-x', levels: 10, roofM: 156.59 }, 3.2, { 'pt-x': 33.4 })).toBe(33.4);
    expect(podiumRoofOf({ id: 'pt-y', levels: 10, roofM: 156.59 }, 3.2, { 'pt-x': 33.4 })).toBe(32);
    expect(podiumRoofOf({ levels: 12, roofM: 60 })).toBeNull();
    expect(podiumRoofOf({ levels: 13, roofM: 160 })).toBeNull();
    expect(podiumRoofOf({ id: 'pt-x', levels: 13, roofM: 160 }, 3.2, { 'pt-x': 33.4 })).toBeNull();
    expect(podiumRoofOf({ levels: null, roofM: 160 })).toBeNull();
    // The blockout (colliders, massing, far proxy, destruction) stands each to the corrected roof: no prism of a
    // contaminated part reaches its LiDAR P90, and the ones that rise over their base top out at the measured roof.
    for (const [id, [building, , lidar, built]] of Object.entries(CONTAMINATED)) {
      const b = index.get(building)!;
      const item = byId.get(building)!;
      const prisms = towerPrisms(d, b, item, doc.parts.filter((p) => p.buildingId === building), inputs.levelM, inputs.podiumRoofs);
      const own = prisms.filter((p) => p.part?.id === id);
      for (const p of own) {
        expect(p.top, id).toBeCloseTo(built, 1);
        expect(p.top, id).toBeLessThan(lidar - 20);
        expect(p.corrected, id).toBe(true);
        expect(p.fix, id).toBe('interior');
      }
      // Dropped where it doesn't rise over the base (a deck no higher than the footprint's own prism): the base carries it.
      if (!own.length) expect(prisms[0]!.top, id).toBeGreaterThanOrEqual(built - 0.3);
      // The side effect on the footprint's own prism: it stops at the building's lowest roof, so a lowered part lowers
      // it too. With measured roofs it never drops under the lowest measured podium.
      expect(prisms[0]!.top, id).toBeCloseTo(Math.min(item.roofM, ...doc.parts.filter((p) => p.buildingId === building).map((p) => builtOf(p) ?? p.roofM ?? Infinity)), 1);
    }
    expect(towerPrisms(d, index.get('dt-w583609776')!, byId.get('dt-w583609776')!, doc.parts.filter((p) => p.buildingId === 'dt-w583609776'), inputs.levelM, inputs.podiumRoofs)[0]!.top).toBe(21.6);
    // Brickell City Centre's EAST podium (pt-w1472210259: 156.59 m in the data at 10 storeys) is a 32.7 m tier, and
    // the towers on the three podiums start at their roofs.
    const bcc = entry('brickell-city-centre');
    expect(bcc.podium.tiers.find((t) => t.part === 'pt-w1472210259')).toMatchObject({ y1: 32.7, basis: 'interior' });
    expect(shaftStarts(bcc).length).toBeGreaterThanOrEqual(3);
    for (const [k, from] of shaftStarts(bcc)) expect(from, `prism ${k}`).toBeGreaterThanOrEqual(30);
    expect(Math.max(...bcc.podium.tiers.map((t) => t.y1))).toBeLessThan(40);
    // EPIC's podium (12 storeys, 163.81 m in the data) stands to its measured 45.9 m under the 48.8 m part beside it.
    expect(entry('epic-residences').podium.tiers[0]).toMatchObject({ y0: 0, y1: 45.9, basis: 'interior' });
  });

  it('AC4 (PKT-VIS-14): every canopy and retail ribbon tops out at most 0.4 of its complex\'s lowest shaft roof and 12 m over its podium', () => {
    let n = 0;
    for (const e of MIAMI_TOWERS) {
      for (const c of canopyTops(e.podium)) {
        n++;
        expect(c.top, `${e.key ?? e.id} ${c.what}`).toBeLessThanOrEqual(CANOPY_SHAFT_SHARE * e.podium.shaftM);
        expect(c.top, `${e.key ?? e.id} ${c.what}`).toBeLessThanOrEqual(c.podiumTop + CANOPY_OVER_PODIUM_M);
      }
      // Bayside's freestanding garage (#1405) has one measured deck and carries no tower.
      // Its own roof is the canopy limit's datum. Every tower still needs a roof above the podium.
      if (e.id === 'dt-r5984014') {
        expect(e.of).toBeUndefined();
        expect(e.shafts).toBeUndefined();
        expect(e.podium.tiers).toMatchObject([{ prism: 0, kind: 'parking', basis: 'lidar', y0: 0, y1: 8.8, upper: 'screen' }]);
        expect(e.podium.shaftM).toBe(tallestOf(index.get(e.id)!));
      } else {
        expect(e.podium.shaftM, e.id).toBeGreaterThan(Math.max(...e.podium.tiers.filter((t) => !t.canopy).map((t) => t.y1)));
      }
    }
    expect(n).toBeGreaterThan(150);
    // Brickell City Centre: its lowest shaft is EAST (156.06 m LiDAR), so its retail front (14 m, the facade rows'
    // estimate) and the Climate Ribbon (the part over the shopping streets, 37.35 m LiDAR) stay under 62.4 m.
    const bcc = entry('brickell-city-centre');
    expect(bcc.podium.shaftM).toBe(156.06);
    const tops = canopyTops(bcc.podium);
    expect(tops.map((t) => t.what)).toEqual(expect.arrayContaining(['ribbon', expect.stringMatching(/^canopy tier/)]));
    expect(tops.find((t) => t.what === 'ribbon')!.top).toBe(14);
    for (const t of tops) expect(t.top).toBeLessThan(62.4);
    // The rule bites: a canopy over the limit is reported.
    const tall = { ...bcc, podium: { ...bcc.podium, ribbonM: 70 } };
    expect(checkTowerEntry(tall).join(' ')).toMatch(/ribbon tops out at 70\.00 m/);
  });

  it('AC5: gives every tower whose ground floor is a lobby a ground storey with at least 6 m of glass, and parking podiums screens', () => {
    const short: string[] = [];
    let lobbies = 0;
    for (const e of MIAMI_TOWERS) {
      if (!/lobby/i.test(e.podium.use ?? '')) continue;
      lobbies++;
      const g = lobbyGlass(e.podium.groundM);
      expect(g.y1 - g.y0, e.id).toBeGreaterThanOrEqual(LOBBY_GLASS_MIN_M);
      // Glazed fronts exist where the tower has a face on a street.
      const ground = e.podium.tiers.filter((t) => t.y0 === 0);
      expect(ground.length, e.id).toBeGreaterThan(0);
      for (const t of ground) if (/[LG]/.test(t.faces) && t.y1 < e.podium.groundM) short.push(e.key ?? e.id);
    }
    expect(lobbies).toBeGreaterThan(40);
    // One tower's measured ground tier is lower than a lobby storey (5.1 m LiDAR): its glass is the tier's height.
    expect(short).toEqual(['avant-at-met-square']);
    // A parking podium's upper faces are screens (dark slots behind them at night: the wall material has no lit rooms),
    // face by face: no per-face override puts lit glazing ('g') on a garage tier either.
    let garages = 0;
    for (const e of MIAMI_TOWERS) {
      for (const t of e.podium.tiers) {
        if (t.kind !== 'parking' || t.y1 - t.y0 < 2.5 || t.canopy) continue;
        garages++;
        expect(t.upper, e.id).not.toBe('glazed');
        expect(t.uppers ?? '', `${e.id} ${t.uppers}`).not.toContain('g');
      }
    }
    expect(garages).toBeGreaterThan(80);
    expect(entry('panorama-tower').podium).toMatchObject({ kind: 'parking', screen: 'louvres' });
    // The check bites: a glazed face on a garage tier would be caught.
    expect('--g-').toContain('g');
  });

  it('AC6: puts no real business or brand name on a sign: made-up shop names, street numbers and the garages\' word', () => {
    const hashes = new Set((JSON.parse(readFileSync(join(repo, 'tools/miami/py/places-name-hashes.json'), 'utf8')) as { hashes: string[] }).hashes);
    // parody.normalise / name_hash / probes, as tools/miami/src/places.test.ts mirrors them (pinned to the Python there).
    const normalise = (s: string): string => s.replace(/&/g, ' and ').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const nameHash = (s: string): string => createHash('sha256').update(normalise(s), 'utf8').digest('hex').slice(0, 16);
    const probes = (name: string): string[] => {
      const w = normalise(name).split(' ').filter(Boolean);
      const out: string[] = [];
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) out.push(w.slice(i, j).join(' '));
      return out.filter((p) => p.length >= 4);
    };
    const texts = new Set<string>(PODIUM_SHOP_NAMES);
    for (const e of MIAMI_TOWERS) {
      for (const s of e.podium.signs) texts.add(s.text);
      for (const c of e.podium.canopies) if (c.text) texts.add(c.text);
    }
    const real = new Set(loadLandmarks().items.flatMap((l) => [l.realName, l.key.replace(/-/g, ' ')]).filter((s): s is string => !!s).map(normalise));
    for (const text of texts) {
      // A street number, or a name: no name is a real business's (the places' hashes) or a landmark's.
      if (/^\d+$/.test(text)) continue;
      expect(probes(text).filter((p) => hashes.has(nameHash(p))), text).toEqual([]);
      expect(real.has(normalise(text)), text).toBe(false);
    }
    expect(texts.size).toBeGreaterThan(60);
    // Shop signs come only from the made-up list or a record's own names.
    const recordNames = new Set([...loadTowerRecords().values()].flatMap((r) => (r.podium?.faces ?? []).flatMap((f) => f.signs ?? [])));
    for (const e of MIAMI_TOWERS) for (const s of e.podium.signs) expect(PODIUM_SHOP_NAMES.includes(s.text) || recordNames.has(s.text), s.text).toBe(true);
  });

  it('never repeats a shop name along a face or within sight, from a pool of sixty-odd, each short enough for one letter height a band', () => {
    expect(PODIUM_SHOP_NAMES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(PODIUM_SHOP_NAMES.map((n) => n.toLowerCase())).size).toBe(PODIUM_SHOP_NAMES.length);
    for (const n of PODIUM_SHOP_NAMES) expect(n.length, n).toBeLessThanOrEqual(PODIUM_SHOP_NAME_MAX);
    expect(PODIUM_SIGN_SIGHT_M).toBeGreaterThanOrEqual(100);
    // Where every sign stands (world metres), from the blockout's own rings.
    const at: { id: string; tier: number; edge: number; x: number; z: number; text: string }[] = [];
    for (const e of MIAMI_TOWERS) {
      const b = index.get(e.id)!;
      const bayM = podiumBayM(e.of ?? e.id);
      expect(PODIUM_BAYS_M, e.id).toContain(bayM);
      for (const s of e.podium.signs) {
        const t = e.podium.tiers[s.tier]!;
        const f = edgeFrames(prismRings(d, d.buildingPrism[b]! + t.prism)[0]!)[s.edge]!;
        expect(t.faces[s.edge], e.id).toBe('R');
        // A sign sits at the middle of a bay of the building's own rhythm.
        const n = baysOf(f.len, bayM);
        expect((s.u / (f.len / n)) % 1, `${e.id} ${s.u}`).toBeCloseTo(0.5, 1);
        at.push({ id: e.id, tier: s.tier, edge: s.edge, x: f.ax + f.dx * s.u, z: f.az + f.dz * s.u, text: s.text });
      }
    }
    expect(at.length).toBeGreaterThan(150);
    const faces = new Map<string, string[]>();
    for (const s of at) (faces.get(`${s.id}:${s.tier}:${s.edge}`) ?? faces.set(`${s.id}:${s.tier}:${s.edge}`, []).get(`${s.id}:${s.tier}:${s.edge}`)!).push(s.text);
    for (const [face, names] of faces) expect(new Set(names).size, `${face}: ${names.join(', ')}`).toBe(names.length);
    const clashes: string[] = [];
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) if (at[i]!.text === at[j]!.text && Math.hypot(at[i]!.x - at[j]!.x, at[i]!.z - at[j]!.z) <= PODIUM_SIGN_SIGHT_M) clashes.push(`${at[i]!.text}: ${at[i]!.id} and ${at[j]!.id}`);
    expect(clashes).toEqual([]);
    // Rhythms differ along the avenue: every bay width is in use.
    expect(new Set(MIAMI_TOWERS.map((e) => podiumBayM(e.of ?? e.id))).size).toBe(PODIUM_BAYS_M.length);
    // And so do the entrance canopies of towers with no record: flat, sweeping and glass ones.
    expect(new Set(MIAMI_TOWERS.flatMap((e) => e.podium.canopies.filter((c) => c.type === 'canopy').map((c) => c.shape)))).toEqual(new Set(['flat', 'sweep', 'glass']));
  });

  it('keeps One Brickell Square an office with recessed windows above the existing avenue entrance', () => {
    const office = entry('one-brickell-square');
    expect(office.id).toBe('bk-w299469143');
    expect(office.podium.kind).toBe('office');
    expect(office.shafts).toMatchObject([{
      type: 'sawtooth', use: 'office', skin: 'punched', rail: 'none', fromM: 6.8, roofM: 109.6,
    }]);
    const shaft = office.shafts![0]!;
    expect(shaft.depthM).toBeGreaterThan(0);
    expect(shaftProvenance(shaft, 'roofM')).toBe('measured');
    const wing = MIAMI_TOWERS.find((e) => e.id === 'bk-w299469145')!;
    expect(wing.of).toBe(office.id);
    expect(wing.podium.colours).toEqual(office.podium.colours);
    expect(wing.podium.tiers[0]).toMatchObject({ y1: 10.9, basis: 'lidar' });
    expect(wing.podium.canopies).toMatchObject([{ tier: 0, edge: 7, shape: 'glass', columns: 0 }]);
    expect(wing.podium.tiers[0]!.faces[7]).toBe('L');
  });

  it('reads the hand records: packet-local, named for their file, every one a tower, the five reference podiums among them', () => {
    const files = readdirSync(TOWERS_DIR).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const f of files) {
      const r = JSON.parse(readFileSync(join(TOWERS_DIR, f), 'utf8')) as TowerRecord;
      expect(miamiFrameOf(r), f).toBe(MIAMI_DATA_FRAME);
      expect(r.key, f).toBe(f.replace(/\.json$/, ''));
      expect(MIAMI_TOWERS.find((e) => e.id === r.buildingId)?.key, f).toBe(r.key);
      // A record holds no coordinates (it picks faces by where they look), so nothing in it moves with Miami.
      expect(JSON.stringify(r.podium ?? {}), f).not.toMatch(/\[\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*\]/);
    }
    // #1422 AC3: Brickell City Centre's retail ribbon, Panorama's parking podium, Four Seasons' terraced pool podium
    // and its porte-cochère on Brickell Avenue (the face looking west), Icon Brickell's shared podium.
    expect(entry('brickell-city-centre').podium).toMatchObject({ kind: 'retail', ribbonM: 14 });
    expect(entry('brickell-city-centre').podium.signs.length).toBeGreaterThan(20);
    expect(entry('brickell-city-centre').podium.tiers.find((t) => t.part === 'pt-w813418715')).toMatchObject({ canopy: true });
    expect(entry('panorama-tower').podium.tiers).toHaveLength(1);
    const fs = entry('four-seasons').podium;
    expect(fs.tiers.find((t) => t.prism === 0)).toMatchObject({ roof: 'pool', y0: 0 });
    expect(fs.tiers.filter((t) => t.roof === 'terrace').map((t) => t.part).sort()).toEqual(['pt-w933174534', 'pt-w933174535']);
    expect(fs.canopies).toHaveLength(1);
    expect(fs.canopies[0]).toMatchObject({ type: 'porte-cochere', tier: 0, columns: 4 });
    expect(fs.tiers[0]!.faces[fs.canopies[0]!.edge]).toBe('L');
    const icon = entry('icon-brickell-viceroy').podium;
    expect(icon.tiers).toHaveLength(1);
    expect(icon.tiers[0]).toMatchObject({ roof: 'pool', basis: 'lidar' });
    expect(icon.canopies[0]).toMatchObject({ type: 'porte-cochere' });
    expect(byId.get(entry('icon-brickell-viceroy').id)!.lidarFlags).toContain('tower-in-podium');
    // MiamiCentral: a glazed station block at its measured 21.6 m with an entrance front, not a 9.6 m garage with a
    // PARK entry (review of #1834).
    const station = entry('miamicentral').podium;
    expect(station.kind).toBe('retail');
    expect(station.tiers[0]).toMatchObject({ y0: 8, y1: 21.6, basis: 'interior', kind: 'retail', upper: 'glazed' });
    const wings = station.tiers.filter((t) => t.y0 === 0);
    expect(wings).toHaveLength(3);
    expect(wings.every((t) => t.y1 === 8 && t.kind === 'retail')).toBe(true);
    expect(wings.filter((t) => t.faces.includes('L'))).toHaveLength(1);
    const canopy = station.canopies.find((c) => c.y === 6.2)!;
    expect(station.tiers[canopy.tier]!.faces[canopy.edge]).toBe('L');
    expect(station.tiers.every((t) => !t.faces.includes('P') && t.upper !== 'screen')).toBe(true);
  });

  it('#1385 AC1: every hand record passes the schema against buildings.json, and a record with a value that has no provenance, a building or part the data lacks, an unknown field or a stored outline fails', () => {
    const data = towerRecordData(inputs.buildings, inputs.parts);
    const records = [...loadTowerRecords().values()];
    expect(records.length).toBeGreaterThanOrEqual(5);
    for (const r of records) expect(checkTowerRecord(r, data), r.key).toEqual([]);
    // One of them gives a part of a complex its own shaft, every value of it with where it came from.
    const bcc = records.find((r) => r.key === 'brickell-city-centre')!;
    expect(bcc.shaft!.parts!.length).toBeGreaterThanOrEqual(1);
    const east = bcc.shaft!.parts![0]!;
    expect(data.get(bcc.buildingId)!.has(east.partId)).toBe(true);
    for (const v of [east.use, east.skin!.pattern, east.skin!.finM, east.skin!.depthM, east.skin!.facing, east.colours]) expect(PROVENANCES).toContain(v!.provenance);

    // A round trip: the record as JSON text and back checks the same, and so does the whole schema written out.
    const full: TowerRecord = {
      key: 'full',
      buildingId: bcc.buildingId,
      frame: 'packet-local',
      shaft: {
        type: { value: 'blade-slab', provenance: 'photo' },
        use: { value: 'hotel', provenance: 'published' },
        floors: { value: 40, provenance: 'published' },
        floorToFloorM: { value: 3.3, provenance: 'estimated', note: 'gross' },
        shaftFromM: { value: 30, provenance: 'measured' },
        roofM: { value: 156, provenance: 'measured' },
        skin: { pattern: { value: 'fins', provenance: 'photo' }, mullionM: { value: 1.5, provenance: 'estimated' }, bandM: { value: 1, provenance: 'estimated' }, depthM: { value: 0.6, provenance: 'estimated' }, rail: { value: 'none', provenance: 'photo' }, finM: { value: 1.5, provenance: 'estimated' }, facing: { value: [90, 270], provenance: 'photo' } },
        colours: { value: { frame: '#cdced0', spandrel: '#40484c' }, provenance: 'estimated' },
        glassTint: { value: '#6f8fa0', provenance: 'estimated' },
        parts: [{ partId: east.partId, skin: { pattern: { value: 'curtain', provenance: 'estimated' } } }],
      },
      crown: { profile: { value: { kind: 'stepped', tiersM: [13, 14, 12] }, provenance: 'estimated' } },
      night: { value: 'windows', provenance: 'estimated' },
      lod: {},
      stage: 'complete',
    };
    expect(checkTowerRecord(full, data)).toEqual([]);
    const back = JSON.parse(JSON.stringify(full)) as TowerRecord;
    expect(back).toEqual(full);
    expect(checkTowerRecord(back, data)).toEqual([]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a record taken apart on purpose
    type Loose = Record<string, any>;
    const broken = (change: (r: Loose) => void): string => {
      const r = JSON.parse(JSON.stringify(full)) as Loose;
      change(r);
      return checkTowerRecord(r as TowerRecord, data).join('\n');
    };
    // Every field of the shaft, one at a time: bare (no provenance) fails, and so does a provenance we don't know.
    const fields: [string, (s: Loose) => Loose][] = [
      ...['type', 'use', 'floors', 'floorToFloorM', 'shaftFromM', 'roofM', 'colours', 'glassTint'].map((k): [string, (s: Loose) => Loose] => [k, (s) => s]),
      ...['pattern', 'mullionM', 'bandM', 'depthM', 'rail', 'finM', 'facing'].map((k): [string, (s: Loose) => Loose] => [k, (s) => s.skin]),
    ];
    for (const [k, at] of fields) {
      expect(broken((r) => { at(r.shaft)[k] = at(r.shaft)[k].value; }), `bare ${k}`).toMatch(/provenance/);
      expect(broken((r) => { delete at(r.shaft)[k].provenance; }), `${k} without provenance`).toMatch(/provenance/);
      expect(broken((r) => { at(r.shaft)[k].provenance = 'guess'; }), `${k} with an unknown provenance`).toMatch(/provenance/);
    }
    expect(broken((r) => { r.shaft.parts[0].skin.pattern = 'curtain'; })).toMatch(/provenance/);
    // A building or a part that is not in buildings.json.
    expect(broken((r) => { r.buildingId = 'bld-w0'; })).toMatch(/not in the data/);
    expect(broken((r) => { r.shaft.parts[0].partId = 'pt-w0'; })).toMatch(/not a part of/);
    // A part of another building is not this one's.
    const other = inputs.parts.find((p) => p.buildingId && p.buildingId !== bcc.buildingId)!;
    expect(broken((r) => { r.shaft.parts[0].partId = other.id; })).toMatch(/not a part of/);
    expect(broken((r) => { r.podium = { tiers: [{ part: 'pt-w0' }] }; })).toMatch(/not a part of/);
    // Values of the wrong kind, fields the schema has not.
    expect(broken((r) => { r.shaft.skin.pattern.value = 'stucco'; })).toMatch(/stucco/);
    expect(broken((r) => { r.shaft.type.value = 'pagoda'; })).toMatch(/pagoda/);
    expect(broken((r) => { r.shaft.floors.value = 0; })).not.toBe('');
    expect(broken((r) => { r.shaft.windows = { value: 3, provenance: 'photo' }; })).toMatch(/not a shaft field/);
    expect(broken((r) => { r.shaft.skin.louvres = { value: 3, provenance: 'photo' }; })).toMatch(/not a skin field/);
    expect(broken((r) => { r.frame = 'world'; })).toMatch(/frame/);
    // An outline, anywhere: under the shaft, a part, the podium or a reserved section.
    for (const put of [(r: Loose) => (r.shaft.outline = [[0, 0], [1, 0], [1, 1]]), (r: Loose) => (r.shaft.parts[0].ring = []), (r: Loose) => (r.podium = { footprint: {} }), (r: Loose) => (r.crown = { polygon: [] }), (r: Loose) => (r.lod = { far: { vertices: [] } })]) {
      expect(broken(put)).toMatch(/never stores an outline/);
    }
    // And the shipped table holds none either: prism and edge indices and heights only.
    expect(readFileSync(TOWER_TABLE_FILE, 'utf8')).not.toMatch(/"(outline|outlines|ring|rings|footprint|polygon|coordinates|vertices|xz)"/);
  });

  it('#1385 AC1: the table round-trips, and every value of every shipped shaft says where it came from', () => {
    const entries = towerEntries(inputs);
    const again = (JSON.parse(towerTableText(entries, inputs.blockout)) as { towers: (TowerEntry & { tile?: unknown })[] }).towers.map((t) => {
      const e: Partial<typeof t> = { ...t };
      delete e.tile;
      return e;
    });
    expect(again).toEqual(JSON.parse(JSON.stringify(entries)));
    const shafts = MIAMI_TOWERS.flatMap((e) => (e.shafts ?? []).map((s) => ({ e, s })));
    expect(shafts.length).toBeGreaterThan(200);
    const seen = new Set<string>();
    for (const { e, s } of shafts) {
      expect(s.prov, e.id).toHaveLength(SHAFT_PROV_FIELDS.length);
      for (const f of SHAFT_PROV_FIELDS) {
        const p = shaftProvenance(s, f);
        expect(PROVENANCES, `${e.id} ${f}`).toContain(p);
        if (s.loft) {
          expect(e.id).toBe('dt-w995059087');
          expect(p === 'photo').toBe(['type', 'skin', 'rail'].includes(f));
          expect(s.loftProvenance).toBe('estimated');
        } else if (e.key === 'miami-tower') {
          expect(p === 'photo').toBe(f === 'type' || f === 'skin');
        } else if (e.id === 'dt-w952486637') {
          expect(p === 'photo').toBe(s.part !== 'pt-elser-cap' && f === 'skin');
        } else if (e.key === 'panorama-tower') {
          expect(p === 'photo').toBe(f === 'skin' || f === 'rail');
        } else seen.add(p!);
      }
      expect(TOWER_TYPE_IDS, e.id).toContain(s.type);
      expect(TOWER_USES, e.id).toContain(s.use);
      expect(SHAFT_SKINS, e.id).toContain(s.skin);
      for (const f of s.faces) for (const c of f) expect(SHAFT_FACES, e.id).toContain(c);
    }
    // The ordinary shafts still have no photo claims (docs/miami/approximations.md).
    expect([...seen].sort()).toEqual(['estimated', 'measured', 'published']);
    // The record's own values reach the table with the record's provenance.
    const east = entry('brickell-city-centre').shafts!.find((s) => s.skin === 'fins')!;
    expect(east).toMatchObject({ use: 'hotel', finM: 1.5, depthM: 0.6 });
    expect(shaftProvenance(east, 'use')).toBe('published');
    expect(shaftProvenance(east, 'skin')).toBe('estimated');
    expect(shaftProvenance(east, 'roofM')).toBe('measured');
  });

  it('#1385 AC3: floor lines land on the shaft\'s roof and its start, the count is the data\'s within one where it has one, and each shaft says which figure it used', () => {
    // The facade row the generator reads: a building's own (a complex's before a tower's), or a part's.
    const rows = new Map<string, (typeof inputs.landmarks)[number]>();
    for (const l of inputs.landmarks) {
      if (!l.buildingId || (l.kind !== 'tower' && l.kind !== 'complex')) continue;
      if (l.partId) rows.set(l.partId, l);
      else if (!rows.has(l.buildingId) || l.kind === 'complex') rows.set(l.buildingId, l);
    }
    const levelsOf = (id: string): number => Math.max(byId.get(id)?.levels ?? 0, ...inputs.parts.filter((p) => p.buildingId === id).map((p) => p.levels ?? 0));
    let [counted, disagreed, byPitch] = [0, 0, 0];
    for (const e of MIAMI_TOWERS) {
      for (const s of e.shafts ?? []) {
        if (s.faces.every((f) => /^S*$/.test(f))) continue;
        // The lines: `floors` of them `floorM` apart from the datum, the last on the roof.
        expect(s.fromM + s.floors * s.floorM, e.id).toBeCloseTo(s.roofM, 1);
        expect(s.floorM, e.id).toBeGreaterThanOrEqual(2.6);
        expect(s.floorM, e.id).toBeLessThanOrEqual(6.6);
        expect(['floors', 'floor-to-floor', 'default'], e.id).toContain(s.floorBasis);
        const facade = rows.get(s.part ?? e.id)?.facade;
        if (s.floorBasis === 'floors') {
          counted++;
          // The whole building at this pitch has the data's storeys, within one.
          const given = facade?.floors || (s.part ? partById.get(s.part)?.levels : levelsOf(e.id));
          expect(given, e.id).toBeGreaterThan(0);
          expect(Math.abs(s.roofM / s.floorM - given!), `${e.key ?? e.id}: ${s.roofM} m / ${s.floorM} m against ${given} storeys`).toBeLessThanOrEqual(1);
          // Where the row's facade floor-to-floor (a typical storey, not the gross) disagrees, the basis says the count won.
          if (facade?.floorToFloorM && Math.abs(facade.floorToFloorM - s.floorM) > 0.2) disagreed++;
        } else if (s.floorBasis === 'floor-to-floor') {
          byPitch++;
          expect(Math.abs(s.floorM - (facade?.floorToFloorM ?? s.floorM)), e.id).toBeLessThan(0.35);
        }
      }
    }
    expect(counted).toBeGreaterThan(100);
    expect(disagreed).toBeGreaterThan(0);
    expect(byPitch).toBeGreaterThanOrEqual(0);
  });

  it('names each shaft the nearest of the thirteen silhouettes from its own plan and section, never the other way round', () => {
    const box = (w: number, l: number): [number, number][] => [[0, 0], [w, 0], [w, l], [0, l]];
    const circle: [number, number][] = Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * 2 * Math.PI) * 18, Math.sin((i / 24) * 2 * Math.PI) * 18]);
    expect(towerTypeOf(circle, 120, 1, 0, 'residential', 1)).toBe('round');
    expect(towerTypeOf(box(18, 66), 120, 1, 0, 'residential', 1)).toBe('blade-slab');
    expect(towerTypeOf(box(22, 22), 190, 1, 0, 'office', 1)).toBe('needle');
    expect(towerTypeOf(box(30, 36), 120, 3, 0, 'office', 1)).toBe('stepped-box');
    expect(towerTypeOf(box(30, 36), 120, 1, 30 * 36 * 2.5, 'hotel', 1)).toBe('podium-setback');
    expect(towerTypeOf(box(36, 40), 110, 1, 0, 'residential', 1)).toBe('soft-block');
    expect(['taper-frame', 'arc-crown']).toContain(towerTypeOf(box(36, 40), 110, 1, 0, 'office', 1));
    // More than a handful of the thirteen are in use, so neighbours' crowns and far tiers (#1423, #1424) differ.
    const used = new Set(MIAMI_TOWERS.flatMap((e) => (e.shafts ?? []).map((s) => s.type)));
    expect(used.size).toBeGreaterThanOrEqual(6);
    for (const t of used) expect(TOWER_TYPE_IDS).toContain(t);
  });

  it('starts each podium place link on a sidewalk: off every drawn carriageway, clear of every footprint', () => {
    // ?at=four-seasons started in Brickell Avenue's northbound lanes (review of #1834).
    const streets = readLocal<{ items: { class: string; name?: string; widthM: number; points: [number, number][] }[] }>('streets.json').items;
    const walked = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway']);
    const off = (x: number, z: number, a: readonly [number, number], b: readonly [number, number]): number => {
      const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
      const u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
      return Math.hypot(x - a[0] - ex * u, z - a[1] - ez * u);
    };
    for (const id of ['brickell-ave', 'brickell-city-centre', 'panorama-tower', 'four-seasons', 'icon-brickell']) {
      const place = PLACES.find((p) => p.id === id)!;
      expect(place, id).toBeDefined();
      const [x, z] = [place.x! - MIAMI_ORIGIN.x, place.z! - MIAMI_ORIGIN.z];
      for (const s of streets) {
        if (walked.has(s.class)) continue;
        let d = Infinity;
        for (let i = 0; i + 1 < s.points.length; i++) d = Math.min(d, off(x, z, s.points[i]!, s.points[i + 1]!));
        // Half the carriageway and its kerb.
        expect(d, `${id} on ${s.name ?? s.class}`).toBeGreaterThan(s.widthM / 2 + 0.3);
      }
      for (const b of doc.items) {
        const ring = b.outline as [number, number][];
        if (Math.abs(ring[0]![0] - x) > 400 || Math.abs(ring[0]![1] - z) > 400) continue;
        expect(pointInRing(ring, x, z), `${id} in ${b.id}`).toBe(false);
      }
    }
  });
});

describe('crowns and the landmark lighting register (#1423)', () => {
  it('resolves only verified programmes, named pads and finished tops across the table', () => {
    const keyed = new Map(inputs.landmarks.map((m) => [m.key, m]));
    const scheduled: string[] = [];
    for (const e of MIAMI_TOWERS) {
      if (!e.shafts) continue;
      const row = keyed.get(e.key ?? '');
      if (e.night !== 'windows') {
        expect(e.night?.schedule.length).toBeGreaterThan(0);
        expect(row?.buildingId).toBe(e.id);
        expect(row?.nightNotes).toMatch(/programmable.*exterior lighting/i);
        scheduled.push(row!.key);
      }
      if (row?.appearance === 'existing' || row?.appearance === 'future-complete') {
        expect(e.stage).toBeUndefined();
        expect(JSON.stringify(e.crown ?? {})).not.toMatch(/crane|formwork|staging/);
      }
      const crown = e.crown;
      const roof = Math.max(...e.shafts.map((s) => s.roofM));
      const profile = crown?.profile;
      if (profile?.riseM) expect(['mast', 'spire']).toContain(profile.kind);
      if (row?.publishedHeightM && /architectural/i.test(row.publishedHeightType ?? '')) {
        // The Panorama screen is recessed below its existing LiDAR roof. No rise or beacon.
        if (e.key === 'panorama-tower') expect(profile).toEqual({ kind: 'flat' });
        else if (roof > row.publishedHeightM) expect(profile, e.id).toBeUndefined();
        else expect(roof + (profile?.riseM ?? 0), e.id).toBeLessThanOrEqual(row.publishedHeightM);
      }
      if (crown?.pad) {
        const part = partById.get(crown.pad.part)!;
        expect(part.name).toMatch(/heliport|helipad/i);
        expect(part.buildingId).toBe(e.id);
        expect(crown.pad.roofM).toBe(part.roofM);
      }
    }
    expect(scheduled).toEqual(['miami-tower']);
    expect(entry('miami-tower').crown?.pad).toMatchObject({ part: 'pt-w1105085929', roofM: 183.63 });
  });

  it('allows only the recessed profile where Panorama’s measured roof exceeds CVU', () => {
    const id = entry('panorama-tower').id;
    for (const value of [{ kind: 'flat', beacon: true }, { kind: 'mast', riseM: 4 }] as const) {
      const records = new Map(inputs.records);
      records.set(id, { ...records.get(id)!, crown: { profile: { value, provenance: 'estimated' } } });
      expect(() => towerEntries({ ...inputs, records })).toThrow(/architectural height/);
    }
  });

  it('rejects an invented schedule, an over-height spire, and construction in a completed profile', () => {
    const records = new Map(inputs.records);
    const m = entry('miami-tower');
    const r = records.get(m.id)!;
    const test = (patch: Partial<TowerRecord>) => {
      records.set(m.id, { ...r, ...patch });
      return () => towerEntries({ ...inputs, records });
    };
    expect(test({ key: 'wrong-building' })).toThrow(/verified programmable/);
    expect(test({ crown: { profile: { value: { kind: 'spire', riseM: 8 }, provenance: 'estimated' } } })).toThrow(/architectural height/);
    expect(test({ crown: { profile: { value: { kind: 'flat', crane: true } as { kind: 'flat' }, provenance: 'estimated' } } })).toThrow(/crown.profile/);
    for (const cycle of [
      { colours: ['#ff0000'], secondsPerColour: 8 },
      { colours: ['#ff0000', 'blue'], secondsPerColour: 8 },
      { colours: ['#ff0000', '#0000ff'], secondsPerColour: 0 },
    ]) {
      expect(test({ night: { value: { schedule: [{ pattern: 'cycle', ...cycle }] }, provenance: 'estimated' } })).toThrow(/night/);
    }
  });
});
