'use strict';

/**
 * Overlay text made inert before the CLI prints it (#1963, CWE-150/CWE-451).
 *
 * An overlay's doctor.json, skill directories and frontmatter, and git's
 * stderr (remote sideband text included) are written by whoever publishes the
 * overlay. Each value is neutralised where it is interpolated, never the whole
 * stream, so canary's own deliberate line breaks survive. The policy itself is
 * the ADR 0051 one, mirrored byte for byte from ts/src/core/hardening/ into
 * ./reporters/hardening/ (scripts/sync-gate-result.mjs). These are the npm
 * twins of ts/src/core/hardening/human.ts: change the shapes together.
 */

import { plain, splitLineCommands } from './reporters/hardening/text.js';
import { visible as shown } from './reporters/hardening/visible.js';

/** The runner commands a `##` opens, wherever on a line it sits (text.ts). */
const HASH_COMMAND = /##(?=\[|vso)/g;

/** The ADR 0051 `visible`, quoted; a runner command is escaped as well. */
export const visible = (value: unknown): string =>
  shown(value).replace(HASH_COMMAND, '#\\x23');

/** A `--json` document that holds no runner command and parses the same. */
export const json = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(HASH_COMMAND, '#\\u0023');

/** A terminal line's worth of one value, in code points (as human.ts). */
const MAX_LINE = 1000;

/**
 * One inert line: the ADR 0051 `plain`, clamped at {@link MAX_LINE}, that a CI
 * runner cannot read as a command (#2079), as human.ts's `text`.
 */
export const text = (value: unknown): string =>
  splitLineCommands(plain(value, MAX_LINE));

/**
 * A multi-line value with its lines kept: CRLF, CR and LF each end a line, so
 * a CR can no longer overwrite the line before it, and every line is `text`
 * with its leading indentation preserved.
 */
export function textLines(value: unknown): string {
  return String(value ?? '')
    .split(/\r\n|\r|\n/)
    .map((line) => ' '.repeat(/^[ \t]*/.exec(line)![0].length) + text(line))
    .join('\n');
}

/** git's stderr as extra lines under a message, or '' when it said nothing. */
export const gitOutput = (stderr: string): string =>
  stderr.trim() ? `${textLines(stderr.trim())}\n` : '';

/**
 * An argv as the consent prompt shows it: every element quoted and every
 * hidden character visible, so `sh -c "a b"` cannot read as `sh -c a b`.
 */
export const argv = (command: readonly string[]): string =>
  command.map((arg) => visible(arg)).join(' ');

/** What a terminal acts on rather than prints (the corpus `terminalForbid`). */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u180e]/u;

/**
 * Why a `command-succeeds` check's `command` is unusable, or null. Besides the
 * shape, a command element holding a control, format or line-separator
 * character is refused outright: no argv canary runs needs one, and allowing
 * it would let the consent list show a different command from the one run.
 */
export function commandProblem(id: unknown, command: unknown): string | null {
  const where = `check ${visible(id)} (command-succeeds)`;
  if (
    !Array.isArray(command) ||
    command.length === 0 ||
    !command.every((a) => typeof a === 'string')
  ) {
    return `${where} needs a non-empty string[] "command"`;
  }
  return command.some((a: string) => HIDDEN.test(a))
    ? `${where} has a control or format character in "command": ${argv(command)}`
    : null;
}

/**
 * The id prefixes canary's own doctor rows use (#1975): `engine:` checks,
 * `overlay:<name>:…` rows and `manifest:<file>` load failures. An overlay
 * check under one would sit beside canary's row with the same id in
 * `doctor --json`, and a consumer indexing the report by id reads whichever
 * it saw last.
 */
const RESERVED_ID_PREFIXES = ['engine:', 'overlay:', 'manifest:'];

/**
 * The shape of a doctor.json id: ASCII only. A positive class, because no
 * normalisation folds every homoglyph (NFKC keeps a Cyrillic "е"), so a
 * lookalike of a reserved prefix is refused rather than compared.
 */
const ID_SHAPE = /^[a-z0-9][a-z0-9._-]*(:[a-z0-9._-]+)*$/i;

/**
 * Why a doctor.json check's `id` is unusable, or null: missing, holding a
 * control or format character (refused outright, as in a command), outside
 * {@link ID_SHAPE}, or under a reserved prefix (case-insensitively).
 */
export function manifestIdProblem(id: unknown, index: number): string | null {
  if (typeof id !== 'string' || id === '') {
    return `check[${index}] is missing a string "id"`;
  }
  if (HIDDEN.test(id)) {
    return `check ${visible(id)} has a control or format character in its "id"`;
  }
  if (!ID_SHAPE.test(id)) {
    const odd = [...id].find((c) => !/[a-z0-9._:-]/i.test(c));
    const where = odd
      ? ` (U+${odd.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')} is not)`
      : '';
    return (
      `check ${visible(id)} has an id canary does not accept${where}: use ` +
      'ASCII letters, digits, ".", "_" and "-", with ":" between parts'
    );
  }
  const key = id.toLowerCase();
  const prefix = RESERVED_ID_PREFIXES.find((p) => key.startsWith(p));
  return prefix
    ? `check ${visible(id)} uses the reserved id prefix "${prefix}", ` +
        "which canary's own doctor rows use; rename the check"
    : null;
}
