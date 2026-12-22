// canary-unquarantine prints ledger rows, markers and the trial plan on
// stdout. Each field is repository text (a test title, a file name, a marker),
// so it goes through the shared `plain` (lib/hardening, ADR 0051, #1906): no
// ESC, C1, bidi or other format character reaches the terminal, and no field
// can add a line of its own. #1911 covered the stderr paths only.
import { describe, expect, it } from 'vitest';

import {
  renderText,
  renderTrialPlan,
} from '../claude-code/canary-unquarantine/scripts/report.mjs';

const RAW = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HOSTILE = 'x\u001b]0;owned\u0007\n  - forged row\u202e\u200b\u009b2J';
const SHOWN = 'x - forged row';

/** Every line but the newlines the renderer itself writes. */
const rawIn = (text: string) => text.split('\n').filter((l) => RAW.test(l));

function result() {
  const row = {
    class: 'candidate',
    test: HOSTILE,
    file: `t/${HOSTILE}.ts`,
    line: 3,
    markerLine: 3,
    marker: `skip${HOSTILE}`,
    why: `blocker closed${HOSTILE}`,
  };
  const marker = {
    test: HOSTILE,
    file: `u/${HOSTILE}.ts`,
    markerLine: 9,
    marker: 'test.skip',
    names: [`ABC-1${HOSTILE}`],
  };
  return {
    rows: [row],
    unledgered: [marker],
    counts: { candidate: 1, stale: 0, unlinked: 0, blocked: 0 },
    denominator: {
      rows_read: 1,
      resolved: 1,
      abstained: 0,
      not_tracker_questions: 0,
    },
    verdict: { status: 'action', actionable: 1 },
    scannedFiles: 1,
  };
}

describe('canary-unquarantine report: stdout sinks are plain (#1906)', () => {
  it('renders a hostile ledger row and marker inert, one field per line', () => {
    const text = renderText(result(), { ledger: 'ledger.json' });
    expect(rawIn(text)).toEqual([]);
    expect(text).toContain(
      `  - ${SHOWN}\n      t/${SHOWN}.ts:3 (skip${SHOWN})`,
    );
    expect(text).toContain(`      blocker closed${SHOWN}\n`);
    expect(text).toContain(`u/${SHOWN}.ts:9 (test.skip)`);
    expect(text).toContain(`names ABC-1${SHOWN}`);
  });

  it('renders the trial plan and its refusals inert', () => {
    const text = renderTrialPlan({
      lifts: [{ file: HOSTILE, markerLine: 4, test: HOSTILE, class: HOSTILE }],
      refused: [{ test: HOSTILE, file: HOSTILE, why: HOSTILE }],
    });
    expect(rawIn(text)).toEqual([]);
    expect(text).toContain(`  - ${SHOWN}:4 ${SHOWN} [${SHOWN}]\n`);
    expect(text).toContain(`  not liftable: ${SHOWN} (${SHOWN}): ${SHOWN}\n`);
  });
});
