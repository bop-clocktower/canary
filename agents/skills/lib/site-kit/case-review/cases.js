// cases -- a CSV file to cases, and cases to a CSV file.
//
// Every row is accounted for: in a case, unread with a reason, or blank.

import { carriesOn, guessColumns, guessLayout, splitItems } from './columns.js';
import { parseCsv, toCsv } from './csv.js';

export const MAX_CASES = 5000;

/**
 * @typedef {import('./review.d.mts').Case} Case
 * @typedef {{ row: number, reason: string }} Unread
 * @typedef {{
 *   problem?: string,
 *   headers?: string[],
 *   columns?: Record<string, number>,
 *   missing?: string[],
 *   layout?: string,
 *   cases?: Case[],
 *   unread?: Unread[],
 *   withoutExpected?: boolean,
 *   rows?: number,
 *   rowsInCases?: number,
 *   blankRows?: number,
 * }} Read
 */

const isBlank = (cells) => cells.every((c) => c.trim() === '');

/** A row by field. A field with no column, or only spaces, is ''. */
function byField(cells, row, columns) {
  const read = { row };
  for (const [field, at] of Object.entries(columns)) {
    const cell = cells[at] ?? '';
    read[field] = cell.trim() === '' ? '' : cell;
  }
  return read;
}

/** @returns {Case} */
const start = ({ id, title, caseExpected, row }) => ({
  id,
  title,
  steps: [],
  expected: caseExpected,
  row,
});

function fromCaseRows(rows) {
  /** @type {Case[]} */
  const cases = [];
  /** @type {Unread[]} */
  const unread = [];
  for (const r of rows) {
    if (!r.title && !r.id && !r.steps) {
      unread.push({ row: r.row, reason: 'No title, ID or steps.' });
      continue;
    }
    const c = start(r);
    const actions = splitItems(r.steps);
    const results = splitItems(r.expected);
    const paired = actions.length === results.length;
    c.steps = actions.map((action, i) => ({
      action,
      expected: paired ? results[i] : '',
    }));
    if (!paired)
      c.expected = [r.expected, c.expected].filter(Boolean).join('\n');
    cases.push(c);
  }
  return { cases, unread };
}

/** The step number in a cell like "2" or "Step 2", or NaN. */
const numberIn = (cell) => Number(cell.match(/\d+(?:\.\d+)?/)?.[0] ?? NaN);

/**
 * One row per step. A case starts at a new ID or title, or where the number
 * goes back to 1 (or 0). A download writes 0 for a case with no steps.
 */
function fromStepRows(rows) {
  /** @type {Case[]} */
  const cases = [];
  /** @type {Unread[]} */
  const unread = [];
  /** @type {Case | undefined} */
  let current;
  let last = NaN;
  for (const r of rows) {
    const n = numberIn(r.number);
    const restarts = n <= 1 && (!current || n <= last);
    if (restarts || ((r.id || r.title) && !carriesOn(r, current))) {
      current = start(r);
      cases.push(current);
    } else if (!current) {
      unread.push({
        row: r.row,
        reason: 'No title or ID, and no case above.',
      });
      continue;
    } else {
      current.expected ||= r.caseExpected;
    }
    const empty = !r.steps && !r.expected;
    if (!empty || n > 0)
      current.steps.push({ action: r.steps, expected: r.expected });
    // After a case with no steps, the next number always starts a case.
    last = empty && n === 0 ? Infinity : n;
  }
  return { cases, unread };
}

const problem = (text) => ({ problem: `${text} Nothing was reviewed.` });

/** Excel files, new and old, by their first characters. */
const EXCEL = /^(?:PK\u0003\u0004|\u00D0\u00CF\u0011\u00E0)/;

/**
 * Reads a file's text. Returns {problem} when nothing can be read, or
 * {headers, columns, missing} when the person must choose a column, or the
 * cases with every row counted. `choices` replaces the guesses.
 *
 * @param {string} source
 * @param {{ columns?: Record<string, number>, layout?: string }} [choices]
 * @returns {Read}
 */
export function readCases(source, choices = {}) {
  if (EXCEL.test(source))
    return problem('This looks like an Excel file. Save it as CSV first.');
  const { rows, openedOn } = parseCsv(source);
  if (!rows)
    return problem(`A quote that opens on row ${openedOn} never closes.`);
  const head = rows.findIndex((cells) => !isBlank(cells));
  if (head === -1) return problem('This file is empty.');
  const headers = rows[head];
  const columns = { ...guessColumns(headers), ...choices.columns };
  const missing = ['title', 'steps'].filter((f) => columns[f] === -1);
  if (missing.length > 0) return { headers, columns, missing };

  const filled = rows.flatMap((cells, i) =>
    i === head || isBlank(cells) ? [] : [byField(cells, i + 1, columns)],
  );
  if (filled.length === 0)
    return problem('This file has a header row and nothing under it.');
  const layout = choices.layout ?? guessLayout(filled, columns);
  const read = layout === 'steps' ? fromStepRows(filled) : fromCaseRows(filled);
  if (read.cases.length > MAX_CASES)
    return problem(
      `This file has ${read.cases.length} cases, and the limit is ${MAX_CASES}.`,
    );
  return {
    ...read,
    headers,
    columns,
    layout,
    withoutExpected: columns.expected === -1 && columns.caseExpected === -1,
    rows: rows.length - 1,
    rowsInCases: filled.length - read.unread.length,
    blankRows: rows.length - 1 - filled.length,
  };
}

const HEADERS = [
  'ID',
  'Title',
  'Step',
  'Action',
  'Expected result',
  'Case expected result',
];

/**
 * Cases as a CSV file, one row per step, that `readCases` reads back.
 *
 * @param {Case[]} cases
 */
export function writeCases(cases) {
  const rows = cases.flatMap(({ id = '', title = '', steps, expected = '' }) =>
    steps.length === 0
      ? [[id, title, '0', '', '', expected]]
      : steps.map((s, i) => [
          id,
          title,
          String(i + 1),
          s.action,
          s.expected ?? '',
          i === 0 ? expected : '',
        ]),
  );
  return toCsv([HEADERS, ...rows]);
}
