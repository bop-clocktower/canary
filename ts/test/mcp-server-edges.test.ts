/**
 * Edge behavior of the MCP server's detection helpers, the Python string
 * blanker behind `file_functions`, and the containment gate's refusal paths
 * that need no fault injection (test-fleet, ts/src/mcp-server.ts).
 *
 * These characterize current behavior as-is. The containment fallbacks are
 * contract (fleet decision F2 (a)): only the refusal OUTCOME a caller sees is
 * asserted, never the resolver's intermediate paths. The fallbacks that cannot
 * be reached on a real POSIX filesystem live in
 * `mcp-containment-fs-faults.test.ts`, which injects the faults.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { CanaryTestExecutor } from '../src/core/executor.js';
import {
  analyzeFileImpl,
  detectFrameworkFromConfig,
  extractFileFunctions,
  findExistingTests,
  projectRootFor,
  resolveServedRoot,
  runTestsImpl,
  writeTestFileImpl,
} from '../src/mcp-server.js';

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'canary-mcp-edges-'));
  dirs.push(d);
  return d;
}

/** Write `files` (relative path -> content) under `root`, creating parents. */
function layout(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content, 'utf-8');
  }
}

const SIGNALS = [
  '.git',
  'pytest.ini',
  'pyproject.toml',
  ...['playwright', 'vitest'].flatMap((fw) =>
    ['ts', 'js', 'mts', 'mjs'].map((ext) => `${fw}.config.${ext}`),
  ),
];
const DIRTY_ANCESTRY =
  'host tmpdir has a .git or framework config above it; the walk cannot reach /';

/**
 * True when no ancestor of `dir` carries a `.git` or a framework config file.
 * The walk-to-filesystem-root cases depend on the host's tmpdir ancestry; on a
 * host where that precondition is false the case is skipped, never faked.
 */
function ancestryIsClean(dir: string): boolean {
  let cur = dirname(resolve(dir));
  for (;;) {
    if (SIGNALS.some((s) => existsSync(join(cur, s)))) return false;
    const parent = dirname(cur);
    if (parent === cur) return true;
    cur = parent;
  }
}

describe('resolveServedRoot for a root that does not exist yet', () => {
  it('falls back to the lexical absolute path', () => {
    const cwd = tmp();
    const root = resolveServedRoot(
      { CANARY_PROJECT_ROOT: 'not-yet/made' },
      cwd,
    );
    expect(root).toBe(resolve(cwd, 'not-yet/made'));
  });
});

describe('detectFrameworkFromConfig', () => {
  it('claims pytest from a pyproject.toml that configures it', () => {
    const root = tmp();
    layout(root, { 'pyproject.toml': '[tool.pytest.ini_options]\n' });
    expect(detectFrameworkFromConfig(root)).toEqual(['pytest', 'config']);
  });

  it('does not claim pytest from a pyproject.toml that never mentions it', () => {
    const root = tmp();
    layout(root, {
      '.git/HEAD': '',
      'pyproject.toml': '[project]\nname="x"\n',
    });
    expect(detectFrameworkFromConfig(root)).toEqual(['unknown', 'unknown']);
  });

  it('keeps walking up past a non-pytest pyproject.toml to a parent config', () => {
    const top = tmp();
    layout(top, {
      '.git/HEAD': '',
      'pytest.ini': '[pytest]\n',
      'pkg/pyproject.toml': '[project]\nname="x"\n',
    });
    expect(detectFrameworkFromConfig(join(top, 'pkg'))).toEqual([
      'pytest',
      'config',
    ]);
  });

  it('treats an unreadable pyproject.toml as no signal', () => {
    // A directory named pyproject.toml exists but cannot be read as text --
    // an uid-independent way to make the read throw (chmod 000 is not, since
    // root reads it anyway).
    const root = tmp();
    mkdirSync(join(root, 'pyproject.toml'));
    mkdirSync(join(root, '.git'));
    expect(detectFrameworkFromConfig(root)).toEqual(['unknown', 'unknown']);
  });

  it('stops at the .git boundary instead of reading a config above it', () => {
    const top = tmp();
    layout(top, { 'vitest.config.ts': '', 'repo/.git/HEAD': '' });
    expect(detectFrameworkFromConfig(join(top, 'repo'))).toEqual([
      'unknown',
      'unknown',
    ]);
  });

  it('returns unknown after walking to the filesystem root', (ctx) => {
    const root = tmp();
    ctx.skip(!ancestryIsClean(root), DIRTY_ANCESTRY);
    expect(detectFrameworkFromConfig(root)).toEqual(['unknown', 'unknown']);
  });
});

describe('projectRootFor', () => {
  it("falls back to the file's own directory when no .git is above it", (ctx) => {
    const root = tmp();
    ctx.skip(!ancestryIsClean(root), DIRTY_ANCESTRY);
    const file = join(root, 'a', 'b', 'mod.ts');
    expect(projectRootFor(file)).toBe(join(root, 'a', 'b'));
  });

  it('returns the nearest ancestor holding .git', () => {
    const root = tmp();
    layout(root, { '.git/HEAD': '' });
    expect(projectRootFor(join(root, 'a', 'b', 'mod.ts'))).toBe(root);
  });
});

/** Extract `file_functions` from a `.py` file holding `src`. */
function pyFunctions(src: string): string[] {
  const p = join(tmp(), 'mod.py');
  writeFileSync(p, src, 'utf-8');
  return extractFileFunctions(p);
}

describe('Python string blanking hides defs inside literals', () => {
  it.each([
    [
      // Read as a closer, the escaped quote would expose `(` as code and the
      // module would look unbalanced (no names at all).
      'an escaped quote does not end the string early',
      'x = "a\\"("\ndef real():\n    pass\n',
      ['real'],
    ],
    [
      'an unterminated single-line string ends at its newline',
      'x = "oops\ndef after():\n    pass\n',
      ['after'],
    ],
    [
      'a closed triple-quoted docstring hides the def inside it',
      '"""\ndef doc_fake():\n"""\ndef real():\n    pass\n',
      ['real'],
    ],
    [
      'an unterminated triple-quoted string runs to end of input',
      'def real():\n    pass\n"""\ndef hidden():\n',
      ['real'],
    ],
    [
      'a lone backslash at end of input is blanked',
      'def real():\n    pass\nx = "tail\\',
      ['real'],
    ],
  ])('%s', (_name, src, expected) => {
    expect(pyFunctions(src)).toEqual(expected);
  });
});

describe('Python bracket balance', () => {
  it.each([
    ['a mismatched closer', 'def f():\n    x = (]\n'],
    ['a closer with nothing open', 'def f():\n    x = )\n'],
  ])('%s makes the module unparseable, so no names', (_name, src) => {
    expect(pyFunctions(src)).toEqual([]);
  });
});

describe('analyzeFileImpl on a path that exists but is not a readable file', () => {
  it('returns no context snippets for a directory', () => {
    const root = tmp();
    mkdirSync(join(root, 'pkg'));
    const result = analyzeFileImpl('pkg', root);
    expect(result['context_snippets']).toEqual([]);
  });
});

describe('containment refuses when the served root itself does not exist', () => {
  it('write_test_file refuses and creates nothing', () => {
    const missingRoot = join(tmp(), 'gone');
    const result = writeTestFileImpl('t.test.ts', 'x', 'vitest', missingRoot);
    expect(result).toEqual({
      error: 'path escapes the project root: t.test.ts',
    });
    expect(existsSync(missingRoot)).toBe(false);
  });

  it('run_tests refuses before spawning a runner', () => {
    const execute = vi.spyOn(CanaryTestExecutor.prototype, 'execute');
    const result = runTestsImpl('t.test.ts', join(tmp(), 'gone'));
    expect(result).toEqual({
      passed: null,
      failed: null,
      skipped: null,
      executed: null,
      errors: null,
      abstained: false,
      abstention_reason: null,
      runner_error: true,
      exit_code: 1,
      error: 'path escapes the project root: t.test.ts',
    });
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('runTestsImpl summary counts (#1939)', () => {
  function run(stdout: string, exitCode = 0, stderr = '') {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValueOnce([
      exitCode,
      stdout,
      stderr,
    ]);
    const root = tmp();
    const result = runTestsImpl(join(root, 'test_a.py'), root);
    expect(result['exit_code']).toBe(exitCode);
    expect(result['output']).toBe(stdout + stderr);
    return result;
  }

  it.each([
    ['1 skipped in 0.02s', 0, 1, '1 skipped'],
    ['=== no tests ran in 0.01s ===', 5, 0, 'no tests'],
    ['=== 3 deselected in 0.03s ===', 5, 0, '3 deselected'],
    ['  2 skipped (50ms)', 0, 2, '2 skipped'],
    ['  2 did not run', 0, 0, '2 did not run'],
    [
      ' Test Files  1 passed (1)\n Tests  2 skipped (2)\n Duration  0.2s',
      0,
      2,
      '2 skipped',
    ],
    [
      'Test Suites: 1 skipped, 1 total\nTests: 2 skipped, 2 total\nTime: 0.3s',
      0,
      2,
      '2 skipped',
    ],
  ] as const)('abstains on %s', (stdout, exit, skipped, reason) => {
    expect(run(stdout, exit)).toMatchObject({
      passed: 0,
      failed: 0,
      skipped,
      executed: 0,
      errors: 0,
      runner_error: false,
      abstained: true,
      abstention_reason: expect.stringContaining(reason),
    });
  });

  it.each([
    '',
    'INFO: 2 passed checks',
    '3 passed\nTraceback\nRuntimeError: boom',
    ' Test Files 1 passed (1)\n Duration 1s',
    '=== 2 warnings in 0.01s ===',
    ' Tests 2 passed (4)',
    'Tests: 2 total',
    'unknown status in 0.02s',
    '1 constructor in 0.01s',
    'Tests 1 unknown (1)',
    '99999999999999999999 passed in 0.1s',
  ])('leaves the counts unknown without a test summary (%s)', (stdout) => {
    expect(run(stdout)).toMatchObject({
      passed: null,
      failed: null,
      skipped: null,
      executed: null,
      errors: null,
      abstained: false,
      abstention_reason: null,
      runner_error: false,
    });
  });

  it('counts tests independently of exit status, ANSI formatting and diagnostic output', () => {
    const output =
      '\u001b[33m=== 2 failed, 3 passed, 1 skipped, 1 xfailed, 1 warning in 0.02s ===\u001b[0m\n';
    expect(run(output, 1, 'an unrelated diagnostic')).toMatchObject({
      passed: 3,
      failed: 2,
      skipped: 1,
      executed: 6,
      errors: 0,
      abstained: false,
      runner_error: false,
    });
    expect(run('', 0, '1 xpassed in 0.01s')).toMatchObject({
      passed: 0,
      executed: 1,
      abstained: false,
    });
  });

  it('recognizes the final Vitest summary and the multi-line Playwright footer', () => {
    const vt =
      ' Tests 0 passed (0)\n Test Files 1 failed (1)\n Tests 1 failed | 3 passed | 1 skipped (5)\n Snapshots 1 passed (1)\n Duration 210ms';
    expect(run(vt, 1)).toMatchObject({
      passed: 3,
      failed: 1,
      skipped: 1,
      executed: 4,
    });
    const pw =
      '  1 failed\n    [chromium] › a.spec.ts:3:1 › breaks\n  1 skipped\n  2 passed (1.5s)\n\nTo open last HTML report run:\n\n  npx playwright show-report\n';
    expect(run(pw, 1)).toMatchObject({
      passed: 2,
      failed: 1,
      skipped: 1,
      executed: 3,
    });
  });

  it('distinguishes collection errors, interruptions and runner failures from abstentions', () => {
    for (const stdout of [
      '=== 1 skipped, 1 error in 0.01s ===',
      '  1 interrupted (200ms)',
    ]) {
      expect(run(stdout, 1)).toMatchObject({
        passed: 0,
        failed: 0,
        errors: 1,
        executed: 0,
        abstained: false,
        runner_error: true,
      });
    }
    expect(
      run(' Test Files  1 failed (1)\n Errors  1 error\n Duration  120ms', 1),
    ).toMatchObject({
      passed: null,
      failed: null,
      executed: null,
      errors: 1,
      runner_error: true,
    });
    expect(run(' Tests  no tests\n Duration  120ms', 1)).toMatchObject({
      executed: 0,
      abstained: false,
      runner_error: true,
    });
    expect(run('collection error', 1)).toMatchObject({
      passed: null,
      executed: null,
      runner_error: true,
      abstained: false,
    });
  });

  it('parses Jest footers and Playwright flaky/did-not-run summaries', () => {
    const jest =
      'Test Suites: 1 failed, 1 total\nTests: 1 failed, 1 skipped, 1 todo, 2 passed, 5 total\nSnapshots: 0 total\nTime: 0.4 s\nRan all test suites.\n';
    expect(run(jest, 1)).toMatchObject({
      passed: 2,
      failed: 1,
      skipped: 2,
      executed: 3,
      errors: 0,
      abstained: false,
      runner_error: false,
    });
    expect(
      run('  1 flaky\n  1 did not run\n  2 passed (1.5s)\n', 0),
    ).toMatchObject({
      passed: 2,
      failed: 0,
      skipped: 0,
      executed: 3,
      errors: 0,
      abstained: false,
      runner_error: false,
    });
  });

  it('parses Vitest combined Errors rows, Vitest zero-test abstentions, and pytest abstention edges', () => {
    expect(
      run(' Tests  1 passed (1)\n Errors  1 error\n Duration  120ms', 1),
    ).toMatchObject({
      passed: 1,
      failed: 0,
      skipped: 0,
      executed: 1,
      errors: 1,
      abstained: false,
      runner_error: true,
    });
    expect(run(' Tests  no tests\n Duration  120ms', 0)).toMatchObject({
      passed: 0,
      failed: 0,
      skipped: 0,
      executed: 0,
      errors: 0,
      abstained: true,
      abstention_reason: '0 tests executed (no tests ran)',
      runner_error: false,
    });
    expect(run('=== 1 skipped, 2 deselected in 0.02s ===', 0)).toMatchObject({
      passed: 0,
      failed: 0,
      skipped: 1,
      executed: 0,
      errors: 0,
      abstained: true,
      abstention_reason: '0 tests executed (1 skipped, 2 deselected)',
      runner_error: false,
    });
    expect(run('1 skipped in 0.02s', 5)).toMatchObject({
      passed: 0,
      failed: 0,
      skipped: 1,
      executed: 0,
      errors: 0,
      abstained: false,
      abstention_reason: null,
      runner_error: true,
    });
  });

  const UNKNOWN_COUNTS = {
    passed: null,
    failed: null,
    skipped: null,
    executed: null,
    errors: null,
    abstained: false,
    abstention_reason: null,
    runner_error: false,
  };

  it('leaves counts unknown when the tail starts inside a Playwright footer', () => {
    const detail =
      '    [chromium] › tests/login.spec.ts:3:1 › ' + 'x'.repeat(60);
    const many = '  400 failed\n' + (detail + '\n').repeat(400);
    const long = detail + 'y'.repeat(1024);
    for (const stdout of [
      many + '  2 passed (15s)\n',
      `  1 failed\n${long}\n  2 passed (1s)\n`,
    ]) {
      expect(run(stdout, 1)).toMatchObject({
        ...UNKNOWN_COUNTS,
        runner_error: true,
      });
    }
    expect(run('', 0, `  1 flaky\n${long}\n  2 skipped\n`)).toMatchObject(
      UNKNOWN_COUNTS,
    );
  });

  it('counts a complete Playwright footer after a cut in earlier log output', () => {
    const log = 'output\n'.repeat(5000);
    expect(run(log + '  2 passed (1s)\n')).toMatchObject({
      passed: 2,
      failed: 0,
      executed: 2,
    });
  });

  it('accepts a 1024-char raw summary line and skips overlong raw lines', () => {
    const summaryLine = '1 passed in 0.01s';
    expect(
      run(`${' '.repeat(1024 - summaryLine.length)}${summaryLine}`),
    ).toMatchObject({
      passed: 1,
      failed: 0,
      executed: 1,
      errors: 0,
      abstained: false,
      runner_error: false,
    });

    const oversize = 'x'.repeat(1050);
    for (const stdout of [
      `${' '.repeat(1025 - summaryLine.length)}${summaryLine}`,
      `${'\u001b[32m'.repeat(210)}${summaryLine}\u001b[0m`,
      `${summaryLine}\n${oversize}`,
      `${summaryLine}\n${' '.repeat(1050)}`,
      ` Tests  1 passed (1)\n Duration  10ms\n${oversize}`,
      `Tests: 1 passed, 1 total\nTime: 0.1s\n${oversize}`,
      `  1 passed (1.5s)\n${oversize}`,
    ]) {
      expect(run(stdout)).toMatchObject(UNKNOWN_COUNTS);
    }
  });

  it.each([
    [
      'pytest',
      '=== 2 passed in 0.02s ===\n',
      0,
      { passed: 2, failed: 0, executed: 2 },
    ],
    [
      'colored Vitest',
      '\u001b[32m Tests  2 passed (2)\u001b[0m\n Duration  12ms\n',
      0,
      { passed: 2, failed: 0, executed: 2 },
    ],
    [
      'Playwright',
      '  1 failed\n    [chromium] › a.spec.ts:3:1 › breaks\n  2 passed (1.5s)\n',
      1,
      { passed: 2, failed: 1, executed: 3 },
    ],
  ] as const)(
    'preserves valid %s summary after an overlong line',
    (_label, tail, exit, expected) => {
      expect(run(`${'x'.repeat(1050)}\n${tail}`, exit)).toMatchObject({
        ...expected,
        errors: 0,
        abstained: false,
        runner_error: false,
      });
    },
  );

  it.each([
    ['Errors across lines', 'Errors\n1 error\n', 1, ''],
    ['Errors split across streams', 'Errors', 1, '1 error'],
    ['pytest across lines', '1\npassed in 0.01s', 0, ''],
    ['Vitest label across lines', 'Tests\n1 passed (1)\nDuration 10ms', 0, ''],
    ['Vitest total across lines', 'Tests 1 passed\n(1)\nDuration 10ms', 0, ''],
    ['Playwright duration across lines', '1 passed\n(1.5s)', 0, ''],
  ] as const)(
    'does not match across lines or streams (%s)',
    (_label, stdout, exit, stderr) => {
      expect(run(stdout, exit, stderr)).toMatchObject({
        ...UNKNOWN_COUNTS,
        runner_error: exit !== 0,
      });
    },
  );

  it.each([
    [
      'discarded summary prefix',
      `1 passed in 0.01s\n${'log line\n'.repeat(4500)}`,
      0,
    ],
    [
      'discarded Errors prefix',
      `Errors 1 error\n${'log line\n'.repeat(4500)}`,
      1,
    ],
    [
      'exact-cut Errors fragment',
      `prefixErrors 1 error\n${'y\n'.repeat(16_376)}z`,
      1,
    ],
    [
      'truncated summary fragment',
      `${'a'.repeat(40_000)}1 passed in 0.01s\n`,
      0,
    ],
    ['truncated Errors fragment', `${'a'.repeat(40_000)}Errors 1 error\n`, 1],
  ] as const)(
    'drops prefixes past the 32KiB tail and truncated fragments (%s)',
    (_label, stdout, exit) => {
      expect(run(stdout, exit)).toMatchObject({
        ...UNKNOWN_COUNTS,
        runner_error: exit !== 0,
      });
    },
  );

  it.each([
    [
      'stdout summary survives huge stderr',
      '1 passed in 0.01s\n',
      0,
      'a'.repeat(40_000),
      { passed: 1, failed: 0, executed: 1, errors: 0, runner_error: false },
    ],
    [
      'colored Vitest Errors after noise in stdout',
      `${'a'.repeat(40_000)}\n Test Files  1 failed (1)\n \u001b[31mErrors  2 errors\u001b[0m\n Duration  120ms\n`,
      1,
      '',
      {
        passed: null,
        failed: null,
        executed: null,
        errors: 2,
        runner_error: true,
      },
    ],
    [
      'Vitest Errors in stderr with huge stdout',
      'a'.repeat(40_000),
      1,
      ' Test Files  1 failed (1)\n Errors  1 error\n Duration  50ms\n',
      {
        passed: null,
        failed: null,
        executed: null,
        errors: 1,
        runner_error: true,
      },
    ],
  ] as const)(
    'bounds streams independently and keeps Vitest Errors rows (%s)',
    (_label, stdout, exit, stderr, expected) => {
      expect(run(stdout, exit, stderr)).toMatchObject(expected);
    },
  );

  it('processes a mocked 100KB log line well under 100ms while preserving full output', () => {
    const LARGE_LOG_CHARS = 100_000;
    const MAX_PARSE_MS = 100;
    const root = tmp();
    const testFile = join(root, 'test_a.py');

    for (const [stdout, expected] of [
      [
        `${' '.repeat(LARGE_LOG_CHARS)}\n1 passed in 0.01s\n`,
        { passed: 1, failed: 0, executed: 1, errors: 0, runner_error: false },
      ],
      [`1${' '.repeat(LARGE_LOG_CHARS)}!`, UNKNOWN_COUNTS],
    ] as const) {
      vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValueOnce([
        0,
        stdout,
        '',
      ]);
      const start = performance.now();
      const result = runTestsImpl(testFile, root);
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(MAX_PARSE_MS);
      expect(result).toMatchObject(expected);
      expect(result['output']).toBe(stdout);
    }
  });
});

describe('findExistingTests path form (#1371)', () => {
  it('keeps a root file whose name starts with ".." project-relative', () => {
    const root = tmp();
    layout(root, {
      '..foo.test.ts': 'it("a", () => {});',
      'tests/bar.test.ts': 'it("b", () => {});',
    });
    // `..foo.test.ts` is a descendant of root, not a parent-directory escape,
    // so it must come back relative like its nested sibling.
    expect(findExistingTests(root, 'vitest')).toEqual([
      '..foo.test.ts',
      join('tests', 'bar.test.ts'),
    ]);
  });
});

describe('containment accepts an in-root name that starts with ".." (#1473)', () => {
  it('writes a root file named "..foo.test.ts"', () => {
    const root = tmp();
    const result = writeTestFileImpl('..foo.test.ts', 'x', 'vitest', root);
    // A leading `..` in a NAME is not a parent-directory segment: the file is
    // a descendant of root and the write must land there.
    expect(result).toEqual({
      written_path: resolve(root, '..foo.test.ts'),
    });
    expect(existsSync(join(root, '..foo.test.ts'))).toBe(true);
  });

  it('still refuses a "../" escape and creates nothing', () => {
    const parent = tmp();
    const root = join(parent, 'root');
    mkdirSync(root);
    const result = writeTestFileImpl('../x.test.ts', 'x', 'vitest', root);
    expect(result).toEqual({
      error: 'path escapes the project root: ../x.test.ts',
    });
    expect(existsSync(join(parent, 'x.test.ts'))).toBe(false);
  });

  it('still refuses an absolute path outside the root', () => {
    const root = tmp();
    const outside = join(tmp(), 'x.test.ts');
    const result = writeTestFileImpl(outside, 'x', 'vitest', root);
    expect(result).toEqual({
      error: `path escapes the project root: ${outside}`,
    });
    expect(existsSync(outside)).toBe(false);
  });
});
