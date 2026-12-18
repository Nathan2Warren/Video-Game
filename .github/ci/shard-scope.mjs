import { log } from 'node:console';
import { appendFileSync } from 'node:fs';
import { env } from 'node:process';
import { canSkipUnitChecks, changedPaths } from './change-scope.mjs';

const docs = canSkipUnitChecks(changedPaths());
appendFileSync(env.GITHUB_OUTPUT, `docs=${docs}\n`);
if (docs) log('Documentation-only change. Unit tests, lint and typecheck are skipped.');
