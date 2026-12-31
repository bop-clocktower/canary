// <canary-suites> -- one row per suite: its recent runs, its latest result and
// what that ran against; open it for the failed tests and every run (#1151,
// criteria 9 and 10). A failing suite is open already.
//
// "Never reported" needs a declared denominator (D12): with none, the panel
// says so rather than guessing which suites are missing. A run that counted no
// tests, or is missing parts, has no rate: "—", never 0% or 40/40 (#1200).

import { CanaryPanel, el } from '../panel.js';
import { limited, rowsList, table } from '../lists.js';
import { ABSENT, ago, passCounts, percent, rateProblem } from '../model.js';
import {
  brokenIn,
  descriptionsOf,
  failedOf,
  quarantinedOf,
  suitesOf,
  testKey,
  prefixOf,
} from '../suites.js';
import { UNDECLARED, judge } from '../verdict.js';
import { against, count, list, num } from '../words.js';

/** @import { SiteFeed, TestResult } from '../../contracts/records.d.mts' */
/** @import { JudgedSuite, LogicalRun, ReportedSuite } from '../../site-kit.types.d.mts' */

/**
 * @typedef {object} Facts
 * @property {number} now
 * @property {ReturnType<typeof prefixOf>} prefix
 * @property {ReturnType<typeof descriptionsOf>} about
 * @property {Set<string>} quarantined
 */

/** @type {Record<string, { said: string, state: string }>} */
const RUN = {
  passed: { said: 'Passed', state: 'passing' },
  failed: { said: 'Failed', state: 'failing' },
  cancelled: { said: 'Cancelled', state: 'cancelled' },
  incomplete: { said: 'Unfinished', state: 'incomplete' },
};

/**
 * The contract lets a run say `passed` over failed tests; that still counts,
 * and so does a failure in the parts that did report.
 * @param {LogicalRun} r
 */
function resultOf(r) {
  if (r.status === 'failed' || failedOf(r) > 0) return 'failed';
  return r.incomplete ? 'incomplete' : r.status;
}

/** Newest runs drawn in the strip; the table below has the rest. */
const STRIP = 30;
/** Few runs are drawn wider, so two marks do not look like a fault. */
const FEW = 12;

/**
 * Oldest to newest, so it reads left to right like a timeline; the label says
 * it in words, because color and height reach only some readers.
 * @param {LogicalRun[]} runs
 */
function strip(runs) {
  const results = runs.slice(0, STRIP).reverse().map(resultOf);
  const tally = Object.keys(RUN)
    .map((k) => ({ k, n: results.filter((r) => r === k).length }))
    .filter(({ n }) => n)
    .map(({ k, n }) => `${n} ${RUN[k].said.toLowerCase()}`);
  return el(
    'span',
    {
      class: results.length <= FEW ? 'strip few' : 'strip',
      role: 'img',
      'aria-label': `Last ${count(results.length, 'run')}, oldest first: ${tally.join(', ')}`,
    },
    ...results.map((r) => el('i', { 'data-run': r })),
  );
}

/**
 * "38 passed", "36 of 38 passed", or why the run has no count to give.
 * @param {LogicalRun} run
 */
function tested(run) {
  const why = rateProblem(run);
  if (why) return why;
  const { numerator, denominator } = passCounts(run.totals);
  return numerator === denominator
    ? `${num(numerator)} passed`
    : `${num(numerator)} of ${num(denominator)} passed`;
}

/** @param {LogicalRun} run */
const notRun = ({ totals }) =>
  [
    totals.skipped ? `, ${num(totals.skipped)} skipped` : '',
    totals.interrupted ? `, ${num(totals.interrupted)} interrupted` : '',
  ].join('');

/** @param {LogicalRun} r */
function runRow(r) {
  const { numerator, denominator } = passCounts(r.totals);
  const { said, state } = RUN[resultOf(r)];
  const at = Number.isFinite(r.finished)
    ? new Date(r.finished).toISOString()
    : null;
  return el(
    'tr',
    { 'data-state': state },
    el(
      'td',
      { class: 'num' },
      at
        ? el('time', { datetime: at }, at.slice(0, 16).replace('T', ' '))
        : 'No date',
    ),
    el('td', { class: 'state' }, said),
    el('td', { class: 'num' }, tested(r) + notRun(r)),
    el(
      'td',
      { class: 'num' },
      rateProblem(r) ? ABSENT : percent(numerator, denominator),
    ),
    el('td', {}, against(r.ranAgainst)),
  );
}

const COLUMNS = [
  'Finished (UTC)',
  'Result',
  'Tests',
  'Pass rate',
  'Ran against',
];

/**
 * @param {ReportedSuite} s
 * @param {TestResult} t
 * @param {Facts} facts
 */
function brokenItem(s, t, { about }) {
  const text = about.get(testKey(s.scope, s.suite, t));
  return el(
    'li',
    {},
    el('strong', {}, t.title),
    text ? el('p', { class: 'about' }, text) : null,
    el(
      'p',
      {},
      el('code', {}, t.file),
      t.area ? el('span', { class: 'muted' }, ` in ${t.area}`) : null,
    ),
  );
}

/**
 * The latest run's failed tests, and how many more are quarantined.
 * @param {ReportedSuite} s
 * @param {Facts} facts
 */
function failures(s, facts) {
  const tests = brokenIn(s, facts.quarantined);
  const aside = brokenIn(s, new Set()).length - tests.length;
  return [
    ...(tests.length
      ? limited(
          tests.map((t) => brokenItem(s, t, facts)),
          'failed tests',
          (some) => el('ul', { class: 'broken' }, ...some),
        )
      : []),
    ...(aside
      ? [
          el(
            'p',
            { class: 'note' },
            `${count(aside, 'failing test is', 'failing tests are')} quarantined.`,
          ),
        ]
      : []),
  ];
}

/**
 * How many of the newest runs failed one after another.
 * @param {LogicalRun[]} runs
 */
function streak(runs) {
  const end = runs.findIndex((r) => resultOf(r) !== 'failed');
  return end === -1 ? runs.length : end;
}

/**
 * The line under a suite's state, which has already said "Passed" or how many
 * parts reported.
 * @param {JudgedSuite & ReportedSuite} s
 */
function underState(s) {
  const { numerator, denominator } = passCounts(s.latest.totals);
  const failed = streak(s.runs);
  const what =
    s.state === 'passing' && numerator === denominator
      ? count(numerator, 'test')
      : tested(s.latest);
  const parts = [
    // The state is this sentence already.
    s.said.toLowerCase().includes(what) ? '' : what,
    failed > 1 ? `${failed} failed runs in a row` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') + notRun(s.latest) : '';
}

/**
 * @param {JudgedSuite} s
 * @param {Facts} facts
 */
function suiteRow(s, facts) {
  const who = el(
    'span',
    { class: 'who' },
    el('strong', { class: 'name' }, facts.prefix(s.scope) + s.suite),
    s.level ? el('span', { class: 'muted' }, ` ${s.level}`) : null,
  );
  const state = el('span', { class: 'state' }, s.said);
  if (!s.latest)
    return el(
      'li',
      { 'data-state': s.state },
      el(
        'div',
        { class: 'suite' },
        who,
        el('span', { class: 'counts' }, state),
      ),
    );
  const ran = /** @type {JudgedSuite & ReportedSuite} */ (s);
  const target = against(ran.latest.ranAgainst);
  return el(
    'li',
    { 'data-state': s.state },
    el(
      'details',
      ran.state === 'failing' ? { open: '' } : {},
      el(
        'summary',
        { class: 'suite' },
        who,
        strip(s.runs),
        el(
          'span',
          { class: 'counts' },
          state,
          el('small', {}, underState(ran)),
        ),
        el(
          'span',
          { class: 'against' },
          target === 'unknown' ? 'Target unknown' : `Against ${target}`,
          el('small', {}, ago(ran.latest.finished, facts.now)),
        ),
        el('span', { class: 'more' }, count(s.runs.length, 'run')),
      ),
      el(
        'div',
        { class: 'opened' },
        ...failures(ran, facts),
        ...limited(s.runs, 'runs', (some) =>
          table(`Runs of ${s.suite}`, COLUMNS, some.map(runRow)),
        ),
      ),
    ),
  );
}

/**
 * One sentence per kind of run whose rate, date or failures could not be shown.
 * @param {JudgedSuite[]} suites
 * @param {Facts} facts
 */
function announce(suites, { prefix }) {
  const runs = suites.flatMap((s) => s.runs);
  /** @type {Array<[(r: LogicalRun) => unknown, string, string]>} */
  const kinds = [
    [
      (r) => r.incomplete,
      'run is missing parts, so it has no pass rate',
      'runs are missing parts, so they have no pass rate',
    ],
    [
      (r) => !r.incomplete && rateProblem(r),
      'run counted no tests, so it has no pass rate',
      'runs counted no tests, so they have no pass rate',
    ],
    [
      (r) => r.totals.interrupted > 0,
      'run was interrupted; tests that did not finish are left out of its pass rate',
      'runs were interrupted; tests that did not finish are left out of their pass rates',
    ],
    [
      (r) => !Number.isFinite(r.finished),
      'run has no real finish time',
      'runs have no real finish time',
    ],
  ];
  const blind = suites
    .filter((s) => s.latest && s.state === 'failing')
    .filter((s) => s.latest?.incomplete || s.latest?.results === null)
    .map((s) => prefix(s.scope) + s.suite);
  return [
    ...kinds
      .map(([is, one, many]) => ({ n: runs.filter(is).length, one, many }))
      .filter(({ n }) => n)
      .map(({ n, one, many }) => `${count(n, one, many)}.`),
    ...(blind.length
      ? [
          `The latest run of ${list(blind)} did not send every test’s result, so some failed tests may not be listed.`,
        ]
      : []),
  ];
}

export class Suites extends CanaryPanel {
  get heading() {
    return 'Suites';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const now = this.now();
    const suites = suitesOf(doc).map((s) => judge(s, now));
    const undeclared = doc.suites?.length ? [] : [UNDECLARED];
    if (suites.length === 0)
      return {
        nodes: [],
        abstentions: [...undeclared, 'No suite has reported a run.'],
      };
    const facts = {
      now,
      prefix: prefixOf(doc),
      about: descriptionsOf(doc),
      quarantined: quarantinedOf(doc),
    };
    return {
      nodes: [rowsList(suites.map((s) => suiteRow(s, facts)))],
      abstentions: [...undeclared, ...announce(suites, facts)],
    };
  }
}
