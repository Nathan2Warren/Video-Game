import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTowerEntry, checkTowerRecord, type TowerEntry } from '../../../packages/shared/src/world/miami/tower-record.ts';
import { SAIL_FILE, sailProfileText } from './sail-profile.ts';
import { loadTowerRecords, TOWER_TABLE_FILE } from './towers.ts';

const entries: TowerEntry[] = JSON.parse(readFileSync(TOWER_TABLE_FILE, 'utf8')).towers;
const entry = entries.find((t) => t.id === 'dt-w995059087')!;

describe('tower table to shared sail dimensions', () => {
  it('reproduces exactly the geometry shipped to prediction, without the name and presentation data', () => {
    const text = sailProfileText(entries);
    expect(text).toEqual(readFileSync(SAIL_FILE, 'utf8'));
    expect(text).not.toMatch(/colour|provenance|aston|martin/i);
    expect(() => sailProfileText([])).toThrow();
    expect(() => sailProfileText([entry, entry])).toThrow();
  });

  it('rejects unpaired setbacks, reversing or crossed tips, missing provenance and invalid trim', () => {
    const data = new Map([[entry.id, new Set<string>()]]);
    const record = loadTowerRecords().get(entry.id)!;
    expect(checkTowerRecord(record, data)).toEqual([]);
    const { value } = record.shaft!.loft!;
    for (const bad of [
      { ...value, outline: [] }, { ...value, anotherField: 0 }, { ...value, insetM: NaN },
      { ...value, wave: { pitchM: 0, rangeM: 0 } }, { ...value, wave: { pitchM: 9, rangeM: 6 } },
      { ...value, frame: { ...value.frame, colour: '#00g' } },
      { ...value, profile: value.profile.filter((p) => p.side !== 'above') },
      { ...value, profile: value.profile.map((p) => p.k === 44 ? { ...p, east: 1 } : p) },
      { ...value, profile: value.profile.map((p) => p.k === 62 ? { ...p, east: 0.1 } : p) },
    ]) {
      const copy = structuredClone(record);
      copy.shaft!.loft!.value = bad;
      expect(checkTowerRecord(copy, data).join()).toContain('shaft.loft');
    }
    const copy = structuredClone(entry);
    copy.shafts![0]!.floors--;
    expect(checkTowerEntry(copy).join()).toContain('loft');
    const noSource = structuredClone(entry);
    delete noSource.shafts![0]!.loftProvenance;
    expect(checkTowerEntry(noSource).join()).toContain('loft');
  });
});
