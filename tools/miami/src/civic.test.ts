/**
 * Civic landmarks (#1346, tools/miami/py/codex_civic.py): footprints within 0.5 m of their OSM way, LiDAR-first heights,
 * parody names, the county rule, and photo references that never carry image bytes.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadCivic, loadLandmarks, MIAMI_DATA_DIR, type Pt } from './data';

const civic = loadCivic();
const buildings = loadBuildings();
const landmarks = loadLandmarks().items;
const byId = new Map([...buildings.items, ...buildings.parts].map((b) => [b.id, b]));
const lm = (key: string) => {
  const l = landmarks.find((x) => x.key === key);
  if (!l) throw new Error(`no landmark ${key}`);
  return l;
};
const civicKeys = civic.landmarks.map((l) => l.key as string);
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;
const segDist = ([px, pz]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
};
const ringGap = (a: Pt[], b: Pt[]): number => {
  let best = Infinity;
  for (const [p, q] of [[a, b], [b, a]] as const)
    for (const v of p) for (let i = 0; i < q.length; i++) best = Math.min(best, segDist(v, q[i]!, q[(i + 1) % q.length]!));
  return best;
};

describe('civic landmarks: the new rows', () => {
  const python = spawnSync('python3', ['-c', 'import shapely, pyproj']);
  it.skipIf(python.status !== 0)('keeps the shared facade and South Beach fields through repeated civic merges', () => {
    const result = spawnSync('python3', [join(MIAMI_DATA_DIR, '../../tools/miami/py/test_codex_civic.py')], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
  }, 30_000);

  it('adds the civic ids, Mango and Palace stay where they were', () => {
    expect(civicKeys.length).toBe(20);
    for (const k of ['kaseya-center', 'perez-art-museum', 'frost-science', 'bayside-marketplace', 'adrienne-arsht-center',
      'miami-dade-county-courthouse', 'alfred-i-dupont-building', 'olympia-theater', 'miami-beach-convention-center',
      'new-world-center', 'soundscape-park', 'miami-beach-city-hall', 'old-city-hall', 'holocaust-memorial',
      'miami-beach-botanical-garden', '1111-lincoln-road', 'miami-beach-police-hq', 'miami-beach-post-office', 'news-cafe',
      'maurice-a-ferre-park']) expect(civicKeys, k).toContain(k);
    expect(civicKeys).not.toContain('mangos');
    expect(civic.facades.map((f) => f.id)).toEqual(expect.arrayContaining(['mangos', 'palace', 'news-cafe']));
    expect(new Set(landmarks.map((l) => l.key)).size).toBe(landmarks.length);
  });

  it('merges every civic row into landmarks.json with its footprint attached and no build-time leftovers', () => {
    for (const k of civicKeys) {
      const l = lm(k) as unknown as Record<string, unknown>;
      expect(l.origin, k).toBe('codex-civic');
      expect(l.civicBuildingId, k).toBeUndefined();
      expect(l.county2015RoofPartM, k).toBeUndefined();
      if (l.buildingId) {
        expect(byId.has(l.buildingId as string), k).toBe(true);
        expect(l.siteSource, k).toBe('osm-footprint');
      }
    }
    const withBuilding = civicKeys.filter((k) => lm(k).buildingId);
    expect(withBuilding.length).toBe(15);
    // parks, the memorial, the garden and the Convention Center lie outside buildings.json: their outline ships in civic.json
    for (const k of ['soundscape-park', 'holocaust-memorial', 'miami-beach-botanical-garden', 'maurice-a-ferre-park', 'miami-beach-convention-center'])
      expect(civic.footprints.some((f) => f.landmark === k && f.outline), k).toBe(true);
  });

  it('gives every row a facade record, a LiDAR-first height and a status', () => {
    const facade = new Set(civic.facades.map((f) => f.id));
    for (const k of civicKeys) {
      expect(facade.has(k) || k === 'miami-beach-post-office', k).toBe(true);
      const l = lm(k);
      expect(l.status2026, k).toBeTruthy();
      expect(l.appearance, k).toBe('existing');
      expect(l.publishedHeightM === null || k === '1111-lincoln-road', k).toBe(true);
    }
    for (const k of civicKeys.filter((x) => lm(x).buildingId)) {
      expect(lm(k).measuredRoofM, k).toBeGreaterThan(5);
      expect(lm(k).measuredRoofM, k).toBeLessThan(120);
    }
  });
});

describe('civic facade evidence', () => {
  it('joins each facade and its site features without replacing the Post Office or nightlife records', () => {
    const expected = [...civicKeys.filter((k) => k !== 'miami-beach-post-office'), 'mangos', 'palace'];
    expect(civic.facades.map((f) => f.id).sort()).toEqual(expected.sort());
    for (const f of civic.facades) {
      expect(f.colours.length, f.id).toBeGreaterThanOrEqual(2);
      expect(f.signatureFeatures, f.id).toBeTruthy();
      expect(f.sources.visual?.length, f.id).toBeGreaterThan(0);
      expect(f.appearanceBasis, f.id).toBe('estimated');
      if (f.status2026 !== 'unverified') expect(f.statusBasis, f.id).toBe('published');
      if (f.groundFloorUse) expect(f.groundFloorBasis, f.id).toBe('published');
      if (f.id === 'mangos' || f.id === 'palace') continue;
      const row = lm(f.id);
      expect(row.signatureFeatures, f.id).toBe(f.signatureFeatures);
      expect(row.visualRequirements, f.id).toBeTruthy();
      expect(row.siteFeatures, f.id).toEqual(civic.siteFeatures.filter((s) => s.landmark === f.id).map((s) => s.id));
    }
    expect(lm('miami-beach-post-office').buildingId).toBe('sb-w316984493');
    expect(lm('perez-art-museum').partId).toBe('pt-w484587327');
    expect(lm('frost-science').partId).toBe('pt-w484587349');
    expect(lm('olympia-theater').buildingIds).toContain('dt-w467892175');
    expect(lm('kaseya-center').buildingIds).toEqual(['dt-w128452681', 'dt-w128452685', 'dt-w741593660']);
  });

  it('keeps the v4 ranges, measurement scope and non-applicable podiums separate from missing data', () => {
    const facade = (key: string) => civic.facades.find((f) => f.id === key)!;
    expect(facade('new-world-center').floorToFloor).toEqual({
      minM: 4.2, maxM: 5.1, uncertaintyM: 0.6, basis: 'estimated', notes: expect.stringContaining('south office'),
    });
    expect(facade('1111-lincoln-road').floorToFloor).toEqual({
      minM: 2.6, maxM: 7.5, uncertaintyM: 0.4, basis: 'estimated', notes: expect.stringContaining('west section'),
    });
    expect(facade('adrienne-arsht-center').floorToFloor?.basis).toBe('unknown');
    expect(facade('adrienne-arsht-center').podium?.notes).toContain('Knight');
    expect(facade('palace').podium?.notes).toContain('excludes the taller');
    expect(facade('kaseya-center').podium?.notes).toContain('West approach');
    expect(facade('miami-dade-county-courthouse')).not.toHaveProperty('statusBasis');
    expect(facade('old-city-hall')).not.toHaveProperty('floorsBasis');
    expect(civic.facades.filter((f) => f.podium?.basis === 'not_applicable')).toHaveLength(11);
    for (const f of civic.facades) {
      if (f.podium?.basis === 'not_applicable') {
        expect(f.podium.m).toBeUndefined();
        expect(f.gaps).toBeUndefined();
      } else {
        expect(f.podium?.m, f.id).toBeGreaterThan(0);
        expect(f.sources.podium_height?.length, f.id).toBeGreaterThan(0);
      }
    }
  });
});

describe('civic footprints (OSM ways)', () => {
  it('sits every attached footprint within 0.5 m of its buildings.json outline, roof within 0.5 m', () => {
    const attached = civic.footprints.filter((f) => f.inBuildings);
    expect(attached.length).toBe(33);
    for (const f of attached) {
      expect(byId.get(f.buildingId!)?.osm, f.landmark).toBe(f.osm);
      expect(f.deviationM!, `${f.landmark} ${f.osm}`).toBeLessThanOrEqual(0.5);
      const b = byId.get(f.buildingId!)!;
      if (f.roofM !== undefined && b.roofM !== undefined && 'roofSource' in b && b.roofSource === 'lidar-2021')
        expect(Math.abs(b.roofM - f.roofM), `${f.landmark} ${f.osm}`).toBeLessThanOrEqual(0.5);
    }
  });

  it('ships the outline of every OSM way that buildings.json does not hold, wound like buildings.json', () => {
    const loose = civic.footprints.filter((f) => !f.inBuildings);
    expect(loose.length).toBe(9);
    for (const f of loose) {
      expect(f.outline!.length, f.osm).toBeGreaterThanOrEqual(3);
      expect(signedArea(f.outline!), f.osm).toBeLessThan(0);
    }
  });

  it('keeps the 15 m gap between the Police HQ and Old City Hall as mapped', () => {
    const hq = byId.get('sb-w435512779')!;
    const old = byId.get('sb-w436108380')!;
    expect(ringGap(hq.outline, old.outline)).toBeGreaterThan(14.8);
    expect(ringGap(hq.outline, old.outline)).toBeLessThan(15.8);
    expect(civic.siteFeatures.some((s) => s.id === 'hq-old-city-hall-gap')).toBe(true);
  });
});

describe('civic heights: LiDAR first', () => {
  it('keeps the courthouse roof at the LiDAR value, the crown apex flagged and the county figure out', () => {
    const l = lm('miami-dade-county-courthouse');
    expect(Math.abs((byId.get(l.buildingId!)!.roofM ?? 0) - 89.45)).toBeLessThanOrEqual(0.5);
    expect(l.measuredRoofM).toBe(87.5);
    expect(civic.facades.find((f) => f.id === l.key)?.roofReference).toMatchObject({ m: 87.5, type: 'upper_parapet_below_ziggurat' });
    expect(l.publishedHeightM).toBeNull();
    expect(l.crownApexM).toBe(102.4);
    const note = civic.heightNotes[0]!;
    expect(note.lidarRoofP90M).toBe(89.45);
    expect(note.crownApexM).toBe(102.4);
    expect(note.publishedFigureM).toBeNull();
  });

  it('keeps the Palace street frontage separate from the taller roof and the Congress', () => {
    const palace = lm('palace');
    expect(palace.buildingId).toBe('sb-w380875535');
    expect(palace.buildingId).not.toBe(lm('congress').buildingId);
    expect(civic.facades.find((f) => f.id === palace.key)).toMatchObject({
      podium: { m: 5.49, basis: 'published' },
      roofReference: { m: 19.96, type: 'lidar_combined_roof_p90' },
    });
  });

  it('ships the Lincoln Road city figure only as a comparison next to the LiDAR roof', () => {
    const l = lm('1111-lincoln-road');
    expect(l.publishedHeightM).toBe(37.8);
    expect(Math.abs(l.measuredRoofM! - 38.37)).toBeLessThan(0.01);
  });
});

describe('civic names', () => {
  it('gives brands a parody from the one table and keeps public places real', () => {
    expect(lm('kaseya-center').gameName).toBe('Kasaya Center');
    expect(lm('bayside-marketplace').gameName).toBe('Baysight Marketplace');
    expect(lm('news-cafe').realName).toBe('News Cafe');
    expect(lm('news-cafe').gameName).toBe('Views Cafe');
    expect(lm('news-cafe').buildingId).toBe('sb-w380861924');
    for (const k of ['kaseya-center', 'bayside-marketplace', 'news-cafe']) expect(lm(k).gameName).not.toBe(lm(k).realName);
    for (const k of civicKeys.filter((x) => !['kaseya-center', 'bayside-marketplace', 'news-cafe'].includes(x)))
      expect(lm(k).gameName, k).toBe(lm(k).realName);
    expect(lm('mangos').gameName).toBe('Mangle’s Tropical Café'.replace('’', "'"));
    expect(lm('palace').gameName).toBe('The Palais');
  });
});

describe('civic data rights', () => {
  const text = readFileSync(join(MIAMI_DATA_DIR, 'civic.json'), 'utf8');

  it('carries no county markers: no county GIS or document URLs, no county field names, none of the dropped figures', () => {
    expect(text).not.toMatch(/miamidade|miami-dade\.gov|mdc\.|gis-mdc|arcgis\.com|services1?\.arcgis|opendata\.arcgis/i);
    expect(text).not.toMatch(/county[ _-]?(gis|gdb|parquet|layer|footprint|building)|county_?2d|county_?3d|county2015|county_folio/i);
    expect(text).not.toMatch(/"[^"]*(county|footprint_?id|objectid|ubid|folio|globalid)[^"]*":/i);
    expect(text).not.toContain('110.03');
  });

  it('counts what it dropped', () => {
    const rej = civic.meta.rejected as { droppedValues: number; values: { landmark: string; field: string; value?: unknown }[]; droppedRows: number };
    expect(rej.droppedValues).toBe(rej.values.length);
    expect(rej.droppedValues).toBeGreaterThanOrEqual(1);
    expect(rej.values.some((v) => v.landmark === 'miami-dade-county-courthouse' && v.field === 'published_height_m')).toBe(true);
    for (const v of rej.values) expect(v.value).toBeUndefined();
  });

  it('stays small', () => {
    expect(Buffer.byteLength(text)).toBeLessThan(1_000_000);
  });
});

describe('civic photo references', () => {
  it('recounts unique photos by site and view without the redundant 5a gap file or non-photo references', () => {
    expect(civic.meta).not.toHaveProperty(['sources', 'tables', 'photos/landmark-photo-gap-additions.csv']);
    const seen = new Set<string>();
    const coverage = new Map<string, Record<string, number>>();
    for (const p of civic.photos) {
      if (p.kind !== 'photo') continue;
      const key = p.landmark + ' ' + p.url;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      const views = coverage.get(p.landmark) ?? {};
      views[p.view] = (views[p.view] ?? 0) + 1;
      coverage.set(p.landmark, views);
    }
    const rows = [...coverage].map(([landmark, views]) => ({ landmark, views }));
    expect(civic.meta).toHaveProperty('photoCoverage', rows);
  });

  const licence = /^(CC0 1\.0|Public domain|CC BY(-SA)? \d\.\d)$/;
  it('counts site views after filtering and keeps the review restrictions on their original links', () => {
    const exterior = civic.photos.filter((p) => p.kind === 'photo' && p.scope === 'site' && p.quality !== 'not-a-photo');
    const supplement = 'docs/miami/civic/photos/ac4-supplement.csv';
    const original = exterior.filter((p) => p.register !== supplement);
    expect(original).toHaveLength(62);
    expect(civic.photos.filter((p) => p.scope === 'interior')).toHaveLength(9);
    expect(original.filter((p) => p.landmark === 'mangos').map((p) => p.year).sort()).toEqual([2007, 2023]);
    expect(exterior.some((p) => p.flags.includes('interior-only'))).toBe(false);
    expect(exterior.find((p) => p.view === 'south-side-perpendicular')?.flags).not.toContain('distant');
    expect(original.filter((p) => p.landmark === 'frost-science').map((p) => p.view)).toEqual(['front', 'side']);
    for (const f of civic.facades) {
      const refs = exterior.filter((p) => p.landmark === f.id);
      expect(f.sitePhotoCount, f.id).toBe(new Set(refs.map((p) => p.url)).size);
    }
    for (const p of exterior) {
      expect(p.metadataBasis, p.url).toBe('published');
      expect(p.viewBasis, p.url).toMatch(/^(published|estimated)$/);
      if (p.register !== supplement) {
        expect(p.verifiedDate, p.url).toBe('2026-12-11');
        continue;
      }
      expect(p.sourceDate, p.url).toMatch(new RegExp('^' + p.year + '-[0-9]{2}-[0-9]{2}$'));
      expect(p.verifiedDate, p.url).toBe('2026-12-17');
      expect(p.notes, p.url).toBeTruthy();
      expect(p.attribution, p.url).toBeTruthy();
      expect(p.licenceUrl, p.url).toMatch(/^https:\/\/creativecommons\.org\//);
      expect(p.use, p.url).toBe(p.people ? 'link-only' : 'reference-only');
    }
    expect(exterior.find((p) => p.view === 'night-bayside-stair')).toMatchObject({
      landmark: 'perez-art-museum', use: 'link-only', people: 'foreground visitors',
    });
    expect(original.filter((p) => p.use === 'reference-only').map((p) => p.landmark))
      .toEqual(['miami-beach-city-hall', 'miami-beach-police-hq']);
  });

  it('has three distinct site photographs per footprint even without the two 7a panoramas', () => {
    const sites = new Set(civic.footprints.map((fp) => fp.landmark));
    expect(sites.size).toBe(22);
    for (const key of sites) {
      const refs = civic.photos.filter((p) => p.landmark === key && p.kind === 'photo' && p.scope === 'site'
        && p.quality !== 'not-a-photo');
      const pages = refs.filter((p) => /^https:\/\/(commons\.wikimedia\.org|www\.flickr\.com)\//.test(p.url));
      expect(new Set(pages.map((p) => p.url)).size, key).toBeGreaterThanOrEqual(3);
      expect(pages.some((p) => p.view === 'side' || p.view === 'corner'), key).toBe(true);
      expect(pages.some((p) => p.view === 'front'), key).toBe(true);
    }
    for (const [key, view, year] of [
      ['1111-lincoln-road', 'corner', 2019], ['miami-beach-botanical-garden', 'front', 2014],
      ['miami-beach-city-hall', 'front', 2009], ['miami-beach-city-hall', 'night', 2009],
      ['miami-beach-city-hall', 'side', 2009], ['miami-beach-city-hall', 'corner', 2026],
      ['miami-beach-post-office', 'front', 2025], ['soundscape-park', 'side', 2015],
      ['holocaust-memorial', 'front', 2023], ['frost-science', 'corner', 2017], ['frost-science', 'aerial', 2024],
      ['miami-dade-county-courthouse', 'night', 2020], ['miami-dade-county-courthouse', 'aerial', 2014],
      ['mangos', 'front', 2025], ['mangos', 'corner', 2011], ['mangos', 'night', 2011],
      ['miami-beach-post-office', 'side', 2010], ['palace', 'front', 2025], ['palace', 'night', 2026],
    ] as const) {
      expect(civic.photos).toContainEqual(expect.objectContaining({ landmark: key, scope: 'site', view, year }));
    }
  });

  it('are references only: https URLs, open licences, an author, no image bytes', () => {
    expect(civic.photos.length).toBeGreaterThan(60);
    for (const p of civic.photos) {
      expect(p.url, p.url).toMatch(/^https:\/\//);
      expect(p.url).not.toMatch(/^data:/);
      expect(p.licence, p.url).toMatch(licence);
      expect(p.author, p.url).toBeTruthy();
    }
    expect(readFileSync(join(MIAMI_DATA_DIR, 'civic.json'), 'utf8')).not.toMatch(/data:image|base64,/);
  });

  it('flags NOAA tiles and renderings as not-a-photo, and nothing else as one', () => {
    const tiles = civic.photos.filter((p) => /blob\.core\.windows\.net|\.tif($|\?)/i.test(p.url));
    expect(tiles.length).toBe(21);
    for (const p of tiles) expect(p.quality, p.url).toBe('not-a-photo');
    for (const p of civic.photos.filter((x) => x.kind !== 'photo')) expect(p.quality, p.url).toBe('not-a-photo');
    for (const p of civic.photos.filter((x) => x.kind === 'photo')) expect(p.quality, p.url).not.toBe('not-a-photo');
  });

  it('lists only Commons file pages on the landmark rows', () => {
    for (const k of civicKeys) for (const { url } of lm(k).photos) expect(url, k).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  });
});

describe('civic controls and tickets', () => {
  it('keeps the 6a and 7a controls tied to the right locations and preserves measurement limits', () => {
    expect(civic).toMatchObject({
      projectionControls: expect.arrayContaining([
        expect.objectContaining({ id: 'mbcc-east-entry-fin-cantilever', depthM: 11.58, basis: 'published' }),
        expect.objectContaining({ id: 'mbcc-west-lobby-canopy-drawing-max', depthM: 11, uncertaintyM: 0.5, basis: 'estimated' }),
      ]),
      siteControls: expect.arrayContaining([
        expect.objectContaining({ landmark: 'holocaust-memorial', control: 'Column spacing', basis: 'unresolved' }),
        expect.objectContaining({ landmark: 'frost-science', control: 'Oculus horizontal center', allowanceM: 3.5 }),
      ]),
      facadeRhythm: expect.arrayContaining([
        expect.objectContaining({ landmark: 'miami-beach-police-hq', intervals: 9, spacingM: 1.23, allowanceM: 0.2 }),
      ]),
    });
    for (const [ticket, field, landmark] of [
      [1432, 'projectionControls', 'miami-beach-convention-center'],
      [1433, 'floorIntervals', 'new-world-center'],
      [1592, 'siteControls', 'holocaust-memorial'],
      [1593, 'siteFeatures', 'miami-beach-botanical-garden'],
      [1435, 'floorIntervals', '1111-lincoln-road'],
      [1273, 'facadeRhythm', 'miami-beach-police-hq'],
      [1475, 'siteControls', 'frost-science'],
    ] as const) {
      const t = civic.tickets.find((row) => row.ticket === ticket)!;
      expect(t.landmarks).toContain(landmark);
      expect(lm(landmark).ticket).toBe(ticket);
      expect(t.fields.some((f) => f.startsWith(field)), t.title).toBe(true);
      expect(civic).toHaveProperty(field, expect.arrayContaining([expect.objectContaining({ landmark })]));
    }
  });

  it('records the verified views without treating a link-only night reference as a complete museum set', () => {
    for (const [ticket, landmark, view, year] of [
      [1434, 'miami-beach-city-hall', 'front-panorama', 2015],
      [1273, 'miami-beach-police-hq', 'south-side-perpendicular', 2015],
      [1273, 'miami-beach-police-hq', 'night', 2014],
      [1475, 'perez-art-museum', 'night-bayside-stair', 2015],
    ] as const) {
      expect(civic.photos).toContainEqual(expect.objectContaining({ landmark, kind: 'photo', view, year }));
      const t = civic.tickets.find((row) => row.ticket === ticket)!;
      expect(t.status).toBe('partial');
      expect(t.gaps.join(' ')).not.toMatch(/no open-licence ground photo|no side or night photo|no night photos/);
    }
    expect(civic.tickets.find((t) => t.ticket === 1475)!.gaps.join(' ')).toMatch(/night views/);
  });

  it('has the Convention Center fin module and 1111 Lincoln Road decks', () => {
    const fin = civic.finControls.find((c) => c.id === 'mbcc-fin-system')!;
    expect(fin.finSpacingM).toBe(1.8288);
    expect(fin.finLeanNorthDeg).toBe(30);
    expect(civic.canopyControls.length).toBe(2);
    expect(civic.deckElevations.length).toBe(9);
  });

  it('gives every build ticket real landmarks and a ready or partial verdict', () => {
    const tickets = civic.tickets.map((t) => t.ticket);
    for (const n of [1432, 1433, 1434, 1435, 1474, 1475, 1476, 1477, 1478, 1244, 1273]) expect(tickets).toContain(n);
    for (const t of civic.tickets) for (const k of t.landmarks) expect(landmarks.some((l) => l.key === k), `${t.ticket} ${k}`).toBe(true);
    const sites = new Set(civic.siteFeatures.map((s) => s.id));
    expect(sites.size).toBe(civic.siteFeatures.length);
  });
});
