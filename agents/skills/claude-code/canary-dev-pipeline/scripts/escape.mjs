// escape -- the one place a value is made safe to print (#666).
//
// Every value the brief prints comes from somewhere the pipeline does not
// control: git output, file names (which may hold a newline or an ANSI escape),
// and other skills' findings, which quote source lines. A value that reaches
// Markdown, stdout or stderr without passing through here can forge a row,
// inject a heading or link, or repaint the terminal. So there is exactly one
// module, and every renderer imports it rather than escaping locally.

/** Default clamp for a printed value; long snippets are cut, never wrapped. */
export const MAX_TEXT = 200;

/** Clamp for strings inside the JSON brief, which is read by tools, not eyes. */
const MAX_JSON_TEXT = 1000;

// CSI (`ESC [ ... final`), OSC (`ESC ] ... BEL` or `ESC ] ... ESC \`), and the
// remaining two-byte escapes (`ESC c`, `ESC 7`, ...).
const ANSI =
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -~]?/g;

// C0 and C1 controls, DEL, the Unicode line and paragraph separators, and the
// bidi controls (which can visually reorder a rendered row, #1780). Any of them
// can end a line, move the cursor or disguise text, so each becomes a space.
const CONTROL =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

// Markdown metacharacters that can open emphasis, code, a link, an image, raw
// HTML, a heading, a table cell or an entity. Parentheses are left alone: they
// only form a link right after a `]`, and every `]` is escaped.
const MD_META = /[\\`*_[\]<>|#~!&]/g;

/**
 * One plain line: escapes removed, controls flattened, length clamped by code
 * point (a surrogate pair is never split).
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function clean(value, max = MAX_TEXT) {
  const text = String(value ?? '')
    .replace(ANSI, '')
    .replace(CONTROL, ' ');
  const points = Array.from(text);
  if (points.length <= max) return text;
  return `${points.slice(0, Math.max(0, max - 3)).join('')}...`;
}

// GFM extended autolinks need no Markdown metacharacter: a scheme URL
// (`https://`), a `www.` host or a bare email links on its own (#1780). Each
// trigger is defanged with escaped brackets, as canary-batgirl's text.mjs does
// (`https[:]//`, `www[.]`, `a[@]b`), so the value still reads but never links.
// They run after MD_META, so the brackets they add are not escaped twice.
const AUTOLINKS = [
  [/:\/\//g, '\\[:\\]//'],
  [/\b(www)\./gi, '$1\\[.\\]'],
  [/@/g, '\\[@\\]'],
];

/**
 * `clean`, then escape Markdown metacharacters and defang autolinks. Clamping
 * happens first, so an escape is never cut in half.
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function md(value, max = MAX_TEXT) {
  let text = clean(value, max).replace(MD_META, '\\$&');
  for (const [trigger, defanged] of AUTOLINKS) {
    text = text.replace(trigger, defanged);
  }
  return text;
}

/**
 * The first of `key`, `key~2`, `key~3`, ... not already in `taken`. Two keys
 * that differ only by a control character, or past the clamp, clean to the
 * same text; overwriting one with the other would drop or forge a finding.
 */
function uniqueKey(key, taken) {
  if (!taken.has(key)) return key;
  let n = 2;
  while (taken.has(`${key}~${n}`)) n += 1;
  return `${key}~${n}`;
}

/** Keys and values cleaned at the JSON limit; colliding keys all survive. */
function cleanObject(value) {
  const out = new Map();
  const raw = Object.entries(value);
  // Reserve every key that is already clean first, so a suffix minted for a
  // collision can never take the place of a real key spelled `k~2`.
  const taken = new Set(
    raw.map(([k]) => k).filter((k) => clean(k, MAX_JSON_TEXT) === k),
  );
  for (const [k, v] of raw) {
    const cleaned = clean(k, MAX_JSON_TEXT);
    const key = cleaned === k ? k : uniqueKey(cleaned, taken);
    taken.add(key);
    out.set(key, cleanDeep(v));
  }
  return Object.fromEntries(out);
}

/**
 * `clean` applied to every string (keys included) in a JSON-shaped value.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function cleanDeep(value) {
  if (typeof value === 'string') return clean(value, MAX_JSON_TEXT);
  if (Array.isArray(value)) return value.map(cleanDeep);
  if (value === null || typeof value !== 'object') return value;
  return cleanObject(value);
}

/**
 * Escape every regex metacharacter. The pipeline builds no pattern from input
 * text today; any future one must go through here (CodeQL
 * js/incomplete-sanitization).
 *
 * @param {string} text
 * @returns {string}
 */
export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}
