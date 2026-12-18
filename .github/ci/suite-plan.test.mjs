import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSkipUnitChecks } from './change-scope.mjs';
import { fullSuite, planPr } from './suite-plan.mjs';

const specs = new Set([
  'e2e/accounts.spec.ts',
  'e2e/ferry.spec.ts',
  'e2e/gore.spec.ts',
  'e2e/lobby.spec.ts',
  'e2e/miami-start.spec.ts',
  'e2e/multiplayer.spec.ts',
  'e2e/zombies.spec.ts',
]);
const empty = { e2e: [], perf: [], image: false };
const plan = (paths, requested) => planPr(paths, specs, requested);

test('ordinary docs with screenshots skip unit and heavy checks, even with the label', () => {
  const paths = ['README.md', 'docs/guide.md', 'docs/screenshots/guide.png'];
  assert.equal(canSkipUnitChecks(paths), true);
  assert.deepEqual(plan(paths, true), empty);
  assert.equal(canSkipUnitChecks([]), false);
  assert.equal(canSkipUnitChecks(['docs/guide.md', 'packages/server/src/room.ts']), false);
});

test('credits, Miami Markdown and data consumed by tests still reach the unit gate', () => {
  for (const path of ['CREDITS.md', 'docs/MIAMI-ISLAND.md', 'docs/miami/places.md', 'docs/miami-recreation/data/roads.csv']) {
    assert.equal(canSkipUnitChecks([path]), false, path);
    assert.deepEqual(plan([path]), empty, path);
  }
});

test('a browser spec selects only its own project and path', () => {
  const { e2e, perf, image } = plan(['e2e/ferry.spec.ts']);
  assert.equal(e2e.length, 1);
  assert.equal(e2e[0].heavy, 7);
  const filter = new RegExp(e2e[0].args.at(-1));
  assert.match('e2e/ferry.spec.ts', filter);
  assert.doesNotMatch('e2e/other-ferry.spec.ts', filter);
  assert.deepEqual(perf, []);
  assert.equal(image, false);
});

test('asset-backed suites keep their renderer and the split damage groups', () => {
  const { e2e } = plan(['e2e/accounts.spec.ts', 'e2e/gore.spec.ts']);
  assert.equal(e2e.length, 3);
  assert.equal(e2e.every(({ assets }) => assets), true);
  assert.equal(e2e.filter(({ args }) => args.includes('--project=damage')).length, 2);
});

test('wire changes get browser multiplayer and server budgets without a production build', () => {
  const { e2e, perf, image } = plan(['docs/notes.md', 'packages/shared/src/net/codec.ts']);
  assert.equal(e2e.length, 1);
  assert.match('e2e/multiplayer.spec.ts', new RegExp(e2e[0].args.at(-1)));
  assert.deepEqual(perf.map(({ server, client }) => [server, client]), [[true, false]]);
  assert.equal(image, false);
  assert.deepEqual(plan(['packages/shared/src/net/codec.test.ts']), empty);
});

test('production and Miami budget changes select independent jobs', () => {
  const { e2e, perf, image } = plan(['Dockerfile', 'perf/miami-districts.spec.ts']);
  assert.deepEqual(e2e, []);
  assert.deepEqual(perf.map(({ id }) => id), ['miami-medium', 'miami-low']);
  assert.equal(image, true);
});

test('the label adds relevant Miami and server checks', () => {
  const paths = ['packages/shared/src/world/miami/roads.ts'];
  assert.deepEqual(plan(paths), empty);
  const result = plan(paths, true);
  assert.equal(result.e2e.length, 1);
  assert.match('e2e/miami-start.spec.ts', new RegExp(result.e2e[0].args.at(-1)));
  assert.deepEqual(result.perf.map(({ client, server }) => [client, server]), [[true, false], [false, true]]);
  assert.equal(result.image, false);
});

test('shared build and workflow changes use the complete main matrix', () => {
  assert.deepEqual(plan(['pnpm-lock.yaml']), fullSuite);
  assert.deepEqual(plan(['.github/workflows/full-suite.yml']), fullSuite);
  assert.equal(fullSuite.e2e.length, 16);
  assert.equal(fullSuite.perf.length, 6);
  assert.equal(fullSuite.image, true);
});
