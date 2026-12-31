/**
 * Finds the test blocks that a condition can skip (#1057, #2095).
 *
 * Vitest records such a skip as a digit in `N skipped` and names neither the
 * block nor the reason. `zero-denominator-gates.test.ts` uses this to require
 * that each one is announced through `abstention-testkit.ts`, or is listed in
 * `SILENT_GATES` below with the reason why silence is safe.
 */

import { chainedHeads } from '../../src/core/js-declarations.js';
import { scanStructure } from '../../src/core/js-literals.js';
import { blankNonCode } from '../../src/core/string-literals.js';

/** `c ? it : it.skip`, or the other way round, for any of the three names. */
const TERNARY =
  /\?\s*(?:(it|test|describe)\s*:\s*\1\.skip|(it|test|describe)\.skip\s*:\s*\2)\b/g;
const CONDITION = /\.\s*(skipIf|runIf)\s*(?=\()/g;

/** Strings, comments and regexes blanked, every offset unchanged. */
const codeOf = (source: string): string =>
  blankNonCode(source, { path: 'gate.ts' });

/**
 * Every conditional skip in `source`, as `skipIf(<condition>)`,
 * `runIf(<condition>)` or `ternary`, on one line each.
 */
export function skipGates(source: string): string[] {
  const code = codeOf(source);
  const { parens } = scanStructure(code);
  const chained = chainedHeads(code, parens).flatMap(({ keyword, end }) =>
    [...code.slice(keyword, end).matchAll(CONDITION)].map((m) => {
      const open = keyword + m.index + m[0].length;
      const argument = source.slice(open, parens.get(open)! + 1);
      return `${m[1]}${argument.replace(/\s+/g, ' ')}`;
    }),
  );
  const ternaries = [...code.matchAll(TERNARY)].map(() => 'ternary');
  return [...chained, ...ternaries];
}

/** Calls `reportAbstention`; an import or a comment that names it does not. */
export const announcesSkip = (source: string): boolean =>
  /(?<![\w$.]|function\s)reportAbstention\s*\(/.test(codeOf(source));

export interface SilentGate {
  /** The only conditions that may stay silent in this file. */
  gates: string[];
  reason: string;
}

const WINDOWS =
  'Skips only on Windows. The required jobs run on ubuntu, so it always runs there.';
const PRIVILEGE =
  'Skips only on Windows or as root, where a file cannot be made unreadable. ' +
  'The required jobs run on ubuntu as an ordinary user, so it always runs there.';
const TABLE_ROW =
  'Picks the rows of a table that the case is about. It reads no environment, ' +
  'so the same rows run on every machine.';
const PYTEST =
  'test/pytest-precondition.ts prints one warning that counts these blocks, ' +
  'and fails the run instead when CI is set.';

const onWindows = "skipIf(process.platform === 'win32')";
const windowsOnly: SilentGate = { gates: [onWindows], reason: WINDOWS };
const privileged = (...gates: string[]): SilentGate => ({
  gates,
  reason: PRIVILEGE,
});
const pytest: SilentGate = { gates: ['skipIf(NO_PYTEST)'], reason: PYTEST };

/**
 * Files whose skips are not announced, and why that hides nothing in CI. A
 * condition that is not listed here fails the invariant, also in these files.
 */
export const SILENT_GATES: Record<string, SilentGate> = {
  'agents/skills/test/skill-standalone.test.ts': windowsOnly,
  'ts/src/history/retention/trim.test.ts': windowsOnly,
  'ts/test/coverage-map-root-inert.test.ts': windowsOnly,
  'ts/test/critical-areas-hostile-tree.test.ts': windowsOnly,
  'ts/test/critical-areas-regular-file.test.ts': windowsOnly,
  'ts/test/guardian-workflow.test.ts': windowsOnly,
  'ts/test/leak-gate-neutralize.test.ts': windowsOnly,
  'ts/test/leak-gate-tree-mode.test.ts': windowsOnly,
  'ts/test/rewind-replay.test.ts': windowsOnly,
  'ts/test/scaling-curve-cli.test.ts': windowsOnly,
  'ts/test/verify-run.test.ts': windowsOnly,
  'ts/test/workflow-discovery.test.ts': windowsOnly,
  'ts/test/write-symlink-escape.test.ts': windowsOnly,
  'ts/test/guardian-cli-default-deps.test.ts': {
    gates: ['skipIf(IS_WINDOWS)'],
    reason: WINDOWS,
  },
  'ts/test/schedule-staleness.test.ts': {
    gates: ['skipIf(!POSIX)'],
    reason: WINDOWS,
  },
  'ts/test/ci-ready-cli.test.ts': privileged('skipIf(!canRevokeRead)'),
  'ts/test/migrator-interrupted-refresh.test.ts': privileged(
    'skipIf(!canRevokeRead)',
  ),
  'ts/test/migrator.test.ts': privileged('runIf(canChmod)'),
  'ts/test/workspace-detect.test.ts': privileged('runIf(canChmod)'),
  'ts/test/critical-areas-cli.test.ts': privileged(
    'skipIf(process.getuid?.() === 0)',
    onWindows,
  ),
  'ts/test/deploy-manifest-refusal-2084.test.ts': privileged(
    'skipIf(process.getuid?.() === 0)',
  ),
  'ts/test/ledger-push-jobs.test.ts': {
    gates: ["runIf(c.file === 'harness-security.yml')"],
    reason: TABLE_ROW,
  },
  'ts/test/roadmap-field-contract.test.ts': {
    gates: ['skipIf(isArchive)'],
    reason: TABLE_ROW,
  },
  'ts/test/coverage-map-fixture-discovery.test.ts': {
    gates: ['runIf(viaGit.gitignore)'],
    reason:
      'Skips only outside a git checkout. Every job starts with a checkout.',
  },
  'agents/skills/test/canary-savant.dynamic.test.ts': pytest,
  'agents/skills/test/canary-savant.phase4.test.ts': pytest,
  'agents/skills/test/canary-savant.polluter.test.ts': pytest,
  'agents/skills/test/canary-katana-ledger-symlink.test.ts': windowsOnly,
  'agents/skills/test/canary-unquarantine-ledger-symlink.test.ts': windowsOnly,
  'agents/skills/test/hardening-paths.test.ts': windowsOnly,
  'agents/skills/test/pytest-precondition.test.ts': windowsOnly,
  'agents/skills/test/skills-path-newline.test.ts': {
    gates: ['ternary'],
    reason: WINDOWS,
  },
  'agents/skills/test/canary-katana-diff-control-chars.test.ts': privileged(
    'skipIf(process.getuid?.() === 0)',
  ),
  'agents/skills/test/canary-unquarantine-produce.test.ts': privileged(
    'skipIf(asRoot)',
    onWindows,
  ),
  'agents/skills/test/canary-unquarantine-trial.test.ts': {
    gates: [onWindows, 'skipIf(!firesHere)'],
    reason: `${WINDOWS} The other gate needs a git that runs hooks from its config (2.54 has them); the runner had 2.56.1 when this was written, and the title says why it skips.`,
  },
};
