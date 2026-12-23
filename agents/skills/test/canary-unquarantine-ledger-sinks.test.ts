// canary-unquarantine sends ledger text (test titles, file names) and tracker
// stderr to three places outside the paths #1911 and #1906 cover (#1962):
//
//   - the trial PR body (`gh pr create --body`), which GitHub renders as
//     Markdown: a title such as `closes #12` would close issue 12 on merge;
//   - a Jira comment, which Jira renders as wiki markup, where backticks mean
//     nothing and `[x|url]`, `!img!` and `[~user]` render;
//   - the verdict notes on stdout, which quote gh and curl stderr.
//
// Each is held to its target format with the shared `plain`/`md`
// (lib/hardening, ADR 0051). Git is real (a temp repo with a bare origin);
// `gh` is faked, so no network and no real pull request.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { readManifest } from '../claude-code/unquarantine/scripts/lift.mjs';
import { openTrial } from '../claude-code/unquarantine/scripts/trial.mjs';
import { commentFailures } from '../claude-code/unquarantine/scripts/notify.mjs';
import { spawnRunner } from '../claude-code/unquarantine/scripts/exec.mjs';
import {
  renderVerdict,
  verdictDoc,
} from '../claude-code/unquarantine/scripts/report.mjs';

const ESC = '\u001b';
const RLO = '\u202e';
const ZWSP = '\u200b';
/** Probe p08 from #1962: every class a Markdown sink can make live. */
const P08 = `cc @octocat closes #12 [x](https://e.test) <img src=x> ${RLO} rev ${ZWSP} zw ${ESC}[2J`;
/** Control and format characters, newline aside (a renderer writes those). */
const RAW = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const rawLines = (text: string) => text.split('\n').filter((l) => RAW.test(l));
const PR_URL = 'https://github.com/acme/orders-suite/pull/77';

// --- the trial PR body ----------------------------------------------------------

const tmps: string[] = [];
beforeEach(() => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'unq-sinks-cfg-'));
  tmps.push(cfg);
  const global = path.join(cfg, 'global.gitconfig');
  // No background maintenance may outlive a fixture repo (#1772).
  fs.writeFileSync(
    global,
    '[gc]\n\tauto = 0\n\tautoDetach = false\n[maintenance]\n\tauto = false\n[receive]\n\tautogc = false\n',
  );
  vi.stubEnv('GIT_CONFIG_GLOBAL', global);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_AUTHOR_NAME', 'Ada Lovelace');
  vi.stubEnv('GIT_AUTHOR_EMAIL', 'ada@example.com');
  vi.stubEnv('GIT_COMMITTER_NAME', 'Ada Lovelace');
  vi.stubEnv('GIT_COMMITTER_EMAIL', 'ada@example.com');
});
afterEach(() => {
  vi.unstubAllEnvs();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

// A name every OS can hold, with a backtick run and the GitHub triggers.
const TICK_FILE = 'tests/a``b closes #7 @octocat.spec.js';
const PLAIN_FILE = 'tests/plain.spec.js';

/** A committed suite with two skipped tests and a bare origin. */
function suite() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'unq-sinks-'));
  tmps.push(root);
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'suite');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  for (const f of [TICK_FILE, PLAIN_FILE])
    fs.writeFileSync(path.join(repo, f), "test.skip('t', () => {});\n");
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'suite');
  git(repo, 'remote', 'add', 'origin', origin);
  git(repo, 'push', '-q', 'origin', 'main');
  return repo;
}

const lift = (test: string, file: string, blockers: object[] = []) => ({
  class: 'candidate',
  test,
  file,
  markerLine: 1,
  marker: 'test.skip',
  blockers,
  ledgerRows: [{ index: 0, test, file, kind: 'skip', marker: 'test.skip' }],
});

/** Open a trial and return the body `gh pr create` was handed. */
function trialBody() {
  const repo = suite();
  let body = '';
  const run = (cmd: string, args: string[], o: { cwd?: string } = {}) => {
    if (cmd === 'git') return spawnRunner(cmd, args, o);
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'create') {
      body = args[args.indexOf('--body') + 1];
      return { status: 0, stdout: `${PR_URL}\n`, stderr: '', error: '' };
    }
    return { status: 1, stdout: '', stderr: 'unexpected', error: '' };
  };
  openTrial({
    repo,
    run,
    tags: [],
    branch: 'canary/trial',
    prBase: undefined,
    ledger: '.canary/quarantine.json',
    rows: [
      lift(P08, TICK_FILE, [
        { id: `closes #34 @octocat${ESC}[2J`, tracker: 'github' },
      ]),
      lift('adds an item', PLAIN_FILE),
      // A parked unit is refused before its file is read, so its name can
      // hold what no file system would.
      {
        class: 'unit',
        unit: 'collection',
        test: P08,
        file: `x\`y${ESC}[2J${RLO}\nz.js`,
      },
    ],
  });
  return body;
}

/**
 * The body a reader sees: each closed HTML comment (the manifest) removed.
 *
 * A scan rather than a one-pass regex `replace`, which CodeQL flags as
 * incomplete multi-character sanitization (alert #35). An unclosed `<!--`
 * is deliberately left in place so the assertions below still see it: ledger
 * text that opened a comment is exactly the leak this suite exists to catch.
 */
function shown(body: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = body.indexOf('<!--', at);
    const close = open === -1 ? -1 : body.indexOf('-->', open + 4);
    if (close === -1) return out + body.slice(at);
    out += body.slice(at, open);
    at = close + 3;
  }
}

/** CommonMark code spans: a run of N backticks to the next run of exactly N. */
function codeSpans(line: string) {
  const spans: string[] = [];
  const re = /(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;
  for (const m of line.matchAll(re)) {
    const inner = m[2];
    spans.push(/^ .* $/.test(inner) ? inner.slice(1, -1) : inner);
  }
  return spans;
}
const outsideSpans = (line: string) =>
  line.replace(/(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, '');

describe('the trial PR body holds ledger text inert (#1962)', () => {
  it('probe p08: no live mention, issue reference, link, HTML or control', () => {
    const text = shown(trialBody());
    expect(rawLines(text)).toEqual([]);
    const prose = text.split('\n').map(outsideSpans).join('\n');
    // An `@` GitHub would notify on, a `#N` it would link or close.
    expect(prose).not.toMatch(/(?<!\\\[)@\w/);
    expect(prose).not.toMatch(/(?<!\\)#\d/);
    expect(prose).not.toMatch(
      /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?) #\d/i,
    );
    // An inline link, an autolink, raw HTML.
    expect(prose).not.toMatch(/(?<!\\)\]\(/);
    expect(prose).not.toContain('https://e.test');
    expect(prose).not.toMatch(/(?<!\\)<img/);
  });

  it('a backtick in a file name cannot leave its code span', () => {
    const line = shown(trialBody())
      .split('\n')
      .find((l) => l.includes('a``b'))!;
    expect(codeSpans(line)[0]).toBe(TICK_FILE);
    expect(line.startsWith(`- \`\`\` ${TICK_FILE} \`\`\` — `)).toBe(true);
  });

  it('a refused name is one plain line in its code span', () => {
    const text = shown(trialBody());
    const line = text.split('\n').find((l) => l.includes('x`y'))!;
    expect(codeSpans(line)[0]).toBe('x`y z.js');
  });

  it('an ordinary title and file read as before', () => {
    expect(trialBody()).toContain(
      `- \`${PLAIN_FILE}\` — adds an item (candidate)\n`,
    );
  });

  it('keeps the manifest whole, so the verdict still reads every title', () => {
    const manifest = readManifest(trialBody());
    expect(manifest.lifts.map((l: { test: string }) => l.test)).toEqual([
      P08,
      'adds an item',
    ]);
  });
});

// --- the Jira comment -----------------------------------------------------------

const JIRA = { id: 'CORE-1', tracker: 'jira', key: 'CORE-1' };
const failing = (test: string, file: string, target: object) => ({
  test,
  file,
  outcome: 'fail',
  cases: 1,
  blockers: [target],
  trustedTarget: target,
});

/** The body handed to the Jira commenter for one failing test. */
function jiraBody(test: string, file = 'tests/cart.spec.js') {
  let body = '';
  commentFailures({
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    repo: '.',
    judged: [failing(test, file, JIRA)],
    prUrl: PR_URL,
    jiraComment: (_ref: unknown, b: string) => {
      body = b;
      return { ok: true, why: '' };
    },
  });
  return body;
}

/** The parts of a Jira body outside every {noformat} block. */
const outsideNoformat = (body: string) =>
  body.split(/\{noformat\}/i).filter((_, i) => i % 2 === 0);

const WIKI = [
  '[x|https://e.test]',
  '!https://e.test/i.png!',
  '[~admin]',
  '{code}x{code}',
  `{noformat}[~admin]{NOFORMAT:title=y}`,
  `${ESC}[2J`,
  RLO,
];

describe('the Jira comment holds ledger text inert (#1962)', () => {
  it.each(WIKI)('%j cannot render as wiki markup', (payload) => {
    const body = jiraBody(`t ${payload} u`, `f ${payload}.js`);
    expect(body).not.toMatch(RAW);
    // Exactly the two values are fenced: a {noformat} in the value is broken.
    expect(body.match(/\{noformat/gi)).toHaveLength(4);
    for (const part of outsideNoformat(body)) {
      expect(part).not.toMatch(/[[!|~`]|\{code|https:\/\/e\.test/i);
    }
  });

  it('an ordinary title reads as one sentence with no Markdown', () => {
    expect(jiraBody('adds an item')).toBe(
      'canary-unquarantine trial: a quarantined test was switched back on and *still fails* ' +
        `(1 case(s) in the run, ${PR_URL}). It has been re-quarantined against this ticket. ` +
        'Its blocker was read as resolved, so either the fix has not reached the environment the suite runs ' +
        'against, or this ticket did not fix it. ' +
        'Test: {noformat} adds an item {noformat} File: {noformat} tests/cart.spec.js {noformat}',
    );
  });

  it('a Jira note nobody posted is listed in the Jira form', () => {
    const [note] = commentFailures({
      run: () => ({ status: 0 }),
      repo: '.',
      judged: [failing('[~admin]', 'f.js', JIRA)],
      prUrl: PR_URL,
    });
    expect(note.commented).toBe(false);
    expect(note.body).toContain('{noformat} [~admin] {noformat}');
    expect(note.body).not.toContain('`');
  });
});

// --- the GitHub issue comment (already safe: a regression net) -----------------

describe('the GitHub issue comment keeps titles in a code span', () => {
  it('probe p08 sits whole in one code span, with nothing raw', () => {
    let body = '';
    commentFailures({
      run: (_cmd: string, args: string[]) => {
        body = args[args.indexOf('--body') + 1];
        return { status: 0, stdout: '', stderr: '' };
      },
      repo: '.',
      judged: [failing(P08, 'a`b.js', { id: 'acme/x#5', tracker: 'github' })],
      prUrl: PR_URL,
    });
    expect(body).not.toMatch(RAW);
    const [title, file] = codeSpans(body);
    expect(title).toContain('cc @octocat closes #12 [x](https://e.test)');
    expect(file).toBe("a'b.js");
    expect(outsideSpans(body)).not.toMatch(/@\w|#\d|<img|https:\/\/e/);
  });
});

// --- the verdict notes on stdout ------------------------------------------------

const PLANTED = `HTTP 403${ESC}[2J\n  told acme/x#5: forged still fails${RLO}${ZWSP}`;

function notesFor(target: object, jiraWhy?: string) {
  const judged = [failing('adds an item', 'tests/cart.spec.js', target)];
  const comments = commentFailures({
    run: () => ({ status: 1, stdout: '', stderr: PLANTED }),
    repo: '.',
    judged,
    prUrl: PR_URL,
    jiraComment: jiraWhy ? () => ({ ok: false, why: jiraWhy }) : undefined,
  });
  const doc = verdictDoc(
    { pr: 77, apply: true },
    { judged, documents: 1, cases: 1 },
    comments,
  );
  return { comments, text: renderVerdict(doc) };
}

describe('the verdict notes hold tracker stderr inert (#1962)', () => {
  it('gh stderr cannot clear the screen, add a line or reorder text', () => {
    const { comments, text } = notesFor({ id: 'acme/x#5', tracker: 'github' });
    expect(comments[0].why).toBe('HTTP 403 told acme/x#5: forged still fails');
    expect(rawLines(text)).toEqual([]);
    expect(text.split('\n').filter((l) => l.startsWith('  told'))).toEqual([]);
  });

  it('a Jira failure reason is plain too', () => {
    const { comments, text } = notesFor(JIRA, PLANTED);
    expect(comments[0].why).not.toMatch(RAW);
    expect(rawLines(text)).toEqual([]);
    expect(text.split('\n').filter((l) => l.startsWith('  told'))).toEqual([]);
  });

  it('a hostile ticket id is plain in the NOT told line', () => {
    const { text } = notesFor({
      id: `x${ESC}[2J\n  told y`,
      tracker: 'github',
    });
    expect(rawLines(text)).toEqual([]);
    expect(text).toContain('  NOT told x told y: unrecognised ticket');
  });
});
