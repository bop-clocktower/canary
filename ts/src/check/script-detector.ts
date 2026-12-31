/**
 * A detector that starts a skill script which ships with canary and reads its
 * JSON (ADR 0059). An answer it can't read is a throw, which `check` reports.
 */

import { TIMEOUT_MS, runScript, shippedScript } from './shipped-script.js';
import type { Detector, DetectorFinding, DetectorResult } from './types.js';

const SCHEMA_VERSION = 1;

/** What to tell the reader, for each rule the script has. */
export type RuleWords = ReadonlyMap<
  string,
  Pick<DetectorFinding, 'problem' | 'why' | 'fix'>
>;

export interface ScriptScan {
  /** The name `--only` takes. */
  name: string;
  /** The skill's folder. Its baselines carry this with `canary-` in front. */
  skill: string;
  words: RuleWords;
}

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

function toFinding(f: ScriptFinding, rules: RuleWords): DetectorFinding {
  const words = rules.get(f.rule_id);
  if (!words) throw new Error(`it reported an unknown rule, ${f.rule_id}`);
  const { file, line, rule_id: rule, snippet: anchor } = f;
  return { file, line, rule, anchor, ...words };
}

/** Tests pass a broken script and a short timeout. */
export function scriptDetector(
  { name, skill, words }: ScriptScan,
  script = shippedScript(skill),
  timeout = TIMEOUT_MS,
): Detector {
  return {
    name,
    baselineTool: `canary-${skill}`,
    unit: 'test file',
    run(path): DetectorResult {
      const { findings, summary } = parseReport(
        runScript(script, path, timeout),
      );
      const [unread] = summary.unreadable_files;
      if (unread !== undefined) throw new Error(`it can't read ${unread}`);
      return {
        checked: summary.files_scanned,
        findings: findings.map((f) => toFinding(f, words)),
        skipped: [],
        notScanned: summary.skipped_nested_repos,
      };
    },
  };
}
