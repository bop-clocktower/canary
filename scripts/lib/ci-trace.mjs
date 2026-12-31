// Turns one GitHub Actions run into an OTLP/JSON trace. Pure: no network, no
// clock. `scripts/ci-trace-export.mjs` reads the run and sends the result.
//
// Only the fields named in this file are sent. GitHub's run object also holds
// commit messages, names and emails, so never spread it into a span: add one
// attribute at a time. Step names can be a whole `run:` command, which is
// already public in the workflow file.
import { createHash } from 'node:crypto';

const SERVICE = 'canary-ci';
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

// OTLP enum values: span kinds INTERNAL and SERVER, status ERROR.
const INTERNAL = 1;
const SERVER = 2;
const STATUS_ERROR = 2;

const hexId = (length, ...parts) =>
  createHash('sha256').update(parts.join('/')).digest('hex').slice(0, length);

const attributes = (fields) =>
  Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => ({
      key,
      value:
        typeof value === 'number'
          ? { intValue: String(value) }
          : { stringValue: String(value) },
    }));

/** Start and end in ms, or null when GitHub gave no usable pair. */
function times({ started_at: start, completed_at: end }) {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  // GitHub's clocks disagree by a second at times; a negative span is nonsense.
  return { from, to: Math.max(from, to) };
}

function span({ ids, name, kind, from, to, conclusion, fields }) {
  return {
    ...ids,
    name,
    kind,
    startTimeUnixNano: `${from}000000`,
    endTimeUnixNano: `${to}000000`,
    attributes: attributes(fields),
    ...(FAILED.has(conclusion) ? { status: { code: STATUS_ERROR } } : {}),
  };
}

/** The spans of one job and its steps, and how many steps had no times. */
function jobSpans({ job, at, key, traceId, rootId, shared }) {
  const jobId = hexId(16, 'job', ...key, job.id);
  const queued = at.from - Date.parse(job.created_at);
  const spans = [
    span({
      ids: { traceId, spanId: jobId, parentSpanId: rootId },
      name: job.name,
      kind: INTERNAL,
      ...at,
      conclusion: job.conclusion,
      fields: {
        ...shared,
        'ci.span': 'job',
        'cicd.pipeline.task.name': job.name,
        'cicd.pipeline.task.run.id': String(job.id),
        'cicd.pipeline.task.run.url.full': job.html_url,
        'cicd.pipeline.task.run.result': job.conclusion,
        'ci.queue_ms': Number.isNaN(queued) ? undefined : Math.max(0, queued),
        'ci.runner': job.labels?.join(',') || undefined,
      },
    }),
  ];
  let untimed = 0;
  for (const step of job.steps ?? []) {
    const stepAt = times(step);
    if (!stepAt) {
      untimed += 1;
      continue;
    }
    spans.push(
      span({
        ids: {
          traceId,
          spanId: hexId(16, 'step', ...key, job.id, step.number),
          parentSpanId: jobId,
        },
        name: step.name,
        kind: INTERNAL,
        ...stepAt,
        conclusion: step.conclusion,
        fields: {
          ...shared,
          'ci.span': 'step',
          'ci.job': job.name,
          'ci.step.number': step.number,
          'cicd.pipeline.task.name': step.name,
          'cicd.pipeline.task.run.result': step.conclusion,
        },
      }),
    );
  }
  return { spans, untimed };
}

/**
 * Builds the OTLP/JSON payload. Pure. Ids are hashes of the run, attempt, job
 * and step, so the same attempt always gives the same trace. `untimed` counts
 * the jobs and steps left out because GitHub had no times for them, `carried`
 * the jobs left out because an earlier attempt ran them. Throws when nothing is
 * timed: the run would read as an instant one.
 *
 * @param {{repo: string, run: any, jobs: any[]}} args
 */
export function buildTrace({ repo, run, jobs }) {
  const from = Date.parse(run.run_started_at);
  if (Number.isNaN(from)) throw new Error(`run ${run.id} has no start time`);
  // "Re-run failed jobs" lists the passed jobs again, with new ids and
  // creation times but the old attempt's start and end. That attempt already
  // sent them. Compare with the run's start, not the job's creation: a skipped
  // job normally ends just before it was created.
  const ran = jobs.filter((job) => !(Date.parse(job.completed_at) < from));
  const key = [repo, run.id, run.run_attempt];
  const traceId = hexId(32, 'trace', ...key);
  const rootId = hexId(16, 'run', ...key);
  // On every span, so a job or step can be grouped without joining to its run.
  const shared = {
    'cicd.pipeline.name': run.name,
    'cicd.pipeline.run.id': String(run.id),
    'ci.event': run.event,
    'ci.attempt': run.run_attempt,
    'vcs.ref.head.name': run.head_branch,
    'vcs.ref.head.revision': run.head_sha,
  };

  const children = [];
  let untimed = 0;
  let end = from;
  for (const job of ran) {
    const at = times(job);
    if (!at) {
      untimed += 1;
      continue;
    }
    end = Math.max(end, at.to);
    const built = jobSpans({ job, at, key, traceId, rootId, shared });
    children.push(...built.spans);
    untimed += built.untimed;
  }
  if (children.length === 0) {
    throw new Error(`no job in run ${run.id} has times from this attempt`);
  }

  const root = span({
    ids: { traceId, spanId: rootId },
    name: run.name,
    kind: SERVER,
    from,
    // `updated_at` moves when anything touches the run later, so the last
    // job's end is the honest one.
    to: end,
    conclusion: run.conclusion,
    fields: {
      ...shared,
      'ci.span': 'run',
      'ci.jobs': ran.length,
      'cicd.pipeline.result': run.conclusion,
      'cicd.pipeline.run.url.full': run.html_url,
    },
  });
  const spans = [root, ...children];
  return {
    untimed,
    carried: jobs.length - ran.length,
    count: spans.length,
    payload: {
      resourceSpans: [
        {
          resource: {
            attributes: attributes({
              'service.name': SERVICE,
              'vcs.repository.name': repo,
            }),
          },
          scopeSpans: [{ scope: { name: 'ci-trace-export' }, spans }],
        },
      ],
    },
  };
}
