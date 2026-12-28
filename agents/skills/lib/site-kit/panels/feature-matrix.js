// <canary-feature-matrix> -- which features are tested, and at what level, from
// each suite's latest run (#1151, S2-S5).
//
// Unmapped tests are always a row, outside the ten-row limit: a grid that hid
// them would look complete when it is not. With no features reported at all
// there is no grid, because "not tested" everywhere would be false: the tests
// exist, the mapping does not.

import { CanaryPanel, el } from '../panel.js';
import { limited, table } from '../lists.js';
import { countable } from '../suites.js';
import { addTo, cellText, isFailing } from '../tally.js';

/** @import { SiteFeed, TestResult } from '../../contracts/records.d.mts' */
/** @import { Cell, CountableSuite } from '../../site-kit.types.d.mts' */
/** @typedef {{ name: string, declared: boolean, cells: Map<string | null, Cell> }} FeatureRow */

const LEVELS = ['unit', 'integration', 'contract', 'e2e', 'performance'];
const UNSPECIFIED = 'Unspecified';

/**
 * Known levels in their usual order, then the rest alphabetically.
 * @param {string | null} a
 * @param {string | null} b
 */
function byLevel(a, b) {
  const at = (/** @type {string} */ l) =>
    LEVELS.includes(l) ? LEVELS.indexOf(l) : LEVELS.length;
  // null, a suite that gives no level, is last of all.
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return at(a) - at(b) || a.localeCompare(b);
}

/**
 * @param {string} name
 * @param {boolean} declared
 * @returns {FeatureRow}
 */
const newRow = (name, declared) => ({ name, declared, cells: new Map() });

/**
 * Files one test under each of its features; a repeated slug counts once.
 * @param {Map<string, FeatureRow>} rows
 * @param {TestResult} test
 * @param {string | null} level
 * @param {boolean} declared
 */
function fileUnder(rows, test, level, declared) {
  for (const slug of new Set(test.features)) {
    const row = rows.get(slug) ?? newRow(slug, declared);
    rows.set(slug, row);
    addTo(row.cells, level, test);
  }
}

/**
 * How a test's `features` key counts: absent, empty, or naming some.
 * @param {TestResult} test
 */
const kindOf = ({ features }) =>
  features === undefined ? 'unmapped' : features.length ? 'mapped' : 'none';

/**
 * Every counted test filed under its features, or as unmapped.
 * @param {SiteFeed} doc
 * @param {CountableSuite[]} suites
 */
function collect(doc, suites) {
  const rows = new Map(
    (doc.features ?? []).map((f) => [f.slug, newRow(f.name, true)]),
  );
  const unmapped = newRow('Unmapped', true);
  // With no declared list there is nothing to be missing from.
  const declared = doc.features == null;
  const count = { tests: 0, mapped: 0, none: 0, unmapped: 0 };
  for (const { level, latest } of suites)
    for (const test of latest.results) {
      const kind = kindOf(test);
      count.tests += 1;
      count[kind] += 1;
      if (kind === 'unmapped') addTo(unmapped.cells, level, test);
      else fileUnder(rows, test, level, declared);
    }
  return { rows: [...rows.values()], unmapped, count };
}

/** @param {FeatureRow} row */
const failing = (row) => [...row.cells.values()].some(isFailing);
/** @param {FeatureRow} row */
const covered = (row) => [...row.cells.values()].filter((c) => c.ran).length;

/**
 * Failing first, then fewest levels covered, then name.
 * @param {FeatureRow} a
 * @param {FeatureRow} b
 */
const worstFirst = (a, b) =>
  Number(failing(b)) - Number(failing(a)) ||
  covered(a) - covered(b) ||
  a.name.localeCompare(b.name, undefined, { numeric: true });

/** @param {Cell | undefined} cell */
function cellNode(cell) {
  const { text, state } = cellText(cell);
  return el('td', {}, el('span', state ? { 'data-state': state } : {}, text));
}

/**
 * @param {FeatureRow} row
 * @param {Array<string | null>} levels
 * @param {string} last
 */
const rowNode = (row, levels, last) =>
  el(
    'tr',
    {},
    el(
      'th',
      { scope: 'row' },
      row.name,
      row.declared ? null : el('span', { class: 'muted' }, ' (not declared)'),
    ),
    ...levels.map((l) => cellNode(row.cells.get(l))),
    el('td', {}, last),
  );

/**
 * How many distinct tests the rows stand for: one can be in two rows.
 * @param {{ tests: number, mapped: number, none: number }} count
 */
function caption({ tests, mapped, none }) {
  const parts = [`${mapped} of ${tests} tests mapped to a feature`];
  if (none) parts.push(`${none} marked as covering no feature`);
  return el(
    'p',
    { class: 'muted' },
    `${parts.join(', ')}. A test with two features counts in both rows.`,
  );
}

export class FeatureMatrix extends CanaryPanel {
  get heading() {
    return 'Features tested, by level';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const { suites, left } = countable(doc, this.now());
    const notes = left ? [left] : [];
    if (suites.length === 0)
      return {
        nodes: [],
        abstentions: ['No suite has a current run to count.', ...notes],
      };
    const { rows, unmapped, count } = collect(doc, suites);
    if (count.mapped + count.none === 0)
      return {
        nodes: [],
        abstentions: [
          `None of ${count.tests} tests says which feature it covers. Add a featureMap, or feature annotations, to the reporter or canary-site.config.json.`,
          ...notes,
        ],
      };
    // Every test says it covers nothing: an answer, with no row to draw.
    if (rows.length === 0 && count.unmapped === 0)
      return { nodes: [caption(count)], abstentions: notes };
    const levels = [...new Set(suites.map((s) => s.level))].sort(byLevel);
    const draw = (
      /** @type {FeatureRow[]} */ some,
      /** @type {Node[]} */ extra = [],
    ) =>
      table(
        this.heading,
        ['Feature', ...levels.map((l) => l ?? UNSPECIFIED), 'Levels'],
        [
          ...some.map((r) =>
            rowNode(r, levels, `${covered(r)} of ${levels.length}`),
          ),
          ...extra,
        ],
      );
    const last = unmapped.cells.size
      ? [rowNode(unmapped, levels, 'not a feature')]
      : [];
    let first = true;
    const nodes = limited(rows.sort(worstFirst), 'features', (some) => {
      const extra = first ? last : [];
      first = false;
      return draw(some, extra);
    });
    return { nodes: [caption(count), ...nodes], abstentions: notes };
  }
}
