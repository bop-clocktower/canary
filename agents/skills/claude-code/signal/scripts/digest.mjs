// digest -- render a tally as markdown plus a chat-ready block (#609).
//
// Pure. Every number is printed beside the count it was measured over; a
// metric whose count was zero prints ABSTAINED and why, never 0. The copy
// says what was observed ("failures caught on branches other than main"),
// never what we would like to be true ("bugs prevented") -- a failing test
// may be a test bug, not a product bug (spec D7).
//
// The chat block always leads with the sample line: it is the one line a
// reader of a forwarded message must not lose.

import { md, plain } from '../../../lib/hardening/output.mjs';
import { fence } from '../../../lib/hardening/workflow-command.mjs';
import { THIN_SAMPLE_RUNS } from './tally.mjs';

// The branch, ledger kinds and causes, abstention reasons and dark-source
// notes are repository text (#1965). Each line builder takes `esc`: `md` for
// the Markdown, `plain` for the chat block, which sits in a fence.

const ABSTAINED_LINE =
  'ABSTAINED: no runs recorded in the window — this digest measured nothing, which is not the same as a quiet week.';

/** Pinned by test; chat clients fold anything longer. */
export const CHAT_MAX_LINES = 8;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const day = (d) => d.toISOString().slice(0, 10);

function sampleLine(t) {
  const { runs, suites, days } = t.sample;
  const span = `${t.window.since.toISOString()} → ${t.window.until.toISOString()}`;
  return `${plural(runs, 'run')} across ${plural(suites, 'suite')} on ${plural(days, 'day')}, ${span}`;
}

function metricLine(label, m, describe, esc) {
  const body = m.abstained ? `ABSTAINED — ${esc(m.reason)}` : describe(m, esc);
  return `- ${label}: ${body}`;
}

const failures = (m) =>
  `${plural(m.value, 'distinct failing test')} across ${plural(m.denominator, 'run')}`;

const pairs = (entries, esc) =>
  entries.map(([k, n]) => `${esc(k)} ${n}`).join(', ') || 'none';

function quarantineText(m, esc) {
  const undated = m.undated > 0 ? `; ${m.undated} undated excluded` : '';
  return `${plural(m.value, 'ledger row')} dated in the window of ${m.denominator} (kind: ${pairs(m.byKind, esc)}; cause: ${pairs(m.byCause, esc)})${undated}`;
}

function caughtLines(t, esc) {
  const branch = esc(t.branch);
  return [
    metricLine(
      'Tests executed',
      t.tests,
      (m) => `${m.value} across ${plural(m.denominator, 'run')}`,
      esc,
    ),
    metricLine(
      `Failures caught on branches other than ${branch}`,
      t.preMerge,
      failures,
      esc,
    ),
    metricLine(`Failures that reached ${branch}`, t.reached, failures, esc),
    metricLine(
      'Flaky tests surfaced',
      t.flaky,
      (m) =>
        `${plural(m.value, 'distinct test')} across ${plural(m.denominator, 'flaky-capable run')}`,
      esc,
    ),
    metricLine('Quarantine trail', t.quarantine, quarantineText, esc),
  ];
}

// Records the digest could not use are counted and named, never dropped.
function sampleNotes(t) {
  const notes = [
    [t.undatedRuns, 'undated run', 'excluded (no parseable timestamp).'],
    [t.unbranched, 'run', 'with no branch counted in neither branch line.'],
    [
      t.unitemizedRuns,
      'run',
      'with no per-test results counted in no per-test line.',
    ],
  ];
  return notes
    .filter(([n]) => n > 0)
    .map(([n, noun, text]) => `- ${plural(n, noun)} ${text}`);
}

/** The chat block names every dark source: it is the part people forward. */
const darkLine = (t) =>
  `Not measured: ${t.dark.map((d) => plain(d.split(':')[0])).join(', ')}`;

function bodyLines(t) {
  if (t.state === 'abstained') return [`**${ABSTAINED_LINE}**`];
  const banner =
    t.state === 'thin'
      ? [
          `> **THIN SAMPLE:** ${plural(t.sample.runs, 'run')} in the window. Below ${THIN_SAMPLE_RUNS} runs, one run is the whole story — read every number below as anecdote, not trend.`,
          '',
        ]
      : [];
  return [...banner, '## What testing caught', '', ...caughtLines(t, md)];
}

function chatLines(t) {
  const head = `canary-signal digest — ${sampleLine(t)}`;
  if (t.state === 'abstained') return [head, ABSTAINED_LINE, darkLine(t)];
  const thin = t.state === 'thin' ? ['THIN SAMPLE — anecdote, not trend.'] : [];
  const body = caughtLines(t, plain).map((line) => line.slice(2));
  return [head, ...thin, ...body, darkLine(t)];
}

/** @returns {{markdown: string, chatBlock: string}} */
export function renderDigest(t) {
  const chatBlock = chatLines(t).join('\n');
  const markdown = [
    `# QA signal: ${day(t.window.since)} → ${day(t.window.until)}`,
    '',
    `**Sample:** ${sampleLine(t)}`,
    ...sampleNotes(t),
    '',
    ...bodyLines(t),
    '',
    '## Dark sources',
    '',
    ...t.dark.map((d) => `- ${md(d)}`),
    '',
    '## Chat-ready',
    '',
    ...fence(chatBlock.split('\n'), 'text'),
    '',
  ].join('\n');
  return { markdown, chatBlock };
}
