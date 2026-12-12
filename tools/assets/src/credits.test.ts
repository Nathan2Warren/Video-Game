import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCredits, CREDITS_JSON, REPO_ROOT, parseMapData, serialize } from './credits';

const data = buildCredits(REPO_ROOT);
const entries = data.groups.flatMap((g) => g.entries);

/** Model files whose name is not in CREDITS.md, with the credited title that covers each. */
const ALIASES: Record<string, string> = {
  'army-man-fitted': 'Army Man',
  chainlink_fence_tileable: 'chainlink fence',
  'cheetah-supercar': 'Cheetah',
  coral_fish: 'coral fish',
  'j-type-hangar': 'j type hanger',
  'mike-alger': 'Rigged T-Pose Human Male',
  'palma-lounge-chair': 'Mid Century Lounge Chair',
  'young-centaur-far': 'Young Centaur',
  'young-centaur': 'Young Centaur',
};

describe('credits screen data', () => {
  it('is up to date with CREDITS.md (run pnpm assets:credits)', () => {
    expect(readFileSync(CREDITS_JSON, 'utf8')).toBe(serialize(data));
  });

  it('gives every entry a title, an author, a licence and (but for the artist-supplied music) a source link', () => {
    for (const e of entries) {
      expect(e.title.trim(), JSON.stringify(e)).not.toBe('');
      expect(e.author.trim(), e.title).not.toBe('');
      expect(e.author, e.title).not.toBe('unknown');
      expect(e.license.trim(), e.title).not.toBe('');
    }
    const music = data.groups.find((g) => g.id === 'music')!;
    for (const e of entries.filter((x) => !music.entries.includes(x))) expect(e.url, e.title).toMatch(/^https?:\/\//);
  });

  it('lists no source twice', () => {
    const urls = entries.map((e) => e.url).filter(Boolean);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('credits every model file: its credit record names the file or one of its words', () => {
    const records = [readFileSync(join(REPO_ROOT, 'CREDITS.md'), 'utf8')];
    const models = join(REPO_ROOT, 'assets/models');
    const missing: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          walk(p);
          continue;
        }
        if (!name.endsWith('.glb')) continue;
        const rel = relative(models, p).replace(/\.glb$/, '');
        const base = rel.split('/').pop()!;
        const sidecar = join(dir, `${base}-credits.txt`);
        const alias = ALIASES[base];
        const inRecord = records.some((r) => r.includes(base) || r.includes(rel)) || (alias !== undefined && entries.some((e) => e.title.includes(alias)));
        // Rocketbox characters are credited as a set (assets/models/characters/SOURCES.txt, LICENSE.txt).
        if (!inRecord && !existsSync(sidecar) && !rel.startsWith('characters/')) missing.push(rel);
      }
    };
    walk(models);
    expect(missing).toEqual([]);
  });
});

describe('Miami map data credits (CREDITS.md section, #1558)', () => {
  const miami = join(REPO_ROOT, 'assets/miami');
  const bullets = parseMapData(readFileSync(join(REPO_ROOT, 'CREDITS.md'), 'utf8'));
  const group = data.groups.find((g) => g.id === 'map-data')!;
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)).map((f) => `${d.name}/${f}`) : [d.name]));
  const all = files(miami);
  const credited = new Set(bullets.flatMap((b) => b.files ?? []));
  const byUrl = new Map(bullets.map((b) => [b.url, b]));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (rel: string): Record<string, any> => JSON.parse(readFileSync(join(miami, rel), 'utf8'));

  it('is the parsed section, field for field', () => {
    expect(group.entries).toEqual(bullets);
    expect(bullets.length).toBeGreaterThan(15);
    for (const b of bullets) expect(b.url, b.title).toMatch(/^https:\/\//);
  });

  it('credits every file in assets/miami, and names no file that is not there', () => {
    expect(all.filter((f) => !credited.has(f))).toEqual([]);
    expect([...credited].filter((f) => !all.includes(f))).toEqual([]);
  });

  it('credits every source family the files name', () => {
    // water/sources.json is the per-family record: a family with a link must have that bullet, with its files.
    const families = json('water/sources.json').families as Record<string, { files: string[]; licence: string; url?: string }>;
    const URL_ALIAS: Record<string, string> = {
      'noaa-cusp': 'https://www.fisheries.noaa.gov/inport/item/60812',
      'noaa-lidar': 'https://www.fisheries.noaa.gov/inport/item/76028',
      'usda-naip': 'https://www.fsa.usda.gov/programs-and-services/aerial-photography/imagery-programs/naip-imagery/',
    };
    const FACTS = /^(Published facts|Florida public records)/;
    const missing: string[] = [];
    for (const [id, f] of Object.entries(families)) {
      const url = URL_ALIAS[id] ?? f.url;
      const bullet = FACTS.test(f.licence) || !url ? bullets.find((b) => b.title.startsWith('Published facts')) : byUrl.get(url);
      if (id === 'osm') {
        const osm = byUrl.get('https://www.openstreetmap.org/copyright');
        for (const file of f.files) if (!osm?.files?.includes(`water/${file}`)) missing.push(`${id}: ${file}`);
        continue;
      }
      if (!bullet) {
        missing.push(`${id}: no bullet for ${url}`);
        continue;
      }
      for (const file of f.files) if (!bullet.files?.includes(`water/${file}`)) missing.push(`${id}: ${file} not in "${bullet.title.slice(0, 40)}"`);
    }
    expect(missing).toEqual([]);
  });

  it('credits every licence or source a table names in its meta', () => {
    const osm = byUrl.get('https://www.openstreetmap.org/copyright')!;
    const places = byUrl.get('https://cdla.dev/permissive-2-0/')!;
    const cusp = byUrl.get('https://www.fisheries.noaa.gov/inport/item/60812')!;
    const bad: string[] = [];
    for (const f of all.filter((x) => x.endsWith('.json') && !x.startsWith('water/'))) {
      const d = json(f);
      const m = d.meta && typeof d.meta === 'object' ? d.meta : d;
      const lic = String(m.license ?? m.licence ?? '');
      const sources = Array.isArray(m.sources) ? m.sources : [];
      const texts = [lic, ...sources.map((s: { licence?: string; license?: string } | null) => String(s?.licence ?? s?.license ?? ''))];
      for (const t of texts) {
        if (/ODbL/i.test(t) && !osm.files!.includes(f)) bad.push(`${f}: ODbL, not in the OpenStreetMap bullet`);
        if (/CDLA/i.test(t) && !places.files!.includes(f)) bad.push(`${f}: CDLA, not in the Overture places bullet`);
        if (/NOAA NGS CUSP/i.test(t) && !cusp.files!.includes(f)) bad.push(`${f}: CUSP, not in the shoreline bullet`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('has no image under assets/miami (landmark photos are links only)', () => {
    expect(all.filter((f) => /\.(png|jpe?g|webp|gif|avif|tiff?|svg|ktx2)$/i.test(f))).toEqual([]);
  });
});
