/**
 * #2044 part 1: the adoption report's overlay path and absent workflow names
 * are repository text, so they reach the Markdown through `mdCode`. Wrapped
 * in literal backticks, a backtick in the value closed the span early -- the
 * bug #2041 fixed for the shape detail.
 */

import { describe, expect, it } from 'vitest';

import {
  buildAdoptionReport,
  type AdoptionInput,
} from '../src/core/adoption.js';
import {
  FreshnessReport,
  SkillFreshnessResult,
  WorkflowInstallResult,
} from '../src/core/migrator.js';

function input(overlayPath: string, workflow: string): AdoptionInput {
  return {
    shapes: ['e2e_ui'],
    overlayPath,
    freshness: new FreshnessReport(
      'e2e_ui',
      overlayPath,
      [new SkillFreshnessResult('guardian', 'guardian', 'current', 'ok')],
      [new WorkflowInstallResult(workflow, 'guardian', 'missing', 'absent')],
      ['e2e_ui'],
    ),
    companyJsonPresent: true,
    manifestPresent: true,
    coverageReportPath: '',
    sutControllersPath: '',
  };
}

function detail(report: AdoptionInput, id: string): string {
  const found = buildAdoptionReport(report).pieces.find((p) => p.id === id);
  return found!.detail;
}

describe('adoption report code spans (#2044)', () => {
  it('fences an overlay path holding a backtick past its run', () => {
    expect(detail(input('/o/a`b', 'w.yml'), 'overlay')).toBe('``/o/a`b``');
  });

  it('fences an absent workflow name holding a backtick', () => {
    const d = detail(input('/o', 'ci`x.yml'), 'workflows');
    expect(d.startsWith('``ci`x.yml`` (missing)')).toBe(true);
  });

  it('pads a value that starts with a backtick, and flattens a newline', () => {
    expect(detail(input('`/o\nx', 'w.yml'), 'overlay')).toBe('`` `/o x ``');
  });

  it('keeps an ordinary value in a single-backtick span', () => {
    expect(detail(input('/overlays/acme', 'w.yml'), 'overlay')).toBe(
      '`/overlays/acme`',
    );
    expect(detail(input('/o', 'canary-guardian.yml'), 'workflows')).toContain(
      '`canary-guardian.yml` (missing)',
    );
  });

  it('carries the fenced values into the rendered Markdown', () => {
    const md = buildAdoptionReport(input('/o/a`b', 'ci`x.yml')).to_markdown();
    expect(md).toContain('``/o/a`b``');
    expect(md).toContain('``ci`x.yml``');
  });
});
