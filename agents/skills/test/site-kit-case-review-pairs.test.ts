// Labelled case pairs (#1884, criterion 6). The duplicate check must stay
// quiet on lookalikes. The reworded duplicates are kept for the AI step: it
// may be tuned on the "tune" half and is judged once on the "held-out" half.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Case } from '../lib/site-kit/case-review/review.d.mts';
import { reviewCases } from '../lib/site-kit/case-review/review.js';

type Pair = { kind: string; type: string; half: string; a: Case; b: Case };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAIRS: Pair[] = JSON.parse(
  readFileSync(path.join(HERE, 'fixtures/case-review-pairs.json'), 'utf8'),
);

const lookalikes = PAIRS.filter((p) => p.kind === 'lookalike');

describe('the labelled pairs', () => {
  it('gets no duplicate note on any of the 30 lookalikes', () => {
    expect(lookalikes).toHaveLength(30);
    expect(PAIRS).toHaveLength(60);
    const noted = lookalikes.filter(({ a, b }) =>
      reviewCases([a, b]).advice.some((n) => n.cases.length > 1),
    );
    expect(noted.map((p) => p.a.title)).toEqual([]);
  });

  // No lookalike shares a title, so the check above cannot press the
  // comparison of the steps. Under one title, none may be called the same.
  it('never calls lookalikes the same case, even under one title', () => {
    const rules = lookalikes.map(({ a, b }) =>
      reviewCases([a, { ...b, title: a.title }])
        .advice.filter((n) => n.cases.length > 1)
        .map((n) => n.rule),
    );
    expect(rules).toEqual(lookalikes.map(() => ['same-title']));
  });
});
