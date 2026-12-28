// render -- pure: an assembled brief in, markdown or JSON out.
//
// Split from brief.mjs so each stays under the perf file-length rule. Copy is
// guarded by the SC9 test: no verdict language anywhere in the output, the
// banner included -- there is no carve-out.

import { codeSpan, md } from '../../../lib/hardening/output.mjs';
import { THIN_OBSERVATIONS } from './brief.mjs';

// The test name, run ids, commits and every evidence row are history-store
// text, which a pull request's suite writes (#1965): each goes through `md`,
// and a signal name sits in a fence-safe code span.

export const BANNER = 'Evidence brief — hypotheses and evidence, no call made';

const LABELS = {
  'test-defect': 'Defect in the test',
  'product-defect': 'Defect in the system under test',
  environment: 'Environment or infrastructure',
};

const bullet = (r) =>
  `- ${codeSpan(r.signal)} (${md(r.source)}): ${md(r.detail, 400)}`;
const bullets = (rows) =>
  rows.length ? rows.map(bullet) : ['- none recorded'];

function denominatorLine({ observations, failures, runs_in_store }) {
  return `observations: ${observations} · failures: ${failures} · runs in store: ${runs_in_store}`;
}

function headerLines(brief) {
  const lines = [
    `# canary-question: ${md(brief.test, 400)}`,
    '',
    `> **${BANNER}.** Each hypothesis lists what the stored evidence says for and against it, in a fixed order. Advisory only.`,
    '',
    `**Fidelity:** ${brief.fidelity} · **Denominator:** ${denominatorLine(brief.denominator)}`,
  ];
  if (brief.fidelity === 'thin') {
    lines.push(
      '',
      `> **THIN EVIDENCE:** ${brief.denominator.observations} of ${THIN_OBSERVATIONS} observations. One run is not the whole story.`,
    );
  }
  if (brief.abstained) {
    lines.push('', `> **ABSTAINED:** ${md(brief.abstained.reason, 400)}.`);
  }
  return lines;
}

function targetLines({ target }) {
  if (!target.run_id) return [];
  const pass = md(target.last_pass_commit_sha ?? 'none recorded');
  return [
    '',
    `**Target failure:** run ${md(target.run_id)} at ${md(target.commit_sha ?? 'an unrecorded commit')} (${md(target.timestamp ?? 'no timestamp')}), status ${md(target.status)}; last pass: ${pass}`,
  ];
}

function hypothesisLines(brief) {
  if (brief.abstained) return [];
  return brief.hypotheses.flatMap((h) => [
    '',
    `## ${LABELS[h.id]}`,
    '',
    '**For**',
    '',
    ...bullets(h.for),
    '',
    '**Against**',
    '',
    ...bullets(h.against),
  ]);
}

function neutralLines({ neutral }) {
  if (!neutral.length) return [];
  return ['', '## Recorded, does not discriminate', '', ...neutral.map(bullet)];
}

function emptyNotChecked(brief) {
  return brief.abstained
    ? '- nothing read: brief abstained'
    : '- nothing; every source was read';
}

function notCheckedLines(brief) {
  const rows = brief.not_checked;
  const body = rows.length
    ? rows.map((n) => `- ${md(n.source)}: ${md(n.reason, 400)}`)
    : [emptyNotChecked(brief)];
  return ['', '## Not checked', '', ...body];
}

function disambiguateLines({ disambiguate }) {
  return [
    '',
    '## What would disambiguate',
    '',
    ...disambiguate.map((s, i) => `${i + 1}. ${md(s, 400)}`),
  ];
}

export function renderMarkdown(brief) {
  return [
    ...headerLines(brief),
    ...targetLines(brief),
    ...hypothesisLines(brief),
    ...neutralLines(brief),
    ...notCheckedLines(brief),
    ...disambiguateLines(brief),
  ].join('\n');
}

export function renderJson(brief) {
  return JSON.stringify(brief, null, 2);
}
