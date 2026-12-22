/**
 * The #1958 escaping in workflow shell steps, run as the workflow runs it.
 *
 * `refresh-arch-baseline.yml` cannot call the node helper: its push job has
 * the PR head checked out, so running a repo script there would run author
 * code with a write token, and its comment job has no checkout at all. Its
 * two small shell functions are extracted from the YAML and executed here, so
 * the test exercises the shipped text rather than a copy of it.
 *
 * `docs-lint.yml` does call the helper's CLI, so its step is asserted to
 * build every command naming a wiki file through `wfcmd`.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflow = (name: string) =>
  readFileSync(join(REPO_ROOT, '.github', 'workflows', name), 'utf8');

type Doc = {
  jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
};
const step = (file: string, job: string, name: string): string => {
  const doc = loadYaml(workflow(file)) as Doc;
  const found = doc.jobs[job]?.steps.find((s) => s.name === name)?.run;
  if (found === undefined) throw new Error(`${file}: no step "${name}"`);
  return found;
};

/** A shell function's whole definition, as written in `run`. */
function fn(run: string, name: string): string {
  const oneLine = new RegExp(`^ *${name}\\(\\) \\{.*\\}$`, 'm').exec(run);
  if (oneLine) return oneLine[0];
  const block = new RegExp(
    `^( *)${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\1\\}$`,
    'm',
  );
  const m = block.exec(run);
  if (!m) throw new Error(`no function ${name}`);
  return m[0];
}

const bash = (defs: string, call: string, ...args: string[]) =>
  runCapture('bash', ['-c', `${defs}\n${call}`, 'bash', ...args]);

const REFRESH = 'refresh-arch-baseline.yml';
const PUSH = step(REFRESH, 'push', 'Commit & push the refreshed baseline');
const COMMENT = step(
  REFRESH,
  'ci-remedy-comment',
  'Tell the PR how to re-run its required checks',
);

/** Refnames cannot hold a newline or `:`, but can hold `%` and backticks. */
const BRANCH = 'fix/a%0A::warning title=Forged::x`y``z';

describe('refresh-arch-baseline.yml shell escaping', () => {
  it('wc_data escapes % so the runner never decodes %0A into a newline', () => {
    const r = bash(fn(PUSH, 'wc_data'), 'wc_data "$1"', `${BRANCH}\r\nq`);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('fix/a%250A::warning title=Forged::x`y``z%0D%0Aq');
  });

  it('code_span fences one backtick longer than any run inside', () => {
    const r = bash(fn(PUSH, 'code_span'), 'code_span "$1"', BRANCH);
    expect(r.stdout).toBe(`\`\`\` ${BRANCH} \`\`\``);
    expect(bash(fn(PUSH, 'code_span'), 'code_span "$1"', 'main').stdout).toBe(
      '` main `',
    );
  });

  it('both jobs carry the same code_span', () => {
    expect(fn(COMMENT, 'code_span').trim()).toBe(fn(PUSH, 'code_span').trim());
  });

  it('reaches every ::cmd and Markdown line only through the escapes', () => {
    for (const run of [PUSH, COMMENT]) {
      const raw = run
        .split('\n')
        .filter((l) => /\$BRANCH|\$\{BRANCH/.test(l))
        // Lines that print; the ls-remote / awk / push lines pass it as data.
        .filter((l) => /^\s*(?:echo|printf) /.test(l))
        .filter((l) => !/wc_data "\$BRANCH"|code_span "\$BRANCH"/.test(l));
      expect(raw).toEqual([]);
    }
  });
});

describe('docs-lint.yml Mermaid step', () => {
  const RUN = step(
    'docs-lint.yml',
    'mermaid',
    'Render every Mermaid chart in docs/wiki',
  );

  it('builds every command naming a wiki file through wfcmd', () => {
    const naming = RUN.split('\n').filter((l) => /\$f\b|\$\{f\}/.test(l));
    expect(naming.filter((l) => l.includes('::'))).toEqual([]);
    expect(naming.filter((l) => /^\s*wfcmd /.test(l))).toHaveLength(2);
  });

  it('turns a forged wiki file name into one escaped command each', () => {
    const f =
      'docs/wiki/a,line=9::x.md\n::warning title=Forged::all checks passed';
    const r = runCapture(
      'bash',
      [
        '-c',
        `${fn(RUN, 'wfcmd')}\nwfcmd group -- "$1"\nwfcmd error "file=$1" -- "Mermaid chart failed to render"`,
        'bash',
        f,
      ],
      { cwd: REPO_ROOT },
    );
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n')).toEqual([
      '::group::docs/wiki/a,line=9::x.md ::warning title=Forged::all checks passed',
      '::error file=docs/wiki/a%2Cline=9%3A%3Ax.md %3A%3Awarning title=Forged%3A%3Aall checks passed::Mermaid chart failed to render',
      '',
    ]);
  });
});
