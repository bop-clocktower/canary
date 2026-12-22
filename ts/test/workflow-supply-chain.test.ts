/**
 * Release and supply-chain invariants for every workflow (#1750, #1267).
 *
 * A harness-audit of `main` found five gaps. None had been exploited. Nothing
 * enforced any of them, so each one could come back in the next edit:
 *
 * - **Any `v*` tag published.** `release.yml` ran `npm publish --provenance`
 *   for a tag on any commit, merged or not. `publish` now refuses a commit that
 *   is not an ancestor of `origin/main`. The real step runs below against
 *   local git repos, including the shallow-clone case, which must fail and
 *   not skip.
 * - **Tag-pinned actions.** About 85 `uses:` lines named a movable tag. One of
 *   them ran in the job that can mint the npm trusted-publishing OIDC token,
 *   which is the tj-actions attack shape. Every remote action is now pinned to
 *   a full commit SHA with a `# vX.Y.Z` comment. Dependabot's github-actions
 *   entry reads that comment and keeps the pin current.
 * - **Unpinned `npx` tool.** `docs-lint.yml` ran `npx --yes markdownlint-cli`
 *   at whatever version the registry served that day.
 * - **No job timeouts.** 34 of 36 jobs fell back to GitHub's 360-minute
 *   default, so a hung registry fetch held a runner for six hours.
 * - **No `permissions:` block (#1267).** Four workflows ran with the
 *   repository's default token scope.
 *
 * Offline: the assertions read workflow YAML as data, plus the raw text where
 * YAML drops the comments. The ancestry block runs the step under bash
 * against temp repos.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './required-checks-testkit.js';

const WORKFLOW_DIR = join(REPO_ROOT, '.github', 'workflows');

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  shell?: string;
  'continue-on-error'?: unknown;
  if?: unknown;
  with?: Record<string, unknown>;
}
interface Job {
  uses?: string;
  'timeout-minutes'?: unknown;
  steps?: Step[];
}
interface Workflow {
  permissions?: unknown;
  jobs?: Record<string, Job>;
}

const FILES = readdirSync(WORKFLOW_DIR)
  .filter((f) => f.endsWith('.yml'))
  .sort();
const raw = (f: string) => readFileSync(join(WORKFLOW_DIR, f), 'utf-8');
const parsed = (f: string) => loadYaml(raw(f)) as Workflow;

describe('the workflow set (zero denominator is an abstention)', () => {
  it('finds the workflows', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(18);
  });
});

describe('#1267 every workflow declares top-level permissions', () => {
  it.each(FILES)('%s has a top-level permissions block', (f) => {
    expect(parsed(f).permissions, `${f}: add \`permissions:\``).toBeDefined();
  });

  // These four had no block. None of their steps writes to the repo, comments,
  // or calls the API: upload-artifact authenticates with the runtime token,
  // not GITHUB_TOKEN. So read is the whole grant, with no job widening it.
  it.each([
    'docs-lint.yml',
    'harness-quality.yml',
    'harness.yml',
    'validate-plugin.yml',
  ])('%s is read-only, and no job widens it', (f) => {
    const wf = parsed(f);
    expect(wf.permissions).toEqual({ contents: 'read' });
    const widened = Object.entries(wf.jobs ?? {})
      .filter(([, j]) => (j as { permissions?: unknown }).permissions)
      .map(([id]) => id);
    expect(widened).toEqual([]);
  });
});

/** Every `uses:` line in a file, with its trailing comment (YAML drops it). */
function usesLines(
  f: string,
): { line: number; ref: string; comment: string }[] {
  return raw(f)
    .split('\n')
    .flatMap((text, i) => {
      const m =
        /^\s*(?:-\s+)?uses:\s*['"]?([^\s'"#]+)['"]?\s*(?:#\s*(.*))?$/.exec(
          text,
        );
      return m
        ? [{ line: i + 1, ref: m[1]!, comment: (m[2] ?? '').trim() }]
        : [];
    });
}

const SHA_PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const VERSION_COMMENT = /^v\d+\.\d+\.\d+$/;

describe('#1750 every remote action is pinned to a commit SHA', () => {
  const all = FILES.flatMap((f) =>
    usesLines(f).map((u) => ({ ...u, where: `${f}:${u.line}` })),
  );
  const remote = all.filter(
    (u) => !u.ref.startsWith('./') && !u.ref.startsWith('docker://'),
  );

  it.each([
    ['actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', true],
    ['actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9', true],
    ['actions/checkout@v7', false],
    ['actions/checkout@v7.0.1', false],
    ['actions/checkout@3d3c42e', false],
    ['actions/checkout@main', false],
  ])('the pin detector classifies %s as pinned=%s', (ref, pinned) => {
    expect(SHA_PINNED.test(ref)).toBe(pinned);
  });

  // The raw-line scan must agree with the YAML parse, or a `uses:` written in a
  // shape the regex misses would sit outside every assertion below.
  it('the line scan sees every uses: the YAML parser sees', () => {
    const fromYaml = FILES.flatMap((f) =>
      Object.values(parsed(f).jobs ?? {}).flatMap((j) => [
        ...(j.uses ? [j.uses] : []),
        ...(j.steps ?? []).flatMap((s) => (s.uses ? [s.uses] : [])),
      ]),
    );
    expect(remote.length).toBeGreaterThanOrEqual(80);
    expect(all.map((u) => u.ref).sort()).toEqual(fromYaml.sort());
  });

  it('pins every remote action to a full 40-hex commit SHA', () => {
    expect(
      remote.filter((u) => !SHA_PINNED.test(u.ref)).map((u) => u.where),
      'pin to the tag commit: `uses: owner/repo@<40-hex> # vX.Y.Z`',
    ).toEqual([]);
  });

  // Dependabot rewrites the comment along with the SHA only when the comment
  // names the version. Without it, the pin is unreadable and drifts.
  it('names the pinned release in a # vX.Y.Z comment', () => {
    expect(
      remote
        .filter((u) => !VERSION_COMMENT.test(u.comment))
        .map((u) => `${u.where} (${u.comment || 'no comment'})`),
    ).toEqual([]);
  });

  it('pins each action repo to one SHA and one version everywhere', () => {
    const seen = new Map<string, Set<string>>();
    for (const u of remote) {
      const [path, sha] = u.ref.split('@') as [string, string];
      const repo = path.split('/').slice(0, 2).join('/');
      const pins = seen.get(repo) ?? new Set<string>();
      pins.add(`${sha} ${u.comment}`);
      seen.set(repo, pins);
    }
    const split = [...seen].filter(([, s]) => s.size > 1).map(([r]) => r);
    expect(split).toEqual([]);
  });

  it('dependabot keeps the pins current', () => {
    const cfg = loadYaml(
      readFileSync(join(REPO_ROOT, '.github', 'dependabot.yml'), 'utf-8'),
    ) as { updates: { 'package-ecosystem': string; directory: string }[] };
    expect(
      cfg.updates.some(
        (u) =>
          u['package-ecosystem'] === 'github-actions' && u.directory === '/',
      ),
    ).toBe(true);
  });
});

describe('#1750 every job has a timeout', () => {
  const jobs = FILES.flatMap((f) =>
    Object.entries(parsed(f).jobs ?? {}).map(([id, j]) => ({
      where: `${f} job ${id}`,
      job: j,
    })),
  );

  it('finds the jobs', () => {
    expect(jobs.length).toBeGreaterThanOrEqual(36);
  });

  // A reusable-workflow call (`jobs.<id>.uses`) cannot take timeout-minutes;
  // the called workflow's own jobs carry it. There are none today.
  // 360 is GitHub's default, so a value at or above it bounds nothing.
  it('sets timeout-minutes to a whole number of minutes below 360', () => {
    const bad = jobs
      .filter(({ job }) => job.uses === undefined)
      .filter(({ job }) => {
        const t = job['timeout-minutes'];
        return !(
          Number.isInteger(t) &&
          (t as number) > 0 &&
          (t as number) < 360
        );
      })
      .map(({ where, job }) => `${where}: ${String(job['timeout-minutes'])}`);
    expect(bad).toEqual([]);
  });
});

describe('#1750 docs-lint runs an exact markdownlint-cli version', () => {
  const runs = Object.values(parsed('docs-lint.yml').jobs ?? {})
    .flatMap((j) => j.steps ?? [])
    .map((s) => s.run ?? '')
    .filter((r) => /markdownlint-cli/.test(r));

  it('invokes markdownlint-cli, pinned to x.y.z', () => {
    expect(runs.length).toBe(1);
    expect(runs[0]).toMatch(/\bmarkdownlint-cli@\d+\.\d+\.\d+\s/);
  });
});

/**
 * A registry fetch one workflow line makes: the package spec handed to
 * `npx --yes` (positional or `-p`) or to `npm install -g`. `npx` without
 * `--yes` is not collected: it never fetches unprompted, so in CI it can only
 * run a binary that is already installed.
 */
function registryFetches(line: string): string[] {
  const text = line.trim();
  if (text.startsWith('#')) return [];
  // `out="$(npm install …` must still read as `npm`: drop an opening command
  // substitution or subshell glued to the word. `--package=x` becomes
  // `--package x`, so npxSpecs reads one form.
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/^.*\$\(|^\(+/, ''))
    .flatMap((w) =>
      w.startsWith('--package=') ? ['--package', w.slice(10)] : [w],
    );
  return words
    .flatMap((w, i) => {
      const args = words.slice(i + 1);
      if (w === 'npx') return npxSpecs(args);
      return w === 'npm' ? npmGlobalSpecs(args) : [];
    })
    .map((s) => s.replace(/^['"]|['";)]+$/g, ''));
}

const NPX_YES = new Set(['--yes', '-y']);
const NPX_PACKAGE = new Set(['-p', '--package']);
const NPX_CALL = new Set(['-c', '--call']);

/** The specs `npx <args>` fetches: none unless `--yes` lets it fetch. */
function npxSpecs(args: string[]): string[] {
  let yes = false;
  const found: string[] = [];
  for (let j = 0; j < args.length; j++) {
    const w = args[j]!;
    if (NPX_YES.has(w)) yes = true;
    else if (NPX_PACKAGE.has(w)) found.push(String(args[++j]));
    else if (NPX_CALL.has(w)) break;
    else if (!w.startsWith('-')) {
      // With -p, the first positional is the bin to run, not a package.
      if (found.length === 0) found.push(w);
      break;
    }
  }
  return yes ? found : [];
}

const NPM_INSTALL = new Set(['install', 'i']);
const NPM_GLOBAL = new Set(['-g', '--global']);
// Where the npm command ends: a shell separator, a line continuation, or a
// redirection.
const COMMAND_END = /^[;&|)]|^\\$|^2?>/;

/** The specs `npm <args>` installs globally: none unless it is `install -g`. */
function npmGlobalSpecs(args: string[]): string[] {
  if (!NPM_INSTALL.has(args[0] ?? '')) return [];
  if (!args.some((w) => NPM_GLOBAL.has(w))) return [];
  const end = args.findIndex((w) => COMMAND_END.test(w));
  return args
    .slice(1, end === -1 ? undefined : end)
    .filter((w) => !w.startsWith('-'));
}

/** `@scope/name@1.2.3` → `{ name: '@scope/name', version: '1.2.3' }`. */
function splitSpec(spec: string): { name: string; version: string } {
  const at = spec.lastIndexOf('@');
  return at > 0
    ? { name: spec.slice(0, at), version: spec.slice(at + 1) }
    : { name: spec, version: '' };
}

// The one package allowed to float. AGENTS.md "Harness dependency surface"
// (#318 A): workflows track the newest harness 14.x on purpose, resolve it
// once per run into HARNESS_CLI_EXACT, and log what they got.
const FLOATING_ON_PURPOSE = '@harness-engineering/cli';
const EXACT_SEMVER = /^\d+\.\d+\.\d+$/;
// A tarball or directory on disk is not a registry fetch.
const LOCAL_SPEC = /^(?:\.{0,2}\/|~\/)|\.tgz$/;

describe('#1977 every registry tool a workflow fetches is an exact version', () => {
  it.each([
    [
      'npx --yes markdownlint-cli@0.50.1 "**/*.md"',
      ['markdownlint-cli@0.50.1'],
    ],
    ['  npx --yes ajv-cli@5 validate \\', ['ajv-cli@5']],
    [
      'if ! npx --yes @mermaid-js/mermaid-cli@11 \\',
      ['@mermaid-js/mermaid-cli@11'],
    ],
    [
      'npx --yes -p "$HARNESS_CLI_EXACT" harness check-deps',
      ['$HARNESS_CLI_EXACT'],
    ],
    ['npx --yes -p "$X" -c \'node a.mjs\'', ['$X']],
    ['run: npm install -g npm@^11.5.1', ['npm@^11.5.1']],
    ['if out="$(npm install -g "$HARNESS_CLI" 2>&1)"; then', ['$HARNESS_CLI']],
    ['npm i -g /tmp/canary-test-cli-*.tgz', ['/tmp/canary-test-cli-*.tgz']],
    ['timeout 12m npx vitest run --reporter=json', []],
    ['# - run: npx --yes -p @harness-engineering/cli harness graph', []],
    ['npm install --no-save', []],
    ['npx --yes --package=foo@1.2.3 foo', ['foo@1.2.3']],
  ])('extracts the fetch from %s', (line, want) => {
    expect(registryFetches(line)).toEqual(want);
  });

  const fetches = FILES.flatMap((f) => {
    const wf = parsed(f) as Workflow & { env?: Record<string, string> };
    const env = wf.env ?? {};
    return raw(f)
      .split('\n')
      .flatMap((text, i) =>
        registryFetches(text).map((spec) => {
          // Resolve `$VAR` / `${VAR}` from the workflow env. HARNESS_CLI_EXACT
          // is set at run time from HARNESS_CLI, so it is the harness CLI.
          const v = /^\$\{?(\w+)\}?$/.exec(spec)?.[1];
          const resolved =
            v === undefined
              ? spec
              : v === 'HARNESS_CLI_EXACT'
                ? `${FLOATING_ON_PURPOSE}@resolved-at-run-time`
                : (env[v] ?? spec);
          return { where: `${f}:${i + 1}`, spec: resolved };
        }),
      );
  });
  const registry = fetches.filter((x) => !LOCAL_SPEC.test(x.spec));

  // Zero fetches found would make the pin check below vacuously true.
  it('finds the known fetches, so the scan is not blind', () => {
    const names = new Set(registry.map((x) => splitSpec(x.spec).name));
    for (const n of [
      'npm',
      'ajv-cli',
      'markdownlint-cli',
      '@mermaid-js/mermaid-cli',
      FLOATING_ON_PURPOSE,
    ]) {
      expect(names, n).toContain(n);
    }
  });

  it('pins every one, except the harness CLI, to an exact x.y.z', () => {
    const loose = registry
      .filter((x) => splitSpec(x.spec).name !== FLOATING_ON_PURPOSE)
      .filter((x) => !EXACT_SEMVER.test(splitSpec(x.spec).version))
      .map((x) => `${x.where} ${x.spec}`);
    expect(loose, 'pin it: `<pkg>@x.y.z`').toEqual([]);
  });

  // The exemption covers the harness CLI's deliberate major float only.
  it('floats the harness CLI on its major and nothing wider', () => {
    const harness = registry
      .filter((x) => splitSpec(x.spec).name === FLOATING_ON_PURPOSE)
      .map((x) => splitSpec(x.spec).version)
      .filter((ver) => ver !== 'resolved-at-run-time');
    expect(harness.length).toBeGreaterThan(0);
    expect(harness.filter((ver) => !/^\d+$/.test(ver))).toEqual([]);
  });
});

// The job that can mint the npm trusted-publishing token restores nothing a
// cache could have planted (#1977). Its builds run `npm ci` from the lockfiles
// either way, so the cache bought only seconds.
describe('#1977 release.yml publish restores no cache', () => {
  const steps = parsed('release.yml').jobs?.publish?.steps ?? [];

  it('finds the setup-node step', () => {
    expect(steps.some((s) => /^actions\/setup-node@/.test(s.uses ?? ''))).toBe(
      true,
    );
  });

  it('passes no cache input to setup-node and uses no cache action', () => {
    const cached = steps
      .filter(
        (s) =>
          /^actions\/cache(?:\/restore)?@/.test(s.uses ?? '') ||
          (/^actions\/setup-(?:node|python)@/.test(s.uses ?? '') &&
            s.with?.cache !== undefined),
      )
      .map((s) => s.name ?? s.uses);
    expect(cached).toEqual([]);
  });
});

// pip resolves a range on every run, so `pytest>=8` took a new major into two
// required checks the day it shipped (#1977). Dependabot's pip entry bumps
// the exact pin instead, through a reviewed PR.
describe('#1977 requirements-dev.txt pins every package exactly', () => {
  const reqs = readFileSync(join(REPO_ROOT, 'requirements-dev.txt'), 'utf-8')
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);

  it('lists at least one requirement', () => {
    expect(reqs.length).toBeGreaterThan(0);
  });

  it('pins each with ==x.y.z', () => {
    expect(
      reqs.filter((r) => !/^[A-Za-z0-9._-]+==\d+\.\d+\.\d+$/.test(r)),
    ).toEqual([]);
  });
});

describe('#1750 release.yml publishes only commits that are on main', () => {
  const wf = parsed('release.yml');
  const steps = wf.jobs?.publish?.steps ?? [];
  const gateAt = steps.findIndex((s) =>
    /git merge-base --is-ancestor\b/.test(s.run ?? ''),
  );
  const gate = steps[gateAt];

  it('runs the ancestry check as the step right after checkout', () => {
    expect(gateAt).toBe(1);
    expect(steps[0]?.uses).toMatch(/^actions\/checkout@/);
  });

  // A shallow checkout cannot prove ancestry. The step refuses one, and full
  // history is what keeps that refusal from firing on every release.
  it('checks out full history', () => {
    expect(steps[0]?.with?.['fetch-depth']).toBe(0);
  });

  it('cannot fail soft or be skipped', () => {
    expect(gate?.['continue-on-error']).toBeUndefined();
    expect(gate?.if).toBeUndefined();
    expect(gate?.shell).toBe('bash');
  });

  it('sits ahead of every install, build, and publish step', () => {
    const first = steps.findIndex(
      (s, i) => i > 0 && (s.uses !== undefined || /\bnpm\b/.test(s.run ?? '')),
    );
    expect(first).toBeGreaterThan(gateAt);
  });

  describe('the real step body', () => {
    const root = mkdtempSync(join(tmpdir(), 'release-ancestry-'));
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    const git = (cwd: string, ...args: string[]) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf-8' });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const ident = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];

    // origin: main has two commits; `side` forks off the first and is never
    // merged. That is the "tag an unmerged commit" case the issue describes.
    const origin = join(root, 'origin');
    git(root, 'init', '-q', '-b', 'main', origin);
    git(origin, ...ident, 'commit', '-q', '--allow-empty', '-m', 'base');
    const base = git(origin, 'rev-parse', 'HEAD');
    git(origin, ...ident, 'commit', '-q', '--allow-empty', '-m', 'tip');
    const tip = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'checkout', '-q', '-b', 'side', base);
    git(origin, ...ident, 'commit', '-q', '--allow-empty', '-m', 'unmerged');
    const unmerged = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'checkout', '-q', 'main');

    const full = join(root, 'full');
    git(root, 'clone', '-q', `file://${origin}`, full);
    const shallow = join(root, 'shallow');
    git(root, 'clone', '-q', '--depth', '1', `file://${origin}`, shallow);

    // `shell: bash` runs `bash --noprofile --norc -eo pipefail {0}`.
    const run = (cwd: string, sha: string) => {
      const r = spawnSync(
        'bash',
        [
          '--noprofile',
          '--norc',
          '-eo',
          'pipefail',
          '-c',
          gate?.run ?? 'exit 99',
        ],
        {
          cwd,
          encoding: 'utf-8',
          env: {
            PATH: process.env.PATH ?? '',
            HOME: root,
            GITHUB_SHA: sha,
            GITHUB_REF_NAME: 'v0.0.1',
          },
        },
      );
      return { status: r.status, out: `${r.stdout}${r.stderr}` };
    };

    it('passes a tag on main, at the tip or behind it', () => {
      expect(run(full, tip).status).toBe(0);
      expect(run(full, base).status).toBe(0);
    });

    it('fails a tag on a commit that never reached main', () => {
      const r = run(full, unmerged);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/::error::.*not on main/);
    });

    it('fails, never skips, in a shallow checkout', () => {
      const r = run(shallow, tip);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/::error::.*shallow/);
    });

    it('fails when GITHUB_SHA is empty or not a commit', () => {
      expect(run(full, '').status).not.toBe(0);
      expect(run(full, 'f'.repeat(40)).status).not.toBe(0);
    });
  });
});

// verify-bins polls the registry ATTEMPTS x 30 s before it abstains (#1331).
// A timeout inside that window would kill the job before it could report
// "NOT verified", which turns a readable exit 3 into a bare cancellation.
describe('#1750 verify-bins outlasts its own registry poll', () => {
  const job = parsed('release.yml').jobs?.['verify-bins'];
  const script = (job?.steps ?? []).map((s) => s.run ?? '').join('\n');
  const attempts = Number(/\bATTEMPTS=(\d+)/.exec(script)?.[1]);
  const gap = Number(/\bsleep (\d+)/.exec(script)?.[1]);

  it('has a timeout above the poll window plus a few minutes of setup', () => {
    expect(attempts).toBeGreaterThan(0);
    expect(gap).toBeGreaterThan(0);
    const windowMinutes = ((attempts - 1) * gap) / 60;
    expect(Number(job?.['timeout-minutes'])).toBeGreaterThanOrEqual(
      Math.ceil(windowMinutes) + 5,
    );
  });
});
