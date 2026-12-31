import { describe, expect, it } from 'vitest';

import { commandLines } from './workflow-testkit.js';

const lines = (run: string) =>
  commandLines({ jobs: { a: { steps: [{ run }] } } });

describe('commandLines', () => {
  it('joins continuation lines', () => {
    expect(lines('node x \\\n  --flag y')).toEqual([
      expect.stringMatching(/^node x\s+--flag y$/),
    ]);
  });

  it('drops a commented-out line', () => {
    expect(lines('# node x\nnode y')).toEqual(['node y']);
  });

  it('does not join across a comment inside a continuation', () => {
    // The shell ends the command at the comment, so `--flag` never reaches x.
    const out = lines('node x \\\n  # --flag y \\\n  --other z');
    expect(out.join('\n')).not.toContain('--flag');
    expect(out.join('\n')).not.toMatch(/node x\s+--other/);
  });
});
