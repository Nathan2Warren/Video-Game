import { log } from 'node:console';
import { appendFileSync } from 'node:fs';
import { env } from 'node:process';
import { changedPaths, gitFiles } from './change-scope.mjs';
import { fullSuite, planPr } from './suite-plan.mjs';

const trackedSpecs = () => new Set(gitFiles(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', 'e2e'])
  .filter((path) => path.endsWith('.spec.ts')));
let selected = fullSuite;
let carry = false;
if (env.GITHUB_EVENT_NAME === 'pull_request') {
  const paths = changedPaths();
  const specs = trackedSpecs();
  const automatic = planPr(paths, specs);
  selected = env.FULL_CI_LABEL === 'true' ? planPr(paths, specs, true) : automatic;
  // A previous run may have predated the label. Carry only the automatic selection.
  carry = JSON.stringify(selected) === JSON.stringify(automatic);
}
const outputs = {
  carry,
  run: Boolean(selected.e2e.length || selected.perf.length || selected.image),
  e2e: JSON.stringify({ include: selected.e2e }),
  perf: JSON.stringify({ include: selected.perf }),
  browser: selected.e2e.length > 0,
  performance: selected.perf.length > 0,
  image: selected.image,
};
appendFileSync(env.GITHUB_OUTPUT, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''));
log(`Selected ${selected.e2e.length} browser job(s), ${selected.perf.length} performance job(s), production image: ${selected.image}.`);
for (const job of [...selected.e2e, ...selected.perf]) log(job.name, ...(job.args ?? []));
