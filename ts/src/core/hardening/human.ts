/**
 * hardening/human -- what the `canary` CLI wraps repository text in before it
 * reaches `deps.out` / `deps.err` (#1966).
 *
 * Neutralise the VALUE where it is interpolated, never the whole stream:
 * canary's own lines carry picocolors SGR, deliberate newlines and `--json`
 * documents (already safe through `jsonIndent2`'s `ensureAscii`), and a
 * stream-level filter would flatten all three. Three shapes of value:
 *
 *   - `text`: a field on one line (a name, a path, an error message). The
 *     ADR 0051 `plain`, with a clamp sized for a terminal line.
 *   - `block`: a body that is multi-line by design (a SKILL.md body, a
 *     report). Its lines are kept, and every hidden character in a line is
 *     shown as `\xHH` / `\u{H}` by `visible`, so nothing is dropped.
 *   - `runnerOutput`: a test runner's own stdout/stderr, which users expect in
 *     colour. Only what can deceive is removed (see below).
 *   - `visible`: one line whose exact spacing matters, such as a source line
 *     in a diff, with each hidden character shown.
 *
 * None of the four can print a CI runner command (#2079).
 *
 * The lint guard ts/test/raw-output-sinks.test.ts counts each interpolation
 * into `deps.out` / `deps.err` that none of these wraps.
 */

import { plain, splitLineCommands } from './text.js';
import { visible as showHidden } from './visible.js';

/** A single line as typed, that a CI runner cannot read as a command. */
export const visible = (
  value: unknown,
  options?: Parameters<typeof showHidden>[1],
): string => splitLineCommands(showHidden(value, options));

/** A terminal line's worth of one value, in code points. */
export const MAX_LINE = 1000;

/**
 * One inert line: the ADR 0051 `plain`, clamped at {@link MAX_LINE}, that a CI
 * runner cannot read as a command (#2079). `::` is split only where it opens
 * the value: a one-line value can put nothing else at a line start, and
 * `a.py::test_x` must stay copyable. A value later wrapped needs `logLine`.
 */
export const text = (value: unknown): string =>
  splitLineCommands(plain(value, MAX_LINE));

/**
 * A multi-line body as typed: CRLF, CR and LF end a line; within a line every
 * control, format character and U+2028/9 is made visible, never executed, and
 * no line opens a CI runner command (#2079).
 */
export const block = (value: unknown): string =>
  splitLineCommands(
    String(value ?? '')
      .split(/\r\n|\r|\n/)
      .map((line) => showHidden(line, { quote: false }))
      .join('\n'),
  );

// One pass over runner output: an escape sequence (CSI, OSC, any other ESC, in
// ESC and C1 form) or one hidden character. As in text.ts's ANSI (#2011), an
// OSC stops at a line end, so an unterminated one cannot swallow the rest of
// the output; CR needs no stop here, since it is turned into LF first.
const RUNNER =
  /(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|(?:\u001b\]|\u009d)[^\u0007\u001b\u009c\n]*(?:\u0007|\u001b\\|\u009c)?|\u001b[ -/]*[0-~]?|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u180e]/gu;
const SGR = /^(?:\u001b\[|\u009b)([0-9;:]*)m$/;
const ESCAPES = new Set(['\u001b', '\u009b', '\u009d']);

/** Whether SGR parameters turn on conceal (8), skipping 38/48/58 arguments. */
function conceals(params: string): boolean {
  const p = params.split(/[;:]/);
  for (let i = 0; i < p.length; i++) {
    const n = Number(p[i]);
    if (n === 38 || n === 48 || n === 58) {
      i += p[i + 1] === '5' ? 2 : p[i + 1] === '2' ? 4 : 1;
    } else if (n === 8) return true;
  }
  return false;
}

function keepOrDrop(m: string): string {
  if (ESCAPES.has(m[0]!)) {
    const sgr = SGR.exec(m);
    return sgr !== null && !conceals(sgr[1]!) ? m : '';
  }
  if (m === '\n' || m === '\t') return m;
  return /[\p{Zl}\p{Zp}]/u.test(m) ? ' ' : '';
}

/**
 * A runner's output, verbatim except for what can deceive the reader: SGR
 * colour (but not conceal), newlines and tabs are kept; every other escape
 * sequence (OSC links and titles, cursor moves, erases), C0/C1 control, DEL,
 * bidi and format character is removed, and a bare CR becomes a line break so
 * a later line cannot overwrite an earlier one. A CI runner command is split
 * too (#2079): the runner echoes test titles and assertion text, so its own
 * annotations cannot be told from ones the repository wrote.
 */
export const runnerOutput = (value: unknown): string =>
  splitLineCommands(
    String(value ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(RUNNER, keepOrDrop),
  );
