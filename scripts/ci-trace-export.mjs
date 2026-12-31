#!/usr/bin/env node
// Sends one finished GitHub Actions run to Honeycomb as a trace.
//
// The run is the root span, each job is its child, and each step is a child of
// its job. That answers what the Actions page cannot: which job or step got
// slower over weeks, how long jobs wait for a runner, and what fails most.
//
// `scripts/lib/ci-trace.mjs` builds the trace and names every field sent.
//
// Exit codes follow the repo's gate convention (#508, ADR 0009):
//   0 = Honeycomb accepted every span
//   1 = Honeycomb refused, rejected spans, or could not be reached
//   2 = usage error
//   3 = ABSTAINED: no key, or GitHub gave no complete, finished, timed run
//
//   node scripts/ci-trace-export.mjs --repo OWNER/NAME [--attempt N] RUN_ID
//   node scripts/ci-trace-export.mjs --repo OWNER/NAME --dry-run RUN_ID
//
// Needs `gh` on PATH with a token that can read Actions, and
// HONEYCOMB_API_KEY unless --dry-run. `.github/workflows/ci-traces.yml` runs it.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

import { buildTrace } from './lib/ci-trace.mjs';
import { isMain } from './lib/is-main.mjs';

const ENDPOINT = 'https://api.honeycomb.io/v1/traces';
const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 100;
const USAGE =
  'usage: ci-trace-export.mjs [--repo OWNER/NAME] [--attempt N] [--dry-run] <run-id>\n' +
  '  --repo defaults to $GITHUB_REPOSITORY, --attempt to the latest one';

/** @param {string} path API path without a leading slash */
function ghApi(path) {
  try {
    return JSON.parse(
      execFileSync('gh', ['api', path], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  } catch (error) {
    const detail = String(error.stderr ?? '').trim() || error.message;
    throw new Error(`GitHub API call failed for ${path}: ${detail}`);
  }
}

/**
 * Reads one attempt of a run and all its jobs. Throws when the run is not
 * finished or the job list is short: part of a run would read as a fast one.
 *
 * @param {{repo: string, runId: string, attempt?: string, api?: (path: string) => any}} args
 */
export function readRun({ repo, runId, attempt, api = ghApi }) {
  const base = `repos/${repo}/actions/runs/${runId}`;
  const run = api(attempt ? `${base}/attempts/${attempt}` : base);
  if (run?.status !== 'completed') {
    throw new Error(`run ${runId} is ${run?.status ?? 'unreadable'}`);
  }
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const got = api(
      `${base}/attempts/${run.run_attempt}/jobs?per_page=${PAGE_SIZE}&page=${page}`,
    );
    const batch = got?.jobs ?? [];
    jobs.push(...batch);
    if (jobs.length >= got?.total_count) return { run, jobs };
    if (batch.length === 0) {
      throw new Error(
        `GitHub listed ${jobs.length} of ${got?.total_count} jobs for run ${runId}`,
      );
    }
  }
}

/**
 * Posts the payload. Throws unless every span was accepted: OTLP answers 200
 * with a `partialSuccess` body when it drops some. The key is cut out of every
 * error, because `fetch` repeats a header value it cannot send.
 *
 * @param {{payload: object, key: string, fetchImpl?: typeof fetch}} args
 */
export async function sendTrace({ payload, key, fetchImpl = fetch }) {
  const redact = (text) => text.replaceAll(key, '[key]');
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      // A redirect would carry the key header to another address.
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-honeycomb-team': key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Redact before anything shortens it: half a key would not match.
    const body = redact(await response.text());
    if (!response.ok) {
      throw new Error(`answered ${response.status}: ${body.slice(0, 300)}`);
    }
    let answer;
    try {
      answer = JSON.parse(body || '{}');
    } catch {
      throw new Error(`the answer was not JSON: ${body.slice(0, 300)}`);
    }
    const partial = answer?.partialSuccess;
    if (Number(partial?.rejectedSpans) > 0) {
      throw new Error(
        `rejected ${partial.rejectedSpans} span(s): ${partial.errorMessage ?? 'no reason given'}`,
      );
    }
  } catch (error) {
    // `fetch` says only "fetch failed"; the reason is in its cause.
    const cause = error.cause?.code ? ` (${error.cause.code})` : '';
    throw new Error(redact(`${error.message}${cause}`));
  }
}

/**
 * Reads, builds and sends one run, and turns the outcome into an exit code.
 *
 * @param {{repo: string, runId: string, attempt?: string, key?: string, dryRun?: boolean, api?: (path: string) => any, fetchImpl?: typeof fetch}} args
 * @returns {Promise<{code: number, message: string, payload?: object}>}
 */
export async function exportRun({
  repo,
  runId,
  attempt,
  key,
  dryRun = false,
  api,
  fetchImpl,
}) {
  const abstain = (reason) => ({
    code: 3,
    message: `ABSTAINED, nothing sent: ${reason}`,
  });
  const cleanKey = key?.trim();
  if (!cleanKey && !dryRun) return abstain('HONEYCOMB_API_KEY is not set');

  let trace;
  try {
    const { run, jobs } = readRun({ repo, runId, attempt, api });
    if (jobs.length === 0) return abstain(`run ${runId} has no jobs`);
    trace = buildTrace({ repo, run, jobs });
  } catch (error) {
    return abstain(error.message);
  }

  const { payload, count, untimed, carried } = trace;
  const what =
    `${count} spans for run ${runId} (${untimed} job(s) or step(s) had no times, ` +
    `${carried} job(s) carried over from an earlier attempt)`;
  if (dryRun) return { code: 0, message: `dry run: built ${what}`, payload };
  try {
    await sendTrace({ payload, key: cleanKey, fetchImpl });
  } catch (error) {
    return { code: 1, message: `Honeycomb: ${error.message}` };
  }
  return { code: 0, message: `sent ${what}` };
}

function usageError(message) {
  process.stderr.write(`${message}\n${USAGE}\n`);
  process.exit(2);
}

/** The checked command line. Exits 2 on anything it cannot use. */
function readArgs() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        repo: { type: 'string' },
        attempt: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    usageError(error.message);
  }
  const { values, positionals } = parsed;
  const repo = values.repo ?? process.env.GITHUB_REPOSITORY;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    usageError('a repo (OWNER/NAME) is required');
  }
  const wholeNumber = /^[1-9]\d*$/;
  if (positionals.length !== 1 || !wholeNumber.test(positionals[0])) {
    usageError('give one numeric run id');
  }
  if (values.attempt !== undefined && !wholeNumber.test(values.attempt)) {
    usageError('--attempt must be 1 or more');
  }
  return {
    repo,
    runId: positionals[0],
    attempt: values.attempt,
    dryRun: values['dry-run'],
  };
}

async function main() {
  const { code, message, payload } = await exportRun({
    ...readArgs(),
    key: process.env.HONEYCOMB_API_KEY,
  });
  if (payload) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  // One line, so no reply text can start a line with `::`, which Actions would
  // read as a workflow command.
  const line = message.replace(/\s*[\r\n]+\s*/g, ' ');
  process.stderr.write(`ci-trace-export: ${line}\n`);
  process.exitCode = code;
}

if (isMain(import.meta.url)) await main();
