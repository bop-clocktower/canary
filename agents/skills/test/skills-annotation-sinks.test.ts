// #1965, PR A: the skills built to run in an adopter's CI (fail-fast, misfit,
// screech) print test titles, files, areas and branches into `::` workflow
// commands, stdout and `--out` Markdown, and five skills echo a JSON.parse or
// filesystem `err.message`, which on Node 22 quotes the bytes it failed on.
// A hostile title must give exactly the commands the skill meant, inert
// stdout and inert Markdown; a parse error must not echo the file's bytes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildDigest } from '../claude-code/canary-fail-fast/scripts/digest.mjs';
import { parseFailures } from '../claude-code/canary-fail-fast/scripts/parse.mjs';
import { main as failFast } from '../claude-code/canary-fail-fast/scripts/cli.mjs';
import {
  annotations as misfitAnnotations,
  renderMarkdown as misfitMarkdown,
} from '../claude-code/canary-misfit/scripts/report.mjs';
import { main as misfit } from '../claude-code/canary-misfit/scripts/cli.mjs';
import { renderBlast } from '../claude-code/canary-screech/scripts/blast.mjs';
import { main as screech } from '../claude-code/canary-screech/scripts/cli.mjs';
import { readJson } from '../claude-code/canary-starling/scripts/config.mjs';
import { readSites } from '../claude-code/canary-barda/scripts/sites.mjs';
import { readText } from '../claude-code/canary-barda/scripts/feed.mjs';
import { main as barda } from '../claude-code/canary-barda/scripts/cli.mjs';
import { validateText } from '../lib/contracts/document.mjs';
import {
  BAD_JSON,
  HOSTILE,
  expectCommands,
  expectInertLines,
  expectInertMarkdown,
} from './sink-assertions.js';

const SKILLS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'claude-code',
);

const tmps: string[] = [];
function write(name: string, body: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-1965-'));
  tmps.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** Everything `main` prints, stdout and stderr, in order. */
function capture(main: (argv: string[]) => number, argv: string[]): string {
  const out: string[] = [];
  const push = (...a: unknown[]) => void out.push(a.join(' '));
  vi.spyOn(console, 'log').mockImplementation(push);
  vi.spyOn(console, 'error').mockImplementation(push);
  main(argv);
  vi.restoreAllMocks();
  return out.join('\n');
}

const thrown = (fn: () => unknown): string => {
  try {
    fn();
  } catch (exc) {
    return (exc as Error).message;
  }
  throw new Error('expected a throw');
};

describe('fail-fast digest and annotations (#1965)', () => {
  const failure = (over: Record<string, unknown> = {}) => ({
    title: HOSTILE,
    status: 'failed',
    file: HOSTILE,
    line: 3,
    error: `${HOSTILE}\nsecond line`,
    ...over,
  });

  it('a hostile title gives exactly one command and inert digest lines', () => {
    const d = buildDigest([failure()]);
    const printed = [d.text, ...d.annotations].join('\n');
    expectCommands(printed, 1);
    expectInertLines(printed);
    expect(d.annotations[0]).toMatch(/^::error file=t %3A%3Awarning /);
  });

  it('keeps an ordinary failure byte-for-byte', () => {
    const d = buildDigest([
      failure({ title: 'login > works', file: 'a.spec.ts', error: 'boom' }),
    ]);
    expect(d.annotations).toEqual([
      '::error file=a.spec.ts,line=3,title=Test failure::login > works \u2014 other: boom',
    ]);
    expect(d.text).toContain('    - login > works \u2014 boom');
  });

  it('does not echo the bytes of an unparseable results file', () => {
    const message = thrown(() => parseFailures(write('r.json', BAD_JSON)));
    expect(message).toMatch(/not valid JSON: SyntaxError /);
    expectInertLines(message);
  });

  it('does not echo a planted config path', () => {
    const out = capture(failFast, ['--config', `/nope/\u001b[2J${HOSTILE}`]);
    expect(out).toContain('cannot read config: ENOENT');
    expectInertLines(out);
  });
});

describe('misfit report and annotations (#1965)', () => {
  const artifact = (title: string, extra: Record<string, unknown> = {}) => ({
    profile: { name: HOSTILE, seed: 7 },
    producer: HOSTILE,
    reproduce: `canary skills run canary-misfit -- --profile ${HOSTILE}`,
    abstained: false,
    exercised: 1,
    counts: { shattered: 1, degraded: 0, graceful: 0, unexercised: 0 },
    flows: [
      {
        title,
        file: HOSTILE,
        verdict: 'shattered',
        why: HOSTILE,
        faults: [HOSTILE],
        ...extra,
      },
    ],
  });

  it('a hostile title gives one command and inert Markdown', () => {
    const notes = misfitAnnotations(artifact(HOSTILE));
    expectCommands(notes.join('\n'), 1);
    expect(notes[0]).toMatch(/^::warning file=t %3A%3Awarning /);
    expectInertMarkdown(misfitMarkdown(artifact(HOSTILE)));
  });

  it('keeps an ordinary flow row and annotation', () => {
    const a = artifact('checkout', { file: 'a.spec.ts', why: 'timed out' });
    a.flows[0].faults = ['slow'];
    expect(misfitMarkdown(a)).toContain(
      '| checkout | shattered | timed out | slow |',
    );
    expect(misfitAnnotations(a)).toEqual([
      '::warning file=a.spec.ts::canary-misfit: "checkout" shattered \u2014 timed out',
    ]);
  });

  it('does not echo the bytes of an unparseable profile or results file', () => {
    const profile = write('p.json', BAD_JSON);
    const out = capture(misfit, ['--profile', profile]);
    expect(out).toMatch(/not valid JSON: SyntaxError /);
    expectInertLines(out);

    const good = write(
      'p.json',
      JSON.stringify({
        schema_version: 1,
        seed: 1,
        faults: [{ id: 'a', kind: 'abort', match: '**' }],
      }),
    );
    const results = write('r.json', BAD_JSON);
    const out2 = capture(misfit, ['--profile', good, '--results', results]);
    expect(out2).toMatch(/not valid JSON: SyntaxError /);
    expectInertLines(out2);
  });
});

describe('screech blast (#1965)', () => {
  const red = {
    run_id: HOSTILE,
    suite: HOSTILE,
    timestamp: HOSTILE,
    commit_sha: HOSTILE,
  };
  const blast = () =>
    renderBlast({
      branch: HOSTILE,
      assessment: {
        state: 'red',
        firstRed: red,
        culpritRange: { from: HOSTILE, to: HOSTILE, bounded: true },
      },
      cluster: {
        clusters: [
          {
            category: HOSTILE,
            tests: [{ test_name: HOSTILE, error_text: HOSTILE }],
          },
        ],
        areas: [{ area: HOSTILE, count: 1 }],
        owningArea: HOSTILE,
        recommendation: 'revert',
      },
    });

  it('a hostile branch and area give one command, inert text and Markdown', () => {
    const b = blast();
    expectCommands(b.annotations.join('\n'), 1);
    expect(b.annotations[0]).toMatch(/^::error title=Broken branch::t /);
    expectInertMarkdown(b.markdown);
    expectInertLines(b.chatBlock);
  });

  it('keeps an ordinary green blast', () => {
    const b = renderBlast({
      branch: 'main',
      assessment: { state: 'green', latest: { commit_sha: 'abc1234' } },
      cluster: null,
    });
    expect(b.chatBlock).toBe('\u2705 `main` is green as of abc1234.');
  });

  it('does not echo the bytes of a malformed history record', () => {
    const out = capture(screech, ['--history', write('h.jsonl', BAD_JSON)]);
    expect(out).toMatch(/line 1: not valid JSON: SyntaxError /);
    expectInertLines(out);
  });
});

describe('no hand-built workflow command is left (#1965)', () => {
  it.each(['canary-fail-fast', 'canary-misfit', 'canary-screech'])(
    '%s builds every :: command through annotation',
    (skill) => {
      const dir = path.join(SKILLS, skill, 'scripts');
      const names = fs.readdirSync(dir).filter((n) => n.endsWith('.mjs'));
      expect(names.length).toBeGreaterThan(2);
      for (const name of names) {
        const code = fs
          .readFileSync(path.join(dir, name), 'utf8')
          .split('\n')
          .filter((l) => !/^\s*(\/\/|\/?\*)/.test(l));
        expect(code.join('\n'), name).not.toMatch(/[`'"]::[a-z]/);
      }
    },
  );
});

describe('parse errors in starling, barda and the contracts (#1965)', () => {
  it('starling readJson names the file, not its bytes', () => {
    const message = thrown(() => readJson(write('c.json', BAD_JSON), 'config'));
    expect(message).toMatch(/^cannot read config .*: not valid JSON/);
    expectInertLines(message);
  });

  it('barda readSites and readText echo no file bytes', () => {
    const { errors } = readSites(write('sites.json', BAD_JSON));
    expect(errors[0]).toMatch(/is not JSON: not valid JSON: SyntaxError/);
    expectInertLines(errors.join('\n'));
    expect(readText('/nope/missing.json').error).toMatch(/: ENOENT$/);
  });

  it('barda prints a planted feed path inertly', () => {
    const list = [{ slug: 'a', title: 'A', feed: HOSTILE }];
    const sites = write('sites.json', JSON.stringify(list));
    const out = capture(barda, ['--sites', sites, '--out', `${sites}.out`]);
    expect(out).toContain('ENOENT');
    expectInertLines(out);
  });

  it('validateText reports position, not the bytes', () => {
    const v = validateText(BAD_JSON);
    expect(v.errors[0].message).toMatch(
      /^not parseable JSON: not valid JSON: SyntaxError /,
    );
  });
});
