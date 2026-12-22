/**
 * Post the charter as its OWN sticky PR comment (#593 D3, criteria 6 and 10).
 *
 * The marker differs from guardian's, and `findSticky` matches on a body that
 * STARTS WITH the marker, so neither comment can overwrite the other. Every
 * write failure degrades: the charter is advisory, so a missing comment
 * must never turn into an exit 1.
 */
import { plain } from '../core/hardening/index.js';
import { prContextFromEnv } from '../guardian/cli.js';
import {
  type GitHubClient,
  type GuardianIdentity,
  GitHubPermissionError,
  RestGitHubClient,
  degradationAnnotation,
  upsertStickyComment,
} from '../guardian/pr-comment.js';

const BRIEFING_MARKER = '<!-- canary-mission-briefing -->';

/**
 * A client for the PR this run belongs to, or null outside a PR context.
 * `build` is the test seam; unset, production gets GitHub REST authenticated
 * by `GITHUB_TOKEN`.
 */
export function commentClientFor(
  env: NodeJS.ProcessEnv,
  build?: (repo: string, prNumber: number) => GitHubClient,
): GitHubClient | null {
  const ctx = prContextFromEnv(env);
  if (ctx === null) return null;
  const [repo, prNumber] = ctx;
  return (
    build?.(repo, prNumber) ??
    new RestGitHubClient(repo, prNumber, env['GITHUB_TOKEN'] ?? '')
  );
}

type PostResult =
  | {
      kind: 'posted';
      action: string;
      commentId: number | null;
      notice?: string;
    }
  | { kind: 'degraded'; notice: string };

const FORBIDDEN_NOTICE =
  'canary briefing: token lacks write permission on PR comments (HTTP 403) \u{2014} charter printed to stdout instead';

/**
 * Upsert the charter under {@link BRIEFING_MARKER}; never throws. `identity`
 * is who the token posts as (#1678): without it a charter written by an App
 * or PAT is never recognised as ours, so every run would stack a new one.
 */
export async function postCharter(
  client: GitHubClient,
  charter: string,
  identity: GuardianIdentity = {},
): Promise<PostResult> {
  try {
    const r = await upsertStickyComment(
      client,
      `${BRIEFING_MARKER}\n${charter}`,
      BRIEFING_MARKER,
      identity,
    );
    // #1685: posted, but under an author the next run will not adopt.
    if (r.action === 'degraded' && r.comment_id !== null) {
      const notice = (r.notice ?? '').replace(
        /^guardian: /,
        'canary briefing: ',
      );
      return {
        kind: 'posted',
        action: 'created',
        commentId: r.comment_id,
        notice,
      };
    }
    if (r.action === 'degraded')
      return { kind: 'degraded', notice: degraded(r.notice) };
    return { kind: 'posted', action: r.action, commentId: r.comment_id };
  } catch (e) {
    // Non-403 failures (missing token, network) degrade the same way: the
    // charter still reaches stdout, so nothing is lost but the comment.
    const notice =
      e instanceof GitHubPermissionError
        ? FORBIDDEN_NOTICE
        : couldNotPost((e as Error).message);
    return { kind: 'degraded', notice };
  }
}

/**
 * The `::warning::` line for a notice (#1964): one `plain` line, then
 * workflow-command data, so a reason that quotes an error message (a URL, a
 * GitHub response) cannot end the command or start another.
 */
export function warningLine(notice: string): string {
  return degradationAnnotation(plain(notice, Number.POSITIVE_INFINITY));
}

function couldNotPost(why: string): string {
  return `canary briefing: could not post the charter comment (${why}) \u{2014} charter printed to stdout instead`;
}

/**
 * The upsert degrades on a permission 403, a rate limit, AND a GitHub 5xx that
 * outlived its retries (#1467). Only the first is the token's fault, so only
 * it gets {@link FORBIDDEN_NOTICE}; the others keep the upsert's own reason.
 */
function degraded(notice: string | null): string {
  if (notice === null || notice.includes('lacks write permission')) {
    return FORBIDDEN_NOTICE;
  }
  return couldNotPost(notice.replace(/^guardian: /, ''));
}
