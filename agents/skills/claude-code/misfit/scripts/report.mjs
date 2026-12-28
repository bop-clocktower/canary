// canary-misfit -- the report (#592).
//
// Markdown for a human plus a JSON artifact for a consumer. Every report, in
// both shapes, carries the seed and the exact command that reproduces the run:
// a resilience finding nobody can reproduce is an anecdote, and the issue's
// design note asked for the opposite.
//
// Flow titles, files and fault ids are the suite's text, and in an adopter's
// CI the suite is a pull request's (#1965): Markdown values go through `md`,
// the replay command sits in a fence no line can close, and every `::`
// command is built by the shared `annotation`.

import { codeSpan, md, plain } from '../../../lib/hardening/output.mjs';
import { annotation, fence } from '../../../lib/hardening/workflow-command.mjs';

/** The replay command is one long line; keep it whole. */
const COMMAND_MAX = 4000;

/** The line the family prints when the denominator collapsed (#508). */
export const ABSTAINED_LINE =
  'ABSTAINED: zero flows had a fault injected, so no resilience was measured.';

const HEADLINE = {
  shattered: 'shattered',
  degraded: 'degraded',
  graceful: 'graceful',
  unexercised: 'unexercised',
};

/** The command that replays this exact run. */
export function reproduceCommand({ profilePath, seed }) {
  return (
    `canary skills run canary-misfit -- --profile ${profilePath} --seed ${seed} ` +
    '--results test-results/results.json --ledger test-results/misfit-ledger.jsonl'
  );
}

export function buildArtifact({ profile, profilePath, assessment, producer }) {
  return {
    schema_version: 1,
    producer,
    profile: {
      name: profile.name,
      seed: profile.seed,
      budget_ms: profile.budget_ms,
    },
    reproduce: reproduceCommand({ profilePath, seed: profile.seed }),
    abstained: assessment.abstained,
    exercised: assessment.exercised,
    counts: assessment.counts,
    flows: assessment.flows.map((flow) => ({
      id: flow.id,
      title: flow.title,
      file: flow.file,
      verdict: flow.verdict,
      why: flow.why,
      injections: flow.injections,
      faults: flow.faults,
      duration_ms: Math.round(flow.duration_ms),
    })),
  };
}

export function renderMarkdown(artifact) {
  const lines = [
    '# canary-misfit — resilience verdicts (advisory, not a gate)',
    '',
    `Profile **${md(artifact.profile.name)}**, seed ${codeSpan(artifact.profile.seed)}, ` +
      `producer ${codeSpan(artifact.producer)}.`,
    '',
  ];

  if (artifact.abstained) {
    // The summary table is not printed at all in this case: a table of
    // "unexercised" rows under a "0 shattered" heading is exactly the reassuring
    // shape an abstention must not wear.
    lines.push(
      ABSTAINED_LINE,
      '',
      'Check that the route fixture is wired into the suite and that the ' +
        "profile's `match` globs actually match the URLs the flows call.",
      '',
    );
  } else {
    lines.push(
      `${artifact.exercised} flow(s) exercised: ` +
        `${artifact.counts.shattered} ${HEADLINE.shattered}, ` +
        `${artifact.counts.degraded} ${HEADLINE.degraded}, ` +
        `${artifact.counts.graceful} ${HEADLINE.graceful} ` +
        `(${artifact.counts.unexercised} unexercised, excluded from the denominator).`,
      '',
      '| Flow | Verdict | Why | Faults |',
      '| --- | --- | --- | --- |',
      ...artifact.flows.map(
        (flow) =>
          `| ${md(flow.title)} | ${md(flow.verdict)} | ${md(flow.why)} | ` +
          `${flow.faults.map((f) => md(f)).join(', ') || '—'} |`,
      ),
      '',
    );
  }

  const replay = plain(artifact.reproduce, COMMAND_MAX);
  lines.push('Reproduce:', '', ...fence([replay], 'bash'), '');
  return lines.join('\n');
}

/** GitHub Actions annotations: one per shattered flow, advisory wording. */
export function annotations(artifact) {
  if (artifact.abstained) return [annotation('warning', {}, ABSTAINED_LINE)];
  return artifact.flows
    .filter((flow) => flow.verdict === 'shattered')
    .map((flow) =>
      annotation(
        'warning',
        { file: flow.file },
        `canary-misfit: "${flow.title}" shattered — ${flow.why}`,
      ),
    );
}
