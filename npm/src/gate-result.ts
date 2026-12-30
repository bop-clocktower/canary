// GENERATED FILE — DO NOT EDIT.
// Verbatim copy of ts/src/core/gate-result.ts, mirrored into this CommonJS
// package by scripts/sync-gate-result.mjs because the staged engine bundle is
// ESM and unavailable at test time. Edit the engine source and re-run:
//   node scripts/sync-gate-result.mjs
// `npm test` verifies this copy has not drifted (--check runs as pretest).

/**
 * Shared gate-abstention helper (issue #508, no-silent-abstention spec).
 *
 * Doctrine: a check that verified zero items has ABSTAINED, not passed.
 * Every gate reports its denominator (`checked`); zero is a distinct loud
 * outcome. "Skipped" renders in every summary line and never aggregates
 * into "passed" (D7).
 *
 * `gateOutcome` is the only path to a summary line for swept commands, so
 * the refusal to print bare success on a zero denominator is structural.
 * Surfaces append their own remediation text (why the denominator
 * collapsed, first fix step) after the summary line.
 *
 * Output glyphs are written as `\u{...}` escapes so this source stays
 * ASCII while the emitted bytes match the rest of the CLI (warning sign
 * U+26A0, em dash U+2014).
 */

/** A check that was not run, and why. Always visible, never "passed". */
export interface SkipEntry {
  name: string;
  reason: string;
}

/** What a gate actually verified: its denominator and what it found. */
export interface GateResult<F> {
  /**
   * How many items were actually verified. Skipped items do NOT count. A
   * count: anything but a positive safe integer makes the gate abstain (#2097).
   */
  checked: number;
  findings: F[];
  skipped?: SkipEntry[];
}

/**
 * Reserved CLI-wide (D4): exit 3 always means "abstained -- verified zero
 * items", distinct from 0 (clean), 1 (findings), 2 (surface-specific).
 */
export const EXIT_ABSTAINED = 3;

/**
 * D3: a "gate" has an exit-code contract and fails loud (exit 3) on a zero
 * denominator; an "advisory" command warns unmissably but exits 0 -- an
 * empty answer honestly labeled is not an error.
 */
export type GateKind = 'gate' | 'advisory';

export interface GateOutcome {
  exitCode: number;
  abstained: boolean;
  summaryLine: string;
}

/** Copy hooks: surfaces adapt wording without re-owning the decision. */
export interface GateOutcomeOptions {
  /** Unit noun for the clean-pass line. Default: `'check(s)'`. */
  noun?: string;
}

const WARN = '\u{26A0}'; // warning sign
const EMDASH = '\u{2014}'; // em dash

// A skip name is repository text: it must never forge an output line, emit a
// terminal escape, or hide or reorder text in the summary. This is the ADR 0051
// policy, core/hardening/text.ts#plain without its clamp (#1993), inlined
// because this module is mirrored into npm/ and must import nothing. The
// hardening corpus holds it to `plain`'s exact bytes.
const ANSI =
  /(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|(?:\u001b\]|\u009d)[^\u0007\u001b\u009c\n\r]*(?:\u0007|\u001b\\|\u009c)?|\u001b[ -/]*[0-~]?/g;

const oneLine = (text: string): string =>
  text
    .replace(ANSI, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[\p{Cf}\u180e]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

// A libuv/POSIX errno code (`ENOENT`, `EACCES`, `EISDIR`), as opposed to a Node
// programmer-error code (`ERR_INVALID_ARG_TYPE`).
const ERRNO = /^E[A-Z0-9]+$/;

/**
 * The errno code `e` carries, or `null` when it carries none.
 *
 * Load-bearing wherever a read failure is absorbed into a {@link SkipEntry}:
 * only "the filesystem said no" may become a skip. Node PROGRAMMER errors carry
 * a string `code` too, so keying off `typeof code === 'string'` reports a
 * genuine defect inside the scanner as a tidy abstention with a misleading
 * reason -- which is how a scanner learns to go quiet. Anything this returns
 * `null` for must still throw.
 */
export function errnoCode(e: unknown): string | null {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && ERRNO.test(code) ? code : null;
}

/**
 * D7: skipped entries render in EVERY summary line.
 *
 * Exported so a surface with its own failure vocabulary (doctor says
 * "check(s) failed", not "finding(s)") can render the identical skip suffix
 * instead of re-deriving the format -- the decision still comes from
 * {@link gateOutcome}, only the noun differs.
 */
export function skippedSuffix(skipped?: SkipEntry[]): string {
  if (!skipped || skipped.length === 0) return '';
  // #579: `reason` used to be write-only -- every caller set one and no
  // surface ever rendered it, so a reader could see THAT a path was dropped
  // but never WHY. Name and cause now travel together, keeping the D7
  // contract that the path stays visible rather than collapsing into a bare
  // count.
  //
  // Grouped by reason, because producers write reasons at very different
  // grain: the guardian uses short tokens (`skipGlobs`), doctor uses whole
  // remedy sentences. Repeating the reason per name turned one doctor line
  // into 183 characters that said the same thing twice. Groups keep
  // first-appearance order, so output stays deterministic.
  //
  // Reasons are flattened for the same line-forging reason names are --
  // rendering the field is what made it an injection surface.
  const groups = new Map<string, string[]>();
  for (const entry of skipped) {
    const reason = oneLine(entry.reason);
    const names = groups.get(reason);
    if (names) names.push(oneLine(entry.name));
    else groups.set(reason, [oneLine(entry.name)]);
  }
  const rendered = [...groups]
    .map(([reason, names]) =>
      reason ? `${names.join(', ')} [${reason}]` : names.join(', '),
    )
    .join('; ');
  return ` (${skipped.length} skipped: ${rendered})`;
}

/**
 * #2097: `checked > 0` alone let Infinity and 0.5 through as a clean pass. A
 * denominator from a division or unvalidated JSON can be either, or not a
 * number at all, and none of those is a count of verified items.
 */
const isCount = (checked: number): boolean =>
  Number.isSafeInteger(checked) && checked > 0;

/** Names a denominator that is not a count at all; a plain zero needs none. */
const invalidCountNote = (checked: number): string =>
  checked === 0 ? '' : ` (invalid check count: ${oneLine(String(checked))})`;

/**
 * The single summary-line/exit-code path for swept commands.
 *
 * Non-abstained exit codes are helper defaults (findings -> 1 for gates);
 * surfaces with richer contracts (e.g. freshness 2 = local edits) apply
 * their own mapping AFTER checking `abstained`.
 */
export function gateOutcome<F>(
  result: GateResult<F>,
  kind: GateKind,
  opts: GateOutcomeOptions = {},
): GateOutcome {
  const noun = opts.noun ?? 'check(s)';
  const suffix = skippedSuffix(result.skipped);
  // Findings outrank abstention: a finding proves something was checked,
  // so it must never be masked by a collapsed/invalid denominator.
  if (result.findings.length > 0) {
    return {
      exitCode: kind === 'gate' ? 1 : 0,
      abstained: false,
      summaryLine:
        `${result.findings.length} finding(s) across ` +
        `${result.checked} checked${suffix}`,
    };
  }
  // An invalid denominator must never render as success.
  if (!isCount(result.checked)) {
    return {
      exitCode: kind === 'gate' ? EXIT_ABSTAINED : 0,
      abstained: true,
      summaryLine:
        `${WARN} Abstained ${EMDASH} verified zero items; ` +
        `this is not a pass.${invalidCountNote(result.checked)}${suffix}`,
    };
  }
  return {
    exitCode: 0,
    abstained: false,
    summaryLine: `All ${result.checked} run ${noun} passed${suffix}`,
  };
}
