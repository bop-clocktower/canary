/**
 * Where Jira credentials may be sent, and which keys may reach Jira.
 *
 * `.canary/workflow-<KEY>.json` is committed to the repository, so anyone who
 * can open a pull request controls its `atlassian_url`. It used to override
 * `ATLASSIAN_URL`, which let a PR point `ticket-update` at any host -- plain
 * http included -- and have CI hand it `ATLASSIAN_USER:ATLASSIAN_TOKEN` as
 * Basic auth (CWE-522, CWE-918). The rule now:
 *
 *   - Credentials go only to the origin (scheme + host + port) of
 *     `ATLASSIAN_URL`, which the operator sets, never to one a file names.
 *   - That origin must be https.
 *   - A stored `atlassian_url` is a consistency check, not an override: one
 *     that names a different origin is refused, not followed.
 *   - A stored `atlassian_url` with no `ATLASSIAN_URL` is refused too. Without
 *     an operator-set origin there is nothing to check the file against.
 *   - A redirect is not followed, not even to the same origin (#2110): see
 *     `defaultHttpClient` in jira-http.ts.
 *
 * Only `URL.origin` is ever echoed: it is the parser's normalised ASCII form,
 * so a hostile string in the file cannot put control sequences on a terminal.
 */

/** Jira issue keys: a project key (letter, then letters/digits/_), `-`, digits. */
export const JIRA_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

/**
 * What `workflow discover` may ask Jira for: letters, digits and `_`, which
 * covers every key Jira allows and a numeric project id. Checked, not encoded:
 * `..` survives encoding, and the key goes into the JQL query as well.
 */
const JIRA_PROJECT = /^[A-Za-z0-9_]+$/;

/** Why `key` cannot name a Jira project, or null when it can (#2110). */
export function projectKeyRefusal(key: string): string | null {
  if (JIRA_PROJECT.test(key)) return null;
  return (
    `${JSON.stringify(key)} is not a Jira project key (letters, digits and ` +
    'underscores, such as PROJ), so nothing was sent to Jira. For GitHub, ' +
    'use owner/repo.'
  );
}

/** Either the base URL credentials may go to, or why they may not go anywhere. */
export type JiraBaseUrl =
  | { baseUrl: string; refusal: null }
  | { baseUrl: null; refusal: string | null };

const NOT_CONFIGURED: JiraBaseUrl = { baseUrl: null, refusal: null };

/** The origin of `raw`, or null when it is not a parseable URL. */
function originOf(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Why `url` (named `label` in the message) cannot carry Jira credentials --
 * it is not a URL, or not https -- or null when it can.
 */
export function httpsRefusal(url: string, label: string): string | null {
  const origin = originOf(url);
  if (origin === null) {
    return `\u26A0  ${label} is not a valid URL, so no Jira credentials are sent to it.`;
  }
  if (!origin.startsWith('https://')) {
    return (
      `\u26A0  ${label} ${origin} is not https. Jira credentials are only ` +
      'sent over https, so none are sent to it.'
    );
  }
  return null;
}

/** Why a stored `atlassian_url` conflicts with the env origin, or null. */
function storedRefusal(
  stored: string,
  envOrigin: string | null,
  source: string,
): string | null {
  const storedOrigin = originOf(stored);
  const named = storedOrigin ?? 'an unparseable URL';
  if (envOrigin === null) {
    return (
      `\u26A0  ${source} sets atlassian_url to ${named}, but ATLASSIAN_URL ` +
      'is not set. Jira credentials go only to an origin the operator sets ' +
      'in ATLASSIAN_URL, so none are sent. Set ATLASSIAN_URL to that origin ' +
      'if the instance is yours.'
    );
  }
  if (storedOrigin === envOrigin) return null;
  return (
    `\u26A0  ${source} sets atlassian_url to ${named}, which is not the ` +
    `ATLASSIAN_URL origin ${envOrigin}. Jira credentials go only to the ` +
    'ATLASSIAN_URL origin, so none are sent to it. Fix atlassian_url, or ' +
    'set ATLASSIAN_URL if atlassian_url is right.'
  );
}

/**
 * Decide where Jira credentials may go. `envUrl` is `ATLASSIAN_URL`; `stored`
 * is the mapping file's `atlassian_url`; `source` names that file in messages.
 * An empty `envUrl` with no `stored` is plain "not configured" (no refusal).
 */
export function resolveJiraBaseUrl(
  envUrl: string,
  stored: string | null,
  source: string,
): JiraBaseUrl {
  const envSet = envUrl !== '';
  const storedSet = stored !== null && stored !== '';
  if (!envSet && !storedSet) return NOT_CONFIGURED;

  const envProblem = envSet ? httpsRefusal(envUrl, 'ATLASSIAN_URL') : null;
  if (envProblem !== null) return { baseUrl: null, refusal: envProblem };
  if (storedSet) {
    const envOrigin = envSet ? originOf(envUrl) : null;
    const refusal = storedRefusal(stored, envOrigin, source);
    if (refusal !== null) return { baseUrl: null, refusal };
  }
  return { baseUrl: envUrl.replace(/\/+$/, ''), refusal: null };
}

/**
 * The `atlassian_url` `canary workflow init` may store, or why it may not: one
 * ticket-update would refuse is refused before it is written. A flag URL with
 * no `ATLASSIAN_URL` in this shell (a file authored for CI) only has to be
 * https; the origin check happens when ticket-update runs.
 */
export function storableAtlassianUrl(
  flagUrl: string,
  envUrl: string,
): JiraBaseUrl {
  const label = '--atlassian-url';
  if (flagUrl === '') return resolveJiraBaseUrl(envUrl, null, label);
  const refusal =
    envUrl === ''
      ? httpsRefusal(flagUrl, label)
      : resolveJiraBaseUrl(envUrl, flagUrl, label).refusal;
  if (refusal !== null) return { baseUrl: null, refusal };
  return { baseUrl: flagUrl.replace(/\/+$/, ''), refusal: null };
}
