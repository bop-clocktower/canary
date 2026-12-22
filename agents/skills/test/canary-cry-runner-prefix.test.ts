// canary-cry's printed lines that open with flows-file or runner text
// (#2053): an invariant id leads its line, and Playwright's crash stderr is
// printed line by line through `plainSpaced`. Each must open no runner
// workflow command, `:::`, `##[` and a deleted-character rejoin included.
import { describe, expect, it } from 'vitest';

import {
  crashLines,
  renderFindings,
} from '../claude-code/canary-cry/scripts/findings.mjs';

const LEADS = [
  ':::error::forged',
  '##[error]forged',
  ':\u200b:error::forged',
  '#\u001b[0m#[error]forged',
];

const commandLines = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => /^(?:::|##\[)/.test(l.trimStart()));

const doc = (lead: string) => ({
  run: { target: 't', amplitude: 'whisper', seed: 0 },
  counts: { corrupted: 1, symptom: 0, clean: 0, abstain: 0 },
  scenarios: [
    {
      id: 's',
      verdict: 'corrupted',
      score: 1,
      fingerprints: [],
      invariants: [
        { id: lead, error: 'boom' },
        { id: lead, breached: true, before: 1, after: 2, expect: 1 },
      ],
    },
  ],
  blockedEgress: [],
  stop: { line: lead },
  status: 'confirmed',
});

describe('canary-cry line starts (#2053)', () => {
  it.each(LEADS)('an invariant id or stop line %j opens no command', (lead) => {
    const out = renderFindings(doc(lead), { dir: '/r', findings: '/r/f.json' });
    expect(out).toContain('forged');
    expect(commandLines(out)).toEqual([]);
  });

  it.each(LEADS)('a crash stderr line %j opens no command', (lead) => {
    const out = crashLines([lead, `    ${lead}`]).join('\n');
    expect(out).toContain('forged');
    expect(commandLines(out)).toEqual([]);
  });

  it('keeps an ordinary invariant id', () => {
    const out = renderFindings(doc('cart-total'), { dir: '/r', findings: 'f' });
    expect(out).toContain('      cart-total: probe failed: boom');
  });
});
