// @vitest-environment happy-dom
//
// #1323 D1: a unit row keeps the unit's name in `test`, so the readers keyed
// on (test, file) show it unchanged. Starling's register carries it by name,
// and the site's register panel shows that name.

import { describe, expect, it } from 'vitest';

import { registerRows } from '../claude-code/canary-starling/scripts/register.mjs';
import { Register } from '../lib/site-kit/panels/register.js';
import { mount, SCOPE, siteFeed } from './site-kit-helpers.js';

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

describe('a unit row in the register (#1323)', () => {
  it("starling's register keeps it, titled by the unit's name", () => {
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

  it("the site's register panel shows it by name", () => {
    const { rows } = registerRows([UNIT_ROW], SCOPE);
    const li = mount(Register, siteFeed({ register: rows })).querySelector(
      'li',
    )!;
    expect(li.querySelector('strong')!.textContent).toBe('Checkout API');
    expect(li.textContent).toContain(
      'api/deferred/checkout.postman_collection.json',
    );
  });
});
