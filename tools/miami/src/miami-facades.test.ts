import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadLandmarks, MIAMI_DATA_DIR } from './data';

const { items, meta } = loadLandmarks();
const records = new Map(items.map((l) => [l.key, l]));
const joined = items.flatMap((l) => l.facade ? [l.facade] : []);
const root = join(MIAMI_DATA_DIR, '../..');
const register = readFileSync(join(root, 'docs/miami/approximations.md'), 'utf8').split('<!-- facades-1332 -->')[1]!.split('<!-- /facades-1332 -->')[0]!;

// Both v3 files have a plain ASCII key in column 1 and one record per line.
function keys(name: string): string[] {
  return readFileSync(join(root, 'docs/miami-recreation/handoff-2/facades', name), 'utf8')
    .trimEnd().split(/\r?\n/).slice(1).map((line) => line.slice(0, line.indexOf(',')));
}

describe('Miami handoff-2 facade records (#1332)', () => {
  it('joins every v3 key once, including the later South Beach and civic rows', () => {
    const facades = keys('landmark-facades-v3.csv');
    const photos = keys('landmark-photos-v3.csv');
    expect(facades).toHaveLength(118);
    expect(photos).toHaveLength(159);
    expect(new Set(photos).size).toBe(77);
    expect(photos.filter((k) => !records.get(k)?.facade)).toEqual([]);
    expect(items.filter((l) => l.facade).map((l) => l.key).sort()).toEqual(facades.sort());
    for (const l of items) if (!facades.includes(l.key)) expect(l.facade, l.key).toBeNull();
    expect(JSON.stringify(meta)).toContain('landmark-facades-v3.csv @ def08960cf98597108df51dc5e6b8f9cfb865a74');
    expect(statSync(join(MIAMI_DATA_DIR, 'landmarks.json')).size).toBeLessThan(600_000);
  });

  it('preserves gaps and labels each estimate and illustrative palette in the register', () => {
    expect(joined.filter((f) => f.floors === null)).toHaveLength(9);
    expect(joined.filter((f) => f.floorToFloorM === null)).toHaveLength(24);
    expect(joined.filter((f) => f.podiumHeightM === null)).toHaveLength(109);
    expect(joined.filter((f) => f.coloursHex === null)).toHaveLength(33);
    expect(joined.filter((f) => f.roofReferenceM === null)).toHaveLength(17);
    for (const { key, facade: f } of items) {
      if (!f) continue;
      for (const n of [f.floors, f.floorToFloorM, f.podiumHeightM, f.roofReferenceM]) {
        if (n !== null) expect(n, key).toBeGreaterThan(0);
      }
      expect(f.floorToFloorBasis).toBe(f.floorToFloorM === null ? null : 'estimated');
      expect(f.podiumBasis).toBe(f.podiumHeightM === null ? null : 'estimated');
      expect(f.coloursBasis).toBe(f.coloursHex ? 'illustrative' : null);
      for (const colour of f.coloursHex ?? []) expect(colour).toMatch(/^#[0-9A-F]{6}$/i);
      if (f.floorToFloorM || f.podiumHeightM || f.coloursHex) {
        const estimated = f.floorsBasis === 'estimated' ? f.floors : '';
        expect(register.includes(`| ${key} | ${estimated} | ${f.floorToFloorM ?? ''} | ${f.podiumHeightM ?? ''} | ${f.coloursHex?.join(' ') ?? ''} |`), key).toBe(true);
      }
    }
  });

  it('keeps published tops, plans and measured roofs separate, without replacing a more precise value', () => {
    const roofs = new Map(loadBuildings().items.map((b) => [b.id, b.roofM]));
    const measured = items.filter((l) => l.roofSource === 'lidar-2021 (handoff-2)');
    expect(measured).toHaveLength(13);
    for (const l of measured) {
      expect(l.measuredRoofM, l.key).toBe(roofs.get(l.buildingId!));
      expect(l.measuredRoofYear).toBe(2021);
    }
    for (const l of items) {
      const f = l.facade;
      if (!f?.roofReferenceType) continue;
      const roof = { roof_above_ground: l.measuredRoofM, published_architectural_top: l.publishedHeightM, planned_architectural_top: l.plannedHeightM }[f.roofReferenceType];
      expect(roof, l.key).not.toBeNull();
      if (Math.abs(roof! - f.roofReferenceM!) > 0.5) expect(register).toContain(`| ${roof} | ${f.roofReferenceM} |`);
    }
    expect(records.get('clevelander')).toMatchObject({ measuredRoofM: 20.53, facade: { roofReferenceM: 20.68 } });
    expect(records.get('four-seasons')).toMatchObject({ measuredRoofM: 236.735, publishedHeightM: 240.41 });
    expect(records.get('okan-tower')).toMatchObject({ plannedHeightM: 275.23, publishedHeightM: null, measuredRoofM: null });
  });

  it('keeps proposals independent of observations and existing appearance decisions', () => {
    expect(records.get('santander-tower')).toMatchObject({ appearanceProposal: 'undecided', appearance: 'omit', status2026: 'under_construction' });
    expect(records.get('cipriani')).toMatchObject({ appearanceProposal: 'future_complete', appearance: 'future-complete', status2026: 'structurally_topped_out' });
    expect(records.get('miami-beach-post-office')).toMatchObject({ appearanceProposal: null, status2026: 'operating' });
    for (const l of items.filter((x) => x.appearanceProposal)) {
      expect(l.statusSources.length, l.key).toBeGreaterThan(0);
      expect(l.status2026).not.toBe(l.appearanceProposal);
      expect(l.status2026).not.toBe(l.appearance);
      if (l.status2026 !== 'completed') expect(l.yearBuilt).toBeNull();
    }
  });

  it('preserves licensed Commons credits, audit exclusions and all 159 packet rows', () => {
    const packet = items.flatMap((l) => l.facade ? l.photos.map(() => l.key) : []);
    expect(packet.sort()).toEqual(keys('landmark-photos-v3.csv').sort());
    const photos = items.flatMap((l) => l.facade ? l.photos : []);
    expect(photos.filter((p) => !p.usable)).toHaveLength(4);
    expect(photos.filter((p) => p.attributionBasis === 'commons')).toHaveLength(8);
    expect(photos.filter((p) => p.viewBasis === 'estimated-from-title')).toHaveLength(2);
    expect(photos.filter((p) => p.view === 'unlabelled')).toHaveLength(93);
    for (const p of items.flatMap((l) => l.photos)) {
      expect(p.url).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#\s]+$/);
      expect(p.licence, p.url).toMatch(/^(CC0|Public domain|CC BY(-SA)? (1\.0|2\.0|2\.5|3\.0|4\.0))$/);
      if (p.licence !== 'Public domain') expect(p.licenceUrl, p.url).toMatch(/^https:\/\/creativecommons\.org\//);
      expect(p.artist.trim(), p.url).toBeTruthy();
      expect(p.attribution.trim(), p.url).toBeTruthy();
      expect(p.view && p.stage && p.stageBasis, p.url).toBeTruthy();
      if (p.flags.includes('subject-mismatch') || p.flags.includes('not-a-photo')) expect(p.usable).toBe(false);
    }
  });

  it('distinguishes dates, construction, renovation and dusk from ordinary finished views', () => {
    const photos = items.flatMap((l) => l.facade ? l.photos : []);
    const undated = photos.filter((p) => p.year === null);
    expect(undated.map((p) => p.url.split('File:')[1]).sort()).toEqual([
      'Delano_Hotel_-_Miami.JPG', 'Jade-at-Brickell-Bay.jpg', 'Marlin_Hotel_Art_Deco.jpg',
    ]);
    for (const p of undated) expect(p.stage).toBe('unknown');
    for (const k of ['cipriani', 'waldorf-astoria', 'aston-martin-residences']) {
      expect(records.get(k)!.photos.map((p) => p.stage)).toContain('construction');
    }
    expect(records.get('delano')!.photos.find((p) => p.view === 'front')!.stage).toBe('construction');
    expect(records.get('infinity-at-brickell')!.photos.find((p) => p.view === 'night')).toMatchObject({
      stage: 'dusk', attribution: 'Jedi94 at English Wikipedia', flags: ['view-mismatch'],
    });
    for (const l of items) {
      if (l.appearance) expect(l.status2026).not.toBe(l.appearance);
      if (l.kind === 'tower' && l.status2026 !== 'completed') expect(l.yearBuilt).toBeNull();
      for (const p of l.photos) {
        if (p.usable && p.year && l.yearBuilt && p.year < l.yearBuilt) expect(p.stage, l.key).toBe('construction');
      }
    }
  });

  it('links named shafts separately from podiums and accounts for every roof at or above 150 m', () => {
    const buildings = loadBuildings().items;
    const byId = new Map(buildings.map((b) => [b.id, b]));
    expect(records.get('icon-brickell-viceroy')).toMatchObject({
      buildingId: 'bk-w296968437', podiumIds: ['bk-w300220079'], measuredRoofM: 165.39,
    });
    expect(records.get('plaza-on-brickell-tower-ii')).toMatchObject({
      buildingId: 'bk-w300211767', podiumIds: ['bk-w300211768'], measuredRoofM: 138.48,
    });
    for (const l of items) {
      const b = byId.get(l.buildingId!);
      if (b?.roofSource === 'lidar-2021') expect(l.measuredRoofM, l.key).toBeGreaterThan(0);
      if (l.roofSource === 'lidar-2021 (footprint)') {
        expect(b, l.key).toMatchObject({ roofSource: 'lidar-2021', roofM: l.measuredRoofM });
        expect(l.measuredRoofYear).toBe(2021);
      }
    }
    const primary = new Set(items.map((l) => l.buildingId));
    const tall = buildings.filter((b) => !primary.has(b.id) && Math.max(b.roofM, b.roofTopM ?? 0) >= 150);
    const lines = register.split('\n').filter((line) => line.startsWith('| [') && line.includes('openstreetmap.org/'));
    expect(lines).toHaveLength(tall.length);
    for (const b of tall) {
      const line = lines.find((s) => s.startsWith('| [' + b.id + ']'));
      expect(line, b.id).toBeDefined();
      const [, , roof, top, source, reason] = line!.split('|').map((s) => s.trim());
      expect(Number(roof), b.id).toBe(b.roofM);
      expect(top ? Number(top) : undefined, b.id).toBe(b.roofTopM);
      expect(source, b.id).toBe(b.roofSource);
      expect(reason, b.id).toBeTruthy();
    }
  });

  it('excludes category placeholders and never uses photo URLs to support dimensions', () => {
    expect(joined.filter((f) => f.visualBasis === 'placeholder')).toHaveLength(27);
    expect(records.get('majestic')!.facade?.visualBasis).toBe('placeholder');
    for (const l of items) {
      expect(JSON.stringify(l), l.key).not.toMatch(/\/wiki\/Category:/i);
      expect(l.roofSource ?? '', l.key).not.toMatch(/commons\.wikimedia/i);
      const f = l.facade;
      if (!f) continue;
      for (const url of [...f.floorsSource ?? [], ...f.roofReferenceSource ?? [], ...f.sources ?? []]) {
        expect(url).toMatch(/^https:\/\//);
        expect(url).not.toMatch(/commons\.wikimedia|\|/i);
      }
    }
  });
});
