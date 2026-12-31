/** Opens the `--baseline` files `canary check` is given. */

import {
  keyFindings,
  keyRoot,
  readBaselineFile,
} from '../core/scan-baseline-run.js';
import {
  type Baseline,
  type FindingIdentity,
  identityKey,
  parseBaseline,
} from '../core/scan-baseline.js';
import type { OpenBaseline } from './types.js';

function toolNamedIn(text: string): unknown {
  try {
    return (JSON.parse(text) as { tool?: unknown } | null)?.tool;
  } catch {
    return undefined; // parseBaseline says why, without the file's bytes
  }
}

/** A held finding is used up, so a second copy of it is not held. */
function holds(
  file: string,
  baseline: Baseline,
  findings: FindingIdentity[],
): boolean[] {
  const left = new Map(baseline.findings.map((e) => [identityKey(e), e.count]));
  return keyFindings(findings, keyRoot(file)).identities.map((id) => {
    const key = identityKey(id);
    const n = left.get(key) ?? 0;
    left.set(key, n - 1);
    return n > 0;
  });
}

/**
 * Open a baseline written by any one of `tools`, or say what is wrong with it.
 * The file names its tool, so no flag has to pair the two.
 */
export function openBaseline(
  file: string,
  tools: string[],
): { baseline: OpenBaseline } | { error: string } {
  const read = readBaselineFile(file);
  if (read.text === undefined) return { error: read.error };
  const wrote = toolNamedIn(read.text);
  const tool = tools.find((t) => t === wrote) ?? tools.join("' or '");
  const { baseline, error } = parseBaseline(read.text, tool);
  if (!baseline) return { error: `baseline file ${file} ${error}` };
  return {
    baseline: { tool, holds: (findings) => holds(file, baseline, findings) },
  };
}
