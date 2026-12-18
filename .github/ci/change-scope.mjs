import { execFileSync } from 'node:child_process';

const rootDocs = /^(?:AGENTS|CLAUDE|CREDITS|KICKOFF|README)\.md$/;
const docFiles = /^docs\/.+\.(?:md|png|jpe?g|svg|webp)$/;
// Credits and Miami's place-link tests read these Markdown files directly.
const unitInputs = /^(?:CREDITS\.md|docs\/MIAMI-ISLAND\.md|docs\/miami\/[^/]+\.md)$/;
export const isDocumentation = (path) => rootDocs.test(path) || docFiles.test(path);
export const canSkipUnitChecks = (paths) =>
  paths.length > 0 && paths.every((path) => isDocumentation(path) && !unitInputs.test(path));

export function gitFiles(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
}

// The PR checkout is GitHub's merge commit. Its first parent is the base it was tested against.
// Disable rename detection so a move between documentation and runtime code checks both paths.
export const changedPaths = () => gitFiles(['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD', '--']);
