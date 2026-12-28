// blast -- render the one-page broken-main blast. Pure.
//
// Three outputs from one assessment, because the same fact has three audiences:
//   markdown     the standalone artifact a human opens
//   annotations  a single `::error` line so the GitHub Checks UI shows it
//   chatBlock    plain text the on-call pastes into whatever chat they use
//
// The chat block is emitted, never posted. The skill has no credentials, no
// webhook, and no write access to anything but the artifact path it was given.
//
// Branches, commits, test names, areas and error text all come from the
// run-history store, which a pull request's suite writes (#1965). So the
// Markdown shows them through `md` or in a `codeSpan`, the chat block and its
// fence carry `plain` lines, and the `::error` is built by `annotation`, so
// a newline in an area cannot forge a second command.

import { codeSpan, md, plain } from '../../../lib/hardening/output.mjs';
import { annotation, fence } from '../../../lib/hardening/workflow-command.mjs';

const CROSS = '\u274c'; // cross mark
const CHECK = '\u2705'; // white heavy check mark
const DASH = '\u2014'; // em dash

/** A test name is a whole describe path; keep more of it than a field. */
const NAME_MAX = 400;

/** The first meaningful line of an error blob, clipped. */
function firstLine(error, limit = 160) {
  if (!error) return '(no error message)';
  for (const raw of String(error).split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line) return line.slice(0, limit);
  }
  return '(no error message)';
}

const NEXT_STEP = {
  revert: 'Revert the culprit commit. One area, one attributable commit.',
  quarantine:
    'Quarantine the failing tests and open a tracking issue. The break is not cleanly attributable to one commit.',
  investigate:
    'Investigate before acting. The failing tests carry no owning area, so neither a revert nor a quarantine can be aimed.',
};

const plural = (n) => (n === 1 ? '' : 's');

/** The abstained and green blasts: one sentence, no annotation. */
function quietBlast(branch, assessment) {
  const text =
    assessment.state === 'abstained'
      ? `${CROSS} canary-screech ABSTAINED ${DASH} the run-history store holds no run for ${codeSpan(branch)}.\n\n` +
        'Zero observations is not a healthy branch. Point `--history` at a store ' +
        'that this branch actually writes to, or wire the suite to record runs.'
      : `${CHECK} ${codeSpan(branch)} is green as of ${md(assessment.latest.commit_sha ?? '(unknown commit)')}.`;
  return {
    markdown: `# canary-screech ${DASH} ${md(branch)}\n\n${text}\n`,
    annotations: [],
    chatBlock: text,
  };
}

/** The chat block's lines, every field flattened. */
function chatLinesFor({ branch, firstRed, cluster, from, to, failureCount }) {
  const rec = cluster.recommendation;
  return [
    `${CROSS} ${plain(branch)} is RED ${DASH} ${failureCount} failing test${plural(failureCount)}`,
    `culprit range: ${plain(from)}..${plain(to)}`,
    `owning area:   ${plain(cluster.owningArea ?? '(none recorded)')}`,
    `recommendation: ${rec.toUpperCase()} ${DASH} ${NEXT_STEP[rec]}`,
    `first red run: ${plain(firstRed.run_id)} (${plain(firstRed.suite)}) at ${plain(firstRed.timestamp)}`,
  ];
}

/** The failure cluster and owning-area sections. */
function clusterLines(cluster) {
  const lines = ['## Failure cluster', ''];
  for (const c of cluster.clusters) {
    lines.push(`### ${md(c.category)} (${c.tests.length})`, '');
    for (const t of c.tests) {
      const name = codeSpan(t.test_name, NAME_MAX);
      lines.push(`- ${name} ${DASH} ${md(firstLine(t.error_text))}`);
    }
    lines.push('');
  }
  lines.push(
    '## Owning area',
    '',
    cluster.areas.length
      ? cluster.areas
          .map((a) => `- ${codeSpan(a.area)} (${a.count})`)
          .join('\n')
      : '_No failing test carries an `area`, so ownership could not be derived._',
    '',
  );
  return lines;
}

/** The red blast's Markdown. */
function redMarkdown({ branch, firstRed, culpritRange, cluster, from, to }) {
  const lines = [
    `# ${CROSS} canary-screech ${DASH} ${codeSpan(branch)} is red`,
    '',
    `**First red run:** ${codeSpan(firstRed.run_id)} (${md(firstRed.suite)}) at ${md(firstRed.timestamp)}`,
    '',
    '## Culprit commit range',
    '',
    `${codeSpan(from)} .. ${codeSpan(to)}`,
    '',
  ];
  if (!culpritRange.bounded) {
    lines.push(
      '> The lower bound is unknown: the store holds no green run for this ' +
        'branch before the break, so the range below is open-ended.',
      '',
    );
  }
  return lines.concat(clusterLines(cluster));
}

/**
 * Render the blast.
 *
 * @param {{branch: string, assessment: object, cluster: object|null}} input
 * @returns {{markdown: string, annotations: string[], chatBlock: string}}
 */
export function renderBlast({ branch, assessment, cluster }) {
  if (assessment.state === 'abstained' || assessment.state === 'green') {
    return quietBlast(branch, assessment);
  }

  const { culpritRange, firstRed } = assessment;
  const facts = {
    branch,
    firstRed,
    culpritRange,
    cluster,
    from:
      culpritRange.from ?? '(unknown - no green run recorded before the break)',
    to: culpritRange.to ?? '(unknown)',
    failureCount: cluster.clusters.reduce((n, c) => n + c.tests.length, 0),
  };
  const chatLines = chatLinesFor(facts);
  const rec = cluster.recommendation;
  const lines = redMarkdown(facts).concat(
    '## Recommendation',
    '',
    `**${rec.toUpperCase()}** ${DASH} ${NEXT_STEP[rec]}`,
    '',
    '## Chat-ready block',
    '',
    ...fence(chatLines, 'text'),
    '',
  );

  const { failureCount, from, to } = facts;
  const annotations = [
    annotation(
      'error',
      { title: 'Broken branch' },
      `${branch} is red ${DASH} ${failureCount} failing test${plural(failureCount)} ` +
        `in ${cluster.owningArea ?? 'an unrecorded area'}; culprit ${from}..${to}; ` +
        `recommendation: ${rec}`,
    ),
  ];

  return {
    markdown: lines.join('\n'),
    annotations,
    chatBlock: chatLines.join('\n'),
  };
}
