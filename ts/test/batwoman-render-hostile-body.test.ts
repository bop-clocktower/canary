/**
 * The report body shows PR-controlled file paths inertly (#2013).
 *
 * `verdict.file` is a merged PR's file name from the gh files endpoint, and a
 * fork author chooses it; the probes then compose `explanation` and `evidence`
 * around that same path. `batwoman.yml` runs on push to `main`, so all three
 * reach a trusted run's log. The body uses `visible`, not `plain`: a path is
 * something the reader must find on disk, so its hidden bytes are shown as
 * `\x1b` / `\u{202e}` rather than deleted. That keeps the OSC 8 target as
 * printed text, which is why these rows are checked with `expectNoRaw` and a
 * forged-line scan rather than with `expectInert`'s no-URL clause.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildBatwomanCommand } from '../src/batwoman-cli.js';
import { renderReport } from '../src/analysis/batwoman/render.js';
import { judgeRuns } from '../src/analysis/batwoman/run-window.js';
import { WIDTH } from '../src/analysis/batwoman/text.js';
import type {
  ExerciseVerdict,
  RunHistory,
} from '../src/analysis/batwoman/verdict.js';
import { defaultMainDeps, type MainDeps } from '../src/main-deps.js';
import { resolvePersona } from '../src/core/persona.js';
import { FIXTURE_REGISTRY, HEADER, MIXED, v } from './batwoman-testkit.js';
import { FORGED, HOSTILE, expectNoRaw } from './hostile-text-testkit.js';

/** HOSTILE as `visible({ quote: false })` prints it: every byte, shown. */
const SHOWN =
  'evil\\x1b[2J\\x1b]8;;https://evil.test\\x07L\\x1b]8;;\\x07' +
  '\\u{202e}b\\u{200b}c\\x9b2Jd\\x0aFORGED';

const REGISTERS = [
  ['brief', 'junior'],
  ['guided', 'manual'],
  ['terse', 'sdet'],
] as const;

function render(verdicts: ExerciseVerdict[], register: string): string {
  return renderReport({
    header: HEADER,
    repo: 'canary',
    verdicts,
    persona: resolvePersona({ explicit: register, registry: FIXTURE_REGISTRY }),
  });
}

/** No raw escape or hidden byte, and no line the hostile value forged. */
function expectShownInert(output: string): void {
  expectNoRaw(output);
  for (const line of output.split('\n')) {
    expect(line.trimStart().startsWith(FORGED)).toBe(false);
  }
}

describe('batwoman report body, hostile file paths (#2013)', () => {
  it.each(REGISTERS)(
    '%s: the path, sentence and evidence are inert',
    (_, id) => {
      const row = v(
        HOSTILE,
        'not-exercised',
        `${HOSTILE} last ran before this fix merged.`,
        `gh run list --workflow ${HOSTILE}`,
      );
      const output = render([row], id);
      expectShownInert(output);
      // Shown, not deleted: the reader can still find the file on disk.
      expect(output.replaceAll('\n', '')).toContain(SHOWN.slice(0, 20));
    },
  );

  it.each(REGISTERS)('%s: a probe-composed verdict is inert', (_, id) => {
    const file = `.github/workflows/${HOSTILE}.yml`;
    const history: RunHistory = {
      runs: [{ createdAt: new Date('2026-09-01T00:00:00Z'), conclusion: 'x' }],
      complete: true,
    };
    const verdict = judgeRuns(file, history, {
      mergedAt: HEADER.mergedAt,
      repo: 'canary',
      runs: { runsForWorkflow: () => Promise.resolve(history) },
      root: '/nonexistent-batwoman-2013',
      deleted: new Set(),
    });
    // The probe still composes from the raw path; only the render cleans it.
    expect(verdict.evidence).toContain(file);
    expectShownInert(render([verdict], id));
  });

  it.each(REGISTERS)(
    '%s: a long hostile path is shown within width',
    (_, id) => {
      const row = v(`src/${HOSTILE.repeat(3)}.ts`, 'no-probe', 'No probe.');
      const lines = render([row], id).split('\n');
      const body = lines.slice(lines.findIndex((l) => l.includes('src/')));
      for (const line of body) expect(line.length).toBeLessThanOrEqual(WIDTH);
    },
  );

  it('prints ordinary paths, sentences and evidence unchanged', () => {
    const output = render(MIXED, 'junior');
    expect(output).toContain(
      '\n    .github/workflows/refresh-arch-baseline.yml\n',
    );
    expect(output).toContain(
      '      Read: gh run list --workflow refresh-arch-baseline.yml',
    );
    expect(output).toContain('`refresh-baseline` label.');
    const unicode = v('docs/café — notes.md', 'no-probe', 'Plain café text.');
    expect(render([unicode], 'sdet')).toContain(
      '  - docs/café — notes.md  no-probe\n    Plain café text.',
    );
  });
});

describe('batwoman --json keeps the raw path (#2013)', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'batwoman-2013-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  async function run(argv: string[]): Promise<string> {
    let out = '';
    const deps: MainDeps = {
      ...defaultMainDeps(),
      out: (s) => {
        out += `${s}\n`;
      },
      err: () => undefined,
    };
    await buildBatwomanCommand(deps, {
      resolveClosure: () =>
        Promise.resolve({
          header: HEADER,
          pullRequest: 1,
          files: [`src/${HOSTILE}.ts`],
          deleted: new Set<string>(),
        }),
      runHistory: () => ({
        runsForWorkflow: () => Promise.resolve({ runs: [], complete: true }),
      }),
      repo: () => 'bop-clocktower/canary',
      root: () => root,
      registry: FIXTURE_REGISTRY,
    }).parseAsync(['node', 'batwoman', ...argv]);
    return out;
  }

  it('carries the exact path in --json and shows it in the report', async () => {
    const json = JSON.parse(await run(['--issue', '749', '--json'])) as {
      files: Array<{ file: string }>;
    };
    expect(json.files.map((f) => f.file)).toEqual([`src/${HOSTILE}.ts`]);
    expectShownInert(await run(['--issue', '749']));
  });
});
