/**
 * The default GraphQL seam of `GitHubAdjudicationSource` parsed the response
 * body BEFORE checking the status. A gateway error from GitHub (502/503 with an
 * HTML body) therefore surfaced as `SyntaxError: Unexpected token '<'` and the
 * HTTP status the seam's own error message exists to report was lost.
 *
 * `fetch` is stubbed: no network.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GitHubAdjudicationSource } from '../src/guardian/adjudication-github.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitHubAdjudicationSource default GraphQL seam', () => {
  it('reports the HTTP status of a non-JSON error response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html><body>502 Bad Gateway</body></html>', {
            status: 502,
            headers: { 'content-type': 'text/html' },
          }),
      ),
    );
    const source = new GitHubAdjudicationSource('owner/repo', 'tok', {
      read: async () => ({ body: [], linkHeader: null }),
      // The 502 is retried (#1467) before it surfaces; never wait in real time.
      sleep: async () => {},
    });
    await expect(source.mergedPrs('2026-01-01')).rejects.toThrow(
      /GitHub GraphQL 502/,
    );
  });

  it('throws on a 200 that carries GraphQL errors, without retrying it', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ errors: [{ type: 'NOT_FOUND' }] }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const source = new GitHubAdjudicationSource('owner/repo', 'tok', {
      sleep: async () => {},
    });
    await expect(source.mergedPrs('2026-01-01')).rejects.toThrow(
      /GitHub GraphQL 200: .*NOT_FOUND/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws on a non-2xx even when its JSON body carries data', async () => {
    const data = { search: { issueCount: 1, nodes: [{ number: 5 }] } };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ data }), { status: 403 }),
      ),
    );
    const source = new GitHubAdjudicationSource('owner/repo', 'tok', {
      sleep: async () => {},
    });
    await expect(source.mergedPrs('2026-01-01')).rejects.toThrow(
      /GitHub GraphQL 403/,
    );
  });

  it('quotes at most 200 characters of a non-JSON error body', async () => {
    const body = `<html>${'x'.repeat(400)}</html>`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 404 })),
    );
    const source = new GitHubAdjudicationSource('owner/repo', 'tok', {
      sleep: async () => {},
    });
    await expect(source.mergedPrs('2026-01-01')).rejects.toThrow(
      `GitHub GraphQL 404: ${body.slice(0, 200)}`,
    );
    await expect(source.mergedPrs('2026-01-01')).rejects.not.toThrow(body);
  });
});
