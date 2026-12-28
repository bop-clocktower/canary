/**
 * #2015 (phase 3 of #1966): the Markdown renderers neutralise repository text
 * at the source. `block()` at the CLI only made hidden bytes visible; Markdown
 * stayed live, a newline in a field still started a line, and a backtick in a
 * skill name closed its code span. Each renderer gets both probes: MD_PROBE
 * (a live mention, issue reference, link and tag) and HOSTILE (escapes and a
 * newline before a forged line).
 */
import { describe, expect, it } from 'vitest';

import {
  renderBrief,
  renderVerify,
} from '../src/analysis/judomaster/render.js';
import type { RegressionBrief } from '../src/analysis/judomaster/types.js';
import { MARKDOWN_VIEW } from '../src/core/md-code.js';
import {
  FreshnessReport,
  MigrationReport,
  SkillDeployResult,
  SkillFreshnessResult,
  WorkflowInstallResult,
} from '../src/core/migrator.js';
import { buildFromRoot } from '../src/coverage-map/build.js';
import type { GradedMap } from '../src/coverage-map/grading/types.js';
import { renderMarkdown } from '../src/coverage-map/report/render.js';
import {
  FORGED,
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
  expectNoRaw,
} from './hostile-text-testkit.js';

const both = (render: (v: string) => string): void => {
  expectInertMarkdown(render(MD_PROBE));
  expectInert(render(HOSTILE));
};

/**
 * As `both`, for a renderer that also shows lines verbatim in a fence (an
 * excerpt, a runner tail): there the OSC 8 target is shown as text, with its
 * escape bytes as `\x1b`, so only raw bytes and forged lines are checked.
 */
const shown = (render: (v: string) => string): void => {
  expectInertMarkdown(render(MD_PROBE));
  const out = render(HOSTILE);
  expectNoRaw(out);
  for (const line of out.split('\n'))
    expect(line.trimStart().startsWith(FORGED)).toBe(false);
};

function migration(v: string): string {
  return new MigrationReport({
    framework: v,
    shape: v,
    dry_run: true,
    detection_source: v,
    detection_confidence: v,
    would_create: [v],
    skipped_configs: [v],
    preserved_files: [v],
    existing_suites: [{ dir: v, config: v, test_count: 1 }],
    config_warnings: [v],
    deployed_skills: [
      new SkillDeployResult(v, 'dry_run'),
      new SkillDeployResult(v, 'skipped', v),
      new SkillDeployResult(v, 'refused', v),
    ],
    installed_workflows: [new WorkflowInstallResult(v, v, 'conflict', v)],
    workspace: {
      manager: 'pnpm',
      globs: ['apps/*'],
      scanned: 1,
      findings: [{ dir: v, framework: v, shape: v, source: v, confidence: v }],
      unreadable: [v],
    },
    shapes: [v],
  }).to_markdown(MARKDOWN_VIEW);
}

function freshness(v: string): string {
  return new FreshnessReport(
    v,
    'overlay',
    ['stale', 'missing', 'local_edit', 'refused'].map(
      (status) => new SkillFreshnessResult(v, v, status, v),
    ),
    [new WorkflowInstallResult(v, v, 'outdated', v)],
    [v, v],
  ).to_markdown(MARKDOWN_VIEW);
}

describe('migrate reports (#2015)', () => {
  it('neutralise every field of the migration report', () => both(migration));
  it('neutralise every field of the freshness report', () => both(freshness));

  it('fences a skill name past its own backticks', () => {
    const md = freshness('a``b');
    expect(md).toContain('- ```a``b```');
    expect(md).not.toContain('- `a``b`');
  });

  it('prints ordinary values in plain code spans (control)', () => {
    expect(migration('e2e_ui')).toContain('**Shape:** `e2e_ui`');
    expect(freshness('guardian')).toContain('- `guardian` \u2014 guardian');
  });
});

const FIXTURE = new URL('./fixtures/coverage-map/monorepo', import.meta.url)
  .pathname;
const built = buildFromRoot(FIXTURE, { runs: [] });
if (built.map === null) throw new Error(built.errors.join('\n'));
const base: GradedMap = built.map;

// Every repository-text key the renderer reads; enums and counts stay real.
const TEXT_KEYS = new Set([
  'id',
  'file',
  'path',
  'reason',
  'issue',
  'title',
  'level',
  'template',
  'into',
  'journey',
  'deployable',
  'method',
  'source',
  'finder',
  'error',
  'dir',
  'markers',
  'journeys',
  'levels',
  // P2 grading: a stale cell's last run time comes from a report file.
  'lastRun',
]);

/** The map with every repository string replaced by `v` (a tree walk). */
function plant(node: unknown, v: string, key = ''): unknown {
  if (typeof node === 'string') return TEXT_KEYS.has(key) ? v : node;
  if (Array.isArray(node)) return node.map((n) => plant(n, v, key));
  if (node === null || typeof node !== 'object') return node;
  return Object.fromEntries(
    Object.entries(node).map(([k, n]) => [k, plant(n, v, k)]),
  );
}

describe('coverage-map renderMarkdown (#2015)', () => {
  const render = (v: string): string =>
    renderMarkdown({
      ...(plant(base, v) as GradedMap),
      skippedTracked: [{ dir: v, files: 1 }],
      endpoints: [{ deployable: v, method: v, path: v, source: v }],
      finderFailures: [{ deployable: v, finder: v, error: v }],
      unplaced: [{ file: v, title: v, level: v, reason: 'no-journey' }],
    } as GradedMap);

  it('neutralises every name, path, glob and error', () => both(render));

  it('keeps a table row one row when a name holds a pipe', () => {
    expect(render('a | b')).toContain('| a \\| b |');
  });
});

function brief(v: string): RegressionBrief {
  const frame = {
    file: v,
    path: v,
    line: 3,
    fn: v,
    status: 'resolved' as const,
  };
  return {
    schema: 'canary-judomaster-brief/1',
    format: 'v8',
    errorType: v,
    message: v,
    signature: { text: v, kind: 'message' },
    suspect: { ...frame, excerpt: [v, '```', `${v} \`\`\`\``] },
    frames: [frame],
    chain: [
      { errorType: v, message: v, relation: 'cause', start: 0, suspect: frame },
    ],
    framework: 'vitest',
    outputPath: v,
    requirement: v,
  };
}

describe('judomaster renderers (#2015)', () => {
  it('renderBrief neutralises every trace field', () =>
    shown((v) => renderBrief(brief(v))));

  it('renderVerify neutralises the label, warnings, reason and tail', () =>
    shown((v) =>
      renderVerify({
        verdict: 'unverified',
        label: v,
        vacuity: false,
        reason: v,
        warnings: [v],
        tail: [v, '```'],
      }),
    ));

  it('fences an excerpt longer than any backtick run inside it', () => {
    const md = renderBrief(brief('x'));
    expect(md).toContain('\n`````text\nx\n```\nx ````\n`````');
  });
});
