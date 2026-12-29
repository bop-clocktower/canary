/**
 * Tests for the `mcp-server` port (`agent/mcp_server.py`,
 * `tests/unit/test_mcp_server.py` + `tests/unit/test_mcp_tool_registration.py`).
 *
 * Every Python case is preserved. The `_impl` functions are tested directly
 * with the same inputs/outputs the Python tests assert (no live MCP client
 * needed), exactly as the Python suite does. Dependencies the Python tests
 * `patch` (`Scaffolder.scaffold`, `CanaryTestExecutor.execute`,
 * `HarnessMigrator.detect/migrate`) are stubbed here with `vi.spyOn` on the
 * prototype, since the impls instantiate their own collaborators just like the
 * Python originals. The AST-free `file_functions` extraction gets extra
 * byte-exact ordering coverage against the `ast.walk` oracle.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DomainScanner } from '../src/core/domain-scanner.js';
import { CanaryTestExecutor } from '../src/core/executor.js';
import { FrameworkRegistry } from '../src/core/framework-registry.js';
import {
  HarnessMigrator,
  MigrationContext,
  MigrationReport,
} from '../src/core/migrator.js';
import { PatternMatcher } from '../src/core/pattern-matcher.js';
import { Scaffolder } from '../src/core/scaffolder.js';
import {
  analyzeFileImpl,
  analyzeFileTool,
  CANARY_TOOL_NAMES,
  createServer,
  extractFileFunctions,
  initSuiteImpl,
  initSuiteTool,
  listFrameworksImpl,
  listFrameworksTool,
  migrateImpl,
  migrateTool,
  resolveServedRoot,
  runStdio,
  runTestsImpl,
  runTestsTool,
  writeTestFileImpl,
  writeTestFileTool,
} from '../src/mcp-server.js';

/**
 * The served root for analyze_file fixtures. Every fixture lives under
 * os.tmpdir(), which is outside the default root (the server's cwd), so the
 * containment gate would refuse them; these tests are about analysis, not
 * containment (that is mcp-tool-containment.test.ts), so they serve tmpdir.
 */
const TMP_ROOT = tmpdir();

/**
 * The server's own containment root (its `WORKING_DIR`), derived from the same
 * inputs it read at import time -- not `process.cwd()` at call time, which a
 * test (or the runner) may have changed since (#1449).
 */
const SERVED_ROOT = resolveServedRoot(process.env, process.cwd());

const roots: string[] = [];
function mkroot(): string {
  const r = mkdtempSync(join(tmpdir(), 'canary-mcp-'));
  roots.push(r);
  return r;
}
function gitRoot(): string {
  const r = mkroot();
  mkdirSync(join(r, '.git'));
  return r;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (roots.length) {
    const r = roots.pop()!;
    rmSync(r, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// analyzeFileImpl
// ---------------------------------------------------------------------------

describe('analyzeFileImpl', () => {
  it('returns the expected keys when the file exists', () => {
    const root = gitRoot();
    const target = join(root, 'login.ts');
    writeFileSync(target, 'export function login() {}');
    // Mirror the Python mocks so the assertion is about shape, not scanners.
    vi.spyOn(PatternMatcher.prototype, 'scan').mockReturnValue({
      test_count: 0,
      language: '',
      naming_style: '',
      assertion_style: '',
      uses_classes: false,
      uses_fixtures: false,
      uses_describe: false,
      common_imports: ['react'],
      sample_names: [],
    });
    vi.spyOn(DomainScanner.prototype, 'scan').mockReturnValue({
      sourceFiles: 1,
      modules: [],
      components: [],
      functions: ['login'],
      apiRoutes: [],
    });

    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(['playwright', 'vitest', 'pytest', 'k6', 'unknown']).toContain(
      result['framework'],
    );
    expect(result).toHaveProperty('imports');
    expect(result).toHaveProperty('functions');
    expect(result).toHaveProperty('existing_tests');
    expect(result).toHaveProperty('context_snippets');
    expect(result['imports']).toEqual(['react']);
    expect(result['functions']).toEqual(['login']);
  });

  it('returns an error dict when the file does not exist', () => {
    const result = analyzeFileImpl(join(mkroot(), 'foo.ts'), TMP_ROOT);
    expect(result).toHaveProperty('error');
    expect(String(result['error'])).toContain('file not found');
  });

  it('reports framework_source=config from a config file', () => {
    const root = gitRoot();
    writeFileSync(join(root, 'playwright.config.ts'), 'export default {};');
    const target = join(root, 'login.spec.ts');
    writeFileSync(target, "import { test } from '@playwright/test';\n");
    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(result['framework']).toBe('playwright');
    expect(result['framework_source']).toBe('config');
    expect(result['test_type']).toBe('e2e');
  });

  it('wires in #341 environment/persona detection', () => {
    const root = gitRoot();
    writeFileSync(join(root, '.env'), 'BASE_URL=https://app.example.com\n');
    writeFileSync(
      join(root, 'playwright.config.ts'),
      "export default { testDir: './tests/e2e' };\n",
    );
    const target = join(root, 'tests', 'e2e', 'login.spec.ts');
    mkdirSync(join(root, 'tests', 'e2e'), { recursive: true });
    writeFileSync(target, "import { test } from '@playwright/test';\n");
    const result = analyzeFileImpl(target, TMP_ROOT);
    const env = result['environment'] as Record<string, unknown>;
    expect(env['base_url']).toBe('https://app.example.com');
    expect(env['suite_type']).toBe('e2e');
    expect(env['user_level']).toBe('sdet');
  });

  // -------------------------------------------------------------------------
  // #341's missing half: something reads the detected level (#462 personas)
  // -------------------------------------------------------------------------

  /**
   * A project carrying TWO independent `sdet` signals — a project manifest and
   * a test-framework config. Two is the floor, so one of these alone is not
   * enough; see the weak-signal cases below.
   */
  function sdetProject(): string {
    const root = gitRoot();
    writeFileSync(join(root, 'package.json'), '{}\n');
    writeFileSync(join(root, 'playwright.config.ts'), 'export default {};\n');
    const target = join(root, 'login.spec.ts');
    writeFileSync(target, "import { test } from '@playwright/test';\n");
    return target;
  }

  /** A project whose only user-level signal is its manifest. */
  function oneSignalProject(): string {
    const root = gitRoot();
    writeFileSync(join(root, 'package.json'), '{}\n');
    const target = join(root, 'login.spec.ts');
    writeFileSync(target, "import { test } from '@playwright/test';\n");
    return target;
  }

  it('resolves a persona from the detected user level (#462)', () => {
    const result = analyzeFileImpl(sdetProject(), TMP_ROOT);
    const persona = result['persona'] as Record<string, unknown>;
    expect(persona['id']).toBe('sdet');
    expect(persona['source']).toBe('detected');
    expect(persona['depth']).toBe('terse');
    // The reason and signals travel with the verdict: a skill that adapts its
    // output owes the reader an answer to "why did you decide I was that?".
    expect(persona['reason']).toContain('sdet');
    expect(persona['signals']).not.toEqual([]);
  });

  it('leaves the #341 environment block untouched beside it', () => {
    // The persona block is additive. Nothing that read `environment` before
    // has to change.
    const result = analyzeFileImpl(sdetProject(), TMP_ROOT);
    expect(result['environment']).toBeTypeOf('object');
    expect((result['environment'] as Record<string, unknown>)['user_level']);
  });

  it('lets CANARY_PERSONA override the detected level', () => {
    // Inferring an audience wrongly is the failure users resent, so the
    // inference must always be overridable without editing a config file.
    vi.stubEnv('CANARY_PERSONA', 'manual');
    const result = analyzeFileImpl(sdetProject(), TMP_ROOT);
    const persona = result['persona'] as Record<string, unknown>;
    expect(persona['id']).toBe('manual');
    expect(persona['source']).toBe('explicit');
  });

  it('reports an unknown CANARY_PERSONA instead of ignoring it', () => {
    vi.stubEnv('CANARY_PERSONA', 'architect');
    const result = analyzeFileImpl(sdetProject(), TMP_ROOT);
    const persona = result['persona'] as Record<string, unknown>;
    // The detection still applies — a typo is a mistake, not an instruction
    // to discard the signal — but the typo is named.
    expect(persona['id']).toBe('sdet');
    expect(persona['reason']).toContain('architect');
  });

  it('ignores a blank CANARY_PERSONA', () => {
    vi.stubEnv('CANARY_PERSONA', '   ');
    const result = analyzeFileImpl(sdetProject(), TMP_ROOT);
    expect((result['persona'] as Record<string, unknown>)['source']).toBe(
      'detected',
    );
  });

  it('falls back to the explanatory persona with no signal at all', () => {
    // `.yaml` is in neither the code nor the manual suffix set, and a bare
    // git root has no manifest or test config, so the detector fires nothing
    // and returns `unknown`. That must not resolve to an audience nobody
    // claimed — and the fallback must not be the terse one.
    const root = gitRoot();
    const target = join(root, 'fixtures.yaml');
    writeFileSync(target, 'a: 1\n');
    const persona = analyzeFileImpl(target, TMP_ROOT)['persona'] as Record<
      string,
      unknown
    >;
    expect(persona['source']).toBe('fallback');
    expect(persona['depth']).not.toBe('terse');
    expect(persona['reasoning']).toBe(true);
  });

  it('does not resolve sdet from one project signal', () => {
    // The regression this floor exists for. A manifest is one observation, and
    // a manifest plus full confidence used to be enough to declare the reader a
    // senior SDET and strip every explanation out of the output.
    const persona = analyzeFileImpl(oneSignalProject(), TMP_ROOT)[
      'persona'
    ] as Record<string, unknown>;
    expect(persona['source']).toBe('fallback');
    expect(persona['id']).not.toBe('sdet');
    expect(persona['reason']).toContain('independent signal');
  });

  it('does not count the analyzed file as a signal about the user', () => {
    // `analyze_file`'s own argument is the tool's input, not an observation of
    // what the caller happens to be working on, so it must not be one of the
    // two. If it were counted, this project (manifest + the analyzed `.ts`
    // file) would clear the floor and resolve `sdet`.
    const result = analyzeFileImpl(oneSignalProject(), TMP_ROOT);
    const persona = result['persona'] as Record<string, unknown>;
    expect(persona['reason']).toContain('1 independent signal');
    const personaSignals = persona['signals'] as string[];
    expect(
      personaSignals.some((s) => s.startsWith('code/test file open:')),
    ).toBe(false);

    // The analyzed file is still reported in `environment`, whose contract is
    // unchanged — it is only the persona that declines to count it.
    const env = result['environment'] as Record<string, unknown>;
    const envSignals = env['user_level_signals'] as string[];
    expect(envSignals.some((s) => s.startsWith('code/test file open:'))).toBe(
      true,
    );
  });

  it('no longer infers the manual persona from a manual artefact alone', () => {
    // Consequence of the floor, recorded deliberately rather than discovered
    // later: analysing a `.md` file used to resolve `manual` on that one
    // unopposed signal. The only other manual-leaning evidence the detector has
    // is a cwd path hint, so `manual` is now reached by an explicit
    // CANARY_PERSONA rather than guessed at. The fallback is explanatory, so
    // the failure is safe — a manual tester gets `junior`, not `sdet`.
    const root = gitRoot();
    const target = join(root, 'test-plan.md');
    writeFileSync(target, '# plan\n');
    const persona = analyzeFileImpl(target, TMP_ROOT)['persona'] as Record<
      string,
      unknown
    >;
    expect(persona['source']).toBe('fallback');
    expect(persona['depth']).not.toBe('terse');
  });

  it('still resolves manual when it is asked for outright', () => {
    vi.stubEnv('CANARY_PERSONA', 'manual');
    const root = gitRoot();
    const target = join(root, 'test-plan.md');
    writeFileSync(target, '# plan\n');
    const persona = analyzeFileImpl(target, TMP_ROOT)['persona'] as Record<
      string,
      unknown
    >;
    expect(persona['id']).toBe('manual');
    expect(persona['depth']).toBe('guided');
  });

  it('falls back to framework_source=suffix without a config file', () => {
    const root = gitRoot();
    const target = join(root, 'tests', 'test_x.py');
    mkdirSync(join(root, 'tests'));
    writeFileSync(target, 'def test_thing(): pass\n');
    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(result['framework_source']).toBe('suffix');
    expect(result['framework']).toBe('pytest');
  });

  it('extracts top-level and class-level defs from Python', () => {
    const root = gitRoot();
    const target = join(root, 'mod.py');
    writeFileSync(
      target,
      'def foo():\n    pass\n\n' +
        'async def bar():\n    pass\n\n' +
        'class C:\n    def baz(self):\n        pass\n',
    );
    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(new Set(result['file_functions'] as string[])).toEqual(
      new Set(['foo', 'bar', 'baz']),
    );
    // ast.walk BFS order: top-level defs before the class method.
    expect(result['file_functions']).toEqual(['foo', 'bar', 'baz']);
  });

  it('extracts function and const-arrow definitions from TS', () => {
    const root = gitRoot();
    const target = join(root, 'mod.ts');
    writeFileSync(
      target,
      'export function alpha() {}\n' +
        'async function beta() {}\n' +
        'export const gamma = () => {};\n' +
        'const delta = async (x: number) => x;\n',
    );
    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(new Set(result['file_functions'] as string[])).toEqual(
      new Set(['alpha', 'beta', 'gamma', 'delta']),
    );
    // Functions first (source order), then const-arrows (source order).
    expect(result['file_functions']).toEqual([
      'alpha',
      'beta',
      'gamma',
      'delta',
    ]);
  });

  it('returns relative paths to discovered existing tests', () => {
    const root = gitRoot();
    mkdirSync(join(root, 'tests'));
    writeFileSync(join(root, 'tests', 'test_one.py'), 'def test_a(): pass');
    writeFileSync(join(root, 'tests', 'test_two.py'), 'def test_b(): pass');
    const target = join(root, 'src', 'thing.py');
    mkdirSync(join(root, 'src'));
    writeFileSync(target, 'def thing(): pass');
    const result = analyzeFileImpl(target, TMP_ROOT);
    const existing = result['existing_tests'] as string[];
    expect(existing).toHaveLength(2);
    expect(existing.every((p) => p.includes('test_'))).toBe(true);
  });

  it('returns empty context_snippets for an empty file', () => {
    const root = gitRoot();
    const target = join(root, 'empty.ts');
    writeFileSync(target, '');
    const result = analyzeFileImpl(target, TMP_ROOT);
    expect(result['context_snippets']).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// extractFileFunctions - AST-free extraction edge cases
// ---------------------------------------------------------------------------

describe('extractFileFunctions', () => {
  it('reproduces ast.walk order for nested then top-level defs', () => {
    const root = mkroot();
    const p = join(root, 'nested.py');
    writeFileSync(
      p,
      'def a():\n    def a_inner():\n        pass\ndef b():\n    pass\n',
    );
    // BFS: both top-level defs before the nested one.
    expect(extractFileFunctions(p)).toEqual(['a', 'b', 'a_inner']);
  });

  it('ignores a def that appears inside a docstring', () => {
    const root = mkroot();
    const p = join(root, 'doc.py');
    writeFileSync(
      p,
      '"""\ndef fake_in_docstring():\n    pass\n"""\ndef real():\n    pass\n',
    );
    expect(extractFileFunctions(p)).toEqual(['real']);
  });

  it('ignores a def in a trailing comment', () => {
    const root = mkroot();
    const p = join(root, 'cmt.py');
    writeFileSync(p, 'x = 1  # def not_a_func():\ndef actual():\n    pass\n');
    expect(extractFileFunctions(p)).toEqual(['actual']);
  });

  it('dedupes repeated names preserving first occurrence', () => {
    const root = mkroot();
    const p = join(root, 'dupe.py');
    writeFileSync(p, 'def dup():\n    pass\ndef dup():\n    pass\n');
    expect(extractFileFunctions(p)).toEqual(['dup']);
  });

  it('returns an empty list for an unknown extension', () => {
    const root = mkroot();
    const p = join(root, 'notes.txt');
    writeFileSync(p, 'def foo(): pass');
    expect(extractFileFunctions(p)).toEqual([]);
  });

  it('returns an empty list for a missing file', () => {
    expect(extractFileFunctions('/does/not/exist.py')).toEqual([]);
  });

  // Regression (adversarial review #1): a syntactically-invalid Python file
  // (unclosed paren, a common mid-edit state) is unparseable, so Python's
  // ast.parse raises SyntaxError and _extract_file_functions returns []. The
  // bracket-balance gate reproduces that instead of emitting best-effort names.
  it('returns [] for an unparseable Python file (unbalanced brackets)', () => {
    const root = mkroot();
    const p = join(root, 'broken.py');
    writeFileSync(p, 'def ok():\n    pass\ndef broken(:\n    pass\n');
    expect(extractFileFunctions(p)).toEqual([]);
  });

  // Regression (adversarial review #3): a backslash-continued def header is one
  // logical line in Python; join it so the name is still extracted.
  it('extracts a name from a backslash-continued def header', () => {
    const root = mkroot();
    const p = join(root, 'cont.py');
    writeFileSync(p, 'def \\\nfoo():\n    pass\n');
    expect(extractFileFunctions(p)).toEqual(['foo']);
  });
});

// ---------------------------------------------------------------------------
// listFrameworksImpl
// ---------------------------------------------------------------------------

describe('listFrameworksImpl', () => {
  it('surfaces exactly the registry framework names', () => {
    const result = listFrameworksImpl();
    const names = new Set(result['frameworks'] as string[]);
    const expected = new Set(
      new FrameworkRegistry().getAllFrameworks().map((f) => f.name),
    );
    expect(names).toEqual(expected);
    // Core four must always be present.
    for (const core of ['playwright', 'vitest', 'pytest', 'k6']) {
      expect(names.has(core)).toBe(true);
    }
    expect(result).toHaveProperty('details');
  });
});

// ---------------------------------------------------------------------------
// writeTestFileImpl
// ---------------------------------------------------------------------------

describe('writeTestFileImpl', () => {
  it('creates parent dirs and writes file, returning written_path', () => {
    const root = mkroot();
    const deep = join(root, 'nested', 'dir', 'my_test.spec.ts');
    const result = writeTestFileImpl(
      deep,
      '// test content',
      'playwright',
      root,
    );
    expect(result['written_path']).toBe(deep);
    expect(existsSync(deep)).toBe(true);
    expect(readFileSync(deep, 'utf-8')).toBe('// test content');
  });

  it('infers a .spec.ts extension for playwright when none is given', () => {
    const root = mkroot();
    const noExt = join(root, 'my_test');
    const result = writeTestFileImpl(noExt, 'content', 'playwright', root);
    expect(String(result['written_path']).endsWith('.spec.ts')).toBe(true);
  });

  it('infers a .py extension for pytest', () => {
    const root = mkroot();
    const result = writeTestFileImpl(
      join(root, 'my_test'),
      'x',
      'pytest',
      root,
    );
    expect(String(result['written_path']).endsWith('.py')).toBe(true);
  });

  it('falls back to .ts for an unknown framework', () => {
    const root = mkroot();
    const result = writeTestFileImpl(
      join(root, 'my_test'),
      'x',
      'mystery',
      root,
    );
    expect(String(result['written_path']).endsWith('.ts')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Path containment (CWE-22): the MCP tool surface is a trust boundary, so a
// tool argument is untrusted input. Each case below asserts the ESCAPE IS
// REJECTED and that nothing was written or executed -- asserting only that a
// normal path still works would not distinguish a real guard from no guard.
// The symlinked-parent case is the one a textual `..`-and-absolute check
// cannot see, so it is the case a containment guard must be proven against.
// ---------------------------------------------------------------------------

describe('writeTestFileImpl path containment', () => {
  it('rejects an absolute path outside the root and writes nothing', () => {
    const root = mkroot();
    const outside = join(mkroot(), 'pwned.spec.ts');
    const result = writeTestFileImpl(outside, 'x', 'playwright', root);
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('written_path');
    expect(existsSync(outside)).toBe(false);
  });

  it('rejects a `..` climb out of the root and writes nothing', () => {
    const root = mkroot();
    const sibling = mkroot();
    // Climb out of `root` and back down into a sibling temp dir, so the escape
    // target is still cleaned up if the guard ever regresses and lets it land.
    const escaped = join(root, '..', basename(sibling), 'climbed.spec.ts');
    const result = writeTestFileImpl(escaped, 'x', 'playwright', root);
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('written_path');
    expect(existsSync(resolve(escaped))).toBe(false);
  });

  it('rejects a path whose PARENT IS A SYMLINK pointing outside the root', () => {
    const root = mkroot();
    const elsewhere = mkroot();
    // `<root>/link` -> `<elsewhere>`: every path segment is textually inside
    // `root`, so a `..`-and-absolute check passes it. Only symlink resolution
    // sees that the write lands in `elsewhere`.
    symlinkSync(elsewhere, join(root, 'link'), 'dir');
    const viaLink = join(root, 'link', 'pwned.spec.ts');
    const result = writeTestFileImpl(viaLink, 'x', 'playwright', root);
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('written_path');
    expect(existsSync(join(elsewhere, 'pwned.spec.ts'))).toBe(false);
  });

  it('rejects an escape that only appears after the extension is inferred', () => {
    const root = mkroot();
    const elsewhere = mkroot();
    symlinkSync(elsewhere, join(root, 'link'), 'dir');
    // No suffix, so the impl appends `.spec.ts` before writing; the guard has
    // to run on the FINAL path, not the one the caller passed.
    const result = writeTestFileImpl(
      join(root, 'link', 'pwned'),
      'x',
      'playwright',
      root,
    );
    expect(result).toHaveProperty('error');
    expect(existsSync(join(elsewhere, 'pwned.spec.ts'))).toBe(false);
  });

  // bug-fleet A1: the guard resolves a RELATIVE path against `root`, so the
  // path it approves must be the path that gets written.
  it('writes a relative path under the root it was checked against', () => {
    const root = mkroot();
    const relDir = `rel-containment-${randomUUID()}`;
    try {
      writeTestFileImpl(join(relDir, 'a.spec.ts'), 'x', 'playwright', root);
      expect(existsSync(resolve(relDir))).toBe(false);
    } finally {
      rmSync(resolve(relDir), { recursive: true, force: true });
    }
  });

  it('still writes a legitimate path inside the root', () => {
    const root = mkroot();
    const inside = join(root, 'tests', 'ok.spec.ts');
    const result = writeTestFileImpl(inside, 'ok', 'playwright', root);
    expect(result['written_path']).toBe(inside);
    expect(readFileSync(inside, 'utf-8')).toBe('ok');
  });
});

describe('runTestsImpl path containment', () => {
  const REFUSED_COUNTS = {
    passed: null,
    failed: null,
    skipped: null,
    executed: null,
    errors: null,
    abstained: false,
    abstention_reason: null,
    runner_error: true,
    exit_code: 1,
  };

  it('rejects an absolute path outside the root without executing', () => {
    const root = mkroot();
    const spy = vi
      .spyOn(CanaryTestExecutor.prototype, 'execute')
      .mockReturnValue([0, '1 passed', '']);
    const result = runTestsImpl(join(mkroot(), 'evil.py'), root);
    expect(result).toMatchObject(REFUSED_COUNTS);
    expect(result).toHaveProperty('error');
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects a `..` climb without executing', () => {
    const root = mkroot();
    const spy = vi
      .spyOn(CanaryTestExecutor.prototype, 'execute')
      .mockReturnValue([0, '1 passed', '']);
    const result = runTestsImpl(join(root, '..', 'evil.py'), root);
    expect(result).toMatchObject(REFUSED_COUNTS);
    expect(result).toHaveProperty('error');
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects a SYMLINKED PARENT pointing outside the root without executing', () => {
    const root = mkroot();
    const elsewhere = mkroot();
    symlinkSync(elsewhere, join(root, 'link'), 'dir');
    writeFileSync(join(elsewhere, 'evil.py'), 'x', 'utf-8');
    const spy = vi
      .spyOn(CanaryTestExecutor.prototype, 'execute')
      .mockReturnValue([0, '1 passed', '']);
    const result = runTestsImpl(join(root, 'link', 'evil.py'), root);
    expect(result).toMatchObject(REFUSED_COUNTS);
    expect(result).toHaveProperty('error');
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects an option-shaped argument with unmeasured runner_error counts', () => {
    const root = mkroot();
    const spy = vi
      .spyOn(CanaryTestExecutor.prototype, 'execute')
      .mockReturnValue([0, '1 passed', '']);
    const result = runTestsImpl('--config=evil.js', root);
    expect(result).toMatchObject(REFUSED_COUNTS);
    expect(String(result['error'])).toContain('option');
    expect(spy).not.toHaveBeenCalled();
  });

  it('still executes a legitimate path inside the root', () => {
    const root = mkroot();
    const inside = join(root, 'test_ok.py');
    writeFileSync(inside, 'x', 'utf-8');
    const spy = vi
      .spyOn(CanaryTestExecutor.prototype, 'execute')
      .mockReturnValue([0, '1 passed in 0.01s', '']);
    const result = runTestsImpl(inside, root);
    expect(result['exit_code']).toBe(0);
    expect(spy).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// runTestsImpl
// ---------------------------------------------------------------------------

describe('runTestsImpl', () => {
  it('returns exit_code=0 and a positive passed count on success', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValue([
      0,
      '1 passed in 0.01s',
      '',
    ]);
    const root = mkroot();
    const result = runTestsImpl(join(root, 'test_ok.py'), root);
    expect(result['exit_code']).toBe(0);
    expect(result['failed']).toBe(0);
    expect(result['passed'] as number).toBeGreaterThan(0);
  });

  it('returns exit_code=1 without raising on failure', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValue([
      1,
      '',
      'AssertionError',
    ]);
    const root = mkroot();
    const result = runTestsImpl(join(root, 'test_bad.py'), root);
    expect(result['exit_code']).toBe(1);
    expect(result['failed']).toBeNull();
    expect(result['runner_error']).toBe(true);
  });

  it('converts an executor exception into a degraded result', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockImplementation(() => {
      throw new Error('boom');
    });
    const root = mkroot();
    const result = runTestsImpl(join(root, 'test_x.spec.ts'), root);
    expect(result).toMatchObject({
      passed: null,
      failed: null,
      runner_error: true,
      executed: null,
      output: 'boom',
      exit_code: 1,
    });
  });

  it('renders a non-Error throw via String()', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockImplementation(() => {
      throw 'stringy';
    });
    const root = mkroot();
    const result = runTestsImpl(join(root, 'test_x.spec.ts'), root);
    expect(result['output']).toBe('stringy');
    expect(result['exit_code']).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// initSuiteImpl
// ---------------------------------------------------------------------------

describe('initSuiteImpl', () => {
  it('returns the framework and the created scaffold items', () => {
    vi.spyOn(Scaffolder.prototype, 'scaffold').mockReturnValue({
      created_files: ['playwright.config.ts'],
      created_dirs: ['tests/e2e'],
      skipped_files: [],
    });
    const root = mkroot();
    const result = initSuiteImpl('playwright', root, root);
    expect(result['framework']).toBe('playwright');
    expect(result['status']).toBe('scaffolded');
    expect(result['files_created']).toEqual([
      'playwright.config.ts',
      'tests/e2e',
    ]);
  });

  it('surfaces guidance on the unsupported degrade path', () => {
    const root = mkroot();
    // schemathesis is a real registry framework with no scaffold template.
    const result = initSuiteImpl('schemathesis', root, root);
    expect(result['status']).toBe('unsupported');
    expect(result['guidance']).toBeTruthy();
    expect(String(result['execution_command'])).toContain('schemathesis');
  });
});

// ---------------------------------------------------------------------------
// migrateImpl
// ---------------------------------------------------------------------------

function ctx(
  isHarness: boolean,
  notTestReason: string | null = null,
): MigrationContext {
  return new MigrationContext({
    project_root: '/dir',
    is_harness_project: isHarness,
    not_test_project_reason: notTestReason,
  });
}

describe('migrateImpl', () => {
  it('dry-run returns a plan with dry_run=true and no files_created', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(ctx(true));
    vi.spyOn(HarnessMigrator.prototype, 'migrate').mockReturnValue(
      new MigrationReport({
        framework: 'playwright',
        shape: 'e2e-ui',
        dry_run: true,
        manual_followups: ['Remove harness.config.json'],
      }),
    );
    const result = migrateImpl('', false, mkroot());
    expect(result['dry_run']).toBe(true);
    expect(result['files_created']).toEqual([]);
    expect(result['manual_followups']).toEqual(['Remove harness.config.json']);
  });

  it('apply=true returns dry_run=false and populated files_created', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(ctx(true));
    vi.spyOn(HarnessMigrator.prototype, 'migrate').mockReturnValue(
      new MigrationReport({
        framework: 'playwright',
        shape: 'e2e-ui',
        dry_run: false,
        created_files: ['playwright.config.ts'],
        created_dirs: ['tests/e2e'],
        skipped_configs: [],
        manual_followups: [],
      }),
    );
    const result = migrateImpl('', true, mkroot());
    expect(result['dry_run']).toBe(false);
    expect(result['files_created']).toEqual([
      'playwright.config.ts',
      'tests/e2e',
    ]);
  });

  it('returns an error dict when no harness markers are found', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(ctx(false));
    const result = migrateImpl('', false, mkroot());
    expect(result).toHaveProperty('error');
    expect(String(result['error'])).toContain('no harness.config.json');
  });

  it('surfaces the not-a-test-project reason when present', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(
      ctx(false, 'skills overlay, not a test project'),
    );
    const result = migrateImpl('', false, mkroot());
    expect(result['error']).toBe('skills overlay, not a test project');
  });
});

// ---------------------------------------------------------------------------
// Tool registration + wrapper delegation (test_mcp_tool_registration.py)
// ---------------------------------------------------------------------------

const HARNESS_TOOL_NAMES = new Set([
  'run_ci_checks',
  'acceptance_eval',
  'outcome_eval',
  'review_changes',
  'run_skill',
  'search_skills',
  'manage_roadmap',
  'detect_drift',
  'code_search',
  'ask_graph',
  'run_security_scan',
  'check_docs',
]);

describe('tool registration', () => {
  it('registers exactly the six canary tools', () => {
    expect(new Set(CANARY_TOOL_NAMES)).toEqual(
      new Set([
        'canary__analyze_file',
        'canary__write_test_file',
        'canary__run_tests',
        'canary__init_suite',
        'canary__list_frameworks',
        'canary__migrate',
      ]),
    );
  });

  it('gives every tool the load-bearing canary__ prefix', () => {
    for (const name of CANARY_TOOL_NAMES) {
      expect(name.startsWith('canary__')).toBe(true);
    }
  });

  it('never collides with a bare harness tool name', () => {
    for (const name of CANARY_TOOL_NAMES) {
      expect(HARNESS_TOOL_NAMES.has(name)).toBe(false);
    }
  });

  it('builds an McpServer without throwing', () => {
    const server = createServer();
    expect(server).toBeInstanceOf(McpServer);
  });

  it('names the shipped framework registry path in list_frameworks', () => {
    const server = createServer() as unknown as {
      _registeredTools: Record<string, { description?: string }>;
    };
    const desc =
      server._registeredTools['canary__list_frameworks']!.description;
    expect(desc).toBe(
      "Return all frameworks in Canary's bundled registry (data/frameworks/registry.json).",
    );
    expect(desc).not.toContain('agent/');
  });
});

describe('tool wrappers delegate to their impls', () => {
  it('analyze wrapper JSON-wraps the impl error dict', () => {
    const out = analyzeFileTool({ file_path: 'canary-does-not-exist.ts' });
    expect(out.content[0]!.type).toBe('text');
    const parsed = JSON.parse(out.content[0]!.text);
    expect(parsed.error).toContain('file not found');
  });

  function writeViaWrapper(): unknown {
    // The wrapper uses the server's own WORKING_DIR as the containment root,
    // so the target has to be inside it.
    const root = mkdtempSync(join(SERVED_ROOT, 'canary-wrapper-'));
    roots.push(root);
    const out = writeTestFileTool({
      file_path: join(root, 'x'),
      content: 'body',
      framework: 'pytest',
    });
    return JSON.parse(out.content[0]!.text).written_path;
  }

  it('write wrapper forwards all three args', () => {
    expect(String(writeViaWrapper()).endsWith('.py')).toBe(true);
  });

  // #1449: the fixture must not depend on where vitest was started. Run it
  // from an unrelated directory: it still passes and leaves nothing there.
  it('write wrapper test is independent of the cwd it runs from', () => {
    const away = mkroot();
    const home = process.cwd();
    let written: unknown;
    try {
      process.chdir(away);
      written = writeViaWrapper();
    } finally {
      process.chdir(home);
    }
    expect(String(written).endsWith('.py')).toBe(true);
    expect(readdirSync(away)).toEqual([]);
  });

  it('run wrapper wraps the impl result', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValue([
      0,
      '2 passed',
      '',
    ]);
    const parsed = JSON.parse(
      runTestsTool({ test_file: join(SERVED_ROOT, 't', 'x.py') }).content[0]!
        .text,
    );
    expect(parsed.exit_code).toBe(0);
  });

  it('init wrapper wraps the scaffold result', () => {
    vi.spyOn(Scaffolder.prototype, 'scaffold').mockReturnValue({
      created_files: ['pytest.ini'],
      created_dirs: ['tests'],
      skipped_files: [],
    });
    const parsed = JSON.parse(
      initSuiteTool({ framework: 'pytest', target_dir: '' }).content[0]!.text,
    );
    expect(parsed.framework).toBe('pytest');
    expect(parsed.files_created).toEqual(['pytest.ini', 'tests']);
  });

  it('list wrapper wraps the registry names', () => {
    const parsed = JSON.parse(listFrameworksTool().content[0]!.text);
    expect(parsed.frameworks).toContain('playwright');
  });

  it('migrate wrapper forwards target_dir and apply', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(ctx(false));
    const parsed = JSON.parse(
      migrateTool({ target_dir: '', apply: true }).content[0]!.text,
    );
    expect(parsed.error).toContain('no harness.config.json');
  });
});

describe('runStdio', () => {
  it('connects the server over a stdio transport', async () => {
    const connect = vi
      .spyOn(McpServer.prototype, 'connect')
      .mockResolvedValue(undefined);
    await runStdio();
    expect(connect).toHaveBeenCalledOnce();
  });
});
