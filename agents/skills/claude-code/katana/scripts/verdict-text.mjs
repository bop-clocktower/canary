// verdict-text -- when a katana run abstains, and how it says so in text.
//
// A run is `{scanned, degraded, deletions, verdict, freshness, malformed,
// movedOut, hints}`:
// whether the diff had any text, whether critical-area data was missing, what
// was captured, what alarm.assess returned, and how old the map is (null when
// there is no map, #1325). `malformed` lists the test files whose hunks do not
// match their own line counts; `movedOut` those renamed out of the tests, and
// how many tests each held (#2120). `hints` holds likely new titles (#1528): text
// only, so nothing that decides a verdict may read it.

import { logJson, logNote, logText } from '../../../lib/ci-log.mjs';
import { logLine } from '../../../lib/hardening/output.mjs';
import { DEGRADED_NOTICE } from './alarm.mjs';

// So check.mjs takes them with `visible`: one module edge, not two.
export { logJson, logNote, logText };

// --- no-silent-abstention (#508 D2, skill-CLI convention half) ---------------
//
// Skill CLIs are deliberately self-contained -- no engine import -- so they
// cannot call `gateOutcome`. They honour the doctrine by CONVENTION, emitting
// the same greppable line the engine helper does; the skill-layer conformance
// registry (agents/skills/test/gate-conformance.test.ts) holds them to it.
//
// U+26A0 / U+2014 as escapes so this source stays ASCII, matching
// ts/src/core/gate-result.ts.
const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

const notAssessedLine = (n) =>
  `\u{26A0} Abstained on ${n} critical area(s) this diff put at risk \u{2014} ` +
  'katana cannot tell whether they lost coverage, so 0 alarms is not a pass.';

const zeroAreasLine = (n) =>
  `${ABSTAINED_LINE} The critical-areas file lists 0 areas, so none of ` +
  `${n} deletion(s) could be checked against one.`;

// #1325: a map past its age limit, or with no age to check, cannot vouch that
// an area added since would have alarmed.
const untrustedMap = (run) =>
  run.freshness != null && run.freshness.status !== 'fresh';

// `at`, never the raw `generated`: the stamp is author-written text (#1739).
const staleMapLine = ({ at, ageDays, maxAgeDays }) =>
  `\u{26A0} critical-areas map is stale: generated ${at}, ${ageDays} ` +
  `day(s) ago, past the ${maxAgeDays}-day limit (--max-age-days). Areas ` +
  'added or reshaped since cannot alarm; regenerate it with ' +
  '`canary critical-areas`.';

const unverifiedMapLine = ({ why }) =>
  `\u{26A0} Cannot verify critical-areas map freshness: ${why}. ` +
  'Regenerate it with `canary critical-areas`.';

const untrustedMapAbstainLine =
  '\u{26A0} Abstained \u{2014} katana scored this diff against a map it ' +
  'cannot vouch is current, so 0 alarms is not a pass.';

const malformedLine = (files) =>
  `\u{26A0} The diff is malformed or cut off at ${files.join(', ')}: its hunks ` +
  'do not match their line counts, or show a deleted test without its title, ' +
  'so a deleted test may be missing and 0 alarms is not a pass.';

/** #2120: a rename that stopped a file's tests, or may have. */
const movedOutLine = ({ from, to, read, tests }) =>
  read
    ? `  ${logLine(from)} was renamed to ${logLine(to)}, which is not a test ` +
      `path, so the ${tests} test(s) katana found in it no longer run.`
    : `\u{26A0} Cannot read ${logLine(from)} as it was before the diff renamed ` +
      `it to ${logLine(to)}, which is not a test path: its tests no longer run, some may be ` +
      'missing here, and 0 alarms is not a pass.';

/** `\xHH` up to U+00FF, `\u{H...}` above: the code point, not its UTF-16 units. */
const escapeCodePoint = (c) => {
  const cp = c.codePointAt(0) ?? 0;
  const hex = cp.toString(16);
  return cp <= 0xff ? `\\x${hex.padStart(2, '0')}` : `\\u{${hex}}`;
};

/**
 * A text line made terminal-safe (#1740, CWE-150). Area paths come from
 * critical-areas.json, generated from tracked file names, and git allows ESC,
 * C1 controls and bidi overrides in those. Every \p{C} and line/paragraph
 * separator is shown as a visible escape, never stripped, so the operator
 * still sees the path was odd. Ported from ts/src/critical-areas/show-path.ts
 * (skills stay self-contained), without its quoting: this escapes whole lines.
 * Exported for the `--check` text path (#1808), so katana keeps one escaper.
 *
 * The second `#` of `##[` and `##vso` too: a CI runner takes `##[error]` as a
 * command anywhere on a line (#2053, #2129). `::` needs no escape here, since it is one only at
 * the start of a line, and every line starts with katana's own words.
 */
export const visible = (line) =>
  line
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, escapeCodePoint)
    .replace(/##(?=\[|vso)/g, '#\\x23');

const atStakeCount = (verdict) =>
  verdict.notAssessed.filter((n) => n.atStake).length;

/** Deletions were captured but the areas file names no area to check them on. */
const zeroAreas = (run) =>
  !run.degraded && run.verdict.total === 0 && run.deletions.length > 0;

/** Is there a test file whose deletions may not all have been seen? */
const unread = (run) =>
  run.malformed.length > 0 || run.movedOut.some((m) => !m.read);

/**
 * Abstain on an empty diff; on deletions with an empty areas list (a zero
 * denominator, #1246 review); or on no findings when the diff touched an area
 * katana cannot alarm on, where silence means "could not tell", or when a test
 * file's hunks are malformed, or it was renamed out of the tests and its old
 * text cannot be read, so that a deletion may have gone unread. Findings
 * outrank the area abstention (ADR 0009): an alarm proves a real check ran.
 */
export const abstains = (run) =>
  !run.scanned ||
  zeroAreas(run) ||
  (run.verdict.findings.length === 0 &&
    (atStakeCount(run.verdict) > 0 ||
      untrustedMap(run) ||
      (!run.degraded && unread(run))));

/** `N deletion(s) captured`, plus the area denominator and map age (#1325). */
function summaryLine(run) {
  const head = `${run.deletions.length} deletion(s) captured`;
  const f = run.freshness;
  if (!f) return `${head}.`;
  const age =
    f.ageDays === null
      ? 'map of unknown age'
      : `map ${f.ageDays} day(s) old (limit ${f.maxAgeDays})`;
  return `${head}; checked against ${run.verdict.total} critical area(s) from a ${age}.`;
}

function freshnessLines(run) {
  if (!untrustedMap(run)) return [];
  return [
    run.freshness.status === 'stale'
      ? staleMapLine(run.freshness)
      : unverifiedMapLine(run.freshness),
  ];
}

/**
 * The area denominator (#1242), printed whenever any area is not assessed so
 * "0 alarms" can be told apart from "unable to alarm".
 */
function renderAreas({ total, notAssessed }) {
  if (!notAssessed.length) return [];
  const head = `${notAssessed.length} of ${total} critical area(s) not assessed (katana cannot alarm on them, or cannot tell):`;
  const stake = (n) => (n.atStake ? ' [at stake in this diff]' : '');
  return [
    head,
    ...notAssessed.map(
      (n) => `  [${n.reason}] ${n.area}${stake(n)}: ${n.evidence}`,
    ),
  ];
}

/** #1528: the likely new title of a removed test, for a person to check. */
const hintLine = (d, hint) =>
  `${logLine(d.file)}: "${logLine(d.name)}" may have been renamed to ` +
  `"${logLine(hint.possible_rename)}": the body looks the same. Check that ` +
  'nothing else about the test changed.';

/** Each alarm, with the hint for its test under it, then the other hints. */
function alarmLines(run) {
  const lines = [];
  const hints = new Map(run.hints);
  for (const f of run.verdict.findings) {
    lines.push(
      `  [${f.severity.value}] ${f.file}::${f.test} removed the last coverage of ${f.area}`,
    );
    for (const [d, hint] of hints) {
      if (d.file !== f.file || d.name !== f.test) continue;
      lines.push(`    ${hintLine(d, hint)}`);
      hints.delete(d); // once, however many areas alarmed
    }
  }
  for (const [d, hint] of hints) lines.push(`  ${hintLine(d, hint)}`);
  return lines;
}

export function renderText(run) {
  // #508: katana's denominator is the DIFF it read, not the deletions it found.
  // Zero deletions in a 500-line diff is a real result; zero deletions in an
  // EMPTY diff means nothing was examined at all. `0 deletion(s) captured` reads
  // identically in both cases, which is precisely the shape the doctrine bans.
  if (!run.scanned) {
    return (
      `${ABSTAINED_LINE} The diff was empty, so no deleted test could be ` +
      'captured. Check --repo/--diff-file, or that the range actually ' +
      'contains changes.'
    );
  }
  const { findings } = run.verdict;
  const lines = [summaryLine(run), ...freshnessLines(run)];
  if (run.degraded) lines.push(DEGRADED_NOTICE);
  if (zeroAreas(run)) lines.push(zeroAreasLine(run.deletions.length));
  lines.push(...run.movedOut.map(movedOutLine));
  lines.push(...alarmLines(run));
  if (run.malformed.length) lines.push(malformedLine(run.malformed));
  lines.push(...renderAreas(run.verdict));
  const atStake = atStakeCount(run.verdict);
  if (!findings.length && atStake) lines.push(notAssessedLine(atStake));
  else if (!findings.length && untrustedMap(run))
    lines.push(untrustedMapAbstainLine);
  return lines.map(visible).join('\n');
}
