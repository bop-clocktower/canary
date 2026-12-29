import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { findMock } from '../src/core/mock-patterns.js';
import { RAN_AGAINST, labelOf, ownLabel } from '../src/core/ran-against.js';

describe('labelOf: the weaker label wins', () => {
  it.each([
    ['live', undefined, { ranAgainst: 'live' }],
    [undefined, 'live', { ranAgainst: 'live' }],
    ['mocked', 'live', { ranAgainst: 'mocked' }],
    ['live', 'mocked', { ranAgainst: 'mocked' }],
    ['live', 'fake-backend', { ranAgainst: 'fake-backend' }],
    [undefined, undefined, {}],
    [null, undefined, {}],
    ['live', null, { badLabel: true }],
    ['live', 'staging', { badLabel: true }],
    ['prod', undefined, { badLabel: true }],
    ['prod', 'live', { badLabel: true }],
  ])('run %s, test %s', (run, own, want) => {
    expect(labelOf(run, own)).toEqual(want);
  });
});

describe('ownLabel: every annotation on one test', () => {
  it.each([
    [[], undefined],
    [['live'], 'live'],
    [['live', 'mocked'], 'mocked'],
    [['live', 'nope'], null],
    [[undefined], null],
  ])('%j', (values, want) => {
    expect(ownLabel(values)).toBe(want);
  });
});

describe('findMock', () => {
  it.each([
    ['a.test.ts', "\nvi.mock('./db');", 'vi.mock', 2],
    ['a.test.ts', "jest.doMock('./db');", 'jest.doMock', 1],
    ['a.spec.ts', 'await route.fulfill({ body });', 'route.fulfill', 1],
    ['a.spec.ts', 'await get().fulfill({ body });', '.fulfill', 1],
    ['a.spec.ts', "await page.routeFromHAR('x.har');", 'routeFromHAR', 1],
    ['a.test.ts', "import { http } from 'msw';", 'msw', 1],
    ['a.test.ts', "import { setupServer } from 'msw/node';", 'msw', 1],
    ['a.test.js', "const nock = require('nock');", 'nock', 1],
    ['test_a.py', "@patch('app.db.get')", 'patch', 1],
    ['test_a.py', "@mock.patch.object(db, 'get')", 'mock.patch', 1],
    [
      'test_a.py',
      "monkeypatch.setattr(db, 'get', f)",
      'monkeypatch.setattr',
      1,
    ],
    ['test_a.py', 'import responses', 'responses', 1],
    ['test_a.py', 'def test_a(requests_mock):', 'requests_mock', 1],
    ['test_a.py', 'route.fulfill(json=body)', 'route.fulfill', 1],
    ['test_a.py', 'page.route_from_har(har)', 'route_from_har', 1],
  ])('%s: %s', (file, source, pattern, line) => {
    expect(findMock(source, file)).toEqual({ pattern, line });
  });

  it.each([
    ['a.spec.ts', 'await route.abort();'],
    ['a.spec.ts', '// await route.fulfill({});'],
    ['a.spec.ts', '/*\n vi.mock("./db")\n*/'],
    ['a.spec.ts', "const s = 'vi.mock()';"],
    ['test_a.py', 'r = requests.patch(url)'],
    ['test_a.py', 'r = self.client.patch(url)'],
    ['test_a.py', '# import responses'],
    ['test_a.py', 'route.abort()'],
    ['test_a.py', 'responses = [r.get(u) for u in urls]'],
  ])('no mock in %s: %s', (file, source) => {
    expect(findMock(source, file)).toBeNull();
  });

  it('names the first mock in the file', () => {
    const source = "await route.fulfill({});\nvi.mock('./db');";
    expect(findMock(source, 'a.spec.ts')).toEqual({
      pattern: 'route.fulfill',
      line: 1,
    });
  });
});

it('the npm reporter has the same labels', () => {
  const src = readFileSync(
    new URL(
      '../../npm/src/reporters/ingest/entry/ran-against.ts',
      import.meta.url,
    ),
    'utf-8',
  );
  const list = /RAN_AGAINST = \[([^\]]+)\]/.exec(src)?.[1] ?? '';
  const labels = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  expect(labels).toEqual([...RAN_AGAINST]);
});
