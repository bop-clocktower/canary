/**
 * Ticket Updater -- posts a structured run comment and optionally transitions
 * the linked ticket after a Canary test run.
 *
 * Canary never hardcodes Jira status names. Transition targets are resolved via
 * the semantic-role mapping persisted by `WorkflowDiscovery`.
 *
 * Python->TS nuances:
 *   - **Regex line anchors.** Python `re.MULTILINE` `^` matches only at string
 *     start and immediately after `\n`. JS `^` under `/m` also breaks on `\r`,
 *     `U+2028`, and `U+2029`, so the frontmatter patterns anchor on `\n`
 *     explicitly via `(?:^|(?<=\n))` and drop `/m`. `re.IGNORECASE` -> `/i`.
 *   - **subprocess -> child_process** via the injectable {@link SubprocessRun}
 *     seam (default `spawnSync` with `maxBuffer: Infinity`); Python's
 *     FileNotFoundError/TimeoutExpired -> {@link CommandNotFoundError}/
 *     {@link SubprocessTimeoutError}.
 *   - **urllib -> fetch seam.** Jira REST calls run through the injectable async
 *     {@link HttpClient}. Python's `urlopen` raises `HTTPError` (a `URLError`
 *     subclass) on a non-2xx status; the fetch seam does not, so callers treat
 *     `!resp.ok` exactly as Python's caught-exception path.
 *   - **JSON payload shape** mirrors `json.dumps` with library-default
 *     `ensure_ascii=True` reproduced by {@link ensureAscii}.
 *   - **Python truthiness** (`""`/`[]`/`None` falsy) via {@link isTruthy}.
 *   - **`{value!r}`** reproduced by {@link quoteValue} for the one user-facing
 *     `repr()` in the "unrecognised key" message.
 *   - `duration_s` prints via JS `String(number)`; unlike Python's `float`
 *     `repr`, an integral value like `12` yields `"12"`, not `"12.0"` (JS has no
 *     int/float distinction). Non-integral values match.
 */

import {
  atlassianUrlFor,
  CommandNotFoundError,
  defaultHttpClient,
  defaultSubprocess,
  resolveRole,
  SubprocessTimeoutError,
  type HttpClient,
  type SubprocessRun,
  WorkflowDiscovery,
} from './workflow-discovery.js';
import { JIRA_KEY, resolveJiraBaseUrl } from './jira-origin.js';
import { ensureAscii } from '../util/ensure-ascii.js';
import {
  type CommentSurface,
  plain,
  renderRunComment,
} from './ticket-comment.js';

// ---------------------------------------------------------------------------
// Python-compatibility helpers (copied locally per-module, matching reporter.ts)
// ---------------------------------------------------------------------------

/**
 * Python-truthiness for the values used here: `None`/`undefined`, `false`, `0`,
 * `""`, empty array, and empty object are all falsy (mirrors `if x:`).
 */
function isTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (value === 0 || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

/** Python `dict.get(key, default)`: default only on a missing key. */
function getOrDefault(
  obj: Record<string, unknown>,
  key: string,
  fallback: unknown,
): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : fallback;
}

/**
 * Python `json.dumps(obj)` (no indent) with library-default separators
 * `(', ', ': ')` -- a space after every ',' and ':'. JS `JSON.stringify` emits
 * none. A regex over stringify output would corrupt separators inside string
 * values (comment text contains ':' and ','), so serialize structurally. Wrap
 * the result in {@link ensureAscii} for `ensure_ascii=True` parity. These
 * payloads carry no floats, so the `str(float)` `.0` question does not arise.
 */
function jsonWithSpacedSeparators(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map(jsonWithSpacedSeparators).join(', ') + ']';
  }
  const parts = Object.entries(value as Record<string, unknown>).map(
    ([k, v]) => `${JSON.stringify(k)}: ${jsonWithSpacedSeparators(v)}`,
  );
  return '{' + parts.join(', ') + '}';
}

/** Python `str.rstrip(ch)` -- remove all trailing runs of `ch`. */
function rstripChar(s: string, ch: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === ch) end--;
  return s.slice(0, end);
}

/** Python `str.lstrip(ch)` -- remove all leading runs of `ch`. */
function lstripChar(s: string, ch: string): string {
  let start = 0;
  while (start < s.length && s[start] === ch) start++;
  return s.slice(start);
}

/** Minimal Python `repr()` for a string (single-quoted unless it needs double). */
function quoteValue(value: string): string {
  if (value.includes("'") && !value.includes('"')) {
    return '"' + value.replace(/\\/g, '\\\\') + '"';
  }
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

/**
 * The `reason` of a transition a dry run confirmed it could make. `attempted`
 * cannot say this on its own: an unreachable target is also attempted-but-not-
 * succeeded, and only this one is a dry run going to plan (#1413).
 */
export const DRY_RUN_REASON = 'dry-run';

/** The `reason` when the ticket is a GitHub issue: nothing failed (#1552). */
export const NO_JIRA_STEP_REASON =
  'A GitHub ticket has no Jira step, so the transition was skipped.';

/** Python: `TransitionResult` dataclass. */
export class TransitionResult {
  attempted: boolean;
  succeeded: boolean;
  from_status: string | null;
  to_status: string | null;
  reason: string; // human-readable explanation
  /** Stopped because no Jira credentials resolve, before contacting Jira. */
  credentials_missing: boolean;

  constructor(
    attempted: boolean,
    succeeded: boolean,
    fromStatus: string | null,
    toStatus: string | null,
    reason: string,
    credentialsMissing = false,
  ) {
    this.attempted = attempted;
    this.succeeded = succeeded;
    this.from_status = fromStatus;
    this.to_status = toStatus;
    this.reason = reason;
    this.credentials_missing = credentialsMissing;
  }
}

/** Python: `UpdateResult` dataclass. */
export class UpdateResult {
  ticket_key: string | null;
  project_key: string | null;
  linkage_source: string; // "frontmatter" | "tag" | "branch" | "none"
  comment_posted: boolean;
  transition: TransitionResult;
  dry_run: boolean;
  messages: string[];
  /**
   * The comment resolved no Jira credentials, so it could not run (or, under a
   * dry run, could not run for real). Separate from `comment_posted`, which
   * cannot tell "never tried" from "Jira said no", and from the transition's
   * own flag: `--project` can give the two actions different credentials, so
   * one action's lack says nothing about the other (#1413).
   */
  comment_credentials_missing: boolean;

  constructor(init: {
    ticket_key: string | null;
    project_key: string | null;
    linkage_source: string;
    comment_posted: boolean;
    transition: TransitionResult;
    dry_run: boolean;
    messages?: string[];
    comment_credentials_missing?: boolean;
  }) {
    this.ticket_key = init.ticket_key;
    this.project_key = init.project_key;
    this.linkage_source = init.linkage_source;
    this.comment_posted = init.comment_posted;
    this.transition = init.transition;
    this.dry_run = init.dry_run;
    this.messages = init.messages ?? [];
    this.comment_credentials_missing =
      init.comment_credentials_missing ?? false;
  }
}

// ---------------------------------------------------------------------------
// Run summary
// ---------------------------------------------------------------------------

/** Python: `RunSummary` dataclass. Describes a completed Canary test run. */
export class RunSummary {
  suite_name: string;
  env: string;
  result: 'PASS' | 'FAIL' | 'PARTIAL';
  passed: number;
  total: number;
  flaky_count: number;
  duration_s: number;
  test_file: string;
  report_url: string | null;
  passed_names: string[];
  failed_names: [string, string][]; // (name, failure_category) pairs
  ticket_key: string | null;
  project_key: string | null;
  linkage_source: string;

  constructor(init: {
    suite_name: string;
    env: string;
    result: 'PASS' | 'FAIL' | 'PARTIAL';
    passed: number;
    total: number;
    flaky_count: number;
    duration_s: number;
    test_file: string;
    report_url: string | null;
    passed_names: string[];
    failed_names: [string, string][];
    ticket_key?: string | null;
    project_key?: string | null;
    linkage_source?: string;
  }) {
    this.suite_name = init.suite_name;
    this.env = init.env;
    this.result = init.result;
    this.passed = init.passed;
    this.total = init.total;
    this.flaky_count = init.flaky_count;
    this.duration_s = init.duration_s;
    this.test_file = init.test_file;
    this.report_url = init.report_url;
    this.passed_names = init.passed_names;
    this.failed_names = init.failed_names;
    this.ticket_key = init.ticket_key ?? null;
    this.project_key = init.project_key ?? null;
    this.linkage_source = init.linkage_source ?? 'none';
  }
}

// ---------------------------------------------------------------------------
// Patterns for ticket linkage detection.
// ---------------------------------------------------------------------------

// Python `re.MULTILINE` `^` anchors on `\n` only -- reproduced via
// `(?:^|(?<=\n))` (JS `/m` would also break on `\r`/`U+2028`/`U+2029`).
const FRONTMATTER_TICKET = /(?:^|(?<=\n))#\s*canary:ticket:\s*(\S+)/;
const FRONTMATTER_PROJECT = /(?:^|(?<=\n))#\s*canary:project:\s*(\S+)/;
// No `^`/`$` anchors, so `re.MULTILINE` was a no-op -- ported without `/m`.
const TAG_TICKET = /@(?:ticket|jira):([A-Z][A-Z0-9]*-\d+)/;
const BRANCH_TICKET = /(?:feature|fix|chore)\/([A-Z][A-Z0-9]*-\d+)/;
const TICKET_PROJECT = /^([A-Z][A-Z0-9_]*)-\d+$/;
/** The two ways to name a GitHub issue: `#12` and `12`. */
const GITHUB_KEY = /^#?\d+$/;
/**
 * `OWNER/REPO` only. `gh --repo` also takes a host, but a test file can set this
 * value, and gh would send that host the comment and GH_ENTERPRISE_TOKEN. The
 * host comes from the operator's GH_HOST. No part may start with `-` (a flag to
 * `gh`), and a repo is never `.` or `..`.
 */
const GITHUB_REPO = /^[A-Za-z0-9][\w-]*\/(?!-|\.{1,2}$)[\w.-]+$/;

const COMMENT_NO_CREDENTIALS =
  'Jira credentials not configured (ATLASSIAN_URL, ATLASSIAN_USER, ' +
  'ATLASSIAN_TOKEN). Comment cannot be posted.';

// ---------------------------------------------------------------------------
// Seams
// ---------------------------------------------------------------------------

/** Seams injected into {@link TicketUpdater}. */
export interface TicketUpdaterDeps {
  http?: HttpClient;
  subprocess?: SubprocessRun;
}

// ---------------------------------------------------------------------------
// Main class
// ---------------------------------------------------------------------------

/** Posts a run comment and optionally transitions the linked ticket. */
export class TicketUpdater {
  canaryDir: string;
  private http: HttpClient;
  private subprocess: SubprocessRun;

  constructor(canaryDir?: string | null, deps: TicketUpdaterDeps = {}) {
    this.canaryDir =
      canaryDir !== undefined && canaryDir !== null
        ? canaryDir
        : joinCwdCanary();
    this.http = deps.http ?? defaultHttpClient;
    this.subprocess = deps.subprocess ?? defaultSubprocess;
  }

  // -- public ----------------------------------------------------------------

  /** Python: `TicketUpdater.update`. */
  async update(
    summary: RunSummary,
    opts: {
      dryRun?: boolean;
      commentOnly?: boolean;
      transitionOnly?: boolean;
    } = {},
  ): Promise<UpdateResult> {
    const dryRun = opts.dryRun ?? false;
    const commentOnly = opts.commentOnly ?? false;
    const transitionOnly = opts.transitionOnly ?? false;

    const messages: string[] = [];

    // 1. Resolve linkage if not already set.
    // Strip a trailing newline from a caller-supplied ticket key. Python's `$`
    // (no MULTILINE) leniently matches before a trailing \n, so "ABC-123\n"
    // routes to Jira there; JS `$` does not, so the port would misroute it to
    // "unrecognised". Normalizing at ingest makes routing match AND keeps the
    // key clean for the request URL (Python would 404 on the raw newline).
    let ticketKey =
      typeof summary.ticket_key === 'string'
        ? rstripChar(summary.ticket_key, '\n')
        : summary.ticket_key;
    let projectKey = summary.project_key;
    let linkageSource = summary.linkage_source;

    if (!isTruthy(ticketKey) && isTruthy(summary.test_file)) {
      [ticketKey, projectKey, linkageSource] = this.detectLinkage(
        summary.test_file,
      );
    }

    // 2. Safety gate -- no ticket found.
    if (!isTruthy(ticketKey)) {
      messages.push(
        'No ticket linkage found \u2014 skipping comment and transition.\n' +
          linkageAdvice(summary.test_file),
      );
      return new UpdateResult({
        ticket_key: null,
        project_key: null,
        linkage_source: linkageSource,
        comment_posted: false,
        transition: new TransitionResult(
          false,
          false,
          null,
          null,
          'no ticket linkage',
        ),
        dry_run: dryRun,
        messages,
      });
    }

    // Infer project_key from ticket_key if not set.
    if (!isTruthy(projectKey)) {
      const m = TICKET_PROJECT.exec(ticketKey!);
      projectKey = m ? m[1]! : null;
    }

    // 3-4. Build the run comment and post it.
    let commentPosted = false;
    let commentCredentialsMissing = false;
    if (!transitionOnly) {
      [commentPosted, commentCredentialsMissing] = await this.postRunComment(
        summary,
        ticketKey!,
        projectKey,
        dryRun,
        messages,
      );
    }

    // 5. Transition.
    let transitionResult = new TransitionResult(
      false,
      false,
      null,
      null,
      'skipped (comment-only mode)',
    );

    if (!commentOnly) {
      transitionResult = await this.transitionJira(
        ticketKey!,
        isTruthy(projectKey) ? projectKey! : '',
        summary.result,
        dryRun,
      );
      if (transitionResult.reason === DRY_RUN_REASON) {
        messages.push(
          `Would transition ${plain(ticketKey)}:\n` +
            `  "${plain(transitionResult.from_status)}" \u2192 "${plain(transitionResult.to_status)}"\n` +
            '  (resolved via qa_passed role in ' +
            `.canary/workflow-${plain(projectKey)}.json)\n\n` +
            'Re-run without --dry-run to apply.',
        );
      } else if (dryRun || !transitionResult.attempted) {
        // A live attempted failure is rendered by the CLI as "Transition
        // failed"; a dry run has no such line, so an unreachable target has to
        // be stated here or the dry run says nothing about it.
        messages.push(plain(transitionResult.reason));
      }
    }

    return new UpdateResult({
      ticket_key: ticketKey,
      project_key: projectKey,
      linkage_source: linkageSource,
      comment_posted: commentPosted,
      transition: transitionResult,
      dry_run: dryRun,
      messages,
      comment_credentials_missing: commentCredentialsMissing,
    });
  }

  /**
   * Post the run comment where the key says it belongs: Jira for PROJ-NNN,
   * GitHub for #NNN. Returns `[posted, credentialsMissing]`; a dry run counts a
   * comment it would post as posted.
   */
  private async postRunComment(
    summary: RunSummary,
    ticketKey: string,
    projectKey: string | null,
    dryRun: boolean,
    messages: string[],
  ): Promise<[boolean, boolean]> {
    // Escaped for the surface it posts to (#1964).
    if (JIRA_KEY.test(ticketKey)) {
      const body = this.buildComment(summary, 'jira');
      return this.postRunCommentToJira(ticketKey, body, dryRun, messages);
    }
    // Refused before the dry-run answer: the live run would post nothing.
    const refusal = githubRefusal(ticketKey, projectKey);
    if (refusal !== null) {
      messages.push(refusal);
      return [false, false];
    }
    const body = this.buildComment(summary, 'github');
    const issueRef = isTruthy(projectKey)
      ? `${projectKey}#${lstripChar(ticketKey, '#')}`
      : ticketKey;
    const posted = this.postGithubComment(issueRef, body, dryRun);
    if (dryRun && posted) messages.push(wouldPostComment(ticketKey, body));
    return [posted, false]; // a dry run counts would-post as posted
  }

  /** The Jira half of {@link postRunComment}. */
  private async postRunCommentToJira(
    ticketKey: string,
    body: string,
    dryRun: boolean,
    messages: string[],
  ): Promise<[boolean, boolean]> {
    // Asked up front, not read off a false return, so a dry run (which posts
    // nothing and always "succeeds") still learns the real run could not post.
    // Same project inference as postJiraComment.
    const pm = TICKET_PROJECT.exec(ticketKey);
    const [baseUrl, , refusal] = this.jiraAuth(
      pm ? pm[1]! : null,
      this.canaryDir,
    );
    // A refused origin is a failure, not an abstention, and a dry run must
    // not promise a comment the real run will refuse to send.
    if (refusal) {
      messages.push(refusal);
      return [false, false];
    }
    const missing = baseUrl === null;
    if (missing) messages.push(COMMENT_NO_CREDENTIALS);
    const posted = await this.postJiraComment(ticketKey, body, dryRun);
    if (!dryRun) return [posted, missing];
    messages.push(wouldPostComment(ticketKey, body));
    return [true, missing];
  }

  /** Python: `TicketUpdater.detect_linkage`. */
  detectLinkage(testFile: string): [string | null, string | null, string] {
    if (!existsSync(testFile)) {
      return this.branchTicket();
    }

    const content = readFileSync(testFile, 'utf-8');

    // Priority 1: YAML frontmatter comments.
    const mTicket = FRONTMATTER_TICKET.exec(content);
    if (mTicket) {
      const ticketKey = mTicket[1]!;
      const mProject = FRONTMATTER_PROJECT.exec(content);
      let projectKey: string | null = mProject ? mProject[1]! : null;
      if (projectKey === null) {
        const pm = TICKET_PROJECT.exec(ticketKey);
        projectKey = pm ? pm[1]! : null;
      }
      return [ticketKey, projectKey, 'frontmatter'];
    }

    // Priority 2: @ticket / @jira tag annotations.
    const mTag = TAG_TICKET.exec(content);
    if (mTag) {
      const ticketKey = mTag[1]!;
      const pm = TICKET_PROJECT.exec(ticketKey);
      const projectKey = pm ? pm[1]! : null;
      return [ticketKey, projectKey, 'tag'];
    }

    // Priority 3: branch name (comment only, not for transition).
    return this.branchTicket();
  }

  // -- private: comment building ---------------------------------------------

  /** Python: `TicketUpdater._build_comment`; `surface` picks the escaping (#1964). */
  buildComment(
    summary: RunSummary,
    surface: CommentSurface = 'github',
  ): string {
    return renderRunComment(summary, surface);
  }

  // -- private: Jira ---------------------------------------------------------

  /** Python: `TicketUpdater._post_jira_comment`. */
  async postJiraComment(
    ticketKey: string,
    body: string,
    dryRun: boolean,
  ): Promise<boolean> {
    // A5: only a Jira-shaped key may reach a Jira URL.
    if (!JIRA_KEY.test(ticketKey)) return false;
    if (dryRun) {
      return true;
    }

    // Infer project key from ticket key to check its stored Atlassian URL.
    const pm = TICKET_PROJECT.exec(ticketKey);
    const projectKey = pm ? pm[1]! : null;
    const [baseUrl, authHeader] = this.jiraAuth(projectKey, this.canaryDir);
    if (baseUrl === null) {
      return false;
    }

    const url = `${baseUrl}/rest/api/3/issue/${encodeURIComponent(ticketKey)}/comment`;
    const payload = ensureAscii(
      jsonWithSpacedSeparators({
        body: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: body }],
            },
          ],
        },
      }),
    );

    try {
      const resp = await this.http({
        url,
        method: 'POST',
        headers: {
          Authorization: authHeader!,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: payload,
        timeout: 10,
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  /** Python: `TicketUpdater._post_github_comment`. */
  postGithubComment(issueRef: string, body: string, dryRun: boolean): boolean {
    // Parse owner/repo#NNN or bare NNN.
    const m = /^([^#]+)#(\d+)$/.exec(issueRef);
    let repo: string;
    let number: string;
    if (m && GITHUB_REPO.test(m[1]!)) {
      repo = m[1]!;
      number = m[2]!;
    } else if (/^\d+$/.test(issueRef)) {
      repo = '';
      number = issueRef;
    } else {
      return false;
    }
    // After the parse, so a dry run refuses what the live run would.
    if (dryRun) return true;

    const cmd = ['gh', 'issue', 'comment', number, '--body', body];
    if (isTruthy(repo)) {
      cmd.push('--repo', repo);
    }

    try {
      const result = this.subprocess(cmd, { timeout: 15 });
      return result.returncode === 0;
    } catch (exc) {
      if (
        exc instanceof CommandNotFoundError ||
        exc instanceof SubprocessTimeoutError
      ) {
        return false;
      }
      throw exc;
    }
  }

  /** Python: `TicketUpdater._transition_jira`. */
  async transitionJira(
    ticketKey: string,
    projectKey: string,
    result: string,
    dryRun: boolean,
  ): Promise<TransitionResult> {
    // Before anything Jira: no credentials are read for a GitHub ticket.
    if (GITHUB_KEY.test(ticketKey)) {
      return new TransitionResult(
        false,
        false,
        null,
        null,
        NO_JIRA_STEP_REASON,
      );
    }

    // Block transition on non-PASS results.
    if (result !== 'PASS') {
      return new TransitionResult(
        false,
        false,
        null,
        null,
        `Run result is ${result} \u2014 ticket NOT transitioned to qa_passed. ` +
          'Transition only happens on PASS.',
      );
    }

    // A5: a frontmatter key is any non-space run, and it goes into the URL.
    if (!JIRA_KEY.test(ticketKey)) {
      return new TransitionResult(
        false,
        false,
        null,
        null,
        `\u26A0  ${quoteValue(plain(ticketKey))} is not a Jira issue key ` +
          '(PROJ-123), so it was not sent to Jira. ' +
          'Transition was NOT attempted.',
      );
    }

    // Resolve target status name from workflow mapping.
    const targetStatus = resolveRole(projectKey, 'qa_passed', this.canaryDir);
    if (targetStatus === null) {
      return new TransitionResult(
        false,
        false,
        null,
        null,
        `\u26A0  No workflow mapping found for project ${projectKey}.\n` +
          `   Run \`canary workflow-discover --project ${projectKey}\` first.\n` +
          // Not "Comment was posted": this path runs whether or not it was.
          '   Transition was NOT attempted.',
      );
    }

    // Need Jira creds -- sent only to the ATLASSIAN_URL origin (A2).
    const [baseUrl, authHeader, refusal] = this.jiraAuth(
      projectKey,
      this.canaryDir,
    );
    // The glyph in a refusal makes it a failure for the CLI, not an abstention.
    if (refusal) return new TransitionResult(false, false, null, null, refusal);
    if (baseUrl === null) {
      return new TransitionResult(
        false,
        false,
        null,
        null,
        'Jira credentials not configured (ATLASSIAN_URL, ' +
          'ATLASSIAN_USER, ATLASSIAN_TOKEN). ' +
          'Transition was NOT attempted.',
        true,
      );
    }

    // Fetch ticket's current status.
    const currentStatus = await this.jiraCurrentStatus(
      baseUrl,
      authHeader!,
      ticketKey,
    );
    if (currentStatus === null) {
      return new TransitionResult(
        false,
        false,
        null,
        targetStatus,
        // The glyph is what marks a not-attempted transition as a failure for
        // the CLI: a network or auth failure is not a reason to skip quietly.
        `\u26A0  Could not fetch current status for ${ticketKey}.`,
      );
    }

    // Find the transition ID that leads to target_status.
    const transitionId = await this.jiraFindTransition(
      baseUrl,
      authHeader!,
      ticketKey,
      targetStatus,
    );
    if (transitionId === undefined) {
      return new TransitionResult(
        false,
        false,
        currentStatus,
        targetStatus,
        `\u26A0  Could not fetch the available transitions for ${ticketKey}.`,
      );
    }
    if (transitionId === null) {
      return new TransitionResult(
        true,
        false,
        currentStatus,
        targetStatus,
        `Transition to "${targetStatus}" is not reachable from ` +
          `"${currentStatus}" for ${ticketKey}. ` +
          'No transition attempted.',
      );
    }

    // Dry-run: return what would happen.
    if (dryRun) {
      return new TransitionResult(
        true,
        false, // not actually done
        currentStatus,
        targetStatus,
        DRY_RUN_REASON,
      );
    }

    // Execute transition.
    const ok = await this.jiraDoTransition(
      baseUrl,
      authHeader!,
      ticketKey,
      transitionId,
    );
    return new TransitionResult(
      true,
      ok,
      currentStatus,
      targetStatus,
      ok ? 'transition executed' : 'transition API call failed',
    );
  }

  // -- private: injectable helper seams (Python module functions) ------------

  /** Python: module `_jira_auth` (instance-method seam for test injection). */
  jiraAuth(projectKey: string | null, canaryDir?: string | null): JiraAuth {
    return jiraAuth(projectKey, canaryDir);
  }

  /** Python: module `_jira_current_status`. */
  async jiraCurrentStatus(
    baseUrl: string,
    authHeader: string,
    ticketKey: string,
  ): Promise<string | null> {
    const url = `${baseUrl}/rest/api/3/issue/${encodeURIComponent(ticketKey)}?fields=status`;
    try {
      const resp = await this.http({
        url,
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        timeout: 10,
      });
      if (!resp.ok) {
        // Python: urlopen raises HTTPError (URLError subclass) -> caught -> None.
        return null;
      }
      const data = JSON.parse(resp.text) as Record<string, unknown>;
      const fields = getOrDefault(data, 'fields', {}) as Record<
        string,
        unknown
      >;
      const status = getOrDefault(fields, 'status', {}) as Record<
        string,
        unknown
      >;
      return (getOrDefault(status, 'name', null) as string | null) ?? null;
    } catch {
      return null;
    }
  }

  /** Null: Jira does not offer it. Undefined: the list was unreadable (#1552). */
  async jiraFindTransition(
    baseUrl: string,
    authHeader: string,
    ticketKey: string,
    targetStatus: string,
  ): Promise<string | null | undefined> {
    const url = `${baseUrl}/rest/api/3/issue/${encodeURIComponent(ticketKey)}/transitions`;
    let data: Record<string, unknown>;
    try {
      const resp = await this.http({
        url,
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        timeout: 10,
      });
      if (!resp.ok) {
        return undefined;
      }
      data = JSON.parse(resp.text) as Record<string, unknown>;
    } catch {
      return undefined;
    }

    for (const t of getOrDefault(data, 'transitions', []) as Record<
      string,
      unknown
    >[]) {
      const to = getOrDefault(t, 'to', {}) as Record<string, unknown>;
      const toName = (getOrDefault(to, 'name', '') as string) ?? '';
      if (toName.toLowerCase() === targetStatus.toLowerCase()) {
        return String(t['id']);
      }
    }
    return null;
  }

  /** Python: module `_jira_do_transition`. */
  async jiraDoTransition(
    baseUrl: string,
    authHeader: string,
    ticketKey: string,
    transitionId: string,
  ): Promise<boolean> {
    const url = `${baseUrl}/rest/api/3/issue/${encodeURIComponent(ticketKey)}/transitions`;
    const payload = ensureAscii(
      jsonWithSpacedSeparators({ transition: { id: transitionId } }),
    );
    try {
      const resp = await this.http({
        url,
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: payload,
        timeout: 10,
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  /** Python: module `_branch_ticket` (instance-method seam for test injection). */
  branchTicket(): [string | null, string | null, string] {
    return branchTicket(this.subprocess);
  }
}

// ---------------------------------------------------------------------------
// Helpers (Python module-level functions)
// ---------------------------------------------------------------------------

/** Default `.canary` directory: `<cwd>/.canary`. */
function joinCwdCanary(): string {
  return `${process.cwd()}/.canary`;
}

/**
 * `[base_url, auth_header]`, or `[null, null]` when credentials are missing, or
 * `[null, null, refusal]` when they must not be sent. A refusal is a message
 * for the operator; the header is never built for a refused origin.
 */
export type JiraAuth = [string | null, string | null, (string | null)?];

/**
 * Python: `_jira_auth`, hardened for audit finding A2 (see jira-origin.ts).
 *
 * The base URL is always `ATLASSIAN_URL`, which must be https. The
 * per-project mapping's `atlassian_url` no longer overrides it: it must name
 * the same origin, or nothing is sent.
 */
export function jiraAuth(
  projectKey: string | null = null,
  canaryDir?: string | null,
): JiraAuth {
  let stored: string | null = null;
  let source = 'the workflow mapping';
  if (isTruthy(projectKey)) {
    stored = atlassianUrlFor(projectKey!, canaryDir);
    const file = basename(
      new WorkflowDiscovery(canaryDir).mappingPath(projectKey!),
    );
    source = `.canary/${file}`;
  }
  const target = resolveJiraBaseUrl(
    process.env['ATLASSIAN_URL'] ?? '',
    stored,
    source,
  );
  if (target.baseUrl === null) {
    return target.refusal === null
      ? [null, null]
      : [null, null, target.refusal];
  }

  const user = process.env['ATLASSIAN_USER'] ?? '';
  const token = process.env['ATLASSIAN_TOKEN'] ?? '';
  if (!isTruthy(user) || !isTruthy(token)) {
    return [null, null];
  }
  const auth = Buffer.from(`${user}:${token}`).toString('base64');
  return [target.baseUrl, `Basic ${auth}`];
}

/** Only a run with a test file looks at the branch name (#1552). */
function linkageAdvice(testFile: string): string {
  return isTruthy(testFile)
    ? "Add '# canary:ticket: PROJ-123' to the test file frontmatter, " +
        "a '@ticket:PROJ-123' tag, or run from a branch named feature/PROJ-123."
    : 'Pass --ticket PROJ-123, or --test-file to read the ticket from ' +
        'that file or the branch name.';
}

/** Why a non-Jira key cannot be commented on through `gh`, or null if it can. */
function githubRefusal(
  ticketKey: string,
  projectKey: string | null,
): string | null {
  if (!GITHUB_KEY.test(ticketKey)) {
    return (
      `Unrecognised ticket key format: ${quoteValue(plain(ticketKey))}. ` +
      'Expected PROJ-NNN (Jira) or #NNN (GitHub Issue).'
    );
  }
  // `gh` takes a bare number alone, from the checkout's own repository.
  const repo = projectKey ?? '';
  if (repo === '' ? !ticketKey.startsWith('#') : GITHUB_REPO.test(repo))
    return null;
  const got = repo === '' ? '' : ` (got ${quoteValue(plain(repo))})`;
  return (
    `No GitHub repository for ticket ${plain(ticketKey)}${got}: pass --ticket with ` +
    "--project owner/repo, or add '# canary:project: owner/repo' to the test " +
    'file next to its ticket. For GitHub Enterprise, name the server in GH_HOST.'
  );
}

/** The dry-run line for a comment that would be posted (#2000: inert key). */
function wouldPostComment(ticketKey: string, body: string): string {
  return (
    `Would post comment to ${plain(ticketKey)} ` +
    `(${ticketKey.includes('-') ? 'Jira' : 'GitHub Issue'}):\n` +
    `${body}`
  );
}

/**
 * Python: `_branch_ticket`. Extract a ticket key from the current git branch
 * name, or `[null, null, "none"]` when the branch does not match the
 * convention (or git is unavailable).
 */
export function branchTicket(
  subprocess: SubprocessRun = defaultSubprocess,
): [string | null, string | null, string] {
  let branch = '';
  try {
    const result = subprocess(['git', 'branch', '--show-current'], {
      timeout: 5,
    });
    branch = result.returncode === 0 ? result.stdout.trim() : '';
  } catch (exc) {
    if (
      exc instanceof CommandNotFoundError ||
      exc instanceof SubprocessTimeoutError
    ) {
      return [null, null, 'none'];
    }
    throw exc;
  }

  const m = BRANCH_TICKET.exec(branch);
  if (m) {
    const ticketKey = m[1]!;
    const pm = TICKET_PROJECT.exec(ticketKey);
    const projectKey: string | null = pm ? pm[1]! : null;
    return [ticketKey, projectKey, 'branch'];
  }

  return [null, null, 'none'];
}

// ---------------------------------------------------------------------------
// Local fs imports (kept at the bottom to mirror the Python top-level imports
// while keeping the seam wiring above readable).
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
