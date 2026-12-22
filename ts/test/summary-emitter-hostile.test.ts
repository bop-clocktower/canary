/**
 * #1964: `guardian analyze` posts its impact summary inert.
 *
 * The OpenAPI path and method come from the spec in the PR, and the affected
 * test names from the repository's tests, so both are PR content on their way
 * into `gh pr comment --body`. The endpoint is a fence-safe code span and a
 * test name is escaped Markdown inside its own emphasis.
 */
import { describe, expect, it } from 'vitest';

import { ChangeType } from '../src/guardian/diff-extractor.js';
import { ImpactGap, Severity } from '../src/guardian/impact-mapper.js';
import { buildSummary } from '../src/guardian/summary-emitter.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
} from './hostile-text-testkit.js';

function gap(
  changeType: ChangeType,
  path: string,
  method: string,
  tests: string[],
): ImpactGap {
  return new ImpactGap({
    path,
    method,
    operation_id: 'op',
    change_type: changeType,
    severity: Severity.HIGH,
    affected_tests: tests,
  });
}

/** One gap of each kind, every text field planted with `value`. */
function summary(value: string): string {
  const kinds = [ChangeType.ADDED, ChangeType.REMOVED, ChangeType.CHANGED];
  return buildSummary(
    kinds.map((k) => gap(k, value, value, [value])),
    'abc1234def',
    value,
  );
}

describe('guardian analyze summary, hostile text (#1964)', () => {
  it('carries the Markdown probe in a path, method and test name inert', () => {
    expectInertMarkdown(summary(MD_PROBE));
  });

  it('carries the escape-sequence probe inert', () => {
    expectInert(summary(HOSTILE));
  });

  it('keeps a path with a backtick inside its code span', () => {
    const md = buildSummary(
      [gap(ChangeType.ADDED, '/a`b @octocat', 'get', [])],
      'abc1234',
      'api',
    );
    expect(md).toContain('``GET /a`b @octocat``');
  });

  it('renders ordinary values unchanged (control)', () => {
    const md = buildSummary(
      [gap(ChangeType.REMOVED, '/v2/old', 'delete', ['deletes an order'])],
      'abc1234def',
      'api',
    );
    expect(md).toContain('**Commit:** abc1234d  \n**Suite:** api');
    expect(md).toContain('- \u{1F7E0} `DELETE /v2/old`');
    expect(md).toContain('  - Affected test: _deletes an order_');
    expect(md).toContain('Remove/update tests for `DELETE /v2/old`');
  });
});
