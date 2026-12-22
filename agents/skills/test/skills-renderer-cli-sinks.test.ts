// #1965, PR B: the terminal renderers of cassandra, shadow and cry print test
// names, case labels, subprocess output, target fields and Playwright stderr
// raw. A hostile value must reach stdout and stderr inert; shadow's diff
// lines stay one line each, shown with `visible`; an ordinary value prints as
// before.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { main as cassandra } from '../claude-code/canary-cassandra/scripts/cli.mjs';
import { main as shadow } from '../claude-code/canary-shadow/scripts/cli.mjs';
import {
  crashLines,
  renderFindings,
} from '../claude-code/canary-cry/scripts/findings.mjs';
import { renderManifest } from '../claude-code/canary-cry/scripts/render.mjs';
import { BAD_JSON, HOSTILE, expectInertLines } from './sink-assertions.js';

const tmps: string[] = [];
function tmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-1965b-'));
  tmps.push(dir);
  return dir;
}
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** Everything `main` prints, through console and process.stdout. */
function capture(main: (argv: string[]) => number, argv: string[]): string {
  const out: string[] = [];
  const push = (...a: unknown[]) => void out.push(a.join(' '));
  vi.spyOn(console, 'log').mockImplementation(push);
  vi.spyOn(console, 'error').mockImplementation(push);
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    out.push(String(chunk));
    return true;
  });
  main(argv);
  vi.restoreAllMocks();
  return out.join('\n');
}

describe('cassandra renderText (#1965)', () => {
  const vacuous = (name: string) =>
    `it(${JSON.stringify(name)}, () => {\n  expect(true).toBe(true);\n});\n`;

  it('a hostile test name prints inert', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'a.test.ts'), vacuous(HOSTILE));
    const out = capture(cassandra, [dir]);
    expect(out).toMatch(/VAC-001/);
    expectInertLines(out);
  });

  it('keeps an ordinary finding line', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'a.test.ts'), vacuous('proves nothing'));
    expect(capture(cassandra, [dir])).toMatch(/^ {2}proves nothing: /m);
  });
});

describe('shadow (#1965)', () => {
  const cases = (label: string, out: string) => {
    const file = path.join(tmp(), 'cases.json');
    const say = (s: string) => [
      'node',
      '-e',
      `process.stdout.write(${JSON.stringify(s)})`,
    ];
    fs.writeFileSync(
      file,
      JSON.stringify({
        baseline: say('same\n'),
        candidate: say(out),
        cases: [{ label, argv: [] }],
      }),
    );
    return file;
  };

  it('a hostile label and diff line print inert, one line each', () => {
    const out = capture(shadow, ['--cases', cases(HOSTILE, HOSTILE)]);
    expectInertLines(out);
    expect(out).toMatch(/^ {8}\+ .*\\x1b\[2J/m);
  });

  it('keeps an ordinary DIVERGE report', () => {
    const out = capture(shadow, ['--cases', cases('help', 'other\n')]);
    expect(out).toContain('DIVERGE help  (exit base=0 cand=0)');
    expect(out).toContain('        - same\n');
    expect(out).toContain('        + other\n');
  });

  it('does not echo the bytes of an unparseable cases file', () => {
    const file = path.join(tmp(), 'cases.json');
    fs.writeFileSync(file, BAD_JSON);
    const out = capture(shadow, ['--cases', file]);
    expect(out).toMatch(/not valid JSON: SyntaxError/);
    expectInertLines(out);
  });
});

describe('cry (#1965)', () => {
  const doc = {
    run: { target: HOSTILE, amplitude: 'whisper', seed: 0 },
    counts: { corrupted: 0, symptom: 0, clean: 0, abstain: 1 },
    scenarios: [
      {
        id: HOSTILE,
        verdict: 'abstain',
        reason: HOSTILE,
        score: 1,
        fingerprints: [HOSTILE],
        invariants: [{ id: HOSTILE, error: HOSTILE }],
      },
    ],
    blockedEgress: [HOSTILE],
    stop: { line: HOSTILE },
    status: 'abstained',
    reason: HOSTILE,
  };

  it('hostile probe errors, hosts and targets print inert', () => {
    expectInertLines(renderFindings(doc, { dir: '/r', findings: '/r/f.json' }));
    expectInertLines(crashLines([HOSTILE, 'err 1']).join('\n'));
  });

  it('a hostile targets.json field prints inert in the manifest', () => {
    const manifest = {
      target: { name: HOSTILE, environment: HOSTILE, baseURL: HOSTILE },
      egressHosts: [HOSTILE],
      accounts: [{ account: HOSTILE, env: HOSTILE }],
      amplitude: 'whisper',
      seed: 0,
      scenarios: [],
      writes: [],
      probes: [],
    };
    expectInertLines(renderManifest(manifest, 'abc', '/r/m.json'));
  });

  it('keeps ordinary crash lines', () => {
    expect(crashLines(['err 0', '  at x'])).toEqual(['err 0', '  at x']);
  });
});
