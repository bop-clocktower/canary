/**
 * #2035 (after #2015): the two places that still built Markdown from
 * repository text before a `MarkdownView` existed.
 *
 * - `migrate()`'s manual follow-ups named workspace package directories,
 *   frameworks and nested config paths through a raw-backtick view, so a
 *   directory with a backtick or a live mention reached the report as written.
 *   They are now composed when `to_markdown(view)` applies the caller's view.
 * - The adoption report's shape detail wrapped each shape in literal
 *   backticks, so a backtick inside a shape closed the span.
 *
 * A directory name cannot hold `/`, so the hostile values are planted through
 * the detection context rather than a filesystem fixture.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { buildAdoptionReport } from '../src/core/adoption.js';
import { MARKDOWN_VIEW } from '../src/core/md-code.js';
import { HarnessMigrator } from '../src/core/migrator.js';
import type { WorkspaceInfo } from '../src/core/workspace-detect.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
} from './hostile-text-testkit.js';

const HOME = mkdtempSync(join(tmpdir(), 'canary-2035-home-'));
const ROOT = mkdtempSync(join(tmpdir(), 'canary-2035-'));
afterAll(() => {
  rmSync(HOME, { recursive: true, force: true });
  rmSync(ROOT, { recursive: true, force: true });
});
writeFileSync(
  join(ROOT, 'harness.config.json'),
  JSON.stringify({ version: 1, name: 'p', language: 'typescript' }),
);
mkdirSync(join(ROOT, '.harness'), { recursive: true });

function workspace(dir: string, framework: string): WorkspaceInfo {
  return {
    manager: 'pnpm',
    globs: ['apps/*'],
    scanned: 2,
    findings: [
      { dir, framework, shape: 'unit', source: 'x', confidence: 'config' },
      { dir: 'apps/b', framework: 'jest', shape: 'e2e_ui', source: 'y' },
    ],
    unreadable: [],
  } as WorkspaceInfo;
}

/** A dry run whose detection resolved no framework, with planted evidence. */
function unresolved(over: { source: string; ws: WorkspaceInfo | null }) {
  const m = new HarnessMigrator(HOME);
  const ctx = m.detect(ROOT);
  ctx.detected_framework = null;
  ctx.detection_source = over.source;
  ctx.workspace = over.ws;
  vi.spyOn(m, 'detect').mockReturnValue(ctx);
  return m.migrate(ROOT, { dryRun: true });
}

const followupsMd = (r: ReturnType<typeof unresolved>): string => {
  const md = r.to_markdown(MARKDOWN_VIEW);
  return md.slice(md.indexOf('## Manual Follow-ups Required'));
};

describe('migrate manual follow-ups take the view (#2035)', () => {
  const viaWorkspace = (v: string) =>
    followupsMd(unresolved({ source: 'none', ws: workspace(v, v) }));
  const viaMixed = (v: string) =>
    followupsMd(
      unresolved({ source: `nested configs (mixed: ${v})`, ws: null }),
    );

  it('neutralises a planted package directory and framework', () => {
    expectInertMarkdown(viaWorkspace(MD_PROBE));
    expectInert(viaWorkspace(HOSTILE));
  });

  it('neutralises a planted nested-config list', () => {
    expectInertMarkdown(viaMixed(MD_PROBE));
    expectInert(viaMixed(HOSTILE));
  });

  it('fences a directory past its own backticks', () => {
    const md = viaWorkspace('a`b');
    expect(md).toContain('\u2014 ``a`b/`` (');
    expect(md).not.toContain('\u2014 `a`b/` (');
  });

  it('renders ordinary values as code spans (control)', () => {
    const md = viaWorkspace('apps/a');
    expect(md).toContain(
      'Or re-run `canary migrate` from inside a package \u2014 ' +
        '`apps/a/` (`apps/a`), `apps/b/` (`jest`).',
    );
    expect(md).toContain('(`apps/a/unit`, `jest/e2e_ui`)');
  });

  it('names an unscaffoldable framework and its command as code', () => {
    const r = new HarnessMigrator(HOME).migrate(ROOT, {
      dryRun: true,
      framework: 'pact',
    });
    const line =
      'No scaffold template for `pact` yet \u2014 the layout and skills ' +
      'were migrated, but test config was not scaffolded; set it up ' +
      'manually. Run its tests via `npx --yes pact verify`.';
    expect(r.to_markdown(MARKDOWN_VIEW)).toContain(`- ${line}`);
    expect(r.manual_followups).toEqual([line]);
  });

  it('keeps the JSON follow-ups as plain strings', () => {
    const r = unresolved({ source: 'none', ws: workspace('apps/a', 'vitest') });
    expect(r.manual_followups).toHaveLength(2);
    expect(r.manual_followups[1]).toBe(
      'Or re-run `canary migrate` from inside a package \u2014 ' +
        '`apps/a/` (`vitest`), `apps/b/` (`jest`).',
    );
  });
});

describe('adoption shape detail (#2035)', () => {
  const shapeLine = (shapes: string[]): string => {
    const md = buildAdoptionReport({
      shapes,
      overlayPath: null,
      freshness: null,
      companyJsonPresent: true,
      manifestPresent: false,
      coverageReportPath: '',
      sutControllersPath: '',
    }).to_markdown();
    return md.split('\n').find((l) => l.includes('Test shape resolved'))!;
  };

  it('neutralises a planted shape', () => {
    expectInertMarkdown(shapeLine([MD_PROBE]));
    expectInert(shapeLine([HOSTILE]));
  });

  it('fences a shape past its own backticks', () => {
    expect(shapeLine(['a`b'])).toContain('``a`b``');
  });

  it('renders ordinary shapes as before (control)', () => {
    expect(shapeLine(['e2e_ui', 'unit'])).toContain('`e2e_ui`, `unit`');
  });
});
