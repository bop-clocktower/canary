// @vitest-environment happy-dom
// <canary-flaky-skipped>: tests that cannot be relied on (criterion 23).
import { describe, expect, it } from 'vitest';
import { FlakySkipped } from '../lib/site-kit/panels/flaky-skipped.js';
import type { Scope } from '../lib/contracts/records.d.mts';
import {
  assessment,
  DAY,
  iso,
  live,
  mount,
  NOW,
  registerRow,
  result,
  runRecord,
  SCOPE,
  siteFeed,
} from './site-kit-helpers.js';

type Over = Partial<ReturnType<typeof siteFeed>>;
const panel = (over: Over) => mount(FlakySkipped, siteFeed(over));
const flakyRow = (title: string, flaky_runs: number, over = {}) => ({
  scope: SCOPE,
  suite: 'ts-engine',
  title,
  file: 'test/a.test.ts',
  flaky_runs,
  window_runs: 30,
  ...over,
});
const withResults = [runRecord({ results: [result()] })];
const titles = (root: ShadowRoot) =>
  [...root.querySelectorAll('li strong')].map((n) => n.textContent);

describe('flaky tests', () => {
  it('lists each test once, flakiest first, with its runs over the window', () => {
    const root = panel({
      runs: withResults,
      flaky: [flakyRow('low', 1), flakyRow('high', 3)],
    });
    expect(titles(root)).toEqual(['high', 'low']);
    expect(root.querySelector('li')!.textContent).toContain(
      'Flaky in 3 of 30 runs of ts-engine',
    );
  });

  it('says no test flaked only when the runs carried results', () => {
    const root = panel({ runs: withResults });
    expect(root.textContent).toContain('No test flaked in these runs.');
    expect(live(root)).toBe('');
    const blind = panel({ runs: [runRecord()] });
    expect(blind.textContent).not.toContain('No test flaked');
    expect(live(blind)).toContain('No run carries per-test results');
  });

  it('abstains with no runs', () => {
    expect(live(panel({}))).toBe(
      'No runs in the feed, so flakiness was not measured.',
    );
  });

  it('gives a description to one test of one suite in one scope', () => {
    const row = (scope: Scope, suite: string) =>
      flakyRow('y', 1, { scope, suite });
    const root = panel({
      runs: [
        runRecord({
          suite: 'a',
          results: [result({ title: 'y', description: 'Adds an item.' })],
        }),
      ],
      flaky: [
        row(SCOPE, 'a'),
        row(SCOPE, 'b'),
        row({ ...SCOPE, env: 'night' }, 'a'),
      ],
    });
    expect(
      [...root.querySelectorAll('.about')].map((n) => n.textContent),
    ).toEqual(['Adds an item.']);
  });
});

describe('skipped and removed tests', () => {
  const first = (row: object) =>
    panel({ register: [registerRow(row)] }).querySelector('li')!;

  it('shows kind, reason, age, cause and issue', () => {
    const li = first({ title: 'pays', issue: '#42', cause: 'timing' });
    for (const text of [
      'pays',
      'test/a.test.ts',
      'Skipped 10 days ago',
      'Flaky on CI',
      'Cause: timing, #42',
    ])
      expect(li.textContent).toContain(text);
  });

  // #1323 D1: a unit row keeps the unit's name in `test`, which starling's
  // register carries as `title`.
  it('names a parked unit by its unit name, with the parked file', () => {
    const file = 'api/deferred/checkout.postman_collection.json';
    const li = first({ title: 'Checkout API', file });
    expect(li.querySelector('strong')!.textContent).toBe('Checkout API');
    expect(li.textContent).toContain(file);
  });

  it('lists the oldest first', () => {
    const root = panel({
      register: [
        registerRow({ title: 'young', recorded_at: iso(NOW - DAY) }),
        registerRow({ title: 'old', recorded_at: iso(NOW - 30 * DAY) }),
      ],
    });
    expect(titles(root)).toEqual(['old', 'young']);
  });

  it('marks one that is past its day', () => {
    const day = (d: number) => iso(NOW + d * DAY).slice(0, 10);
    const late = first({ expires_on: day(-2) });
    expect(late.getAttribute('data-state')).toBe('degraded');
    expect(late.textContent).toContain(`was due back ${day(-2)}`);
    const ok = first({ expires_on: day(9) });
    expect(ok.getAttribute('data-state')).toBe('dark');
    expect(ok.textContent).toContain(`, due back ${day(9)}`);
  });

  it.each([
    [iso(NOW + 2 * DAY), 'on a date in the future (clock skew)'],
    ['2026-13-01T00:00:00Z', 'on no real date'],
  ])('names a date it cannot age: %s', (recorded_at, text) => {
    const root = panel({ register: [registerRow({ recorded_at })] });
    expect(root.textContent).toContain(text);
    expect(root.textContent).not.toMatch(/-\d+ day|NaN/);
    expect(live(root)).toContain('a date this page cannot age');
  });

  // #1199: starling marks a ledger it could not read with an assessment.
  const unread = assessment({
    source: 'canary.katana',
    metric: 'register',
    status: 'not-assessed',
    value: null,
    unit: null,
    reason: 'no quarantine ledger at .canary/quarantine.json',
    evidence: { tier: null, denominator: null },
  });

  it('says not assessed, with the reason, when the ledger was not read', () => {
    const root = panel({ runs: withResults, assessments: [unread] });
    expect(live(root)).toBe(
      'Skipped and removed tests were not assessed: no quarantine ledger at .canary/quarantine.json.',
    );
    expect(root.textContent).not.toContain('No skipped or removed tests');
  });

  it.each([
    ['the ledger was read and is empty', []],
    [
      'only another source marks a register',
      [{ ...unread, source: 'canary.ci-ready' }],
    ],
  ])('says there are none when %s', (_what, assessments) => {
    const root = panel({ runs: withResults, assessments });
    expect(root.textContent).toContain('No skipped or removed tests.');
    expect(live(root)).toBe('');
  });
});
