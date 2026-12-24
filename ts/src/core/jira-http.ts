/**
 * The HTTP transport for Jira calls: a request/response shape both Jira
 * clients inject in tests, and the default over global `fetch`.
 */

/** A single HTTP request (Python `urllib.request.Request`). */
export interface HttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Seconds until the call is given up; covers reading the body too. */
  timeout?: number;
}

/** A read HTTP response (body already consumed). */
export interface HttpResponse {
  ok: boolean; // status in [200, 300)
  status: number;
  text: string;
}

/** Injectable HTTP transport. A rejected promise models Python's `URLError`. */
export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

const REDIRECT_REFUSED =
  'redirects are not followed with Jira credentials; set ATLASSIAN_URL to ' +
  'the address Jira itself answers on';

/**
 * Default HTTP transport over global `fetch` (#2110).
 *
 * A request with an `Authorization` header never follows a redirect. `fetch`
 * keeps that header on a same-origin redirect, so the server could steer the
 * credentials to a path canary did not choose; and it replays a redirected
 * POST as a GET, so a comment sent to a login page came back 200, as posted.
 * The 3xx is returned as it is, which every caller already treats as a failure.
 */
export const defaultHttpClient: HttpClient = async (req) => {
  const init: RequestInit = { method: req.method ?? 'GET' };
  if (req.headers !== undefined) init.headers = req.headers;
  if (req.body !== undefined) init.body = req.body;
  if (req.timeout !== undefined) {
    init.signal = AbortSignal.timeout(req.timeout * 1000);
  }
  const authenticated = new Headers(req.headers).has('Authorization');
  if (authenticated) init.redirect = 'manual';
  const resp = await fetch(req.url, init);
  const text = await resp.text();
  const redirected = resp.status >= 300 && resp.status < 400;
  return {
    ok: resp.ok,
    status: resp.status,
    text: authenticated && redirected ? REDIRECT_REFUSED : text,
  };
};
