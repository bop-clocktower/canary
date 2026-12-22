/**
 * hardening/mcp -- what an MCP tool result does to repository text (#2044).
 *
 * Option C of the ADR 0051 addendum. A tool result goes to an agent, not to a
 * terminal or a Markdown renderer, and the agent often writes the values back
 * into code (`analyze_file` -> `write_test_file`). So nothing is escaped for
 * Markdown (`test_user_login` must come back byte-for-byte), and nothing is
 * dropped from data: every invisible character (ESC/ANSI, C0/C1 controls,
 * bidi and zero-width characters, Unicode tag characters) is shown as its
 * code point by `visible`, so both the agent and the user reading the tool
 * panel can see an attack. Three shapes of string, chosen by field name:
 *
 *   - data (the default): a name, a path, a follow-up. `visible`, no quotes.
 *   - multi-line: source lines and runner output. As data, except that LF,
 *     CRLF and tab survive, since they are the content.
 *   - prose: the tool's own sentence quoting repository text (`error`, ...).
 *     The ADR 0051 `plain`, unclamped: the agent reads it whole.
 *
 * The shape of a field applies to everything under it, and a field the sets
 * below do not name is data: forgetting a field leaves it strictly handled,
 * never raw. Object keys are always data. Plain-word prompt injection is not this
 * module's job; structure is (repository text stays in named data fields).
 */

import { plain } from './text.js';
import { visible } from './visible.js';

type Shape = 'data' | 'multiline' | 'prose';

/** Fields holding the tool's own sentences (and persona resolver notes). */
const PROSE = new Set(['error', 'guidance', 'reason', 'warnings']);

/** Fields multi-line by design: `analyze_file` source, `run_tests` output. */
const MULTILINE = new Set(['context_snippets', 'output']);

// Split keeping the separators: odd indices are the whitespace to keep.
const KEPT_WHITESPACE = /(\r\n|\n|\t)/;

function show(text: string, shape: Shape): string {
  if (shape === 'prose') return plain(text, Number.POSITIVE_INFINITY);
  if (shape === 'data') return visible(text, { quote: false });
  return text
    .split(KEPT_WHITESPACE)
    .map((part, i) => (i % 2 === 1 ? part : visible(part, { quote: false })))
    .join('');
}

const shapeOf = (key: string, parent: Shape): Shape =>
  PROSE.has(key) ? 'prose' : MULTILINE.has(key) ? 'multiline' : parent;

function walk(value: unknown, shape: Shape): unknown {
  if (typeof value === 'string') return show(value, shape);
  if (Array.isArray(value)) return value.map((v) => walk(v, shape));
  if (value === null || typeof value !== 'object') return value;
  // fromEntries defines own properties, so a `__proto__` key stays data.
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      visible(k, { quote: false }),
      walk(v, shapeOf(k, shape)),
    ]),
  );
}

/**
 * A tool's result dict with every string in it made safe for an agent, as
 * above. Round-tripped through JSON first, so what is walked is exactly what
 * goes on the wire (`toJSON` applied; functions and `undefined` dropped).
 */
export function mcpResult(result: unknown): unknown {
  const json = JSON.stringify(result);
  return json === undefined ? null : walk(JSON.parse(json), 'data');
}
