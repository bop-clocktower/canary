/**
 * Faithful TypeScript port of `tests/unit/test_guardian_cli.py`.
 *
 * Exercises the `analyze --emit-diff`, `pr-check`, and `author-plan` wiring plus
 * the env/git helpers, through the injected {@link GuardianDeps} seams (capturing
 * sinks, fake stdin, fake GitHub clients). Network-free.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GeneratedTest,
  InSessionAgentTier,
} from '../src/guardian/agent-tier.js';
import {
  DiffResolutionDeps,
  GitResult,
  GuardianDeps,
  ResolvedDiff,
  WatchInterruptError,
  blobBaseFromEnv,
  defaultDeps,
  identityFromEnv,
  isForkContext,
  prContextFromEnv,
  readPrDiff,
  resolveAnalysisRef,
  warnIfEmptyCiDiff,
} from '../src/guardian/cli.js';
import { BranchProtection } from '../src/guardian/hard-gate.js';
import { FakeGitHubClient, STICKY_MARKER } from '../src/guardian/pr-comment.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';

// #761: a `pr-check` run that resolved NO coverage and produced only heuristic
// findings ABSTAINS -- exit 3, not a pass. Every run in this file is
// coverage-blind by construction (no `--coverage`), so this is their exit code;
// it is named rather than repeated so the contract is greppable.
const ABSTAINED = 3;

const DIFF_NEW_UNIT = `diff --git a/pkg/widget.py b/pkg/widget.py
index 1111111..2222222 100644
--- a/pkg/widget.py
+++ b/pkg/widget.py
@@ -0,0 +1,3 @@
+def widget():
+    return 42
+
`;

const DIFF_DOCS_ONLY = `diff --git a/docs/x.md b/docs/x.md
index 1111111..2222222 100644
--- a/docs/x.md
+++ b/docs/x.md
@@ -0,0 +1,2 @@
+# Heading
+prose
`;

const DIFF_SRC_AND_TEST = `diff --git a/agent/core/foo.py b/agent/core/foo.py
index 1111111..2222222 100644
--- a/agent/core/foo.py
+++ b/agent/core/foo.py
@@ -0,0 +1,3 @@
+def foo():
+    return 1
+
diff --git a/tests/unit/test_foo.py b/tests/unit/test_foo.py
index 3333333..4444444 100644
--- a/tests/unit/test_foo.py
+++ b/tests/unit/test_foo.py
@@ -0,0 +1,3 @@
+def test_foo():
+    assert foo() == 1
+
`;

const DIFF_LOCKFILE_ONLY = `diff --git a/package-lock.json b/package-lock.json
index 1111111..2222222 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -0,0 +1,3 @@
+{
+  "name": "lego-tracker"
+}
`;

// A default-skipped path (`dist/**`) that still carries a SOURCE extension, so
// re-admitting it via `skipGlobs: []` genuinely produces a finding (#413).
const DIFF_DIST_BUNDLE_JS = `diff --git a/dist/bundle.js b/dist/bundle.js
index 1111111..2222222 100644
--- a/dist/bundle.js
+++ b/dist/bundle.js
@@ -0,0 +1,3 @@
+function bundled() {
+  return 1;
+}
`;

const DIFF_BARREL_INDEX_TS = `diff --git a/pkg/index.ts b/pkg/index.ts
index 1111111..2222222 100644
--- a/pkg/index.ts
+++ b/pkg/index.ts
@@ -0,0 +1,2 @@
+export { foo } from './foo';
+export * from './bar';
`;

const DIFF_FOO_UNIT = `diff --git a/pkg/foo.py b/pkg/foo.py
index 1111111..2222222 100644
--- a/pkg/foo.py
+++ b/pkg/foo.py
@@ -0,0 +1,3 @@
+def foo():
+    return 42
+
`;

const TRANSITIVE_GRAPH_NDJSON =
  [
    { kind: 'node', type: 'file', id: 'file:pkg/foo.py', path: 'pkg/foo.py' },
    { kind: 'node', type: 'file', id: 'file:pkg/b.py', path: 'pkg/b.py' },
    {
      kind: 'node',
      type: 'file',
      id: 'file:tests/test_a.py',
      path: 'tests/test_a.py',
    },
    {
      kind: 'edge',
      from: 'file:tests/test_a.py',
      to: 'file:pkg/b.py',
      type: 'imports',
    },
    {
      kind: 'edge',
      from: 'file:pkg/b.py',
      to: 'file:pkg/foo.py',
      type: 'imports',
    },
  ]
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n';

let tmp: string;
beforeEach(() => {
  tmp = mkTmp();
});
afterEach(() => {
  rmTmp(tmp);
});

function writeConfig(guardianBlock: Record<string, unknown>): string {
  const p = join(tmp, 'harness.config.json');
  writeFileSync(
    p,
    JSON.stringify({ canary: { guardian: guardianBlock } }),
    'utf-8',
  );
  return p;
}

function writeTransitiveGraph(): void {
  const graphDir = join(tmp, '.harness', 'graph');
  mkdirSync(graphDir, { recursive: true });
  writeFileSync(join(graphDir, 'graph.json'), TRANSITIVE_GRAPH_NDJSON, 'utf-8');
}

// --- analyze --emit-diff ------------------------------------------------------

describe('analyze', () => {
  function writeSpecs(): [string, string] {
    const before = join(tmp, 'before.json');
    const after = join(tmp, 'after.json');
    writeFileSync(
      before,
      JSON.stringify({
        openapi: '3.0.0',
        paths: { '/members': { get: { operationId: 'list' } } },
      }),
    );
    writeFileSync(
      after,
      JSON.stringify({
        openapi: '3.0.0',
        paths: {
          '/members': { get: { operationId: 'list' } },
          '/members/bulk': { post: { operationId: 'bulk' } },
        },
      }),
    );
    return [before, after];
  }

  it('emit-diff writes the contract artifact', async () => {
    const [before, after] = writeSpecs();
    const out = join(tmp, 'api-delta.json');
    const res = await invokeGuardian([
      'analyze',
      'abc1234',
      '--spec-before',
      before,
      '--spec-after',
      after,
      '--suite',
      'api',
      '--emit-diff',
      out,
      '--dry-run',
    ]);
    expect(res.code).toBe(0);
    const delta = JSON.parse(readFileSync(out, 'utf-8'));
    expect(delta.schema_version).toBe(1);
    expect(delta.sut.suite).toBe('api');
    expect(delta.summary.added).toBe(1);
    expect(delta.endpoints.added[0]).toEqual({
      method: 'POST',
      path: '/members/bulk',
    });
  });

  it('without --emit-diff no file is written', async () => {
    const [before, after] = writeSpecs();
    const res = await invokeGuardian([
      'analyze',
      'abc1234',
      '--spec-before',
      before,
      '--spec-after',
      after,
      '--dry-run',
    ]);
    expect(res.code).toBe(0);
  });

  it('no specs prints the tip and a JSON summary', async () => {
    const res = await invokeGuardian(['analyze', 'abc1234', '--json']);
    expect(res.code).toBe(0);
    // The no-specs tip prints first, then the JSON summary -- parse from the
    // first brace (matches the shipping CLI which prints both to stdout).
    const payload = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(payload.commit).toBe('abc1234');
    expect(payload.added).toBe(0);
  });

  it('zero-endpoint diff abstains visibly but exits 0 (#508, D3)', async () => {
    const res = await invokeGuardian(['analyze', 'abc1234', '--json']);
    expect(res.code).toBe(0); // advisory: an empty answer honestly labeled
    expect(res.stdout.toLowerCase()).toContain('abstained');
    const payload = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(payload.checked).toBe(0);
    expect(payload.abstained).toBe(true);
  });

  it('a real diff carries checked>0 and no abstention warning', async () => {
    const [before, after] = writeSpecs();
    const res = await invokeGuardian([
      'analyze',
      'abc1234',
      '--spec-before',
      before,
      '--spec-after',
      after,
      '--dry-run',
      '--json',
    ]);
    expect(res.code).toBe(0);
    // The HUMAN abstention line is capitalized ('\u26a0 Abstained \u2014 ...');
    // the lowercase `abstained` json KEY is expected in the payload, so this
    // must not lowercase stdout or it matches its own additive field.
    expect(res.stdout).not.toContain('Abstained');
    const payload = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(payload.checked).toBe(1); // one added endpoint
    expect(payload.abstained).toBe(false);
  });

  it('no commit defaults to unknown; prints markdown summary', async () => {
    const res = await invokeGuardian(['analyze']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Test Impact Summary');
  });

  it('posts a PR comment via gh when not dry-run and pr is given', async () => {
    const runGh = (): {
      status: number;
      stdout: string;
      stderr: string;
      failed: boolean;
    } => ({ status: 0, stdout: '', stderr: '', failed: false });
    const res = await invokeGuardian(
      ['analyze', 'abc1234', '--pr', 'https://example/pr/1'],
      { deps: { runGh } },
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Posted impact summary as PR comment.');
  });
});

// --- helpers ------------------------------------------------------------------

describe('prContextFromEnv', () => {
  it('resolves repo and pr from ref', () => {
    expect(
      prContextFromEnv({
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REF: 'refs/pull/7/merge',
      }),
    ).toEqual(['o/r', 7]);
  });

  it('returns null when unset', () => {
    expect(prContextFromEnv({})).toBeNull();
  });

  it('event-path fallback for pr number', () => {
    const event = join(tmp, 'event.json');
    writeFileSync(
      event,
      JSON.stringify({ pull_request: { number: 42 } }),
      'utf-8',
    );
    expect(
      prContextFromEnv({
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_EVENT_PATH: event,
      }),
    ).toEqual(['o/r', 42]);
  });

  it('returns null on a malformed event file', () => {
    const event = join(tmp, 'event.json');
    writeFileSync(event, 'not json', 'utf-8');
    expect(
      prContextFromEnv({
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_EVENT_PATH: event,
      }),
    ).toBeNull();
  });
});

describe('resolveAnalysisRef', () => {
  function depsWith(over: Partial<GuardianDeps>): GuardianDeps {
    return { ...defaultDeps(), env: {}, ...over };
  }

  it('git absent returns local', () => {
    const deps = depsWith({ runGit: () => null });
    expect(resolveAnalysisRef(deps)).toBe('local');
  });

  it('uses PR context when present', () => {
    const deps = depsWith({
      env: { GITHUB_REPOSITORY: 'o/r', GITHUB_REF: 'refs/pull/9/merge' },
    });
    expect(resolveAnalysisRef(deps)).toBe('pr-9');
  });

  it('uses short HEAD sha when no CI context', () => {
    const deps = depsWith({ runGit: () => ({ code: 0, stdout: 'deadbee\n' }) });
    expect(resolveAnalysisRef(deps)).toBe('deadbee');
  });
});

describe('isForkContext', () => {
  it('unset is not a fork', () => {
    expect(isForkContext({})).toBe(false);
  });
  it('zero (whitespace wrapped) is not a fork', () => {
    expect(isForkContext({ CANARY_GUARDIAN_IS_FORK: '  0  ' })).toBe(false);
  });
  it.each(['1', 'true', 'yes', '  1 ', 'x'])(
    'any other value %s is a fork',
    (value) => {
      expect(isForkContext({ CANARY_GUARDIAN_IS_FORK: value })).toBe(true);
    },
  );
});

// --- pr-check -----------------------------------------------------------------

describe('pr-check post pipeline', () => {
  const CI_ENV = {
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_REF: 'refs/pull/7/merge',
  };

  it('post creates a single sticky comment', async () => {
    const fake = new FakeGitHubClient();
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--post-comment'],
      {
        input: DIFF_NEW_UNIT,
        env: CI_ENV,
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    const marked = fake.comments.filter((c) => c.body.includes(STICKY_MARKER));
    expect(marked.length).toBe(1);
  });

  it('docs-only abstains and posts the nothing-to-test sticky (#928)', async () => {
    const fake = new FakeGitHubClient();
    const cfg = writeConfig({ skipGlobs: ['docs/**'] });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--post-comment'],
      {
        input: DIFF_DOCS_ONLY,
        env: CI_ENV,
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(3);
    expect(res.stdout.toLowerCase()).toContain('abstained');
    // ADR 0009: still an abstention, but the sticky says so, so an earlier
    // warning comment on the PR cannot linger.
    expect(fake.comments).toHaveLength(1);
    expect(fake.comments[0]!.body).toContain(
      'nothing to test: no source files changed',
    );
  });

  it('empty diff can never render as a pass (#456 permanent fixture)', async () => {
    const res = await invokeGuardian(['pr-check', '--diff', '-'], {
      input: '',
      cwd: tmp,
    });
    expect(res.code).toBe(3); // EXIT_ABSTAINED, reserved CLI-wide (D4)
    expect(res.stdout.toLowerCase()).toContain('abstained');
    expect(res.stdout).not.toContain('nothing to verify');
    expect(res.stdout).not.toContain('no test-coverage gaps');
  });

  it('abstention names the skipped paths (D7)', async () => {
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--config',
        writeConfig({ skipGlobs: ['docs/**'] }),
      ],
      { input: DIFF_DOCS_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('(1 skipped');
    expect(res.stdout).toContain('docs/'); // the path is visible, not a bare count
  });

  it('json output carries checked and abstained (#508)', async () => {
    mkdirSync(join(tmp, 'agent', 'core'), { recursive: true });
    writeFileSync(
      join(tmp, 'agent', 'core', 'foo.py'),
      'def foo():\n    return 1\n',
      'utf-8',
    );
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json', '--gate', 'soft'],
      { input: DIFF_SRC_AND_TEST, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    const data = JSON.parse(res.stdout);
    // #761: the run judged units (`checked` > 0) but verified no coverage, so
    // `abstained` is the honest answer on both surfaces. The pairing is the
    // point of this case: a non-zero denominator does NOT make a blind run a
    // result.
    expect(data.abstained).toBe(true);
    expect(data.checked).toBeGreaterThan(0);
  });

  it('abstained json payload is machine-readable after the loud lines', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json'],
      { input: '', cwd: tmp },
    );
    expect(res.code).toBe(3);
    // Loud lines print first; parse from the first brace (the analyze
    // --json precedent in this suite).
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data).toMatchObject({ findings: [], checked: 0, abstained: true });
  });

  it('abstained json names what was skipped and why (#579)', async () => {
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--format',
        'json',
        '--config',
        writeConfig({ skipGlobs: ['docs/**'] }),
      ],
      { input: DIFF_DOCS_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(3);
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    // An abstention without a denominator is the #508 class one layer down:
    // the JSON consumer must be able to see WHAT was dropped, not only that
    // the gate declined to answer.
    expect(data.skipped).toEqual([{ name: 'docs/x.md', reason: 'skipGlobs' }]);
  });

  it('test files never become findings', async () => {
    mkdirSync(join(tmp, 'agent', 'core'), { recursive: true });
    writeFileSync(
      join(tmp, 'agent', 'core', 'foo.py'),
      'def foo():\n    return 1\n',
      'utf-8',
    );
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json', '--gate', 'soft'],
      { input: DIFF_SRC_AND_TEST, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    const data = JSON.parse(res.stdout);
    const paths = new Set(data.findings.map((f: { path: string }) => f.path));
    expect(paths.has('agent/core/foo.py')).toBe(true);
    expect(paths.has('tests/unit/test_foo.py')).toBe(false);
  });

  it('lockfile-only skips by default', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json'],
      { input: DIFF_LOCKFILE_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(3);
    expect(res.stdout.toLowerCase()).toContain('abstained');
  });

  it('explicit empty skipGlobs disables the default skip', async () => {
    // Vehicle is a default-skipped path with a SOURCE extension (`dist/**`), so
    // this asserts the skipGlobs override alone. It used to use the lockfile,
    // which #413's heuristic source floor now suppresses independently — see
    // the companion test below.
    const cfg = writeConfig({ skipGlobs: [] });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--format', 'json'],
      { input: DIFF_DIST_BUNDLE_JS, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    const data = JSON.parse(res.stdout);
    const paths = new Set(data.findings.map((f: { path: string }) => f.path));
    expect(paths.has('dist/bundle.js')).toBe(true);
  });

  it('empty skipGlobs still cannot force a heuristic finding on a lockfile', async () => {
    // #413 BEHAVIOR CHANGE: the heuristic source floor is not config-defeatable.
    // `skipGlobs: []` re-admits the lockfile to the gate, but the naming
    // heuristic has nothing to judge on it, so no finding is manufactured.
    // #928: the floor now applies before coverage, so this abstains as case E
    // (exit 3) with the lockfile in the skip denominator.
    const cfg = writeConfig({ skipGlobs: [] });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--format', 'json'],
      { input: DIFF_LOCKFILE_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(3);
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data.findings).toEqual([]);
    expect(data.skipped.map((s: { reason: string }) => s.reason)).toEqual([
      'non-source',
    ]);
  });

  it('barrel index.ts is not flagged', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json'],
      { input: DIFF_BARREL_INDEX_TS, cwd: tmp },
    );
    expect(res.code).toBe(3);
    expect(res.stdout.toLowerCase()).toContain('abstained');
  });

  it('pr disabled skips the surface', async () => {
    const fake = new FakeGitHubClient();
    const cfg = writeConfig({ pr: { enabled: false } });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--post-comment'],
      {
        input: DIFF_NEW_UNIT,
        env: CI_ENV,
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('skipping PR surface');
    expect(fake.comments).toEqual([]);
  });

  it('read-only token degrades to a warning', async () => {
    const fake = new FakeGitHubClient({ deny_writes: true });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--post-comment'],
      {
        input: DIFF_NEW_UNIT,
        env: CI_ENV,
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain('::warning::');
  });

  it('no PR context prints the body instead', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--post-comment'],
      {
        input: DIFF_NEW_UNIT,
        cwd: tmp,
      },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain(STICKY_MARKER);
  });
});

describe('pr-check graph-depth (#320)', () => {
  it('hard gate flags transitive-only coverage', async () => {
    writeTransitiveGraph();
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json', '--gate', 'hard'],
      { input: DIFF_FOO_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(1);
    const data = JSON.parse(res.stdout);
    const paths = new Set(data.findings.map((f: { path: string }) => f.path));
    expect(paths.has('pkg/foo.py')).toBe(true);
    expect(data.findings[0].fidelity).toBe('graph-verified');
  });

  it('soft gate credits transitive coverage', async () => {
    writeTransitiveGraph();
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json', '--gate', 'soft'],
      { input: DIFF_FOO_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    const paths = new Set(data.findings.map((f: { path: string }) => f.path));
    expect(paths.has('pkg/foo.py')).toBe(false);
  });
});

describe('pr-check tier degradation (SC-5)', () => {
  it('tier one degrades loudly local (both footer + Actions warning)', async () => {
    const cfg = writeConfig({ pr: { tier: 1 } });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--format', 'text'],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain('::warning::');
    expect(res.stdout).toContain('tier 1');
    expect(res.stdout).toContain('degraded');
    expect(res.stdout).toContain('tier 0');
  });

  it('tier zero has no false degradation', async () => {
    const cfg = writeConfig({ pr: { tier: 0 } });
    // #554: a run with NO coverage report is itself a degradation now, so this
    // "nothing is degraded" fixture has to supply one that covers the diff.
    // #606: and a run with no BASE coverage report is head-only, which is the
    // same class of degradation one level down — so the fixture supplies both.
    const lcov = join(tmp, 'lcov.info');
    writeFileSync(
      lcov,
      'SF:pkg/widget.py\nDA:1,1\nDA:2,1\nDA:3,1\nend_of_record\n',
      'utf-8',
    );
    const baseLcov = join(tmp, 'base-lcov.info');
    writeFileSync(
      baseLcov,
      'SF:pkg/widget.py\nDA:1,1\nDA:2,1\nDA:3,1\nend_of_record\n',
      'utf-8',
    );
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--config',
        cfg,
        '--coverage',
        lcov,
        '--base-coverage',
        baseLcov,
        '--format',
        'text',
      ],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(0);
    expect(res.stdout).not.toContain('::warning::');
    expect(res.stdout).not.toContain('degraded');
  });

  it('tier two degrades on both channels when posting', async () => {
    const summary = join(tmp, 'step_summary.md');
    const fake = new FakeGitHubClient();
    const cfg = writeConfig({ pr: { tier: 2 } });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--post-comment'],
      {
        input: DIFF_NEW_UNIT,
        env: {
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_REF: 'refs/pull/7/merge',
          GITHUB_STEP_SUMMARY: summary,
        },
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    const marked = fake.comments.filter((c) => c.body.includes(STICKY_MARKER));
    expect(marked.length).toBe(1);
    expect(marked[0]!.body).toContain('degraded: tier 2');
    expect(readFileSync(summary, 'utf-8')).toContain('tier 2');
    expect(res.stdout).toContain('::warning::');
  });
});

describe('pr-check emit-analysis (SC-10)', () => {
  it('emits to an available channel; writes a record, no comment', async () => {
    mkdirSync(join(tmp, '.harness'));
    const analysesDir = join(tmp, '.harness', 'analyses');
    const fake = new FakeGitHubClient();
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--emit-analysis',
        '--analyses-dir',
        analysesDir,
      ],
      {
        input: DIFF_NEW_UNIT,
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain('wrote analysis record');
    const record = JSON.parse(
      readFileSync(join(analysesDir, 'canary-pr-guardian-local.json'), 'utf-8'),
    );
    expect(record.source).toBe('canary-pr-guardian');
    expect(record.findings.length).toBeGreaterThanOrEqual(1);
    expect(fake.comments).toEqual([]);
  });

  it('absent channel warns and falls back to the comment', async () => {
    const absent = join(tmp, 'no-harness', 'analyses'); // parent missing
    const fake = new FakeGitHubClient();
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--emit-analysis', '--analyses-dir', absent],
      {
        input: DIFF_NEW_UNIT,
        env: { GITHUB_REPOSITORY: 'o/r', GITHUB_REF: 'refs/pull/7/merge' },
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain('::warning::');
    expect(res.stdout).toContain('falling back');
    const marked = fake.comments.filter((c) => c.body.includes(STICKY_MARKER));
    expect(marked.length).toBe(1);
  });

  it('emit + post-comment fire both surfaces', async () => {
    mkdirSync(join(tmp, '.harness'));
    const analysesDir = join(tmp, '.harness', 'analyses');
    const fake = new FakeGitHubClient();
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--emit-analysis',
        '--post-comment',
        '--analyses-dir',
        analysesDir,
      ],
      {
        input: DIFF_NEW_UNIT,
        env: { GITHUB_REPOSITORY: 'o/r', GITHUB_REF: 'refs/pull/7/merge' },
        cwd: tmp,
        deps: { buildCommentClient: () => fake },
      },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain('wrote analysis record');
    const marked = fake.comments.filter((c) => c.body.includes(STICKY_MARKER));
    expect(marked.length).toBe(1);
  });

  it('emit preserves the hard-gate exit and records exitCode', async () => {
    mkdirSync(join(tmp, '.harness'));
    mkdirSync(join(tmp, 'pkg'));
    writeFileSync(
      join(tmp, 'pkg', 'widget.py'),
      'def widget():\n    return 42\n',
      'utf-8',
    );
    writeFileSync(
      join(tmp, 'cov.info'),
      'SF:pkg/widget.py\nDA:1,0\nDA:2,0\nDA:3,0\nend_of_record\n',
      'utf-8',
    );
    const analysesDir = join(tmp, '.harness', 'analyses');
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--coverage',
        'cov.info',
        '--gate',
        'hard',
        '--emit-analysis',
        '--analyses-dir',
        analysesDir,
      ],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(1);
    const record = JSON.parse(
      readFileSync(join(analysesDir, 'canary-pr-guardian-local.json'), 'utf-8'),
    );
    expect(record.exitCode).toBe(1);
    expect(record.gate).toBe('hard');
  });

  it('malformed config warns on stderr', async () => {
    const cfg = join(tmp, 'harness.config.json');
    writeFileSync(cfg, '{ not json', 'utf-8');
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--format', 'json'],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stderr).toContain('WARNING:');
  });
});

// --- author-plan --------------------------------------------------------------

class FakeAuthorInvoker {
  review(): string {
    return '';
  }
  author(intent: GeneratedTest): GeneratedTest {
    return new GeneratedTest({
      gap: intent.gap,
      target_path: intent.target_path,
      requirement: intent.requirement,
      status: 'authored',
      written_path: intent.target_path,
    });
  }
}

describe('author-plan (T7)', () => {
  it('opt-in off skips all intents, no block', async () => {
    const res = await invokeGuardian(['author-plan', '--diff', '-'], {
      input: DIFF_NEW_UNIT,
      cwd: tmp,
    });
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    expect(data.intents.length).toBeGreaterThan(0);
    expect(
      data.intents.every((i: { status: string }) => i.status === 'skipped'),
    ).toBe(true);
    expect(data.intents[0].skip_reason).toContain('opt-in');
    expect(data.block.block).toBe(false);
    expect(data.block.authored_count).toBe(0);
  });

  it('opt-in on + agent + fake invoker authors and blocks', async () => {
    const cfg = writeConfig({
      preCommit: { enabled: true, authorTests: true },
    });
    const res = await invokeGuardian(
      ['author-plan', '--diff', '-', '--config', cfg],
      {
        input: DIFF_NEW_UNIT,
        env: { CANARY_GUARDIAN_AGENT: '2' },
        cwd: tmp,
        deps: {
          makeAgentTier: () =>
            new InSessionAgentTier({ invoker: new FakeAuthorInvoker() }),
        },
      },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    const authored = data.intents.filter(
      (i: { status: string }) => i.status === 'authored',
    );
    expect(authored.length).toBeGreaterThanOrEqual(1);
    expect(authored[0].written_path).toBeTruthy();
    expect(data.block.block).toBe(true);
    expect(data.block.authored_count).toBeGreaterThanOrEqual(1);
    expect(data.block.message).toContain('re-commit');
  });

  it('opt-in on production path (RecordingInvoker) blocks on planned', async () => {
    const cfg = writeConfig({
      preCommit: { enabled: true, authorTests: true },
    });
    const res = await invokeGuardian(
      ['author-plan', '--diff', '-', '--config', cfg],
      { input: DIFF_NEW_UNIT, env: { CANARY_GUARDIAN_AGENT: '2' }, cwd: tmp },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    const planned = data.intents.filter(
      (i: { status: string }) => i.status === 'planned',
    );
    expect(planned.length).toBeGreaterThanOrEqual(1);
    expect(data.block.block).toBe(true);
    expect(data.block.message).toContain('review');
    expect(data.block.message).toContain('re-commit');
  });

  it('forks skip authoring', async () => {
    const cfg = writeConfig({
      preCommit: { enabled: true, authorTests: true },
    });
    const res = await invokeGuardian(
      ['author-plan', '--diff', '-', '--config', cfg],
      {
        input: DIFF_NEW_UNIT,
        env: { CANARY_GUARDIAN_AGENT: '2', CANARY_GUARDIAN_IS_FORK: 'true' },
        cwd: tmp,
      },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    expect(
      data.intents.every((i: { status: string }) => i.status === 'skipped'),
    ).toBe(true);
    expect(data.intents[0].skip_reason).toContain('fork');
    expect(data.block.block).toBe(false);
  });

  it('opt-in on without agent degrades to skip', async () => {
    const cfg = writeConfig({
      preCommit: { enabled: true, authorTests: true },
    });
    const res = await invokeGuardian(
      ['author-plan', '--diff', '-', '--config', cfg],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    expect(
      data.intents.every((i: { status: string }) => i.status === 'skipped'),
    ).toBe(true);
    expect(data.intents[0].skip_reason).toContain('tier');
    expect(data.block.block).toBe(false);
  });

  it('repo_root resolved from git toplevel, not cwd (collision at root)', () => {
    // A real git repo so `git rev-parse --show-toplevel` resolves to the root.
    execFileSync('git', ['init', '-q', tmp]);
    mkdirSync(join(tmp, 'pkg'), { recursive: true });
    // DIFF_NEW_UNIT adds pkg/widget.py -> target pkg/test_widget.py.
    writeFileSync(
      join(tmp, 'pkg', 'test_widget.py'),
      '# owned by another PR/session\n',
      'utf-8',
    );
    const cfg = writeConfig({
      preCommit: { enabled: true, authorTests: true },
    });
    const subdir = join(tmp, 'nested', 'deep');
    mkdirSync(subdir, { recursive: true });
    return invokeGuardian(['author-plan', '--diff', '-', '--config', cfg], {
      input: DIFF_NEW_UNIT,
      env: { CANARY_GUARDIAN_AGENT: '2' },
      cwd: subdir,
    }).then((res) => {
      expect(res.code).toBe(0);
      const data = JSON.parse(res.stdout);
      expect(
        data.intents.every((i: { status: string }) => i.status === 'skipped'),
      ).toBe(true);
      const reason = data.intents[0].skip_reason ?? '';
      expect(reason.includes('collision') || reason.includes('exists')).toBe(
        true,
      );
      expect(data.block.block).toBe(false);
    });
  });
});

// --- mark-authored + watch ----------------------------------------------------

describe('mark-authored', () => {
  // A freshly `git init`ed repo has no commits, so `rev-parse HEAD` fails and
  // the #456 `HEAD <sha>` header is omitted -- leaving the bare paths-per-line
  // body asserted here. The stamped body (and the fail-open consequence of an
  // unstamped one) is covered in `guardian-loop-guard.test.ts`.
  it('writes the sentinel with one path per line (no HEAD to stamp)', async () => {
    execFileSync('git', ['init', '-q', tmp]);
    const res = await invokeGuardian(
      ['mark-authored', '--path', 'a/test_x.py', '--path', 'b/test_y.py'],
      { cwd: tmp },
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('recorded 2 authored path(s)');
    const sentinel = join(tmp, '.git', 'canary-guardian-authored');
    expect(readFileSync(sentinel, 'utf-8')).toBe('a/test_x.py\nb/test_y.py\n');
  });
});

describe('watch', () => {
  it('a non-numeric --interval is a usage error, never a zero-delay poll loop', async () => {
    const { WatchInterruptError } = await import('../src/guardian/cli.js');
    const slept: number[] = [];
    const res = await invokeGuardian(['watch', '--interval', 'abc'], {
      deps: {
        sleep: async (secs: number) => {
          slept.push(secs);
          throw new WatchInterruptError();
        },
      },
    });
    expect(slept).toEqual([]);
    expect(res.code).toBe(2);
  });

  it('prints startup + poll, then stops on interrupt', async () => {
    const { WatchInterruptError } = await import('../src/guardian/cli.js');
    let calls = 0;
    const res = await invokeGuardian(['watch', '--interval', '1'], {
      deps: {
        sleep: async () => {
          calls += 1;
          throw new WatchInterruptError();
        },
      },
    });
    expect(res.code).toBe(0);
    expect(calls).toBe(1);
    expect(res.stdout).toContain('Guardian watch mode');
    expect(res.stdout).toContain('Polling for new merges');
    expect(res.stdout).toContain('Watch stopped');
  });

  it('a sleep failure that is not an interrupt propagates instead of stopping quietly', async () => {
    const boom = new Error('clock source unavailable');
    await expect(
      invokeGuardian(['watch', '--interval', '1'], {
        deps: {
          sleep: async () => {
            throw boom;
          },
        },
      }),
    ).rejects.toBe(boom);
  });
});

// --- GuardianDeps seam: remaining branches -------------------------------------
//
// Everything below reaches cli.ts only through the injected GuardianDeps (or
// the exported helpers that take a DiffResolutionDeps). The process-glue
// closures -- spawnGit, spawnGh, defaultDeps' bodies, installedVersion -- are
// deliberately NOT exercised: covering them would mean spawning real git/gh.

/** A `runGit` fake that answers by argv and records every call it received. */
function fakeGit(answers: Record<string, GitResult | null>): {
  runGit: (args: string[]) => GitResult | null;
  calls: string[][];
} {
  const calls: string[][] = [];
  return {
    calls,
    runGit: (args) => {
      calls.push(args);
      const key = args.join(' ');
      return key in answers ? answers[key]! : null;
    },
  };
}

function diffDeps(
  env: NodeJS.ProcessEnv,
  runGit: (args: string[]) => GitResult | null,
): DiffResolutionDeps & { outLines: string[]; errLines: string[] } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    out: (s) => outLines.push(s),
    err: (s) => errLines.push(s),
    readStdin: () => '',
    env,
    runGit,
  };
}

describe('prContextFromEnv degenerate env', () => {
  it('no GITHUB_REF and no event path resolves no PR', () => {
    expect(prContextFromEnv({ GITHUB_REPOSITORY: 'acme/widgets' })).toBeNull();
  });

  it('an event payload that is not an object resolves no PR', () => {
    const event = join(tmp, 'event.json');
    writeFileSync(event, '42', 'utf-8');
    expect(
      prContextFromEnv({
        GITHUB_REPOSITORY: 'acme/widgets',
        GITHUB_EVENT_PATH: event,
      }),
    ).toBeNull();
  });
});

describe('blobBaseFromEnv falls back to GITHUB_SHA', () => {
  function withEvent(payload: unknown): NodeJS.ProcessEnv {
    const event = join(tmp, 'event.json');
    writeFileSync(event, JSON.stringify(payload), 'utf-8');
    return {
      GITHUB_REPOSITORY: 'acme/widgets',
      GITHUB_EVENT_PATH: event,
      GITHUB_SHA: 'feedface',
    };
  }

  it('when the event head sha is not a string', () => {
    expect(
      blobBaseFromEnv(withEvent({ pull_request: { head: { sha: 123 } } })),
    ).toBe('https://github.com/acme/widgets/blob/feedface');
  });

  it('when the event head sha is empty', () => {
    expect(
      blobBaseFromEnv(withEvent({ pull_request: { head: { sha: '' } } })),
    ).toBe('https://github.com/acme/widgets/blob/feedface');
  });
});

describe('readPrDiff CI resolution edges', () => {
  const OK = (stdout: string): GitResult => ({ code: 0, stdout });

  it('a pull_request event with no head sha diffs the base to HEAD', () => {
    const event = join(tmp, 'event.json');
    writeFileSync(event, JSON.stringify({ pull_request: {} }), 'utf-8');
    const git = fakeGit({
      'rev-parse --verify --quiet origin/main^{commit}': OK('abc\n'),
      'diff origin/main...HEAD': OK(DIFF_NEW_UNIT),
    });
    const resolved = readPrDiff(
      null,
      diffDeps(
        {
          CI: 'true',
          GITHUB_BASE_REF: 'main',
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_EVENT_PATH: event,
        },
        git.runGit,
      ),
    );
    expect(resolved).toEqual({
      text: DIFF_NEW_UNIT,
      origin: 'ci-base',
      base: 'origin/main',
      head: null,
    });
  });

  it('a malformed event file yields no base sha and falls back to the worktree', () => {
    const event = join(tmp, 'event.json');
    writeFileSync(event, '{ not json', 'utf-8');
    const git = fakeGit({ diff: OK(DIFF_NEW_UNIT) });
    const resolved = readPrDiff(
      null,
      diffDeps({ CI: 'true', GITHUB_EVENT_PATH: event }, git.runGit),
    );
    expect(resolved).toEqual({
      text: DIFF_NEW_UNIT,
      origin: 'worktree',
      base: null,
    });
  });

  it('a failing base...HEAD diff falls back to the worktree diff', () => {
    const git = fakeGit({
      'rev-parse --verify --quiet origin/main^{commit}': OK('abc\n'),
      'diff origin/main...HEAD': { code: 128, stdout: '' },
      diff: OK(DIFF_DOCS_ONLY),
    });
    const resolved = readPrDiff(
      null,
      diffDeps({ CI: 'true', GITHUB_BASE_REF: 'main' }, git.runGit),
    );
    expect(resolved.origin).toBe('worktree');
    expect(resolved.text).toBe(DIFF_DOCS_ONLY);
  });

  it('a missing git binary resolves an empty worktree diff', () => {
    const git = fakeGit({});
    const resolved = readPrDiff(null, diffDeps({}, git.runGit));
    expect(resolved).toEqual({ text: '', origin: 'worktree', base: null });
  });
});

describe('warnIfEmptyCiDiff', () => {
  it('stays silent for a non-worktree origin even when CI scoped zero units', () => {
    const deps = diffDeps({ CI: 'true' }, () => null);
    const resolved: ResolvedDiff = { text: '', origin: 'stdin', base: null };
    warnIfEmptyCiDiff(resolved, 0, deps);
    expect(deps.outLines).toEqual([]);
    expect(deps.errLines).toEqual([]);
  });

  it('stays silent for a CI worktree diff that did scope units', () => {
    const deps = diffDeps({ CI: 'true' }, () => null);
    const resolved: ResolvedDiff = {
      text: DIFF_NEW_UNIT,
      origin: 'worktree',
      base: null,
    };
    warnIfEmptyCiDiff(resolved, 1, deps);
    expect(deps.outLines).toEqual([]);
    expect(deps.errLines).toEqual([]);
  });

  it('warns on all channels for a CI worktree diff that scoped zero units', () => {
    // The contrast case: same origin and env, zero units -- proves the two
    // silent cases above are silent because of their guard, not by accident.
    const deps = diffDeps({ CI: 'true' }, () => null);
    const resolved: ResolvedDiff = { text: '', origin: 'worktree', base: null };
    warnIfEmptyCiDiff(resolved, 0, deps);
    expect(deps.outLines.join('\n')).toContain('::warning::');
    expect(deps.errLines.join('\n')).toContain('0 changed paths');
  });
});

describe('analyze spec loading', () => {
  it('a missing spec file is a usage error naming the path', async () => {
    const missing = join(tmp, 'nope.json');
    const after = join(tmp, 'after.json');
    writeFileSync(after, '{}', 'utf-8');
    const res = await invokeGuardian([
      'analyze',
      'abc1234',
      '--spec-before',
      missing,
      '--spec-after',
      after,
    ]);
    expect(res.code).toBe(2);
    expect(res.stderr).toContain(`Spec file not found: ${missing}`);
  });

  it('YAML specs parse, and a null YAML document reads as no endpoints', async () => {
    // `~` is an explicit YAML null document. A ZERO-BYTE spec is deliberately
    // not used here: js-yaml 5 throws on empty input (unlike Python's
    // safe_load, which returned None), and that divergence is parked, not
    // characterized.
    const before = join(tmp, 'before.yaml');
    const after = join(tmp, 'after.yaml');
    writeFileSync(before, '~\n', 'utf-8');
    writeFileSync(
      after,
      [
        "openapi: '3.0.0'",
        'paths:',
        '  /members:',
        '    get:',
        '      operationId: list',
        '',
      ].join('\n'),
      'utf-8',
    );
    const res = await invokeGuardian([
      'analyze',
      'abc1234',
      '--spec-before',
      before,
      '--spec-after',
      after,
      '--json',
    ]);
    expect(res.code).toBe(0);
    const payload = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(payload).toMatchObject({ added: 1, removed: 0, checked: 1 });
  });
});

describe('analyze PR comment posting', () => {
  it('a gh failure to post is reported with its stderr', async () => {
    const res = await invokeGuardian(
      ['analyze', 'abc1234', '--pr', 'https://example.com/acme/pr/1'],
      {
        deps: {
          runGh: () => ({
            status: 1,
            stdout: '',
            stderr: 'HTTP 403: forbidden\n',
            failed: false,
          }),
        },
      },
    );
    expect(res.code).toBe(0); // advisory: a failed post never fails analyze
    expect(res.stdout).toContain('Could not post PR comment:');
    expect(res.stdout).toContain('HTTP 403: forbidden');
  });

  it('a gh binary that could not run is skipped silently', async () => {
    const calls: string[][] = [];
    const res = await invokeGuardian(
      ['analyze', 'abc1234', '--pr', 'https://example.com/acme/pr/1'],
      {
        deps: {
          runGh: (args) => {
            calls.push(args);
            return { status: null, stdout: '', stderr: '', failed: true };
          },
        },
      },
    );
    expect(res.code).toBe(0);
    expect(calls).toHaveLength(1); // the post WAS attempted...
    expect(res.stdout).not.toContain('Posted impact summary');
    expect(res.stdout).not.toContain('Could not post PR comment'); // ...quietly
  });
});

describe('validate-coverage non-object document', () => {
  it('a top-level JSON array has a zero denominator and is invalid', async () => {
    const path = join(tmp, 'cov.json');
    writeFileSync(path, '[]', 'utf-8');
    const res = await invokeGuardian(['validate-coverage', path, '--json']);
    expect(res.code).toBe(1);
    const payload = JSON.parse(res.stdout);
    expect(payload.valid).toBe(false);
    expect(payload.checked).toBe(0);
  });
});

describe('harden-gate unexpected failures', () => {
  it('a defect inside the gate propagates instead of masquerading as a verdict', async () => {
    // A client that breaks its own contract (a non-list, non-null answer) is
    // the only way to throw past applyHardGate's own error wrapping. The CLI
    // must re-raise it -- reporting it as "blocked" (1) or "abstained" (3)
    // would turn a crash into a believable gate result.
    let writes = 0;
    const broken: BranchProtection = {
      requiredCheckContexts: async () => 42 as unknown as string[],
      observedCheckContexts: async () => ['guardian'],
      setRequiredChecks: async () => {
        writes += 1;
      },
    };
    await expect(
      invokeGuardian(
        ['harden-gate', '--repo', 'acme/widgets', '--apply', '--token', 'x'],
        { deps: { buildBranchProtectionClient: () => broken } },
      ),
    ).rejects.toBeInstanceOf(Error);
    expect(writes).toBe(0); // and nothing was written on the way down
  });
});

describe('pr-check config-driven branches', () => {
  const DIFF_WEAK_TEST_ONLY = `diff --git a/tests/test_widget.py b/tests/test_widget.py
new file mode 100644
--- /dev/null
+++ b/tests/test_widget.py
@@ -0,0 +1,3 @@
+def test_widget():
+    w = make_widget()
+    print(w)
`;

  it('an assertion-free added test is reported as a weak-test finding by default', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json'],
      { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
    );
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data.findings.map((f: { kind: string }) => f.kind)).toEqual([
      'weak-test',
    ]);
  });

  // bug-fleet A5 repro: with no source unit checked, the advisory weak-test
  // finding lifted the run past both abstain exits -- a worse test turned an
  // abstention (3) into a pass (0) with checked: 0.
  it('a weak-test-only diff still abstains under --gate hard', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'json', '--gate', 'hard'],
      { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(3);
  });

  // #1305 (F3 a): the abstention keeps its findings. A worse test must never
  // turn an abstention into a pass, under either gate, and the weak-test
  // finding stays visible rather than being dropped to make the run "clean".
  it.each(['soft', 'hard'])(
    'a weak-test-only diff abstains under --gate %s and keeps the finding in the JSON',
    async (gate) => {
      const res = await invokeGuardian(
        ['pr-check', '--diff', '-', '--format', 'json', '--gate', gate],
        { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
      );
      expect(res.code).toBe(ABSTAINED);
      const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
      expect(data).toMatchObject({ checked: 0, abstained: true });
      expect(data.findings.map((f: { kind: string }) => f.kind)).toEqual([
        'weak-test',
      ]);
    },
  );

  it('a weak-test-only abstention headlines the abstention, not a count, and still lists the finding', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'text'],
      { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    const headline = res.stdout
      .split('\n')
      .find((l) => l.startsWith('Canary PR Guardian'));
    expect(headline).toBe(
      'Canary PR Guardian — abstained: no source unit checked (only added tests were judged)',
    );
    expect(res.stdout).toContain('[low] tests/test_widget.py');
    expect(res.stdout).toContain('asserts nothing');
  });

  it('the sticky comment for a weak-test-only abstention says why, and keeps the table', async () => {
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--format', 'comment'],
      { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).toContain(
      'abstained: no source unit checked (only added tests were judged)',
    );
    expect(res.stdout).toContain('No source unit in this diff was checked;');
    // Not the #761 coverage copy: that one claims a missing coverage report.
    expect(res.stdout).not.toContain('No coverage report reached this run');
    expect(res.stdout).toContain('`tests/test_widget.py`');
  });

  // Plant a positive: a weak test next to a judged source unit is still the
  // advisory finding it always was. The run checked a unit, so it does not
  // abstain on this rule, and the soft gate passes as before.
  it('a weak test beside a checked source unit does not abstain on the weak-only rule', async () => {
    mkdirSync(join(tmp, 'pkg'));
    writeFileSync(
      join(tmp, 'pkg', 'widget.py'),
      'def widget():\n    return 42\n',
      'utf-8',
    );
    const lcov = join(tmp, 'lcov.info');
    writeFileSync(
      lcov,
      'SF:pkg/widget.py\nDA:1,1\nDA:2,1\nend_of_record\n',
      'utf-8',
    );
    const diff =
      DIFF_WEAK_TEST_ONLY +
      `diff --git a/pkg/widget.py b/pkg/widget.py
new file mode 100644
--- /dev/null
+++ b/pkg/widget.py
@@ -0,0 +1,2 @@
+def widget():
+    return 42
`;
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--coverage', lcov, '--format', 'json'],
      { input: diff, cwd: tmp },
    );
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data.checked).toBe(1);
    expect(data.abstained).toBe(false);
    expect(data.findings.map((f: { kind: string }) => f.kind)).toEqual([
      'weak-test',
    ]);
  });

  it('weakTests: false drops that finding, so the run abstains', async () => {
    const cfg = writeConfig({ pr: { weakTests: false } });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--config', cfg, '--format', 'json'],
      { input: DIFF_WEAK_TEST_ONLY, cwd: tmp },
    );
    expect(res.code).toBe(ABSTAINED);
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data).toMatchObject({ findings: [], abstained: true });
  });

  it('coverageExempt globs are applied to the coverage ladder', async () => {
    mkdirSync(join(tmp, 'pkg'));
    writeFileSync(
      join(tmp, 'pkg', 'widget.py'),
      'def widget():\n    return 42\n',
      'utf-8',
    );
    const lcov = join(tmp, 'lcov.info');
    writeFileSync(lcov, 'SF:other/x.py\nDA:1,1\nend_of_record\n', 'utf-8');
    const cfg = writeConfig({ coverageExempt: ['pkg/**'] });
    const res = await invokeGuardian(
      [
        'pr-check',
        '--diff',
        '-',
        '--config',
        cfg,
        '--coverage',
        lcov,
        '--format',
        'json',
      ],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    // ADR 0024: an exempt unit leaves the coverage denominator and is counted
    // as exempt, with the configured glob echoed back so the exclusion is
    // visible rather than silent.
    const data = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    expect(data.coverage).toMatchObject({
      unitsExempt: 1,
      unitsTotal: 0,
      exemptGlobs: ['pkg/**'],
    });
  });

  it('emit-analysis without --analyses-dir writes under the git toplevel', async () => {
    mkdirSync(join(tmp, '.harness'));
    const git = fakeGit({
      'rev-parse --show-toplevel': { code: 0, stdout: `${tmp}\n` },
    });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--emit-analysis'],
      { input: DIFF_NEW_UNIT, cwd: tmp, deps: { runGit: git.runGit } },
    );
    expect(res.code).toBe(ABSTAINED);
    const record = JSON.parse(
      readFileSync(
        join(tmp, '.harness', 'analyses', 'canary-pr-guardian-local.json'),
        'utf-8',
      ),
    );
    expect(record.source).toBe('canary-pr-guardian');
  });

  it('emit-analysis in a repo without harness writes to .canary/analyses', async () => {
    const git = fakeGit({
      'rev-parse --show-toplevel': { code: 0, stdout: `${tmp}\n` },
    });
    const res = await invokeGuardian(
      ['pr-check', '--diff', '-', '--emit-analysis'],
      { input: DIFF_NEW_UNIT, cwd: tmp, deps: { runGit: git.runGit } },
    );
    expect(res.code).toBe(ABSTAINED);
    expect(res.stdout).not.toContain('falling back');
    const record = JSON.parse(
      readFileSync(
        join(tmp, '.canary', 'analyses', 'canary-pr-guardian-local.json'),
        'utf-8',
      ),
    );
    expect(record.source).toBe('canary-pr-guardian');
  });
});

describe('mutation report edges', () => {
  function mutationRoot(source: string): string {
    const root = join(tmp, 'repo');
    mkdirSync(join(root, 'ts', 'src'), { recursive: true });
    writeFileSync(join(root, 'ts', 'src', 'a.ts'), source, 'utf-8');
    return root;
  }

  it('a report without a files map abstains, naming why', async () => {
    const root = mutationRoot('const a = 1;\n');
    const report = join(tmp, 'mutation.json');
    writeFileSync(report, JSON.stringify({ schemaVersion: '1' }), 'utf-8');
    const res = await invokeGuardian([
      'mutation',
      '--report',
      report,
      '--repo-root',
      root,
    ]);
    expect(res.code).toBe(3);
    expect(res.stdout).toContain('has no "files" map');
  });

  it('two survivors in one file each see that file for suppressions', async () => {
    const root = mutationRoot(
      'const a = 1;\nconst b = 2; // canary:allow-mutant equivalent mutant\n',
    );
    const report = join(tmp, 'mutation.json');
    const mutant = (id: string, line: number): Record<string, unknown> => ({
      id,
      mutatorName: 'ConditionalExpression',
      replacement: 'false',
      status: 'Survived',
      location: { start: { line, column: 1 } },
      coveredBy: ['t1'],
    });
    writeFileSync(
      report,
      JSON.stringify({
        schemaVersion: '1',
        files: { 'ts/src/a.ts': { mutants: [mutant('0', 1), mutant('1', 2)] } },
        testFiles: {
          'ts/test/a.test.ts': { tests: [{ id: 't1', name: 'covering test' }] },
        },
      }),
      'utf-8',
    );
    const res = await invokeGuardian([
      'mutation',
      '--report',
      report,
      '--repo-root',
      root,
      '--json',
    ]);
    // The file is read once but consulted for BOTH findings: the line-2
    // survivor is suppressed, the line-1 survivor still fails the run.
    expect(res.code).toBe(1);
    const data = JSON.parse(res.stdout);
    expect(data.findings.map((f: { line: number }) => f.line)).toEqual([1]);
    expect(
      data.suppressed.map((s: { finding: { line: number } }) => s.finding.line),
    ).toEqual([2]);
  });
});

describe('author-plan diff sources and config warning', () => {
  it('a malformed config warns on stderr and still plans', async () => {
    const cfg = join(tmp, 'harness.config.json');
    writeFileSync(cfg, '{ not json', 'utf-8');
    const res = await invokeGuardian(
      ['author-plan', '--diff', '-', '--config', cfg],
      { input: DIFF_NEW_UNIT, cwd: tmp },
    );
    expect(res.code).toBe(0);
    expect(res.stderr).toContain('WARNING:');
    expect(JSON.parse(res.stdout).checked).toBeGreaterThan(0);
  });

  it('--diff <file> reads the diff from that file', async () => {
    const diffFile = join(tmp, 'change.diff');
    writeFileSync(diffFile, DIFF_NEW_UNIT, 'utf-8');
    const res = await invokeGuardian(['author-plan', '--diff', diffFile], {
      cwd: tmp,
    });
    expect(res.code).toBe(0);
    const data = JSON.parse(res.stdout);
    expect(data.intents.map((i: { path: string }) => i.path)).toEqual([
      'pkg/widget.py',
    ]);
  });

  it('omitted --diff falls back to the staged diff on a clean worktree', async () => {
    const git = fakeGit({
      diff: { code: 0, stdout: '  \n' },
      'diff --staged': { code: 0, stdout: DIFF_NEW_UNIT },
    });
    const res = await invokeGuardian(['author-plan'], {
      cwd: tmp,
      deps: { runGit: git.runGit },
    });
    expect(res.code).toBe(0);
    expect(git.calls).toContainEqual(['diff', '--staged']);
    const data = JSON.parse(res.stdout);
    expect(data.checked).toBe(1);
  });
});

// One definition shared by guardian and briefing (#1690 review): the two CLIs
// promise the variables mean the same thing, so they must read them identically.
describe('identityFromEnv', () => {
  it('is empty when neither variable is set', () => {
    expect(identityFromEnv({})).toEqual({});
  });

  it('reads and trims both variables', () => {
    expect(
      identityFromEnv({
        CANARY_GUARDIAN_LOGIN: ' my-app[bot] ',
        CANARY_GUARDIAN_APP_SLUG: ' my-app ',
      }),
    ).toEqual({ login: 'my-app[bot]', appSlug: 'my-app' });
  });

  it('treats blank as unset, never as an empty login', () => {
    expect(
      identityFromEnv({
        CANARY_GUARDIAN_LOGIN: '   ',
        CANARY_GUARDIAN_APP_SLUG: '',
      }),
    ).toEqual({});
  });
});
