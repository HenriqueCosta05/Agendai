#!/usr/bin/env node
// Quality gate with short output: one line on success, the essential lines and a log path on failure.
//   node scripts/gate.mjs                                     every check (npm run gate, pre-commit, CI)
//   node scripts/gate.mjs --changed <target> [--session <id>] what the uncommitted files need (pre-write hook)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';

const LOG_DIR = '.tmp/gate';
const MAX_LINES = 15;
const MAX_LINE_LENGTH = 200;

const args = process.argv.slice(2);
const option = (flag) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? '') : undefined);
const target = option('--changed');
const scoped = target !== undefined;

const git = (...gitArgs) => spawnSync('git', gitArgs, { encoding: 'utf8' }).stdout.split('\0').filter(Boolean);

const isCode = (path) => /\.(ts|mts|cts|js|mjs|cjs)$/.test(path);
const isSource = (path) => /^src\/.*\.ts$/.test(path) && !/\.(spec|test)\.ts$|\.d\.ts$/.test(path);
// A change to one of these can break files that did not change, so nothing is narrowed.
const widens = (path) =>
  /^(package(-lock)?\.json|tsconfig[^/]*\.json|eslint\.config\.|vitest[^/]*\.config\.|scripts\/)/.test(path);
const isReviewable = (path) => !/^(docs\/diagrams\/|package-lock\.json|\.(agents|claude|opencode)\/)/.test(path);

// Porcelain entries are "XY path"; a rename is followed by the old path as an entry of its own.
const uncommitted = () => {
  const entries = git('status', '--porcelain', '-z', '-uall', '--no-renames');
  return entries.map((entry) => entry.slice(3));
};

const eslint = ['npx', '--no-install', 'eslint'];
const tsc = ['npx', '--no-install', 'tsc', '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'];
const vitest = ['npx', '--no-install', 'vitest'];
const quietTests = ['--passWithNoTests', '--reporter=dot'];
const node = (script, files = []) => ['node', script, ...files];

const fullChecks = () => {
  const all = git('ls-files', '-z', '-co', '--exclude-standard').filter(existsSync).filter(isReviewable);
  return [
    ['lint', [...eslint, '.']],
    ['typecheck', tsc],
    ['tests', [...vitest, 'run', ...quietTests]],
    ['complexity', node('scripts/check-complexity.mjs')],
    ['comments', node('scripts/check-comments.mjs')],
    ['docs', node('scripts/docs/check.mjs')],
    ['review', node('scripts/review-best-practices.mjs', all)],
  ];
};

const codeChecks = (changed) => {
  const code = changed.filter(isCode);
  const present = code.filter(existsSync);
  const wide = changed.some(widens) || present.length < code.length;
  if (!wide && code.length === 0) return [];
  const sources = present.filter(isSource);
  const complexity = node('scripts/check-complexity.mjs', wide ? [] : sources);
  const comments = node('scripts/check-comments.mjs', wide ? [] : sources);
  return [
    ['lint', [...eslint, '--quiet', ...(wide ? ['.'] : present)]],
    ['typecheck', tsc],
    ['tests', wide ? [...vitest, 'run', ...quietTests] : [...vitest, 'related', '--run', ...quietTests, ...present]],
    ...(wide || sources.length ? [['complexity', complexity], ['comments', comments]] : []),
  ];
};

const changedChecks = () => {
  const changed = uncommitted();
  const reviewable = changed.filter(existsSync).filter(isReviewable);
  const review = reviewable.length ? [['review', node('scripts/review-best-practices.mjs', reviewable)]] : [];
  return [...codeChecks(changed), ...review];
};

const run = ([name, [command, ...commandArgs]]) => {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  const result = spawnSync(command, commandArgs, { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const output = stripVTControlCharacters(`${result.stdout ?? ''}${result.stderr ?? ''}${result.error ?? ''}`);
  const log = `${LOG_DIR}/${name}.log`;
  writeFileSync(log, output);
  return { name, output, log, ok: result.status === 0 };
};

// Lint warnings never block, so they and the file names left without an error are dropped.
const lintErrors = (lines) =>
  lines
    .filter((line) => !/^\s+\d+:\d+\s+warning /.test(line))
    .filter((line, i, all) => !/\.[cm]?[jt]s$/.test(line) || /^\s/.test(all[i + 1] ?? ''));

// Test runners bury the reason among banners and stacks, so only the lines that name it are kept.
const essential = ({ name, output }) => {
  const lines = output.split('\n').filter((line) => line.trim());
  const telling = /FAIL|✗|×|Error|expected|❯ \S+\.spec\.ts:\d|Tests +\d/;
  let kept = lines;
  if (name === 'tests') kept = lines.filter((line) => telling.test(line));
  if (name === 'lint') kept = lintErrors(lines);
  const chosen = (kept.length ? kept : lines).slice(0, MAX_LINES).map((line) => line.slice(0, MAX_LINE_LENGTH));
  const hidden = (kept.length ? kept : lines).length - chosen.length;
  return [...chosen, ...(hidden > 0 ? [`(+${hidden} lines in the log)`] : [])].join('\n').replaceAll(`${process.cwd()}/`, '');
};

// The same failure in the same session is announced once in full.
const alreadyShown = (report) => {
  const session = (option('--session') ?? '').replace(/[^\w-]/g, '');
  if (!session) return false;
  const file = `${LOG_DIR}/last-${session}`;
  const digest = createHash('sha256').update(report).digest('hex');
  const seen = existsSync(file) && readFileSync(file, 'utf8') === digest;
  writeFileSync(file, digest);
  return seen;
};

const fail = (result) => {
  const report = essential(result);
  const repeated = scoped && alreadyShown(report);
  console.log(`gate failed at '${result.name}'${repeated ? ' (same output as before)' : ''}. Full log: ${result.log}`);
  if (!repeated) console.log(report);
  if (process.env.CI) console.log(result.output);
  process.exit(1);
};

const summary = ({ name, output }) => {
  const count = name === 'tests' ? /Tests +(\d+) passed/.exec(output) : /(\d+) warnings?\)/.exec(output);
  if (!count) return name;
  return name === 'tests' ? `${name} ${count[1]}` : `${name} ${count[1]} warnings`;
};

mkdirSync(LOG_DIR, { recursive: true });
const results = [];
for (const check of scoped ? changedChecks() : fullChecks()) {
  results.push(run(check));
  // Commit and CI stop at the first failure. Before a write, every check runs to find who points at the file.
  if (!scoped && !results.at(-1).ok) break;
}
const failed = results.filter((result) => !result.ok);
// Writing a file that some failure points at is how it gets fixed, so that write is let through.
const isTheFix = Boolean(target) && failed.some((result) => result.output.includes(target));
if (failed.length && !isTheFix) fail(failed[0]);
console.log(`gate ok: ${results.map(summary).join(', ') || 'nothing to check'}`);
