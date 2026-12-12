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

  it('excludes category placeholders and never uses photo URLs to support dimensions', () => {
    expect(joined.filter((f) => f.visualBasis === 'placeholder')).toHaveLength(27);
    expect(records.get('majestic')!.facade?.visualBasis).toBe('placeholder');
    for (const l of items) {
      expect(JSON.stringify(l), l.key).not.toMatch(/\/wiki\/Category:/i);
      const f = l.facade;
      if (!f) continue;
      for (const url of [...f.floorsSource ?? [], ...f.roofReferenceSource ?? [], ...f.sources ?? []]) {
        expect(url).toMatch(/^https:\/\//);
        expect(url).not.toMatch(/commons\.wikimedia|\|/i);
      }
    }
  });
});
