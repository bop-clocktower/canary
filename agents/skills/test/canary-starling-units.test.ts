// #1323 D1: a unit row keeps the unit's name in `test`, so starling's register
// carries it unchanged, titled by that name.

import { describe, expect, it } from 'vitest';

import { registerRows } from '../claude-code/canary-starling/scripts/register.mjs';

const SCOPE = { id: 'canary', env: 'ci' };

const UNIT_ROW = {
  test: 'Checkout API',
  file: 'api/deferred/checkout.postman_collection.json',
  kind: 'skipped',
  marker: 'deferred/',
  unit: 'collection',
  commit: 'abc1234',
  author: 'Someone',
  date: '2026-12-01T12:00:00+00:00',
  reason: 'chore: park checkout',
  cause: 'product-defect',
  issue: '#5',
  expiry: '',
};

describe("starling's register: a unit row (#1323)", () => {
  it("keeps the row, titled by the unit's name", () => {
    const { rows, skipped } = registerRows([UNIT_ROW], SCOPE);
    expect(skipped).toEqual([]);
    expect(rows).toEqual([
      expect.objectContaining({
        title: 'Checkout API',
        file: 'api/deferred/checkout.postman_collection.json',
        kind: 'skipped',
        issue: '#5',
      }),
    ]);
  });
});
