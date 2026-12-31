/**
 * The `isolation` detector: tests that depend on each other or on their order.
 * It starts the order-dependence script that ships with canary and reads its
 * JSON (ADR 0059). An answer it can't read is a throw, which `check` reports.
 */

import { TIMEOUT_MS, runScript, shippedScript } from './shipped-script.js';
import type { Detector, DetectorFinding, DetectorResult } from './types.js';

const SCHEMA_VERSION = 1;

type Words = Pick<DetectorFinding, 'problem' | 'why' | 'fix'>;

const WORDS: ReadonlyMap<string, Words> = new Map([
  [
    'SV001-module-mutable-global',
    {
      problem:
        'This is shared by every test in the file, and the file changes it.',
      why: 'What one test leaves in it can make a later test pass or fail.',
      fix: 'Create it inside each test, or in a setup that runs before every test.',
    },
  ],
  [
    'SV002-missing-teardown',
    {
      problem:
        'This setup runs once for all the tests, and nothing cleans up after it.',
      why: 'What it leaves behind can change the result of tests that run later.',
      fix: 'Add the matching teardown, such as `afterAll` or `tearDownClass`.',
    },
  ],
  [
    'SV003-shared-singleton-mutation',
    {
      problem:
        'This changes a setting the whole test process shares, and never puts it back.',
      why: 'Every test that runs later sees the changed value.',
      fix: 'Save the old value and restore it in a teardown.',
    },
  ],
  [
    'SV004-order-coupled-name',
    {
      problem: 'The name or comment says this has to run in a set order.',
      why: 'It can fail when tests run alone, in parallel or in another order.',
      fix: 'Have the test set up what it needs itself, then drop the order from the text.',
    },
  ],
]);

interface ScriptFinding {
  file: string;
  line: number;
  rule_id: string;
  snippet: string;
}

interface ScriptReport {
  findings: ScriptFinding[];
  summary: {
    files_scanned: number;
    skipped_nested_repos: string[];
    unreadable_files: string[];
  };
}

const isFinding = (f: Partial<ScriptFinding> | null): boolean =>
  typeof f?.file === 'string' &&
  typeof f.line === 'number' &&
  typeof f.rule_id === 'string' &&
  typeof f.snippet === 'string';

function isReport(value: unknown): value is ScriptReport {
  const v = value as
    (Partial<ScriptReport> & { schema_version?: unknown }) | null;
  return (
    v?.schema_version === SCHEMA_VERSION &&
    typeof v.summary?.files_scanned === 'number' &&
    Array.isArray(v.summary.skipped_nested_repos) &&
    Array.isArray(v.summary.unreadable_files) &&
    Array.isArray(v.findings) &&
    v.findings.every(isFinding)
  );
}

function parseReport(stdout: string): ScriptReport {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error('its output is not complete JSON');
  }
  if (!isReport(value)) throw new Error('its output has an unknown format');
  return value;
}

function toFinding(f: ScriptFinding): DetectorFinding {
  const words = WORDS.get(f.rule_id);
  if (!words) throw new Error(`it reported an unknown rule, ${f.rule_id}`);
  const { file, line, rule_id: rule, snippet: anchor } = f;
  return { file, line, rule, anchor, ...words };
}

/** The detector over one copy of the script. Tests pass a broken one. */
export function isolationFrom(script: string, timeout = TIMEOUT_MS): Detector {
  return {
    name: 'isolation',
    baselineTool: 'canary-savant',
    unit: 'test file',
    run(path): DetectorResult {
      const { findings, summary } = parseReport(
        runScript(script, path, timeout),
      );
      const [unread] = summary.unreadable_files;
      if (unread !== undefined) throw new Error(`it can't read ${unread}`);
      return {
        checked: summary.files_scanned,
        findings: findings.map(toFinding),
        skipped: [],
        notScanned: summary.skipped_nested_repos,
      };
    },
  };
}

export const isolation: Detector = isolationFrom(shippedScript('savant'));
