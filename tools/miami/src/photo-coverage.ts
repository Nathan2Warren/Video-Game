/** Offline #1345 evidence audit. The visual register deliberately includes reference-only links and estimates. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(import.meta.dirname, '../../..');
export const REPORT = resolve(ROOT, 'docs/miami/photo-coverage.md');
const OMIT = 'brickell-city-centre-north-squared';
const CONSTRUCTION = new Set([
  'okan-tower', '1428-brickell', 'mercedes-benz-places', 'santander-tower', 'lofty-brickell', 'downtown-6th',
  'e11even-beyond', 'legacy-hotels-and-residences', 'waldorf-astoria', 'cipriani', 'baccarat',
]);

interface Landmark {
  key: string;
  district: string;
  kind: string;
  appearance: string;
}
interface Photo {
  id: string;
  url: string;
  author: string | null;
  license: string | null;
  view: string;
  year: number | null;
  captureDate?: string;
  strong: boolean;
  usable: boolean;
  quality: { audit: string; status: string };
}
interface Credit {
  author: string;
  source: string;
  license: string;
  licenseUrl: string | null;
  landmarks: string[];
}
interface Inputs {
  landmarks: Landmark[];
  register: Record<string, { photos: Photo[] }>;
  credits: Record<string, Credit>;
}

export function readPhotos(): Inputs {
  const read = (name: string) => JSON.parse(readFileSync(resolve(ROOT, 'assets/miami', name), 'utf8'));
  return {
    landmarks: read('landmarks.json').items,
    register: read('photo-register.json').landmarks,
    credits: read('photo-credits.json').credits,
  };
}

// Only individual file pages. In particular a Commons category or a Flickr album cannot substantiate a view.
const PAGE = /^https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:[^?#\s]+|(?:www\.)?flickr\.com\/photos\/[^/?#\s]+\/\d+\/?)(?:[?#].*)?$/;
const LICENSE = /^(?:CC0-1\.0|PD|CC-BY(?:-SA)?-(?:1\.0|2\.0|2\.5|3\.0|4\.0))$/;

function creditMatches(photo: Photo, key: string, credit?: Credit): boolean {
  return !!credit && credit.landmarks.includes(key) && credit.source === photo.url && !!photo.author?.trim()
    && credit.author === photo.author && credit.license === photo.license && !!credit.licenseUrl?.trim();
}

export function photoCoverage({ landmarks, register, credits }: Inputs) {
  const keys = new Set(landmarks.map((l) => l.key));
  if (keys.size !== landmarks.length || Object.keys(register).length !== keys.size || [...keys].some((k) => !register[k])) {
    throw new Error('Expected exactly one photo register entry per landmark');
  }
  if (landmarks.find((l) => l.key === OMIT)?.appearance !== 'omit' || register[OMIT]!.photos.length) {
    throw new Error('North Squared must stay omitted and photo-free');
  }

  // The credit table collapses references to a shared URL into one ID. Hold every use if the sources disagree.
  const conflicts = new Map<string, string[]>();
  const years = new Map<string, number>();
  for (const [key, { photos }] of Object.entries(register)) {
    if (new Set(photos.map((p) => p.id)).size !== photos.length) throw new Error(`Duplicate photo in ${key}`);
    for (const p of photos) {
      if (!PAGE.test(p.url)) continue;
      if (!creditMatches(p, key, credits[p.id]) || (p.year && years.has(p.id) && years.get(p.id) !== p.year)) {
        conflicts.set(p.id, []);
      }
      if (p.year) years.set(p.id, p.year);
    }
  }

  const excluded = { license: 0, source: 0, credit: 0, year: 0 };
  const rows = landmarks.filter((l) => l.key !== OMIT).map(({ key, district, kind }) => {
    const { photos } = register[key]!;
    const strong = photos.filter((p) => p.strong && p.usable);
    const candidates = strong.filter((p) => {
      if (!LICENSE.test(p.license ?? '')) excluded.license++;
      else if (!PAGE.test(p.url)) excluded.source++;
      else if (conflicts.has(p.id)) {
        conflicts.get(p.id)!.push(key);
        excluded.credit++;
      } else if (!Number.isInteger(p.year) || !p.year) excluded.year++;
      else return true;
      return false;
    });
    const checked = candidates.filter((p) => ['confirmed', 'visual-consistent'].includes(p.quality.audit));
    const views = (view: string) => candidates.filter((p) => p.view === view).length;
    const dates = candidates.filter((p) => p.view === 'construction' && (p.year === 2025 || p.year === 2026)
      && p.captureDate?.startsWith(`${p.year}-`) && /^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/.test(p.captureDate))
      .map((p) => p.captureDate!).sort();
    const recent = candidates.filter((p) => p.view === 'street' && (p.year ?? 0) >= 2022).length;
    return {
      key, district, kind, total: photos.length, strong: strong.length, candidates: candidates.length, checked: checked.length,
      street: views('street'), aerial: views('aerial'), night: views('night'), dates, recent,
    };
  }).sort((a, b) => a.key < b.key ? -1 : 1);
  return { rows, excluded, conflicts };
}

export function renderCoverage(data: Inputs): string {
  const { rows, excluded, conflicts } = photoCoverage(data);
  const sum = (field: 'total' | 'strong' | 'candidates' | 'checked') => rows.reduce((n, row) => n + row[field], 0);
  const towers = rows.filter((r) => r.kind === 'tower' && ['downtown', 'brickell'].includes(r.district));
  const codes = (ids: string[]) => ids.sort().map((id) => '`' + id + '`').join(', ') || 'None';
  const unverified = Object.values(data.register).flatMap(({ photos }) => photos).filter((p) => p.quality.status === 'unverified').length;
  const lines = [
    '# Miami landmark photo coverage',
    '',
    'Generated for [#1345](https://github.com/BigOleHealz/Video-Game/issues/1345). Run `node --experimental-strip-types tools/miami/src/photo-coverage.ts` from the repository root.',
    '',
    'This offline inventory joins `landmarks.json`, `photo-register.json` and `photo-credits.json` in `assets/miami/`. It excludes North Squared, fallback links and separate civic and venue collections. It fetches no images and verifies no URLs.',
    '',
    `- ${rows.length} landmarks have ${sum('total')} references, counted once per landmark and photo ID. The visual register marks ${sum('strong')} strong and usable, and ${unverified} references as unverified.`,
    `- ${sum('candidates')} candidates have a capture year, a Commons file or Flickr photo page, a CC0, public domain, CC BY or CC BY-SA label, and a matching credit with a licence URL.`,
    `- Exclusions from the strong set, in order of first failure, are ${excluded.license} licence, ${excluded.source} source, ${excluded.credit} credit or shared date conflict, and ${excluded.year} missing year.`,
    `- ${sum('checked')} candidates have a subject audit of \`confirmed\` or \`visual-consistent\`. The checked column records that earlier audit. Link availability, usage rights and exact viewpoints still need independent review.`,
    `- ${rows.filter((r) => !r.night).length} landmarks lack a night candidate. ${towers.filter((r) => !r.checked).length} of ${towers.length} mainland towers lack even one subject-checked candidate.`,
    '',
    '## Mainland towers without a subject-checked candidate',
    '',
    codes(towers.filter((r) => !r.checked).map((r) => r.key)),
    '',
    '## References held for review',
    '',
    'Each photo ID has one credit across all landmarks. We set aside all references to an ID when the credit is missing, the metadata disagrees with the credit or the capture years conflict.',
    '',
    ...[...conflicts].sort().filter(([, ids]) => ids.length).map(([id, ids]) => `- \`${id}\` — ${codes(ids)}`),
    '',
    '## Construction and lifeguard stations',
    '',
    'Construction candidates require a capture month in 2025 or 2026. A date alone cannot establish crane position or height.',
    '',
    '| Tower | Construction capture dates |',
    '| --- | --- |',
    ...rows.filter((r) => CONSTRUCTION.has(r.key)).map((r) => `| \`${r.key}\` | ${r.dates.join(', ') || 'Missing'} |`),
    '',
    'The following stations have no street candidate from 2022 onward. Check the front and paint scheme manually for the others.',
    '',
    codes(rows.filter((r) => r.kind === 'lifeguard-station' && !r.recent).map((r) => r.key)),
    '',
    '## Landmark inventory',
    '',
    'A zero in the Night column identifies each missing night view. Street, aerial and night count only explicit view labels among candidates. Street may show any face. The register does not reliably distinguish front, side and corner views or establish perpendicular shaft angles. Unclassified photos still count toward the three-photo target.',
  ];
  for (const district of [...new Set(rows.map((r) => r.district))].sort()) {
    lines.push('', `### ${district}`, '',
      '| Landmark | Kind | References | Candidates | Checked | Street | Aerial | Night |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const r of rows.filter((r) => r.district === district)) {
      lines.push(`| \`${r.key}\` | ${r.kind} | ${r.total} | ${r.candidates} | ${r.checked} | ${r.street} | ${r.aerial} | ${r.night} |`);
    }
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(REPORT, renderCoverage(readPhotos()));
}
