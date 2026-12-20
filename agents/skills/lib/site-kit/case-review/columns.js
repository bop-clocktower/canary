// columns -- which column holds what, and how a file lays out its cases.

/** Names by field, best first. A column is given to one field only. */
const NAMES = {
  id: ['id', 'case id', 'test case id', 'key'],
  title: [
    'title',
    'test case title',
    'test case name',
    'summary',
    'name',
    'test case',
  ],
  steps: [
    'action',
    'step action',
    'test steps',
    'steps',
    'step description',
    'test step',
    'step',
  ],
  number: ['step number', 'step #', 'step no', 'test step', 'step', '#', 'no'],
  expected: [
    'expected result',
    'expected results',
    'expected outcome',
    'step expected',
    'expected',
  ],
  caseExpected: ['case expected result'],
};

const named = (header) =>
  header
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
    .replace(/(?<![.:*])[.:*]+$/, '')
    .trim();

/**
 * Field -> column position, or -1. "Step" holds the action only when no better
 * column does; beside an "Action" column it is the number.
 */
export function guessColumns(headers) {
  const left = headers.map(named);
  const take = (names) => {
    const name = names.find((n) => left.includes(n));
    const at = name === undefined ? -1 : left.indexOf(name);
    if (at !== -1) left[at] = '';
    return at;
  };
  return Object.fromEntries(
    Object.entries(NAMES).map(([field, names]) => [field, take(names)]),
  );
}

// "1." or "2)", but not "1.5".
const NUMBER = /^\s*\d+[.)](?!\d)\s*/;
// "- ", "* ", or "Step 2:". A lone "-" is a placeholder, not a bullet.
const LABEL = /^\s*(?:[-*\u2022]\s+(?=\S)|step \d+\s*[:.)-]\s*)/i;

/** Where each numbered item starts and ends, counting 1, 2, 3; else none. */
function numbered(text, pattern) {
  const found = [];
  for (const m of text.matchAll(pattern))
    if (Number(m[1]) === found.length + 1)
      found.push({ from: m.index, to: m.index + m[0].length });
  return found.length > 0 && found[0].from === 0 ? found : [];
}

/**
 * The items in one cell. Every line numbered or labelled: one item a line,
 * whatever the numbers are. Else by numbering that counts up from 1, at line
 * starts or within the line. Else by line.
 */
export function splitItems(cell) {
  const text = cell.trim();
  const lines = text.split(/[\r\n]+/).filter((l) => l.trim() !== '');
  if (lines.length > 1 && lines.every((l) => NUMBER.test(l) || LABEL.test(l)))
    return lines.map((l) => l.replace(NUMBER, '').replace(LABEL, '').trim());
  const starts = numbered(text, /^[^\S\n]*(\d+)[.)](?!\d)[^\S\n]*/gm);
  const marks =
    starts.length > 1 ? starts : numbered(text, /(?<!\S)(\d+)[.)](?:\s+|$)/g);
  if (marks.length === 0) return lines.map((l) => l.replace(LABEL, '').trim());
  return marks.map(({ to }, i) => text.slice(to, marks[i + 1]?.from).trim());
}

/** True when most filled steps cells pass the test. */
function most(steps, test) {
  const filled = steps.filter((s) => s.trim() !== '');
  return filled.filter(test).length * 2 > filled.length;
}

const severalItems = (cell) => splitItems(cell).length > 1;

/**
 * True when a "No" or "#" column counts cases: at each new title it goes up.
 * A step number goes back to 1 there.
 */
function countsCases(rows, { title, number, steps }) {
  let last = NaN;
  let above = '';
  let titles = 0;
  for (const cells of rows) {
    const name = (cells[title] ?? '').trim();
    const n = parseFloat(cells[number] ?? '');
    if (name !== '' && name !== above) {
      if (titles > 0 && !(n > last)) return false;
      titles += 1;
      above = name;
    }
    if (!Number.isNaN(n)) last = n;
  }
  return (
    titles > 1 ||
    most(
      rows.map((c) => c[steps] ?? ''),
      severalItems,
    )
  );
}

const isNumber = (cell) => /^\d+(?:\.\d+)?$/.test(cell);

/** A steps column holding only numbers holds step numbers. */
function numbersAreNotSteps(columns, rows) {
  const filled = rows
    .map((c) => (c[columns.steps] ?? '').trim())
    .filter(Boolean);
  if (filled.length === 0 || !filled.every(isNumber)) return columns;
  const number = columns.number === -1 ? columns.steps : columns.number;
  return { ...columns, number, steps: -1 };
}

/** Corrects what the headers alone got wrong, from the rows under them. */
export function settleColumns(headers, guess, rows) {
  const columns = numbersAreNotSteps(guess, rows);
  const { number, id } = columns;
  const unclear = ['#', 'no'].includes(named(headers[number] ?? ''));
  if (!unclear || !countsCases(rows, columns)) return columns;
  return { ...columns, id: id === -1 ? number : id, number: -1 };
}

/** True when a row carries on the case above it, going by ID, then title. */
export function carriesOn(row, above) {
  if (!above) return false;
  const same = (field) =>
    row[field] === '' || row[field].trim() === above[field].trim();
  return same('id') && same('title');
}

/** Rows with a step under a case, with the row above each. */
function stepRowsUnder(rows) {
  const named = rows.findIndex((r) => r.id !== '' || r.title !== '');
  if (named === -1) return [];
  return rows
    .map((r, i) => [r, rows[i - 1]])
    .filter(([r], i) => i > named && r.steps !== '');
}

/**
 * 'steps' (one row per step) or 'cases' (one row per case). Only a guess: two
 * cases with one title and no ID look like two steps of one case.
 */
export function guessLayout(rows, columns) {
  if (columns.number !== -1) return 'steps';
  const steps = rows.map((r) => r.steps);
  if (most(steps, (s) => severalItems(s) && NUMBER.test(s))) return 'cases';
  const under = stepRowsUnder(rows);
  if (under.some(([r]) => r.id === '' && r.title === '')) return 'steps';
  // Titles that repeat over cells of several steps: the same case, pasted twice.
  if (most(steps, severalItems)) return 'cases';
  return under.some(([r, above]) => carriesOn(r, above)) ? 'steps' : 'cases';
}
