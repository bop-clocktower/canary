/**
 * `canary rewind` prints a run id, test name, statuses, commits and the
 * recorded error, all read from the history store (#2000). The text form
 * must print each inert.
 */
import { describe, expect, it } from 'vitest';

import {
  renderRewind,
  type RewindReport,
} from '../src/analysis/rewind/render.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

function report(value: string): RewindReport {
  return {
    runId: value,
    test: value,
    commit: value,
    fidelity: [{ dimension: 'code', status: 'exact', reason: value }],
    attempts: 2,
    statuses: [value, 'failed'],
    outcome: 'intermittent',
    recorded: {
      test_name: value,
      status: 'failed',
      error_text: value,
      duration_ms: 5,
    },
    green: {
      run: {
        run_id: value,
        suite: value,
        commit_sha: value,
        tests: [{ test_name: value, status: 'passed', duration_ms: 3 }],
      },
      distance: 1,
    },
  } as unknown as RewindReport;
}

describe('rewind output (#2000)', () => {
  it('prints every stored field inert', () => {
    const out = renderRewind(report(HOSTILE), false);
    expect(out).toContain('Nearest green: evil');
    expectInert(out);
  });

  it('prints a normal report unchanged', () => {
    expect(renderRewind(report('t1'), false)).toContain('Rewind t1 \u00B7 t1');
  });
});
