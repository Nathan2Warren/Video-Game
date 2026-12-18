import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLACE_TEXT } from '../../../packages/shared/src/net/session-codec';
import { CITY_WITH_BASE } from '../../../packages/shared/src/world/military';
import { mapPois } from '../../../packages/shared/src/world/map';
import { PLACES, placeStart } from '../../../packages/shared/src/world/places';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_LISTED_PLACES, MIAMI_PLACE_ROWS, miamiListedPois } from '../../../packages/shared/src/world/miami/place-list';
import { MIAMI_DATA_DIR, readLocal } from './data';
import { NO_LAND_YET, PLACE_LIST_FILE, placeListText, placeRows, RENAMED, Walkable } from './place-list';

interface Landmark { key: string; kind: string; realName: string; gameName: string | null; gameNamePending: string | null; nameRule?: string; site: [number, number] | null; buildingId?: string | null; hostLandmark?: string | null }
interface Venue { key: string; realName: string; gameName: string; placement: string }

const landmarks = readLocal<{ items: Landmark[] }>('landmarks.json').items;
const venues = readLocal<{ items: Venue[] }>('nightlife.json').items;
const REPO = resolve(MIAMI_DATA_DIR, '../..');
const walk = new Walkable();
const rows = placeRows(walk);
const pins = miamiListedPois(CITY_WITH_BASE);
const everyPlace = [...PLACES, ...MIAMI_LISTED_PLACES];

/** One venue's parts may share its parody name (written down, #1515 AC4): the Clevelander's pool bar is the hotel's. */
const SHARED_NAMES: readonly (readonly string[])[] = [['clevelander', 'clevelander-beach-club']];
/** Business names in the marina and island-sight data, which the generator renames (RENAMED). */
const BUSINESSES = ['EPIC', 'Vice City', 'Fisher Island Club', 'Vanderbilt Marina', 'Venetian Marina', 'Jungle Island', 'Pearl of Miami', 'Yacht Haven'];
/** The spec's twelve named brands (docs/MIAMI-ISLAND.md section 8 Names), by landmark key. */
const NAMED_BRANDS = ['four-seasons', 'waldorf-astoria', 'baccarat', 'cipriani', 'mercedes-benz-places', 'aston-martin-residences', 'paramount-worldcenter', 'sls-brickell', 'icon-brickell-viceroy', 'e11even-hotel', 'okan-tower', 'brickell-city-centre'];

describe('Miami places (#1515)', () => {
  it('ships the list the generator writes from assets/miami (re-run `pnpm --filter @game/miami place-list`)', () => {
    expect(readFileSync(PLACE_LIST_FILE, 'utf8')).toBe(placeListText(rows));
    expect(MIAMI_PLACE_ROWS.length).toBe(rows.length);
  });

  it('gives every landmark row a name rule, and every named brand the brand rule', () => {
    for (const l of landmarks) expect(['brand', 'public', 'plain'], l.key).toContain(l.nameRule);
    for (const key of NAMED_BRANDS) expect(landmarks.find((l) => l.key === key)?.nameRule, key).toBe('brand');
  });

  it('never shows a brand\'s real name: parody names differ, are unique, and no pin or link says the real one', () => {
    const brands = landmarks.filter((l) => l.nameRule === 'brand');
    for (const l of brands) if (l.gameName) expect(l.gameName, l.key).not.toBe(l.realName);
    for (const v of venues) expect(v.gameName, v.key).not.toBe(v.realName);
    // Unique game names across the landmarks, but for the written aliases.
    const alias = (key: string): string => SHARED_NAMES.find((g) => g.includes(key))?.[0] ?? key;
    const byName = new Map<string, Set<string>>();
    for (const l of brands) if (l.gameName && !l.gameNamePending) byName.set(l.gameName, (byName.get(l.gameName) ?? new Set()).add(alias(l.key)));
    expect([...byName].filter(([, keys]) => keys.size > 1).map(([name]) => name)).toEqual([]);
    // Every brand's and venue's real name, against every pin label, pin note and link name.
    const real = [...brands.map((l) => l.realName), ...venues.map((v) => v.realName)].filter((n) => n.length >= 4).concat(BUSINESSES);
    const shown = [...pins.flatMap((p) => [p.name, p.note ?? '']), ...mapPois(CITY_WITH_BASE).map((p) => p.name), ...everyPlace.map((p) => p.name)];
    const leaks = shown.flatMap((s) => real.filter((n) => s.toLowerCase().includes(n.toLowerCase())).map((n) => `"${s}" says "${n}"`));
    expect(leaks).toEqual([]);
    // No phase or ticket labels in what a player reads.
    expect(shown.filter((n) => /\bMI\d|#\d/.test(n))).toEqual([]);
    for (const [id] of Object.values(RENAMED)) expect(rows.some((r) => r[0] === id), id).toBe(true);
  });

  it('starts Waldolph on the Biscayne lobby approach, separate from Wallsdorf on Ocean Drive', () => {
    const tower = rows.find(r => r[0] === 'waldolph-astorium')!;
    expect(tower[3]).toBe('Waldolph Astorium Hotel & Residences');
    expect(tower[7][0]).toBeGreaterThan(tower[6][0]);
    expect(Math.abs(tower[7][1] - tower[6][1])).toBeLessThan(5);
    expect(rows.find(r => r[0] === 'wallsdorf')?.[3]).toBe('Wallsdorf Towers');
  });

  it('skips only the places written down as having no game land yet, and stacks no pin on another', () => {
    for (const id of Object.keys(NO_LAND_YET)) expect(rows.some((r) => r[0] === id), id).toBe(false);
    const points = pins.map((p) => `${p.x},${p.z}`);
    expect(pins.filter((p, i) => points.indexOf(`${p.x},${p.z}`) !== i).map((p) => p.id)).toEqual([]);
    expect(pins.find((p) => p.id === 'brooklyner')?.name).toContain('Pool');
  });

  it('labels the three Museum Park pins by their public names (#1475)', () => {
    expect(pins.find(p => p.id === 'museum-park')?.name).toBe('Maurice A. Ferré Park');
    expect(pins.find(p => p.id === 'phillip-and-patricia-frost-museu')?.name).toBe('Frost Science');
    expect(pins.find(p => p.id === 'perez-art-museum-miami')?.name).toBe('Pérez Art Museum Miami');
  });

  it('labels the promoted landmarks and leaves unnamed pins blank', () => {
    const pending = new Set(landmarks.filter((l) => !l.gameName || l.gameNamePending).map((l) => l.key));
    expect(pending.has('brickell-city-centre')).toBe(false);
    expect(pending.has('panorama-tower')).toBe(false);
    expect(pins.find(p => p.id === 'panorama')?.name).toBe('Pandorama Tower');
    for (const id of ['panorama', 'brickell-city-centre']) {
      expect(rows.some(r => r[0] === id && r[2] === ''), id).toBe(false);
    }
    expect(pending.has('miami-tower')).toBe(false);
    expect(pins.find(p => p.id === 'miami-tower')?.name).toBe('Prism Tower');
    expect(pins.find(p => p.id === 'icon-brickell')?.name).toBe('Idol Brickell North');
    expect(pins.find(p => p.id === 'brickell-city-centre')?.name).toBe('Brickell Town Centre');
    expect(pending.has('four-seasons')).toBe(false);
    expect(pins.find(p => p.id === 'four-seasons')?.name).toBe('Five Seasons Hotel & Tower');
    expect(pending.has('southeast-financial-center')).toBe(false);
    expect(pins.find(p => p.id === 'southeast-financial')?.name).toBe('Southeast Fiscal Center');
    for (const r of rows) if (r[2] === '') expect(r[3], r[0]).toBe('');
  });

  it('pins each row at its source and links it from there: the stand spot is the source plus a fixed offset', () => {
    for (const p of pins) {
      const r = MIAMI_PLACE_ROWS.find((q) => q[0] === p.id)!;
      expect({ x: p.x, z: p.z }, p.id).toEqual(miamiToWorld(r[6][0], r[6][1]));
    }
    for (const spec of MIAMI_LISTED_PLACES) {
      const r = MIAMI_PLACE_ROWS.find((q) => q[0] === spec.id)!;
      expect({ x: spec.x, z: spec.z }, spec.id).toEqual(miamiToWorld(r[7][0], r[7][1]));
    }
    // A landmark's link stands within 30 m of its building's walls, and never inside them.
    const byId = new Map(landmarks.filter((l) => l.buildingId).map((l) => [l.buildingId!, l]));
    for (const r of rows) {
      if (r[1] !== 'landmark' && r[1] !== 'venue' && r[1] !== 'public') continue;
      const l = landmarks.find((q) => q.site && Math.abs(q.site[0] - r[6][0]) < 0.06 && Math.abs(q.site[1] - r[6][1]) < 0.06 && q.buildingId);
      const ring = l && walk.buildings.get(l.buildingId!)?.outline;
      if (!ring) continue;
      expect(byId.has(l.buildingId!)).toBe(true);
      const d = Math.min(...ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((r[7][0] - a[0]) * dx + (r[7][1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(r[7][0] - a[0] - t * dx, r[7][1] - a[1] - t * dz);
      }));
      expect(d, r[0]).toBeLessThanOrEqual(30.1);
      expect(d, r[0]).toBeGreaterThan(1.5);
    }
  });

  it('names each place once, by an id a link can carry, and gives each pin its own id', () => {
    const ids = everyPlace.map((p) => p.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const id of ids) {
      expect(id).toMatch(PLACE_TEXT);
      expect(id).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
    }
    const pinIds = [...mapPois(CITY_WITH_BASE), ...pins].map((p) => p.id);
    expect(pinIds.filter((id, i) => pinIds.indexOf(id) !== i)).toEqual([]);
  });

  it('resolves every `?at=` id the Miami docs name, and every id the spec and its tickets adopted', () => {
    const docs = [resolve(REPO, 'docs/MIAMI-ISLAND.md'), ...readdirSync(resolve(REPO, 'docs/miami')).filter((f) => f.endsWith('.md')).map((f) => resolve(REPO, 'docs/miami', f))];
    const named = new Set<string>();
    for (const f of docs) for (const m of readFileSync(f, 'utf8').matchAll(/\?at=([a-z][a-z0-9-]*)/g)) named.add(m[1]!);
    // `?at=list` is the list itself; `?at=x,z` is a coordinate.
    named.delete('list');
    named.delete('x');
    const adopted = [
      'miami', 'ocean-drive', 'lummus-park', 'miami-river', 'brickell-key', 'bay-skyline', 'brickell-ave', 'south-beach', 'macarthur',
      'brooklyner', 'breakwaiter', 'delano', 'ocean-drive-night', 'espanola-way', 'lincoln-road', 'washington-ave', 'miami-tower',
      'brickell-city-centre', 'crane-sites', 'downtown', 'freedom-tower', 'bay-night', 'miami-ferry', 'club-m3', 'brooklyner-pool',
      'coloni', 'cardoza', 'four-seasons', 'icon-brickell', 'panorama', 'southeast-financial', 'star-island', 'watson-island',
      'bayside-ferry', 'isla-ferry', 'city-ferry', 'miami-circle', 'bayfront-park', 'government-center', 'bay-arena', 'museum-park',
      'bayside', 'courthouse', 'arsht-center', 'flamingo-park', 'south-pointe', 'park-centrale', 'majestique', 'avalone', 'deacon',
      'views-cafe', 'pelicano', 'wallsdorf', 'mangles', 'addison', 'deco-welcome', 'congrats', 'biscayne-island', 'san-marino',
      'rivo-alto', 'belle-isle-park', 'venetian-toll', 'palm-island', 'palm-island-park', 'hibiscus-island', 'fisher-island',
      'vanderbilt-mansion', 'terminal-island', 'fisher-marina', 'portmiami', 'port-terminal-b', 'port-terminal-v', 'port-container-yard',
    ];
    const known = new Set(everyPlace.map((p) => p.id));
    expect([...named, ...adopted].filter((id) => !known.has(id))).toEqual([]);
    for (const id of [...named, ...adopted]) expect(placeStart(CITY_WITH_BASE, id, undefined, MIAMI_LISTED_PLACES), id).not.toBeNull();
  });
});
