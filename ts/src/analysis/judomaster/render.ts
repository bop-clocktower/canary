/**
 * Markdown for canary-judomaster (#614): the regression brief and the verify
 * report. The verify report leads with the verdict and prints labels
 * verbatim; `unverified` and `not-reproduced` are never softened.
 *
 * Every path, function name, error and runner line comes from the repo or
 * the trace, so each is neutralised here, at the source (#2015): a code span
 * or a fence for what is shown literally, `md` for prose. None is clamped:
 * the brief is the author's whole input.
 */

import { md, mdCode, mdFence } from '../../core/md-code.js';
import type { RegressionBrief, ResolvedFrame } from './types.js';
import type { VerifyResult } from './verify.js';

const VACUITY =
  'VACUITY RED FLAG: the test passed against the code it was written to catch';

function where(frame: ResolvedFrame): string {
  return mdCode(`${frame.path ?? frame.file}:${frame.line}`);
}

const prose = (value: string): string => md(value, Number.POSITIVE_INFINITY);
const inFn = (fn: string | undefined): string =>
  fn === undefined ? '' : ` in ${mdCode(fn)}`;

function suspectLine(brief: RegressionBrief): string {
  const s = brief.suspect;
  if (s === null) return '- Suspect: none (no frame resolves inside the root)';
  return `- Suspect: ${where(s)}${inFn(s.fn)} (${s.status})`;
}

function excerptBlock(brief: RegressionBrief): string[] {
  const lines = brief.suspect?.excerpt;
  if (lines === undefined || lines.length === 0) return [];
  return ['', '## Excerpt', '', ...mdFence(lines)];
}

type Link = NonNullable<RegressionBrief['chain']>[number];
const relationWord = (l: Link) =>
  l.relation === 'cause' ? 'caused by' : 'while handling';

const errorText = (type: string, message: string) =>
  prose(message === '' ? type : `${type}: ${message}`);

const boundary = (l: Link) =>
  `- --- ${relationWord(l)} ${errorText(l.errorType, l.message)} ---`;

function chainBlock(brief: RegressionBrief): string[] {
  const chain = brief.chain;
  if (chain === undefined) return [];
  const links = chain.map((l, i) => {
    const at = l.suspect === null ? '' : ` at ${where(l.suspect)}`;
    const root = i === chain.length - 1 ? ' (root cause)' : '';
    return `${i + 2}. ${relationWord(l)} ${errorText(l.errorType, l.message)}${at}${root}`;
  });
  return [
    '',
    '## Exception chain (reported first)',
    '',
    `1. ${errorText(brief.errorType, brief.message)} (reported)`,
    ...links,
  ];
}

function frameLines(brief: RegressionBrief): string[] {
  const marks = (i: number) =>
    (brief.chain ?? []).filter((l) => l.start === i).map(boundary);
  const lines = brief.frames.flatMap((f, i) => {
    return [...marks(i), `- ${where(f)}${inFn(f.fn)}: ${f.status}`];
  });
  // A frameless trailing cause starts past the last frame.
  return [...lines, ...marks(brief.frames.length)];
}

/** Render the regression brief as markdown. */
export function renderBrief(brief: RegressionBrief): string {
  return [
    `# Regression brief: ${prose(brief.errorType)}`,
    '',
    suspectLine(brief),
    `- Signature (${brief.signature.kind}): ${mdCode(brief.signature.text)}`,
    `- Framework: ${brief.framework}`,
    `- Output: ${mdCode(brief.outputPath)}`,
    '',
    '## Requirement',
    '',
    prose(brief.requirement),
    ...excerptBlock(brief),
    ...chainBlock(brief),
    '',
    '## Frames (innermost first)',
    '',
    ...frameLines(brief),
    '',
  ].join('\n');
}

/** Runner output for a run that was not a reproduction, so a red run shows why. */
function tailBlock(result: VerifyResult): string[] {
  const tail = result.tail ?? [];
  if (result.verdict === 'reproduced' || tail.length === 0) return [];
  return [
    `## Runner output (last ${tail.length} lines)`,
    '',
    ...mdFence(tail),
    '',
  ];
}

/** Render a verify result as markdown, verdict first. */
export function renderVerify(result: VerifyResult): string {
  const { verdict, label } = result;
  const heading = label.startsWith(verdict) ? label : `${verdict} (${label})`;
  return [
    `# Verdict: ${prose(heading)}`,
    '',
    ...(result.vacuity ? [VACUITY, ''] : []),
    ...(result.warnings ?? []).flatMap((w) => [`WARNING: ${prose(w)}`, '']),
    `Reason: ${prose(result.reason)}`,
    '',
    ...tailBlock(result),
  ].join('\n');
}
