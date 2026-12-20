// csv -- text to rows, and rows to text. Knows nothing about test cases.

const SEPARATORS = [',', ';', '\t'];

/** The quoted cell opening at `at`, or null when its quote never closes. */
function quoted(text, at) {
  let value = '';
  for (let from = at + 1; ;) {
    const end = text.indexOf('"', from);
    if (end === -1) return null;
    value += text.slice(from, end);
    if (text[end + 1] !== '"') return { value, next: end + 1 };
    value += '"';
    from = end + 2;
  }
}

/** The separator used most in the first row with text, outside quotes. */
function separatorOf(text) {
  const [first] = text.trimStart().match(/^(?:"[^"]*"|[^"\r\n])*/) ?? [''];
  const bare = first.replace(/"[^"]*"/g, '');
  const uses = SEPARATORS.map((s) => bare.split(s).length);
  return SEPARATORS[uses.indexOf(Math.max(...uses))];
}

// A cell starting with one of these runs as a formula in a spreadsheet, so a
// downloaded cell gets one apostrophe in front and reading takes one off.
const GUARDED = /^'(?='*[=+\-@\t\r])/;
const RISKY = /^'*[=+\-@\t\r]/;

/**
 * {rows} with each row's cells, or {openedOn}: the row holding a quote that
 * never closes. A cell with line breaks is still one row, as in a spreadsheet.
 */
export function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, '');
  const separator = separatorOf(text);
  const stop = new RegExp(`${separator}|\\r\\n|\\n|\\r`, 'g');
  const rows = [];
  let cells = [];
  for (let at = 0; at <= text.length;) {
    const open = text[at] === '"';
    const cell = open ? quoted(text, at) : { value: '', next: at };
    if (!cell) return { openedOn: rows.length + 1 };
    stop.lastIndex = cell.next;
    const hit = stop.exec(text);
    const end = hit?.index ?? text.length;
    const value = cell.value + text.slice(cell.next, end);
    cells.push(value.replace(GUARDED, ''));
    at = end + (hit?.[0].length ?? 1);
    if (hit?.[0] === separator) continue;
    rows.push(cells);
    cells = [];
    if (at === text.length) break;
  }
  return { rows };
}

function cellText(value) {
  const safe = RISKY.test(value) ? `'${value}` : value;
  return /[",;\t\r\n]|^\s|\s$/.test(safe)
    ? `"${safe.replaceAll('"', '""')}"`
    : safe;
}

/** Starts with a byte order mark, without which Excel misreads accents. */
export const toCsv = (rows) =>
  `\uFEFF${rows.map((r) => `${r.map(cellText).join(',')}\r\n`).join('')}`;
