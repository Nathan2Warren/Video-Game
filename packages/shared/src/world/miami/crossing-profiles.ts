import { miamiToWorld } from './frame';
import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiTableFile } from './tables';

/** Station and elevation use the same pair layout as axis x,z. Both are in metres. */
export const CROSSING_COLUMNS = [{ name: 'axis', type: 'line' }, { name: 'profile', type: 'line' }] as const;
interface Survey {
  /** Flat world x,z pairs, allocated once at decode. */
  readonly axis: Readonly<Float32Array>;
  /** Flat station, deck-top NAVD88 pairs. */
  readonly profile: Readonly<Float32Array>;
}
export type CrossingProfiles = ReadonlyMap<string, Survey>;

export function crossingAxis(id: string, records: CrossingProfiles): Readonly<Float32Array> | undefined {
  return records.get(id)?.axis;
}

/** Clamps beyond the measured ends. No game datum conversion, ground or road easing here. */
export function deckNavd88At(id: string, s: number, records: CrossingProfiles): number | undefined {
  const line = records.get(id)?.profile;
  if (!line || !Number.isFinite(s)) return undefined;
  let lo = 0;
  let hi = line.length - 2;
  if (s <= line[lo]!) return line[1];
  if (s >= line[hi]!) return line[hi + 1];
  while (hi - lo > 2) {
    const mid = 2 * Math.floor((hi + lo) / 4); // index of the station in a pair
    if (line[mid]! <= s) lo = mid;
    else hi = mid;
  }
  const t = (s - line[lo]!) / (line[hi]! - line[lo]!);
  return line[lo + 1]! + (line[hi + 1]! - line[lo + 1]!) * t;
}

/** Bind the two queries to one lazy MIAT file. No global current zone or current dataset. */
export function crossingLookup(records: CrossingProfiles) {
  return {
    deckNavd88At: (id: string, s: number) => deckNavd88At(id, s, records),
    crossingAxis: (id: string) => crossingAxis(id, records),
  };
}

async function decode(file: MiamiTableFile, inflate: Inflate) {
  const { ids, columns } = file.meta;
  if (file.schemaVersion !== 1 || !Array.isArray(ids) || ids.length !== file.records ||
      JSON.stringify(columns) !== JSON.stringify(CROSSING_COLUMNS)) throw new Error('Unexpected Miami crossing schema');
  const [axes, decks] = await Promise.all(CROSSING_COLUMNS.map(async (_, i) => {
    const section = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
    if (!section) throw new Error('Missing Miami crossing column');
    const col = columnView('line', await sectionData(file, section, inflate), file.records);
    if (!('points' in col)) throw new Error('Missing Miami crossing line');
    return (j: number) => col.points.subarray(2 * col.offsets[j]!, 2 * col.offsets[j + 1]!);
  }));
  const records = new Map<string, Survey>();
  for (let i = 0; i < ids.length; i++) {
    const id: unknown = ids[i];
    const axis = axes!(i).slice();
    const profile = decks!(i);
    if (typeof id !== 'string' || records.has(id) || axis.length < 4 || profile.length < 4) throw new Error('Invalid Miami crossing');
    for (let j = 0; j < axis.length; j += 2) {
      const p = miamiToWorld(axis[j]!, axis[j + 1]!);
      axis[j] = p.x;
      axis[j + 1] = p.z;
    }
    for (let j = 2; j < profile.length; j += 2) {
      if (!(profile[j]! > profile[j - 2]!)) throw new Error('Unordered Miami deck stations');
    }
    records.set(id, { axis, profile });
  }
  return crossingLookup(records);
}

const cache = new WeakMap<MiamiTableFile, ReturnType<typeof decode>>();
export function readCrossingProfiles(file: MiamiTableFile, inflate: Inflate): ReturnType<typeof decode> {
  let pending = cache.get(file);
  if (!pending) {
    pending = decode(file, inflate);
    cache.set(file, pending);
    void pending.catch(() => cache.delete(file));
  }
  return pending;
}

/** Load only when a zone or a view needs survey heights. The caller owns the file's lifetime. */
export async function loadCrossingProfiles(tables: { load(id: 'miami/crossings'): Promise<MiamiTableFile> }, inflate: Inflate) {
  return readCrossingProfiles(await tables.load('miami/crossings'), inflate);
}
