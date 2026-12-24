// csv -- text to rows, and rows to text. Knows nothing about test cases.

/**
 * @typedef {{ rows?: string[][], openedOn?: number, brokenOn?: number }} Table
 * @typedef {{ fault: 'openedOn' | 'brokenOn' } | { fault?: undefined, value: string, next: number, mark?: string }} ReadCell
 */

const SEPARATORS = [',', ';', '\t'];

/**
 * The quoted cell opening at `at`, or null when its quote never closes.
 * @param {string} text
 * @param {number} at
 */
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

/**
 * The separator used most in the first row with text, outside quotes.
 * @param {string} text
 */
function separatorOf(text) {
  const uses = new Map(SEPARATORS.map((s) => [s, 0]));
  let quotes = false;
  let started = false;
  // A loop, because a regex over one very long line overflows the stack.
  for (const ch of text) {
    if (ch === '"') quotes = !quotes;
    if (quotes) continue;
    if (started && (ch === '\n' || ch === '\r')) break;
    const used = uses.get(ch);
    if (used !== undefined) uses.set(ch, used + 1);
    started ||= ch.trim() !== '';
  }
  const most = Math.max(...uses.values());
  return SEPARATORS.find((s) => uses.get(s) === most);
}

// A cell starting with one of these runs as a formula in a spreadsheet, so a
// downloaded cell gets one apostrophe in front and `unguard` takes it off.
const GUARDED = /^'(?='*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20])/;
const RISKY = /^'*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;

/**
 * A cell as it was before `toCsv` guarded it.
 * @param {string} cell
 */
export const unguard = (cell) => cell.replace(GUARDED, '');

/**
 * One cell from `at`: its text, where the next starts, what ended it.
 * @param {string} text
 * @param {number} at
 * @param {RegExp} stop
 * @returns {ReadCell}
 */
function readCell(text, at, stop) {
  const open = text[at] === '"';
  const cell = open ? quoted(text, at) : { value: '', next: at };
  if (!cell) return { fault: 'openedOn' };
  stop.lastIndex = cell.next;
  const hit = stop.exec(text);
  const end = hit ? hit.index : text.length;
  const rest = text.slice(cell.next, end);
  if (open && rest.trim() !== '') return { fault: 'brokenOn' };
  const value = open ? cell.value : rest;
  return { value, next: end + (hit ? hit[0].length : 1), mark: hit?.[0] };
}

/**
 * The text after any "sep=" line, and the separator.
 * @param {string} source
 */
function opening(source) {
  const [line, declared] = source.match(/^\uFEFF?sep=([,;\t])\r?\n/i) ?? [''];
  const text = source.slice(line.length).replace(/^\uFEFF/, '');
  return { text, separator: declared ?? separatorOf(text) };
}

/**
 * {rows} with each row's cells. Or the row where the quotes go wrong, which
 * would silently join cells: {openedOn} when one never closes, {brokenOn} when
 * text follows a closing one. A cell with line breaks is still one row, as in a
 * spreadsheet. A first line such as "sep=;" names the separator.
 * @param {string} source
 * @returns {Table}
 */
export function parseCsv(source) {
  const { text, separator } = opening(source);
  const stop = new RegExp(`${separator}|\\r\\n|\\n|\\r`, 'g');
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let cells = [];
  for (let at = 0; at <= text.length;) {
    const cell = readCell(text, at, stop);
    if (cell.fault) return { [cell.fault]: rows.length + 1 };
    cells.push(cell.value);
    at = cell.next;
    if (cell.mark === separator) continue;
    rows.push(cells);
    cells = [];
    if (at === text.length) break;
  }
  return { rows };
}

/** @param {string} value */
function cellText(value) {
  const safe = RISKY.test(value) ? `'${value}` : value;
  return /[",;\t\r\n]|^\s|\s$/.test(safe)
    ? `"${safe.replaceAll('"', '""')}"`
    : safe;
}

/**
 * Starts with a byte order mark, without which Excel misreads accents.
 * @param {string[][]} rows
 */
export const toCsv = (rows) =>
  `\uFEFF${rows.map((r) => `${r.map(cellText).join(',')}\r\n`).join('')}`;
