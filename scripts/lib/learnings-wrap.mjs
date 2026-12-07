// Word-wrap the NEW overlong lines of `.harness/learnings.md` (#1820).
//
// The file is append-only, and harness skills append each learning as a single
// unwrapped bullet. Since #1815 the required `docs-lint` check runs MD013 on
// it at 80 columns, so the pre-commit hook splits new lines before they reach
// CI. Pure: no I/O, so the contract is unit-testable without git.
//
// Rules (docs/changes/1820-learnings-rewrap-guard/proposal.md, D3-D8):
//   - Only a staged line that is absent from HEAD's version is "new". History
//     is never rewritten, even when it is long.
//   - Lines are split, never joined, so the diff stays on the author's lines.
//   - A continuation is indented by the list marker's width ("- " gives two
//     spaces, matching the file); a non-list line keeps its own indent.
//   - A token longer than the width overflows on its own line. MD013 ignores a
//     line with no whitespace past the limit, and each output line consumes at
//     least one word, so wrapping always terminates.
//   - A continuation never starts with a block marker: inside a list item,
//     `  - x` would become a nested list and change what the file renders.
//   - Headings, tables and fenced code are left alone (`.markdownlint.json`
//     exempts tables and code blocks; headings here are short).

/** Leading indent plus an optional list marker and the space after it. */
const LEAD = /^(\s*)((?:[-*+]|\d+[.)])\s+)?/;
/** A token that would open a block construct if it started a line. */
const BLOCK_MARKER = /^(?:[-*+>]|#{1,6}|\d+[.)]|[-=]+)$/;
const FENCE = /^\s*(?:```|~~~)/;
const SKIPPED = /^\s*(?:#|\|)/;

/**
 * Split one line into lines of at most `width` columns where whitespace
 * allows.
 */
function wrapLine(line, width) {
  const [lead, indent, marker = ''] = LEAD.exec(line);
  const words = line.slice(lead.length).split(/\s+/).filter(Boolean);
  if (words.length < 2) return [line];
  const prefixes = [indent + marker, ' '.repeat(indent.length + marker.length)];

  const rows = [[words[0]]];
  for (const word of words.slice(1)) {
    const row = rows[rows.length - 1];
    const prefix = prefixes[rows.length === 1 ? 0 : 1];
    const used = prefix.length + row.join(' ').length;
    if (used + 1 + word.length <= width) {
      row.push(word);
      continue;
    }
    // Carry words down until the new row does not open with a block marker.
    // A row is never emptied, so a marker that cannot move just overflows.
    const next = [word];
    while (BLOCK_MARKER.test(next[0]) && row.length > 1) {
      next.unshift(row.pop());
    }
    if (BLOCK_MARKER.test(next[0])) row.push(...next);
    else rows.push(next);
  }
  return rows.map((row, i) => prefixes[i === 0 ? 0 : 1] + row.join(' '));
}

/**
 * Wrap the lines of `staged` that are longer than `width` and not present in
 * `head`. Returns the new text and how many lines were split.
 *
 * @param {string} staged the staged file content
 * @param {string} head the HEAD file content ('' for a new file)
 * @param {number} [width]
 * @returns {{ text: string, wrapped: number }}
 */
export function rewrapNewLines(staged, head, width = 80) {
  const history = new Set(head.split('\n'));
  const out = [];
  let wrapped = 0;
  let inFence = false;
  for (const line of staged.split('\n')) {
    if (FENCE.test(line)) inFence = !inFence;
    const exempt =
      inFence || FENCE.test(line) || SKIPPED.test(line) || history.has(line);
    if (exempt || line.length <= width) {
      out.push(line);
      continue;
    }
    const rows = wrapLine(line, width);
    if (rows.length > 1 || rows[0] !== line) wrapped += 1;
    out.push(...rows);
  }
  return { text: out.join('\n'), wrapped };
}
