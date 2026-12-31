// #2129 (CWE-117/150): no skill CLI may print a CI runner command that came
// from repository or argument text, in its text, its JSON or its errors.
//
// GitHub Actions reads `::cmd::` where it opens a line and `##[cmd]` anywhere
// (actions/runner, ActionCommand.cs); Azure Pipelines reads `##vso[...]`
// anywhere (azure-pipelines-agent, Command.cs). Every case below plants real
// file names, titles or flags and runs the real CLI as a child process. The
// static half at the end reads every print call, so a new raw one fails.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { visible } from '../claude-code/katana/scripts/verdict-text.mjs';
import { logJson, logNote, logReport, logText } from '../lib/ci-log.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '../lib');
const SKILLS = path.join(LIB, '../claude-code');

const HASH = '##[error]PWN ##vso[task.complete result=Failed]PWN';
const LEAD = `::error::PWN ${HASH}`;

/** misfit's, screech's and fail-fast's own annotations, on purpose. */
const OWN =
  /^::(?:error (?:file=[^:]*,)?title=(?:Broken branch|Test failure)|warning(?: file=[^:]*)?)::/;

/** What a runner would act on, whoever's words they are. */
const commands = (out: string) =>
  out
    .split(/\r\n|\r|\n/)
    .filter((l) => /##\[|##vso/.test(l) || (/^\s*::/.test(l) && !OWN.test(l)));

let dir: string;
beforeAll(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ci-cmd-')));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

let seq = 0;
/** A fresh directory holding `files`. */
function tree(files: Record<string, unknown> = {}): string {
  const root = path.join(dir, `t${++seq}`);
  fs.mkdirSync(root);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Synthetic',
      GIT_AUTHOR_EMAIL: 'synthetic@example.invalid',
      GIT_COMMITTER_NAME: 'Synthetic',
      GIT_COMMITTER_EMAIL: 'synthetic@example.invalid',
    },
    stdio: 'ignore',
  });

const cliOf = (skill: string) => path.join(SKILLS, skill, 'scripts/cli.mjs');

function run(script: string, args: string[], cwd: string, env = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
  });
  return { status: r.status, stdout: r.stdout, all: r.stdout + r.stderr };
}

const allSkills = fs
  .readdirSync(SKILLS)
  .filter((s) => fs.existsSync(cliOf(s)))
  .sort();

describe('usage errors echo argv inert, in every CLI', () => {
  it('discovers the CLIs, so it cannot pass over none', () => {
    expect(allSkills.length).toBeGreaterThan(20);
  });

  it.each(allSkills)('%s', (skill) => {
    const r = run(cliOf(skill), [`--x\n::error::PWN ${HASH}`], tree());
    expect(r.status).toBe(2);
    expect(r.all).toContain('PWN');
    expect(commands(r.all)).toEqual([]);
  });

  it('a positional no parser rejected: the message a CLI writes itself', () => {
    const args = ['audit', `a\n::error::b ${HASH}`];
    const r = run(cliOf('unquarantine'), args, tree());
    expect(r.status).toBe(2);
    expect(commands(r.all)).toEqual([]);
  });
});

describe('a hostile value in each flag that takes one', () => {
  it.each(allSkills)('%s', async (skill) => {
    const { CLI_SPEC } = await import(cliOf(skill));
    const values = Object.entries(CLI_SPEC.values ?? {}) as [
      string,
      { type?: string },
    ][];
    const texts = values.filter(([, v]) => v.type !== 'int').map(([f]) => f);
    const required = (CLI_SPEC.required ?? []) as string[];
    const command = skill === 'hawk-dove' ? ['report'] : [];
    const root = tree();
    const bad = `no\n::error::PWN ${HASH}`;
    for (const flag of texts) {
      const others = required
        .filter((f) => f !== flag)
        .flatMap((f) => [f, `${f.slice(2)}.json`]);
      const args = [...command, flag, bad, ...others];
      const r = run(cliOf(skill), args, root);
      expect(commands(r.all), `${flag}: ${r.all}`).toEqual([]);
    }
    if (CLI_SPEC.positionals && skill !== 'hawk-dove') {
      const r = run(
        cliOf(skill),
        [bad, ...required.flatMap((f) => [f, 'x'])],
        root,
      );
      expect(commands(r.all), r.all).toEqual([]);
    }
  });
});

type Case = {
  skill: string;
  name: string;
  /** Builds the input; returns argv, and the cwd when it matters. */
  make: () => { args: string[]; cwd: string; env?: Record<string, string> };
  /** The input prints text even under --json. */
  textOnly?: boolean;
};

const FILE = `a ${HASH}.test.ts`;
const history = (over: object) =>
  [1, 2, 3, 4, 5, 6]
    .map((n) =>
      JSON.stringify({
        schema_version: 3,
        run_id: `r${n}`,
        suite: LEAD,
        branch: 'main',
        commit_sha: `abc${n}0`,
        timestamp: `2026-09-0${n}T00:00:00Z`,
        total: 1,
        passed: 0,
        failed: 1,
        flaky: 0,
        skipped: 0,
        tests: [
          {
            test_name: LEAD,
            status: n % 2 ? 'failed' : 'passed',
            test_file: FILE,
            area: LEAD,
          },
        ],
        ...over,
      }),
    )
    .join('\n');
/** A Playwright results file with one test, `status`, all of it hostile. */
const playwright = (status: string) => {
  const error = { message: `${LEAD}\n${LEAD}` };
  const test = { status: 'unexpected', results: [{ status, error }] };
  const spec = { title: LEAD, file: FILE, line: 1, tests: [test] };
  return { suites: [{ title: FILE, file: FILE, specs: [spec] }] };
};
const scan = (skill: string, body: string): Case => ({
  skill,
  name: 'a test file name and title',
  make: () => {
    const cwd = tree({ [FILE]: body });
    return { args: [cwd], cwd };
  },
});
const BEFORE = [1, 2, 3, 4, 5, 6]
  .map((n) => `  const thing${n} = await makeThing(${n});`)
  .join('\n');

/** Each runs twice, as text and with --json, when the CLI has the flag. */
const CASES: Case[] = [
  scan(
    'blackhawk',
    `it('${LEAD}', () => { new Date().getHours(); }); // ${HASH}\n`,
  ),
  scan(
    'savant',
    `let cache = [];\nit('${LEAD}', () => { cache.push(1); });\nit('b', () => { cache.push(2); });\n`,
  ),
  scan('cassandra', `it('${LEAD}', () => { expect(true).toBe(true); });\n`),
  {
    skill: 'ivy',
    name: 'two files with the same setup',
    make: () => {
      const body = `beforeEach(async () => {\n${BEFORE}\n});\nit('${LEAD}', () => {});\n`;
      const cwd = tree({ [FILE]: body, [`b ${FILE}`]: body });
      return { args: [cwd], cwd };
    },
  },
  {
    skill: 'strix',
    name: 'a tracked file name',
    make: () => {
      const cwd = tree({ [`a ${HASH}.txt`]: 'Zorbatron\n' });
      git(cwd, 'init', '-q');
      git(cwd, 'add', '-A');
      return {
        args: ['--files-only'],
        cwd,
        env: { CANARY_PROPRIETARY_DENYLIST: 'Zorbatron' },
      };
    },
  },
  {
    skill: 'question',
    name: 'a test name and its history',
    make: () => {
      const cwd = tree({ 'h.jsonl': history({}) });
      return { args: ['--test', LEAD, '--history', 'h.jsonl'], cwd };
    },
  },
  {
    skill: 'signal',
    name: 'a branch and ledger kinds',
    make: () => {
      const entries = [{ test: LEAD, file: FILE, kind: LEAD, cause: LEAD }];
      const cwd = tree({
        'h.jsonl': history({ branch: HASH }),
        'q.json': { schema_version: 2, entries },
      });
      const args = ['--history', 'h.jsonl', '--ledger', 'q.json'];
      return {
        args: [...args, '--branch', HASH, '--until', '2026-09-07T00:00:00Z'],
        cwd,
      };
    },
  },
  {
    skill: 'screech',
    name: 'a failing test and its area',
    make: () => ({
      args: ['--history', 'h.jsonl'],
      cwd: tree({ 'h.jsonl': history({}) }),
    }),
  },
  {
    skill: 'misfit',
    name: 'a profile',
    textOnly: true,
    make: () => {
      const fault = { id: HASH, kind: 'latency', delay_ms: 5, match: HASH };
      const profile = {
        schema_version: 1,
        name: HASH,
        seed: 1,
        faults: [fault],
      };
      return {
        args: ['--profile', 'p.json'],
        cwd: tree({ 'p.json': profile }),
      };
    },
  },
  {
    skill: 'misfit',
    name: 'a failing flow, which misfit also annotates',
    make: () => {
      const fault = { id: 'x', kind: 'latency', delay_ms: 5, match: HASH };
      const profile = {
        schema_version: 1,
        name: HASH,
        seed: 1,
        faults: [fault],
      };
      const spec = {
        title: LEAD,
        file: FILE,
        tests: [{ results: [{ status: 'failed', error: { message: LEAD } }] }],
      };
      const suites = [{ title: FILE, file: FILE, specs: [spec] }];
      // The ledger proves the fault ran; without it misfit abstains, and an
      // abstaining --json run prints its annotation after the document.
      const row = {
        test_id: 'x',
        test_title: LEAD,
        fault_id: 'x',
        delay_ms: 5,
      };
      const cwd = tree({
        'p.json': profile,
        'r.json': { suites },
        'l.jsonl': JSON.stringify(row),
      });
      const args = ['--profile', 'p.json', '--results', 'r.json'];
      return { args: [...args, '--ledger', 'l.jsonl'], cwd };
    },
  },
  {
    skill: 'shadow',
    name: 'a case label and program output',
    make: () => {
      const say = (s: string) => [
        'node',
        '-e',
        `console.log(${JSON.stringify(s)})`,
      ];
      const cases = {
        baseline: say('same'),
        candidate: say(LEAD),
        cases: [{ label: LEAD, argv: [] }],
      };
      return { args: ['--cases', 'c.json'], cwd: tree({ 'c.json': cases }) };
    },
  },
  {
    skill: 'sweep',
    name: 'a page, a rule and its markup',
    make: () => {
      const node = { html: `<div data-testid="${HASH}">`, target: [HASH] };
      const violation = {
        id: HASH,
        impact: 'serious',
        help: HASH,
        tags: ['wcag2a', 'wcag111'],
        nodes: [node],
      };
      const page = { url: `https://e.test/${HASH}`, violations: [violation] };
      const doc = { ...page, passes: [{ id: 'x', nodes: [node] }] };
      return { args: ['--results', 'r.json'], cwd: tree({ 'r.json': doc }) };
    },
  },
  {
    skill: 'hawk-dove',
    name: 'an absent ledger',
    make: () => ({ args: ['report', '--ledger', HASH], cwd: tree() }),
  },
  {
    skill: 'batgirl',
    name: 'a branch and a history',
    make: () => ({
      args: ['--history', 'h.jsonl', '--branch', HASH],
      cwd: tree({ 'h.jsonl': history({ branch: HASH }) }),
    }),
  },
  {
    skill: 'dev-pipeline',
    name: 'a changed test file name',
    make: () => {
      const cwd = tree({ 'README.md': 'x' });
      git(cwd, 'init', '-q');
      git(cwd, 'add', '-A');
      git(cwd, 'commit', '-qm', 'x');
      const body = `it('${LEAD}', () => { new Date().getHours(); });\n`;
      fs.writeFileSync(path.join(cwd, FILE), body);
      return { args: [], cwd };
    },
  },
  {
    skill: 'katana',
    name: 'a deleted test',
    make: () => {
      const diff = [
        `diff --git a/${FILE} b/${FILE}`,
        `--- a/${FILE}`,
        '+++ /dev/null',
        '@@ -1,2 +0,0 @@',
        "-import { g } from './gatekeeper';",
        `-it('${LEAD}', f);`,
        '',
      ].join('\n');
      const areas = [
        {
          path: path.join(path.dirname(FILE), 'gatekeeper.ts'),
          risk_score: 0.9,
        },
      ];
      const cwd = tree({ 'd.patch': diff, 'a.json': { areas } });
      const args = ['--no-write', '--diff-file', 'd.patch'];
      return { args: [...args, '--critical-areas', 'a.json'], cwd };
    },
  },
  {
    skill: 'katana',
    name: 'a skip with no row',
    make: () => ({
      args: ['--check'],
      cwd: tree({ [FILE]: `it.skip('${LEAD}', f);\n` }),
    }),
  },
  {
    skill: 'unquarantine',
    name: 'a ledger row',
    make: () => {
      const entries = [
        { test: LEAD, file: FILE, cause: LEAD, kind: 'static', issue: HASH },
      ];
      const cwd = tree({ 'q.json': { schema_version: 2, entries } });
      return { args: ['audit', '--no-scan', '--ledger', 'q.json'], cwd };
    },
  },
  {
    skill: 'harley',
    name: 'a source file name',
    make: () => {
      const src =
        'export function slug(v: string): string {\n  return v.trim();\n}\n';
      const name = `a ${HASH}.ts`;
      return { args: ['propose', name], cwd: tree({ [name]: src }) };
    },
  },
  {
    skill: 'fail-fast',
    name: 'a failing test, which it also annotates',
    make: () => ({
      args: ['--results', 'r.json'],
      cwd: tree({ 'r.json': playwright('failed') }),
    }),
  },
  {
    skill: 'test-reporter',
    name: 'a failing test',
    make: () => ({
      args: ['--results', 'r.json'],
      cwd: tree({ 'r.json': playwright('failed') }),
    }),
  },
  {
    skill: 'barda',
    name: 'a feed that does not validate',
    make: () => ({
      args: ['--feed', 'f.json', '--out', 'out'],
      cwd: tree({ 'f.json': { contract: LEAD } }),
    }),
  },
];

/** Every string anywhere in a JSON value, keys included. */
function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v === null || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]);
}

describe('planted repository text, through the real CLI', () => {
  it.each(CASES)('$skill text: $name', ({ skill, make }) => {
    const { args, cwd, env } = make();
    const r = run(cliOf(skill), args, cwd, env);
    expect(r.all).toContain('PWN');
    expect(commands(r.all), r.all).toEqual([]);
  });

  const json = CASES.filter(
    ({ skill, textOnly }) =>
      !textOnly && fs.readFileSync(cliOf(skill), 'utf8').includes("'--json'"),
  );
  it.each(json)('$skill --json: $name', ({ skill, make }) => {
    const { args, cwd, env } = make();
    const r = run(cliOf(skill), [...args, '--json'], cwd, env);
    expect(commands(r.all), r.all).toEqual([]);
    const held = strings(JSON.parse(r.stdout)).join('\n');
    expect(held).toContain('##[error]PWN');
    expect(held).toContain('##vso[task.complete');
  });

  it('test-reporter: the report files, which a job may print later', () => {
    const cwd = tree({ 'r.json': playwright('failed') });
    const out = ['--markdown-out', 'o.md', '--json-out', 'o.json'];
    run(cliOf('test-reporter'), ['--results', 'r.json', ...out], cwd);
    const read = (f: string) => fs.readFileSync(path.join(cwd, f), 'utf8');
    expect(read('o.md')).toContain('PWN');
    expect(commands(read('o.md'))).toEqual([]);
    expect(commands(read('o.json'))).toEqual([]);
    const [result] = JSON.parse(read('o.json')).results;
    expect(result.file).toBe(FILE);
    expect(result.title).toContain(LEAD);
  });

  // Under --json, `--out` holds the JSON; misfit's is Markdown either way.
  const OUT: Record<string, string[]> = {
    batgirl: ['--out'],
    'dev-pipeline': ['--out'],
    harley: ['--json-out'],
    'hawk-dove': ['--out'],
    ivy: ['--out'],
    misfit: ['--out'],
    question: ['--out'],
    screech: ['--out'],
    signal: ['--out'],
    sweep: ['--markdown-out', '--json-out'],
    'test-reporter': ['--markdown-out', '--json-out'],
  };
  const files = CASES.filter((c) => c.skill in OUT && !c.textOnly).flatMap(
    (c) =>
      OUT[c.skill].flatMap((flag) =>
        json.includes(c) && flag === '--out'
          ? [
              { ...c, flag, more: [] },
              { ...c, flag, more: ['--json'] },
            ]
          : [{ ...c, flag, more: [] }],
      ),
  );
  it('has a case for every file a CLI reports to', () => {
    expect([...new Set(files.map((f) => f.skill))].sort()).toEqual(
      Object.keys(OUT).sort(),
    );
  });
  it.each(files)(
    '$skill $flag $more: a file a job may print later: $name',
    ({ skill, make, flag, more }) => {
      const { args, cwd, env } = make();
      const to = path.join(cwd, 'report.out');
      run(cliOf(skill), [...args, ...more, flag, to], cwd, env);
      const text = fs.readFileSync(to, 'utf8');
      expect(text).toContain('PWN');
      expect(commands(text), text).toEqual([]);
      if (flag !== '--json-out' && (!more.length || skill === 'misfit')) return;
      const held = strings(JSON.parse(text)).join('\n');
      expect(held).toContain('##[error]PWN');
      expect(held).toContain('##vso[task.complete');
    },
  );

  it('starling: the feed', () => {
    const cwd = tree({
      'c.json': {
        scope: { id: 'x', env: 'ci' },
        features: [{ slug: 'a', name: LEAD }],
      },
    });
    const args = ['--config', 'c.json', '--out', 'feed.json'];
    const r = run(cliOf('starling'), args, cwd);
    expect(r.status, r.all).toBe(0);
    const text = fs.readFileSync(path.join(cwd, 'feed.json'), 'utf8');
    expect(commands(text)).toEqual([]);
    expect(strings(JSON.parse(text))).toContain(LEAD);
  });

  it('instrument: run.json', () => {
    const cwd = tree({ 'spans/keep.txt': '' });
    const args = ['--spans', 'spans', '--output', 'o', '--suite-type', LEAD];
    const r = run(cliOf('instrument'), args, cwd);
    expect(r.status, r.all).toBe(0);
    const text = fs.readFileSync(path.join(cwd, 'o/run.json'), 'utf8');
    expect(commands(text)).toEqual([]);
    expect(JSON.parse(text).suite_type).toBe(LEAD);
  });

  it('katana escapes both forms itself, for lines it joins', () => {
    expect(visible(HASH)).toBe(HASH.replaceAll('##', '#\\x23'));
  });

  it('contracts/validate.mjs, as text and as JSON', () => {
    const cwd = tree({ 'd.json': { contract: LEAD } });
    const cli = path.join(LIB, 'contracts/validate.mjs');
    const text = run(cli, ['d.json'], cwd);
    expect(text.all).toContain('PWN');
    expect(commands(text.all)).toEqual([]);
    const json = run(cli, ['--json', 'd.json'], cwd);
    expect(commands(json.all)).toEqual([]);
    expect(strings(JSON.parse(json.stdout)).join()).toContain('##[error]PWN');
  });
});

describe('ci-log', () => {
  const value = { [`k ${HASH}`]: ['###[a] #\u0023vso', '\\##[b]', '## [c]'] };

  it.each([undefined, 2])('logJson keeps the parsed value (indent %s)', (n) => {
    const out = logJson(JSON.stringify(value, null, n));
    expect(commands(out)).toEqual([]);
    expect(JSON.parse(out)).toEqual(value);
  });

  it('leaves an ordinary document byte for byte', () => {
    const doc = JSON.stringify({ a: 'x::y # ## b', n: [1] }, null, 2);
    expect(logJson(doc)).toBe(doc);
  });

  it('logText keeps lines, indentation and a `::` inside a line', () => {
    const text = '  t.py::test_a\n\n## Heading\n\t# x\n  : y';
    expect(logText(text)).toBe(text);
    expect(logText(`a\r\n  ::error::x\n${HASH}`)).toBe(
      'a\r\n  : :error::x\n## [error]PWN ## vso[task.complete result=Failed]PWN',
    );
  });

  it('logReport escapes either format', () => {
    const json = JSON.stringify(value);
    expect(logReport(json, true)).toBe(logJson(json));
    expect(logReport(HASH, false)).toBe(logText(HASH));
    expect(commands(logReport(HASH, false))).toEqual([]);
  });

  it('logNote is one line, whatever it quotes', () => {
    expect(logNote('p: a\n::error::b \u001b[2J')).toBe(
      'p: a\\x0a::error::b \\x1b[2J',
    );
  });
});

// --- the static half --------------------------------------------------------

const SAFE_CALLS = new Set([
  'logText',
  'logNote',
  'logJson',
  'logReport',
  'formatUsageError',
]);
const CONSTANT = /^[A-Z][A-Z0-9_]*$/;
const SINK =
  /^((globalThis\.)?console\.(log|error|warn)|process\.std(out|err)\.write)$/;

/** Printed on purpose as a workflow command, built by `annotation()`. */
const ANNOTATIONS = new Set(['annotation']);

function printable(e: ts.Expression): boolean {
  if (ts.isStringLiteralLike(e)) return true;
  if (ts.isIdentifier(e))
    return CONSTANT.test(e.text) || ANNOTATIONS.has(e.text);
  if (ts.isBinaryExpression(e)) return printable(e.left) && printable(e.right);
  if (ts.isConditionalExpression(e))
    return printable(e.whenTrue) && printable(e.whenFalse);
  return ts.isCallExpression(e) && SAFE_CALLS.has(e.expression.getText());
}

function rawPrints(
  name: string,
  source: string,
): { sinks: number; raw: string[] } {
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, true);
  const found = { sinks: 0, raw: [] as string[] };
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && SINK.test(n.expression.getText())) {
      found.sinks++;
      if (!n.arguments.every(printable)) {
        const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
        found.raw.push(`${name}:${line + 1} ${n.getText()}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('every print call in a skill goes through lib/ci-log.mjs', () => {
  const files = (root: string): string[] =>
    fs.readdirSync(root, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(root, e.name);
      if (e.isDirectory()) return files(p);
      return p.endsWith('.mjs') ? [p] : [];
    });

  it('finds no raw one, over a real denominator', () => {
    const scanned = [...files(SKILLS), ...files(LIB)]
      .map((p) => path.relative(path.join(LIB, '..'), p))
      .map((p) =>
        rawPrints(p, fs.readFileSync(path.join(LIB, '..', p), 'utf8')),
      );
    expect(scanned.length).toBeGreaterThan(100);
    expect(scanned.reduce((n, s) => n + s.sinks, 0)).toBeGreaterThan(60);
    expect(scanned.flatMap((s) => s.raw)).toEqual([]);
  });

  it('flags a planted raw print and passes its wrapped twin', () => {
    const raw = (src: string) => rawPrints('p.mjs', src).raw.length;
    expect(raw('console.log(`${PREFIX} ${x}`)')).toBe(1);
    expect(raw('console.log(json ? logJson(x) : text)')).toBe(1);
    expect(raw('process.stdout.write(JSON.stringify(x))')).toBe(1);
    expect(raw('console.log(USAGE); console.error(logNote(x))')).toBe(0);
    expect(raw('console.log(json ? logJson(x) : logText(y))')).toBe(0);
  });
});
