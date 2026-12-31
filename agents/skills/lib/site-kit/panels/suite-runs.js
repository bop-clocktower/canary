// suite-runs -- a suite's runs, drawn twice: the strip in its row, and the
// table inside it (#1151, criterion 9).

import { limited, table } from '../lists.js';
import { el } from '../panel.js';
import { RUN, resultOf, runFacts } from '../run-words.js';
import { count } from '../words.js';

/** @import { LogicalRun } from '../../site-kit.types.d.mts' */

/** Newest runs drawn in the strip; the table below has the rest. */
const STRIP = 30;
/** Few runs are drawn wider, so two marks do not look like a fault. */
const FEW = 12;

/**
 * Oldest to newest, so it reads left to right like a timeline; the label says
 * it in words, because color and height reach only some readers.
 * @param {LogicalRun[]} runs
 */
export function strip(runs) {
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

/** @param {LogicalRun} r */
function runRow(r) {
  const { said, state, at, tests, rate, target } = runFacts(r);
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
    el('td', { class: 'num' }, tests),
    el('td', { class: 'num' }, rate),
    el('td', {}, target),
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
 * @param {string} name the suite, with its scope when the feed has several
 * @param {LogicalRun[]} runs
 */
export const runsTable = (name, runs) =>
  limited(runs, 'runs', (some, more) =>
    table(`Runs of ${name}${more}`, COLUMNS, some.map(runRow)),
  );
