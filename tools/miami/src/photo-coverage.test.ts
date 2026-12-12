import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { photoCoverage, readPhotos, renderCoverage, REPORT } from './photo-coverage';

const inputs = readPhotos();
const { rows, conflicts } = photoCoverage(inputs);
const byKey = (key: string) => rows.find((row) => row.key === key)!;

describe('Miami photo evidence (#1345)', () => {
  it('keeps the report in sync with all three registers', () => {
    expect(readFileSync(REPORT, 'utf8')).toBe(renderCoverage(inputs));
    expect(rows).toHaveLength(inputs.landmarks.length - 1);
    expect(byKey('brickell-city-centre-north-squared')).toBeUndefined();
    expect(byKey('santander-tower')).toBeDefined();
    expect(byKey('news-cafe').total).toBe(0);
  });

  it('separates subject audits from candidate links and never promotes visual fallbacks', () => {
    expect(byKey('baccarat')).toMatchObject({ strong: 1, candidates: 0, night: 0 });
    expect(byKey('miami-tower').night).toBe(2);
    expect(byKey('lifeguard-5th').recent).toBe(0);
    expect(byKey('lifeguard-6th').recent).toBe(1);
    expect(byKey('e11even-beyond')).toMatchObject({ checked: 0, dates: ['2025-07-12'] });
    expect(byKey('lofty-brickell').dates).toEqual(['2025-08-02', '2026-02-21']);
  });

  it('holds every use of a disputed credit, even where the collapsed author matches one record', () => {
    expect(conflicts.get('p-1e83be6355')?.sort()).toEqual(['1428-brickell', 'cipriani']);
    expect(byKey('cipriani').dates).toEqual([]);
    const data = readPhotos();
    for (const entry of Object.values(data.register)) {
      for (const p of entry.photos) if (p.id === 'p-980fd39815') p.author = data.credits[p.id]!.author;
    }
    // The shared museum photo still has two incompatible capture years.
    expect(photoCoverage(data).conflicts.get('p-980fd39815')?.sort()).toEqual(['marquis', 'one-thousand-museum', 'ten-museum-park']);
  });

  it.each([
    ['https://commons.wikimedia.org/wiki/Category:Miami', 'CC0-1.0'],
    ['https://commons.wikimedia.org.example.com/wiki/File:Miami.jpg', 'CC0-1.0'],
    ['https://www.flickr.com/photos/example/albums/123/', 'CC-BY-2.0'],
    ['https://www.flickr.com/photos/example/123/', 'CC-BY-ND-4.0'],
    ['https://www.flickr.com/photos/example/123/', 'CC-BY-NC-SA-4.0'],
  ])('rejects out-of-scope sources and licences even with matching credits (%s, %s)', (url, license) => {
    const data = readPhotos();
    const photo = data.register['lifeguard-6th']!.photos.find((p) => p.strong)!;
    Object.assign(photo, { url, license });
    Object.assign(data.credits[photo.id]!, { source: url, license });
    expect(photoCoverage(data).rows.find((r) => r.key === 'lifeguard-6th')!.recent).toBe(0);
  });

  it('fails on orphaned keys, duplicate photos and photos attached to North Squared', () => {
    const data = readPhotos();
    const photos = data.register['miami-tower']!.photos;
    data.register['brickell-city-centre-north-squared']!.photos.push(photos[0]!);
    expect(() => photoCoverage(data)).toThrow('North Squared');
    data.register['brickell-city-centre-north-squared']!.photos.pop();
    photos.push(photos[0]!);
    expect(() => photoCoverage(data)).toThrow('Duplicate photo in miami-tower');
    delete data.register['miami-tower'];
    expect(() => photoCoverage(data)).toThrow('exactly one');
  });
});
