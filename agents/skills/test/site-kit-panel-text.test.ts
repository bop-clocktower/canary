// @vitest-environment happy-dom
//
// The words and links of the attention, flaky, quality and picker panels
// (#1151).

import { afterEach, describe, expect, it } from 'vitest';
import type { Assessment } from '../lib/contracts/records.d.mts';
import { pickerPage } from '../claude-code/barda/scripts/page.mjs';
import { Attention } from '../lib/site-kit/panels/attention.js';
import { FlakySkipped } from '../lib/site-kit/panels/flaky-skipped.js';
import { Pillars } from '../lib/site-kit/panels/pillars.js';
import { Verdict } from '../lib/site-kit/panels/verdict.js';
import { Standards } from '../lib/site-kit/picker.js';
import { standardItems } from '../lib/site-kit/standard.js';
import {
  DAY,
  NOW,
  SCOPE,
  assessment,
  iso,
  mount,
  registerRow,
  result,
  runRecord,
  siteFeed,
} from './site-kit-helpers.js';

afterEach(() => {
  document.body.innerHTML = '';
});

const OTHER = { id: 'other', env: 'ci' };
const attention = (feed: object) => mount(Attention, siteFeed(feed));
const unreliable = (feed: object) => mount(FlakySkipped, siteFeed(feed));
const quality = (...assessments: Assessment[]) =>
  mount(Pillars, siteFeed({ assessments }));
const text = (root: ShadowRoot) =>
  root.querySelector('[part="body"]')!.textContent!;
const names = (root: ShadowRoot) =>
  [...root.querySelectorAll('li strong')].map((n) => n.textContent);
const failed = (ci_url?: string) => {
  const record: any = runRecord({
    status: 'failed',
    results: [result({ status: 'failed' })],
  });
  if (ci_url) record.run.ci_url = ci_url;
  return record;
};
const flaky = (over: object = {}) => ({
  scope: SCOPE,
  suite: 'ts-engine',
  title: 'y',
  file: 'f/y.ts',
  flaky_runs: 1,
  window_runs: 3,
  ...over,
});

describe('<canary-attention>', () => {
  it('names the kind in words, with its color', () => {
    const row = attention({ runs: [failed()] }).querySelector('[data-kind]')!;
    expect(row.querySelector('.state')!.textContent).toBe('Failed');
    expect(row.getAttribute('data-state')).toBe('failing');
  });

  it('names the scope when the feed has several', () => {
    expect(
      text(attention({ runs: [failed(), runRecord({ scope: OTHER })] })),
    ).toContain('canary/ci · ts-engine: latest run failed');
  });

  it.each([
    ['canary-suites', { runs: [failed()] }],
    ['canary-pillars', { assessments: [assessment({ status: 'critical' })] }],
  ])('links to <%s> when the page has it', (tag, feed) => {
    document.body.innerHTML = `<${tag} id="${tag}"></${tag}>`;
    expect(attention(feed).querySelector('a')!.getAttribute('href')).toBe(
      `#${tag}`,
    );
  });

  it('never links a CI address that is not http(s)', () => {
    const root = attention({
      runs: [failed('javascript:alert(1)//https://x')],
    });
    expect(root.querySelector('a')).toBeNull();
  });

  it('does not offer the CI run of a suite that stopped reporting', () => {
    const old: any = runRecord({ finished: iso(NOW - 30 * DAY) });
    old.run.ci_url = 'https://ci.example.test/1';
    expect(attention({ runs: [old] }).querySelector('a')).toBeNull();
  });
});

describe('<canary-flaky-skipped>', () => {
  const runs = [runRecord()];

  it('lists a flaky test with its file and the suite it flaked in', () => {
    const said = text(unreliable({ runs, flaky: [flaky({ scope: OTHER })] }));
    expect(said).toContain('1 of 3 runs of other/ci · ts-engine');
    expect(said).toContain('f/y.ts');
  });

  it('sorts equally flaky tests by name', () => {
    const rows = [flaky({ title: 'b' }), flaky({ title: 'a' })];
    expect(names(unreliable({ runs, flaky: rows }))).toEqual(['a', 'b']);
  });

  it('says none flaked when any suite sent per-test results', () => {
    const some = [runRecord(), runRecord({ suite: 'b', results: [result()] })];
    expect(text(unreliable({ runs: some }))).toContain('No test flaked');
  });

  it('puts a skipped test with no real date last', () => {
    const register = [
      registerRow({ title: 'bad', recorded_at: '2026-13-01T00:00:00Z' }),
      registerRow({ title: 'ok' }),
    ];
    expect(names(unreliable({ register }))).toEqual(['ok', 'bad']);
  });

  it('says the reason in words, the age, and the scope', () => {
    const row = registerRow({
      scope: OTHER,
      reason: 'test: slow',
      recorded_at: iso(NOW - 3_600_000),
    });
    const said = text(unreliable({ runs, register: [row] }));
    expect(said).toContain('Slow');
    expect(said).not.toContain('test: slow');
    expect(said).toContain('Skipped today');
    expect(said).toContain('other/ci · ');
  });
});

describe('<canary-pillars>', () => {
  it('sorts by name within a status, and says the status and source', () => {
    const root = quality(
      assessment({ metric: 'b' }),
      assessment({ metric: 'a' }),
      assessment({ metric: 'c', status: 'critical' }),
    );
    expect(names(root)).toEqual(['C', 'A', 'B']);
    expect(root.querySelector('.state')!.textContent).toBe('Critical');
    expect(text(root)).toContain('canary.ci-ready');
  });

  it('names the scope when the feed has several', () => {
    expect(names(quality(assessment(), assessment({ scope: OTHER })))).toEqual([
      'canary/ci · Flakiness',
      'other/ci · Flakiness',
    ]);
  });
});

describe('the band, and the front page', () => {
  it('has a place for the project name and marks its answer', () => {
    const root = mount(Verdict, siteFeed({}));
    expect(root.querySelector('slot[name="project"]')).not.toBeNull();
    expect(root.querySelector('[part="body"]')!.className).toBe('answer');
  });

  it('shows what a project does not report, in words', () => {
    const standard = standardItems(siteFeed({ runs: [runRecord()] }) as any);
    const cell = mount(Standards, {
      contract: 'canary.sites/1',
      sites: [{ slug: 's', title: 's', sample: false, standard }],
    }).querySelector('td')!;
    expect(cell.getAttribute('data-cell')).toBe('not-reported');
    expect(cell.textContent).toBe('Not reported');
  });

  it('escapes the title', () => {
    expect(pickerPage({ title: '<b>' })).toContain('<h1>&#60;b&#62;</h1>');
  });
});
