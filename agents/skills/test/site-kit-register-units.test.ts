// @vitest-environment happy-dom
//
// #1323 D1: a unit row keeps the unit's name in `test`, which starling's
// register carries as `title` (canary-starling-units.test.ts). The site's
// register panel shows that name, with the parked file.

import { describe, expect, it } from 'vitest';

import { Register } from '../lib/site-kit/panels/register.js';
import { mount, registerRow, siteFeed } from './site-kit-helpers.js';

describe('<canary-register>: a parked unit (#1323)', () => {
  it('shows the row by its unit name, with the parked file', () => {
    const row = registerRow({
      title: 'Checkout API',
      file: 'api/deferred/checkout.postman_collection.json',
    });
    const li = mount(Register, siteFeed({ register: [row] })).querySelector(
      'li',
    )!;
    expect(li.querySelector('strong')!.textContent).toBe('Checkout API');
    expect(li.textContent).toContain(
      'api/deferred/checkout.postman_collection.json',
    );
  });
});
