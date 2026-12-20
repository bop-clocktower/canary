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
  steps: ['action', 'test steps', 'steps', 'test step', 'step'],
  number: ['step number', 'step #', 'step no', '#', 'no', 'step'],
  expected: [
    'expected result',
    'expected results',
    'expected outcome',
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

/** Where each numbered item starts and ends, counting 1, 2, 3; else none. */
function numbered(text, pattern) {
  const found = [];
  for (const m of text.matchAll(pattern))
    if (Number(m[1]) === found.length + 1)
      found.push({ from: m.index, to: m.index + m[0].length });
  return found.length > 0 && found[0].from === 0 ? found : [];
}

/**
 * The items in one cell: by numbering ("1.", "2)") at line starts, else by
 * numbering within the line, else by line.
 */
export function splitItems(cell) {
  const text = cell.trim();
  if (text === '') return [];
  const lines = numbered(text, /^[^\S\n]*(\d+)[.)](?!\d)[^\S\n]*/gm);
  const marks =
    lines.length > 1 ? lines : numbered(text, /(?<!\S)(\d+)[.)](?:\s+|$)/g);
  if (marks.length === 0)
    return text
      .split(/[\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  return marks.map(({ to }, i) => text.slice(to, marks[i + 1]?.from).trim());
}

/** True when a row carries on the case above it, going by ID, then title. */
export function carriesOn(row, above) {
  if (!above) return false;
  const same = (field) => row[field] === '' || row[field] === above[field];
  return same('id') && same('title');
}

/**
 * 'steps' (one row per step) or 'cases' (one row per case). Only a guess: two
 * cases with one title and no ID look like two steps of one case.
 */
export function guessLayout(rows, columns) {
  if (columns.number !== -1) return 'steps';
  const withSteps = rows.filter((r) => r.steps !== '');
  const several = withSteps.filter((r) => splitItems(r.steps).length > 1);
  if (several.length * 2 > withSteps.length) return 'cases';
  /** @type {{ id: string, title: string } | undefined} */
  let above;
  for (const row of rows) {
    if (row.steps !== '' && carriesOn(row, above)) return 'steps';
    above = { id: row.id || above?.id, title: row.title || above?.title };
  }
  return 'cases';
}
