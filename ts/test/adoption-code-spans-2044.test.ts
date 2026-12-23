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

/**
 * #2066: the last literal-backtick spans in adoption.ts -- the absent skill
 * names and the two portable-path pointers, all repository/config text.
 */
function withSkill(skill: string): AdoptionInput {
  const base = input('/o', 'w.yml');
  return {
    ...base,
    freshness: new FreshnessReport(
      'e2e_ui',
      '/o',
      [new SkillFreshnessResult(skill, skill, 'missing', 'absent')],
      [],
      ['e2e_ui'],
    ),
  };
}

function withPaths(coverage: string, controllers: string): AdoptionInput {
  return {
    ...input('/o', 'w.yml'),
    coverageReportPath: coverage,
    sutControllersPath: controllers,
  };
}

describe('adoption report code spans (#2066)', () => {
  it('fences an absent skill name holding a backtick', () => {
    expect(detail(withSkill('gu`ard'), 'skills')).toBe(
      '1 of 1 matching skill(s) not deployed: ``gu`ard``',
    );
  });

  it('fences a coverage_report_path holding a backtick', () => {
    expect(detail(withPaths('cov`x/lcov.info', ''), 'path_pointers')).toBe(
      'coverage_report_path=``cov`x/lcov.info``',
    );
  });

  it('fences a sut_controllers_path holding a backtick', () => {
    expect(detail(withPaths('', 'src`/ctl'), 'path_pointers')).toBe(
      'sut_controllers_path=``src`/ctl``',
    );
  });

  it('pads a leading backtick and flattens a newline in each value', () => {
    expect(detail(withSkill('`sk\nx'), 'skills')).toContain('`` `sk x ``');
    expect(detail(withPaths('`c\nx', '`s\ny'), 'path_pointers')).toBe(
      'coverage_report_path=`` `c x ``, sut_controllers_path=`` `s y ``',
    );
  });

  it('keeps ordinary values in single-backtick spans', () => {
    expect(detail(withSkill('guardian'), 'skills')).toBe(
      '1 of 1 matching skill(s) not deployed: `guardian`',
    );
    expect(
      detail(
        withPaths('coverage/lcov.info', 'src/controllers'),
        'path_pointers',
      ),
    ).toBe(
      'coverage_report_path=`coverage/lcov.info`, ' +
        'sut_controllers_path=`src/controllers`',
    );
  });

  it('carries the fenced values into the rendered Markdown', () => {
    const md = buildAdoptionReport({
      ...withSkill('gu`ard'),
      coverageReportPath: 'cov`x',
    }).to_markdown();
    expect(md).toContain('``gu`ard``');
    expect(md).toContain('coverage_report_path=``cov`x``');
  });
});
