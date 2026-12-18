import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { URL } from 'node:url';
import { CHARACTERS, DAMAGE, HEAVY, HEAVY_GROUPS } from '../../e2e/browser-projects.mjs';
import { isDocumentation } from './change-scope.mjs';

const suites = JSON.parse(readFileSync(new URL('./suites.json', import.meta.url), 'utf8'));
export const fullSuite = { ...suites, image: true };
const empty = () => ({ e2e: [], perf: [], image: false });
const sharedBuild = /^(?:\.github\/(?:ci\/|actions\/playwright-chromium\/|workflows\/(?:ci|full-suite)\.yml$)|\.nvmrc$|(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig\.base\.json)$|(?:packages\/[^/]+\/|tools\/assets\/)?package\.json$)/;
const deployment = /^(?:Dockerfile|\.dockerignore|render\.yaml)$/;
const runtimeSource = /^packages\/(?:server|shared|client)\/src\//;
const netcode = /^(?:packages\/shared\/src\/(?:net\/|prediction\.ts$|constants\.ts$)|packages\/client\/src\/(?:net[/.-]|predic|reconcil|snapshot)|packages\/server\/src\/(?:room(?:-manager)?|main|net-limits|warmup)\.ts$)/;
const featureSpecs = [
  [/(?:^|[/.-])(?:zombies?|outbreak|survival|last-crossing)(?:[/.-]|$)/, 'zombies'],
  [/(?:^|[/.-])ferry(?:[/.-]|$)/, 'ferry'],
  [/miami-(?:poly|destruction)|poly-topple/, 'miami-destruction'],
  [/(?:^|[/.-])(?:gore|ragdoll|damage-reaction)(?:[/.-]|$)/, 'gore'],
  [/(?:^|[/.-])(?:accounts?|avatar|character-model)(?:[/.-]|$)/, 'accounts'],
];

function browserProject(path) {
  if (CHARACTERS.test(path)) return { project: 'characters', assets: true, slot: 3 };
  if (HEAVY.test(path)) {
    const index = HEAVY_GROUPS.findIndex((group) => group.test(path));
    const heavy = index < 0 ? HEAVY_GROUPS.length + 1 : index + 1;
    const { slot } = suites.e2e.find((job) => job.heavy === heavy);
    return { project: 'casino', heavy, slot };
  }
  return { project: 'default', slot: 1 };
}

function browserJobs(specs) {
  const groups = new Map();
  const damage = [];
  for (const path of [...specs].sort()) {
    if (DAMAGE.test(path)) {
      damage.push(path);
      continue;
    }
    const { project, assets, heavy, slot } = browserProject(path);
    const name = heavy ? `PR feature specs, group ${heavy}` : `PR ${project} specs`;
    if (!groups.has(name)) {
      groups.set(name, { name, slot, assets, heavy, args: [`--project=${project}`, '--workers=1', '--no-deps'], paths: [] });
    }
    groups.get(name).paths.push(path);
  }
  const jobs = [...groups.values()];
  // Keep the two multiplayer damage cases on their own renderer and timeout.
  if (damage.length) {
    for (const job of suites.e2e.filter(({ args }) => args.includes('--project=damage'))) {
      jobs.push({ ...job, paths: damage });
    }
  }
  return jobs.map(({ paths, args, ...job }) => ({
    ...job,
    args: [...args, `(?:${paths.map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`],
  }));
}

export function planPr(changes, trackedSpecs, requested = false) {
  const paths = changes.filter((path) => !isDocumentation(path));
  if (paths.length === 0) return empty();
  if (paths.some((path) => sharedBuild.test(path))) return fullSuite;

  const specs = new Set();
  const addSpec = (path) => { if (trackedSpecs.has(path)) specs.add(path); };
  const perf = new Set();
  const runtime = paths.filter((path) => runtimeSource.test(path) && !path.endsWith('.test.ts'));
  const allBrowser = paths.some((path) => path === 'playwright.config.ts' ||
    (path.startsWith('e2e/') && !path.endsWith('.spec.ts')));
  const allClientPerf = paths.some((path) => /^(?:perf\.config\.ts|perf\/servers\.ts)$/.test(path));
  let server = paths.some((path) => path.startsWith('packages/server/perf/'));

  for (const path of paths) {
    addSpec(path);
    if (path === 'perf/slice.spec.ts') {
      for (const id of ['soak', 'medium-views', 'server-low', 'low-views']) perf.add(id);
    }
    if (path === 'perf/miami-districts.spec.ts') {
      perf.add('miami-low');
      perf.add('miami-medium');
    }
  }

  for (const path of runtime) {
    addSpec(`e2e/${basename(path, '.ts')}.spec.ts`);
    for (const [pattern, spec] of featureSpecs) {
      if (pattern.test(path)) addSpec(`e2e/${spec}.spec.ts`);
    }
    if (netcode.test(path)) {
      addSpec('e2e/multiplayer.spec.ts');
      server = true;
    }
  }

  if (requested) {
    if (runtime.some((path) => /^packages\/(?:server|shared)\//.test(path))) server = true;
    if (runtime.some((path) => /(?:^|\/)miami(?:\/|-)/.test(path))) {
      addSpec('e2e/miami-start.spec.ts');
      perf.add('miami-low');
    } else if (paths.some((path) => /^(?:packages\/client\/|tools\/assets\/|assets\/)/.test(path))) {
      perf.add('medium-views');
    }
  }

  const image = paths.some((path) => deployment.test(path));
  if (requested && !allBrowser && !allClientPerf && !image && !server && specs.size === 0 && perf.size === 0) {
    addSpec('e2e/multiplayer.spec.ts');
  }
  const perfJobs = suites.perf
    .filter(({ id }) => allClientPerf || perf.has(id))
    .map((job) => ({ ...job, name: job.server ? 'low tier and streaming' : job.name, server: false }));
  if (server) perfJobs.push({ name: 'server tick and room capacity', slot: 3, server: true, client: false });

  return {
    e2e: allBrowser ? suites.e2e : browserJobs(specs),
    perf: perfJobs,
    image,
  };
}
