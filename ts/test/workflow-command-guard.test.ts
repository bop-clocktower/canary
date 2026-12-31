/**
 * Guard for #1958: no new raw workflow-command sink.
 *
 * `scripts/lib/workflow-command.mjs` is the only way a repo script may build a
 * `::cmd` line, because a raw one forges annotations from any newline in the
 * repository text it carries. This fails CI on:
 *
 *   1. a string literal starting `::error`, `::warning`, … anywhere in
 *      `scripts/` outside the helper, and
 *   2. a `::cmd` line in a workflow `run:` block that interpolates a variable
 *      not listed in TRUSTED below with the reason it cannot carry author
 *      text, unless the value goes through `wc_data` or `wfcmd`.
 *
 * Both halves assert a non-empty denominator first, so a broken glob or a
 * moved directory cannot turn this into a pass over nothing.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPTS = join(REPO_ROOT, 'scripts');
const WORKFLOWS = join(REPO_ROOT, '.github', 'workflows');
const HELPER = 'lib/workflow-command.mjs';

const COMMAND = /::(?:error|warning|notice|group|endgroup|debug)\b/;
/** A string or template literal that opens with a workflow command. */
const RAW_LITERAL =
  /['"`]::(?:error|warning|notice|group|endgroup|debug|add-mask|stop-commands)\b/;

/**
 * Workflow variables that may appear raw in a `::cmd` line, keyed by
 * `<workflow file>:<name>` so trusting `$f` in one file does not trust it in
 * another. Each is a loop literal, a number, a value the workflow derives
 * itself, or text already escaped in place; none is text a PR author writes.
 */
const TRUSTED: Record<string, string> = {
  'arch-snapshot.yml:entry': 'a literal artifact path',
  'refresh-arch-baseline.yml:entry': 'loop over a literal list of paths',
  'refresh-arch-baseline.yml:parent': 'loop over literal directories',
  'refresh-arch-baseline.yml:dest': 'derived from `entry`, a literal',
  'refresh-arch-baseline.yml:rc': 'an exit code',
  'refresh-arch-baseline.yml:attempt': 'a loop counter',
  'refresh-arch-baseline.yml:next': 'one of two literal phrases',
  'refresh-arch-baseline.yml:HARNESS_CLI': 'the pinned spec in the env',
  'refresh-arch-baseline.yml:HEAD_SHA': 'pull_request.head.sha, hex',
  'refresh-arch-baseline.yml:PR_NUMBER': 'an integer from the event',
  'refresh-arch-baseline.yml:cause':
    'npm output, escaped in place for %, CR and LF on the line above',
  'harness-security.yml:f': 'loop over a literal list of paths',
  'harness-security.yml:rc': 'an exit code',
  'harness-security.yml:HARNESS_CLI_EXACT': 'the pinned spec in the env',
  'harness-security.yml:node': '`$(node --version)`',
  'branch-prune.yml:rc': 'an exit code',
  'dogfood.yml:cmd': 'loop over literal canary subcommands',
  'dogfood.yml:dir': 'loop over literal fixture dirs',
  'dogfood.yml:DOGFOOD_TOTAL': 'a count the step computes',
  'dogfood.yml:FLOOR': 'the Node floor, read from engines in package.json',
  'dogfood.yml:BASE_SHA': 'a hex SHA',
  'dogfood.yml:rc': 'an exit code',
  'dogfood.yml:runs': 'a count',
  'dogfood.yml:HISTORY_MIN_RUNS': 'a workflow constant',
  'dogfood.yml:planted': 'an exit code',
  'dogfood.yml:node': '`$(node -v)`',
  'guardian.yml:BASE_SHA': 'git merge-base output, a hex SHA',
  'guardian.yml:1': 'head_only() is called with literal messages',
  'guardian.yml:report': 'loop over a literal list of paths',
  'guardian.yml:why': 'literal phrases, an artifact id and the base branch',
  'guardian-queue.yml:report': 'loop over a literal list of paths',
  'guardian-queue.yml:why':
    'literal phrases, an artifact id and the base branch',
  'guardian-queue.yml:QUEUE_BASE_SHA':
    'merge_group.base_sha, checked 40-hex at the top of the step',
  'guardian-queue.yml:1': 'head_only() is called with literal messages',
  'leak-gate.yml:PR_STATE': 'the PR state enum from the API',
  'release.yml:1': 'abstain() is called with literal messages',
  'release.yml:attempt': 'a loop counter',
  'release.yml:GITHUB_REF_NAME': 'runs on a v* tag push, never on a PR',
  'release.yml:GITHUB_SHA': 'a hex SHA set by the runner',
  'release.yml:NAME': 'the package name from package.json on main',
  'release.yml:VERSION': 'the version from package.json on main',
  'release.yml:RELEASE_TAG': 'a v* tag already validated as semver',
  'release.yml:HIGHEST': 'the highest stable tag, validated as semver',
  'release.yml:missing': 'bin names from package.json on main',
  'release.yml:PUSH_ERR':
    'git stderr, escaped in place for %, CR and LF before it is used',
  'site-deploy.yml:why': 'built from literal phrases and secret NAMES',
  'wiki-sync.yml:REPO': 'github.repository',
};

/** Code lines of a script, comments dropped so prose may quote `::error`. */
function codeLines(text: string): string[] {
  return text.split('\n').filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l));
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : e.name.endsWith('.mjs')
        ? [join(dir, e.name)]
        : [],
  );
}

describe('scripts/ builds every workflow command through the helper', () => {
  const files = walk(SCRIPTS).filter((f) => !f.endsWith(HELPER));
  const sources = files.map((f) => ({
    rel: f.slice(SCRIPTS.length + 1),
    lines: codeLines(readFileSync(f, 'utf8')),
  }));

  it('scans a real denominator', () => {
    expect(files.length).toBeGreaterThan(40);
    const calls = sources.flatMap((s) =>
      s.lines.filter((l) => /\bannotation\(/.test(l)),
    );
    expect(calls.length).toBeGreaterThanOrEqual(25);
  });

  it('has no raw ::cmd literal outside scripts/lib/workflow-command.mjs', () => {
    const raw = sources.flatMap((s) =>
      s.lines.filter((l) => RAW_LITERAL.test(l)).map((l) => `${s.rel}: ${l}`),
    );
    expect(raw).toEqual([]);
  });
});

/** Every `run:` block of every workflow, with where it came from. */
function runBlocks(): { file: string; job: string; run: string }[] {
  return readdirSync(WORKFLOWS)
    .filter((n) => n.endsWith('.yml'))
    .flatMap((name) => {
      const doc = loadYaml(readFileSync(join(WORKFLOWS, name), 'utf8')) as {
        jobs?: Record<string, { steps?: { run?: string }[] }>;
      };
      return Object.entries(doc.jobs ?? {}).flatMap(([job, j]) =>
        (j.steps ?? [])
          .filter((s) => typeof s.run === 'string')
          .map((s) => ({ file: name, job, run: s.run as string })),
      );
    });
}

/** Names a `::cmd` line interpolates, escaped calls removed first. */
function interpolated(line: string): string[] {
  const bare = line
    .replace(/\$\{\{[^}]*\}\}/g, '')
    .replace(/\$\(wc_data "[^"]*"\)/g, '');
  return [
    ...bare.matchAll(
      /\$(?:\{([A-Za-z_]\w*|\d)|\(\s*([\w-]+)|([A-Za-z_]\w*|\d))/g,
    ),
  ].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

describe('workflow run: blocks interpolate only trusted values into ::cmd', () => {
  const lines = runBlocks().flatMap(({ file, job, run }) =>
    run
      .split('\n')
      .filter((l) => !/^\s*#/.test(l) && COMMAND.test(l))
      .map((l) => ({ file, job, line: l.trim() })),
  );
  const keys = (file: string, line: string) =>
    interpolated(line).map((id) => `${file}:${id}`);

  it('scans a real denominator', () => {
    expect(lines.length).toBeGreaterThan(60);
  });

  it('names every raw interpolation in TRUSTED', () => {
    const untrusted = lines.flatMap(({ file, job, line }) =>
      keys(file, line)
        .filter((k) => !(k in TRUSTED))
        .map((k) => `${k} (job ${job}): ${line}`),
    );
    expect(untrusted).toEqual([]);
  });

  it('lists no TRUSTED name that is no longer used', () => {
    const used = new Set(lines.flatMap(({ file, line }) => keys(file, line)));
    expect(Object.keys(TRUSTED).filter((k) => !used.has(k))).toEqual([]);
  });

  it('catches a planted raw sink', () => {
    expect(interpolated('echo "::error file=$f::bad"')).toEqual(['f']);
    expect(interpolated('echo "::warning::$(wc_data "$BRANCH") gone"')).toEqual(
      [],
    );
    expect(interpolated('echo "::error::${BRANCH:-x}"')).toEqual(['BRANCH']);
  });
});
