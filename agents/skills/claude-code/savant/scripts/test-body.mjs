// Which lines sit inside a test's body, and whether an order phrase there is
// about OTHER tests (#1390). "The launch replay runs before the upload" inside
// one test narrates that test's own steps; it says nothing about test order.

const JS_TEST = /^\s*(?:it|test)\b[.\w]*\s*[(`]/;
const PY_TEST = /^\s*(?:async\s+)?def\s+test/;

/** A comment that names tests is about ordering even inside a body. */
const NAMES_TESTS = /\b(?:tests?|specs?|suites?|describe)\b|\btest_\w/i;

/**
 * For each line, whether it is inside a test body. Read from indentation: a
 * body is what is indented deeper than its declaration, up to the first line
 * that is not. PHP puts the opening brace on its own line at the declaration's
 * indent, so it is not read, and its comments stay in scope for SV004.
 * @param {string[]} lines
 * @param {string} lang `py`, `js` or `php`
 * @returns {boolean[]}
 */
export function testBodyLines(lines, lang) {
  if (lang === 'php') return lines.map(() => false);
  const decl = lang === 'py' ? PY_TEST : JS_TEST;
  let indent = -1; // the open declaration's indent, or -1 outside a test
  return lines.map((line) => {
    if (!line.trim()) return indent >= 0;
    const own = line.length - line.trimStart().length;
    if (indent >= 0 && own > indent) return true;
    indent = decl.test(line) ? own : -1;
    return false;
  });
}

/**
 * Is an order phrase on this in-body line only narration: written in a comment
 * and naming no test? `code` is the line's code-only projection, so what the
 * projection dropped from the end is the comment.
 * @param {string} line
 * @param {string} code
 * @param {RegExp} phrase
 * @returns {boolean}
 */
export function isStepNarration(line, code, phrase) {
  if (/^\s*(?:"""|\x27\x27\x27)/.test(line)) return false; // a docstring
  const comment = line.slice(code.length);
  return (
    !phrase.test(line.slice(0, code.length)) &&
    phrase.test(comment) &&
    !NAMES_TESTS.test(comment)
  );
}

/** `a sharded run before the `: the run is a noun, so nothing is ordered. */
const A_RUN =
  /\ban?\s+(?:[\w-]+\s+){0,2}run\s+(?:before|after)\s+(?=(?:an?|the|its|midnight)\b)/gi;
const RUNS = /\brun(?:s|ning)?\s+(?:before|after|first|last)\b/i;
/** Words with which such a title may still order tests, or `run` be a verb. */
const MAY_ORDER =
  /\b(?:needs?|requires?|expects?|assumes?|depends?|reli(?:es|ed)|rely|only|first|second|third|last|next|previous|earlier|later|must|should|shall|will|would|can|could|may|might|to|not)\b/i;

/** `01 a run ...`, `step 2: a run ...`: a number that gives the test a place. */
const NUMBERED = /^\W*\d|\bstep\s*\d/i;

/**
 * Is the order phrase on this line only a JS/TS test title about a run, a thing
 * the code handles: "suffixes a sharded run before the extension" (#2096)? Any
 * word that could make it an order, or that names tests, keeps the finding.
 * @param {string} line
 * @returns {boolean}
 */
export function namesARun(line) {
  const title = line.replace(JS_TEST, '');
  return (
    title !== line &&
    !RUNS.test(title.replace(A_RUN, '')) &&
    !NAMES_TESTS.test(title) &&
    !MAY_ORDER.test(title) &&
    !NUMBERED.test(title)
  );
}
