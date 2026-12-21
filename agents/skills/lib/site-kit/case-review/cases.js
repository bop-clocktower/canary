// cases -- a CSV file to cases, and cases to a CSV file.
//
// Every row is accounted for: in a case, unread with a reason, or blank.

import {
  carriesOn,
  guessColumns,
  guessLayout,
  settleColumns,
  splitItems,
} from './columns.js';
import { parseCsv, toCsv, unguard } from './csv.js';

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

/** A title row with no step of its own, once the case above has steps. */
const isNewHeading = (r, current) =>
  Boolean(r.id || r.title) &&
  !(r.number || r.steps || r.expected || r.caseExpected) &&
  current.steps.length > 0;

/** True when a row starts a new case in one-row-per-step files. */
function opensCase(r, current, n, last) {
  if (n <= 1 && (!current || n <= last)) return true;
  if (r.id === '' && r.title === '') return false;
  return !carriesOn(r, current) || isNewHeading(r, current);
}

/** Adds the row's step, and returns the step number to compare with next. */
function addStep(current, r, n, last) {
  const empty = !r.steps && !r.expected;
  if (!empty || n > 0)
    current.steps.push({ action: r.steps, expected: r.expected });
  // A row with no number says nothing about where the count is. After a case
  // with no steps, the next number always starts a case.
  if (Number.isNaN(n)) return last;
  return empty && n === 0 ? Infinity : n;
}

const hasNothing = ({ row, ...cells }) =>
  Object.values(cells).every((c) => c === '');

/**
 * One row per step. A case starts at a new ID or title, at a title row of its
 * own, or where the number goes back to 1 (or 0). A download writes 0 for a
 * case with no steps.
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
    if (hasNothing(r)) {
      unread.push({
        row: r.row,
        reason: 'Nothing in the columns that are read.',
      });
      continue;
    }
    if (opensCase(r, current, n, last)) {
      current = start(r);
      cases.push(current);
      last = NaN;
    } else if (!current) {
      unread.push({ row: r.row, reason: 'No title or ID, and no case above.' });
      continue;
    } else current.expected ||= r.caseExpected;
    last = addStep(current, r, n, last);
  }
  return { cases, unread };
}

const problem = (text) => ({ problem: `${text} Nothing was reviewed.` });

/** Excel files, new and old, by their first characters. */
const EXCEL = /^(?:PK\u0003\u0004|\u00D0\u00CF\u0011\u00E0)/;

const HEADERS = [
  'ID',
  'Title',
  'Step',
  'Action',
  'Expected result',
  'Case expected result',
];

const SEARCHED = 10;

/**
 * The header row: the first of the top rows that names a title and steps, as
 * exports often start with a line of their own. Else the first with any text.
 */
function headerAt(rows) {
  const filled = [];
  for (let i = 0; i < rows.length && filled.length < SEARCHED; i += 1)
    if (!isBlank(rows[i])) filled.push(i);
  const known = filled.find((i) => {
    const { title, steps } = guessColumns(rows[i]);
    return title !== -1 && steps !== -1;
  });
  return known ?? filled[0] ?? -1;
}

/** Chosen columns as numbers. One the file does not have means "none". */
const chosenColumns = (headers, chosen) =>
  Object.fromEntries(
    Object.entries(chosen ?? {})
      .filter(([, at]) => at !== undefined && at !== null)
      .map(([field, at]) => [
        field,
        headers[Number(at)] === undefined ? -1 : Number(at),
      ]),
  );

/**
 * {rows}, or {problem} when the text cannot be read as a table.
 *
 * @returns {{ problem?: string, rows?: string[][] }}
 */
function openRows(source) {
  if (EXCEL.test(source))
    return problem('This looks like an Excel file. Save it as CSV first.');
  const { rows, openedOn, brokenOn } = parseCsv(source);
  if (brokenOn)
    return problem(`Row ${brokenOn} has text after a closing quote.`);
  if (!rows)
    return problem(`A quote that opens on row ${openedOn} never closes.`);
  return { rows };
}

/** Rows before the header, as unread rows. */
const aboveHeader = (rows, head) =>
  rows
    .slice(0, head)
    .flatMap((cells, i) =>
      isBlank(cells) ? [] : [{ row: i + 1, reason: 'Above the header row.' }],
    );

/** The person's layout if it is one, else the guess. */
function layoutOf(filled, columns, choices) {
  const chosen = choices?.layout ?? '';
  return ['steps', 'cases'].includes(chosen)
    ? chosen
    : guessLayout(filled, columns);
}

/** The cases under the header, with every row counted. */
function readBody(rows, head, columns, choices) {
  const filled = rows
    .slice(head + 1)
    .flatMap((cells, i) =>
      isBlank(cells) ? [] : [byField(cells, head + i + 2, columns)],
    );
  if (filled.length === 0)
    return problem('This file has a header row and nothing under it.');
  const layout = layoutOf(filled, columns, choices);
  const { cases, unread } =
    layout === 'steps' ? fromStepRows(filled) : fromCaseRows(filled);
  if (cases.length > MAX_CASES)
    return problem(
      `This file has ${cases.length} cases, and the limit is ${MAX_CASES}.`,
    );
  const above = aboveHeader(rows, head);
  const total = rows.length - 1;
  return {
    cases,
    unread: [...above, ...unread],
    layout,
    rows: total,
    rowsInCases: filled.length - unread.length,
    blankRows: total - above.length - filled.length,
  };
}

/**
 * Reads a file's text. Returns {problem} when nothing can be read, or
 * {headers, columns, missing} when the person must choose a column, or the
 * cases with every row counted. `choices` replaces the guesses.
 *
 * @param {string} source
 * @param {{ columns?: Record<string, number>, layout?: string }} [choices]
 * @returns {Read}
 */
export function readCases(source, choices) {
  const opened = openRows(source);
  if (!opened.rows) return { problem: opened.problem };
  const head = headerAt(opened.rows);
  if (head === -1) return problem('This file is empty.');
  const headers = opened.rows[head];
  // Only our own download guards cells, so only it gets unguarded.
  const ours = HEADERS.every((h, i) => headers[i] === h);
  const rows = ours ? opened.rows.map((r) => r.map(unguard)) : opened.rows;
  const columns = {
    ...settleColumns(headers, guessColumns(headers), rows.slice(head + 1)),
    ...chosenColumns(headers, choices?.columns),
  };
  const missing = ['title', 'steps'].filter((f) => columns[f] === -1);
  if (missing.length > 0) return { headers, columns, missing };
  const body = readBody(rows, head, columns, choices);
  if (body.problem) return body;
  const withoutExpected =
    columns.expected === -1 && columns.caseExpected === -1;
  return { ...body, headers, columns, withoutExpected };
}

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
