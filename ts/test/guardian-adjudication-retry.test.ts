/**
 * The weekly guardian-precision run (run 46496082341) failed on ONE transient
 * `SocketError: other side closed` (UND_ERR_SOCKET) in the adjudication
 * source's GraphQL POST. `adjudication-github.ts` called `fetch` bare for both
 * its GraphQL query and its REST paging, so the #1467 bounded retry the rest
 * of guardian uses never applied.
 *
 * Contract:
 * - A GraphQL QUERY is a read: it opts into `readWithRetry`'s
 *   `{ idempotent: true }`, so a network error or a 5xx gets up to
 *   MAX_ATTEMPTS tries with the shared 1s/2s backoff.
 * - The REST paging (sticky comments, PR files) retries like every other GET.
 * - Without the opt-in a POST is unchanged: never re-sent on a network error.
 *
 * `fetch` is stubbed and `sleep` injected: no network, no real waiting.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GitHubAdjudicationSource } from '../src/guardian/adjudication-github.js';
import {
  GitHubNetworkError,
  MAX_ATTEMPTS,
  readWithRetry,
} from '../src/guardian/github-http.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What undici throws when the peer closes the socket mid-request. */
function socketClosed(): TypeError {
  const cause = Object.assign(new Error('other side closed'), {
    code: 'UND_ERR_SOCKET',
  });
  return new TypeError('fetch failed', { cause });
}

/** A reply step: a network rejection, a bare status, or a 200 JSON body. */
type Step = 'net' | number | { json: unknown };

/** Stub `fetch` with one queue; the last step repeats. Returns the methods called. */
function stubFetch(steps: Step[]): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      const step = steps.length > 1 ? steps.shift()! : steps[0]!;
      if (step === 'net') throw socketClosed();
      if (typeof step === 'number')
        return new Response('oops', { status: step });
      return new Response(JSON.stringify(step.json), { status: 200 });
    }),
  );
  return calls;
}

function recordingSleep(): {
  sleeps: number[];
  sleep: (ms: number) => Promise<void>;
} {
  const sleeps: number[] = [];
  return { sleeps, sleep: async (ms) => void sleeps.push(ms) };
}

const SEARCH_DATA = {
  data: { search: { issueCount: 1, nodes: [{ number: 5 }] } },
};

describe('GitHubAdjudicationSource retries transient GitHub failures', () => {
  it('retries a GraphQL query POST after a socket close (run 46496082341)', async () => {
    const calls = stubFetch(['net', { json: SEARCH_DATA }]);
    const { sleeps, sleep } = recordingSleep();
    const source = new GitHubAdjudicationSource('o/r', 'tok', { sleep });
    await expect(source.mergedPrs('2026-01-01')).resolves.toEqual([5]);
    expect({ calls, sleeps }).toEqual({
      calls: ['POST', 'POST'],
      sleeps: [1000],
    });
  });

  it('retries a GraphQL query POST on a 502', async () => {
    const calls = stubFetch([502, { json: SEARCH_DATA }]);
    const { sleep } = recordingSleep();
    const source = new GitHubAdjudicationSource('o/r', 'tok', { sleep });
    await expect(source.mergedPrs('2026-01-01')).resolves.toEqual([5]);
    expect(calls).toEqual(['POST', 'POST']);
  });

  it('retries the REST comment paging after a socket close', async () => {
    const calls = stubFetch(['net', { json: [] }]);
    const { sleeps, sleep } = recordingSleep();
    const source = new GitHubAdjudicationSource('o/r', 'tok', { sleep });
    await expect(source.stickyHistory(7)).resolves.toBeNull();
    expect({ calls, sleeps }).toEqual({
      calls: ['GET', 'GET'],
      sleeps: [1000],
    });
  });

  it('gives a persistent GraphQL network failure MAX_ATTEMPTS tries, then a GitHubNetworkError', async () => {
    const calls = stubFetch(['net']);
    const { sleeps, sleep } = recordingSleep();
    const source = new GitHubAdjudicationSource('o/r', 'tok', { sleep });
    await expect(source.mergedPrs('2026-01-01')).rejects.toBeInstanceOf(
      GitHubNetworkError,
    );
    expect({ tries: calls.length, sleeps }).toEqual({
      tries: MAX_ATTEMPTS,
      sleeps: [1000, 2000],
    });
  });
});

describe('readWithRetry POST opt-in', () => {
  const consume = async (resp: Response) => resp.status;

  it('a default POST is still never re-sent after a network error', async () => {
    const calls = stubFetch(['net', 200]);
    const { sleeps, sleep } = recordingSleep();
    await expect(
      readWithRetry('https://x/y', { method: 'POST' }, sleep, consume),
    ).rejects.toBeInstanceOf(GitHubNetworkError);
    expect({ calls, sleeps }).toEqual({ calls: ['POST'], sleeps: [] });
  });

  it('a default POST is still not retried on a 5xx', async () => {
    const calls = stubFetch([502, 200]);
    const { sleep } = recordingSleep();
    await expect(
      readWithRetry('https://x/y', { method: 'POST' }, sleep, consume),
    ).resolves.toBe(502);
    expect(calls).toEqual(['POST']);
  });

  it('an idempotent POST is retried after a network error', async () => {
    const calls = stubFetch(['net', 200]);
    const { sleep } = recordingSleep();
    await expect(
      readWithRetry('https://x/y', { method: 'POST' }, sleep, consume, {
        idempotent: true,
      }),
    ).resolves.toBe(200);
    expect(calls).toEqual(['POST', 'POST']);
  });
});
