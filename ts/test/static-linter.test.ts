import { afterEach, describe, expect, it } from 'vitest';

import {
  StaticLinter,
  UnsupportedTestFileError,
  enumerateTests,
  formatFinding,
  frameworkForPath,
  type LintFinding,
} from '../src/core/static-linter.js';
import { blankStringContent } from '../src/core/string-literals.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';
import { PatternHealer } from '../src/core/pattern-healer.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

function lint(
  name: string,
  content: string,
  framework?: string,
): LintFinding[] {
  project = makeProject({ [name]: content });
  return new StaticLinter().lint(`${project.root}/${name}`, framework);
}

function rules(findings: LintFinding[]): string[] {
  return findings.map((f) => f.rule);
}

describe('frameworkForPath', () => {
  // The abstention contract this function's own doc comment promises: an
  // unknown extension must return null so the caller abstains. A guessed
  // framework here is indistinguishable from a clean result downstream —
  // the false-green shape the guardian exists to prevent.
  it('returns null for an extension no ruleset can parse', () => {
    expect(frameworkForPath('/repo/notes.md')).toBeNull();
    expect(frameworkForPath('/repo/data.json')).toBeNull();
    expect(frameworkForPath('/repo/Makefile')).toBeNull();
  });

  it('resolves the framework by extension when it can', () => {
    expect(frameworkForPath('/repo/test_api.py')).toBe('pytest');
    expect(frameworkForPath('/repo/a.spec.ts')).toBe('vitest');
    expect(frameworkForPath('/repo/b.test.js')).toBe('vitest');
    // #1180: React/JSX component tests are read too.
    expect(frameworkForPath('/repo/Button.test.tsx')).toBe('vitest');
    expect(frameworkForPath('/repo/Button.test.jsx')).toBe('vitest');
  });

  it('prefers playwright when the basename says so', () => {
    expect(frameworkForPath('/repo/playwright.config.ts')).toBe('playwright');
  });

  it('returns a framework name, never a boolean', () => {
    // Guards the rename's intent: the old name `lintableFramework` read as a
    // predicate, inviting `if (lintableFramework(p))`. A caller must be able
    // to distinguish "no ruleset" (null) from a resolved name.
    const resolved = frameworkForPath('/repo/a.spec.ts');
    expect(typeof resolved).toBe('string');
    expect(frameworkForPath('/repo/notes.md')).not.toBe(false);
  });
});

describe('StaticLinter', () => {
  it('flags all four flakiness patterns and skips comments', () => {
    const findings = lint(
      'a.spec.ts',
      [
        '// page.waitForTimeout(999) in a comment is ignored',
        'page.waitForTimeout(999);',
        'setTimeout(fn, 100);',
        'const r = Math.random();',
        'const t = Date.now();',
      ].join('\n'),
    );
    expect(rules(findings)).toEqual(
      expect.arrayContaining([
        'FLAKE-001',
        'FLAKE-002',
        'FLAKE-003',
        'FLAKE-004',
      ]),
    );
  });

  it('does not flag setTimeout when waitFor is on the same line', () => {
    const findings = lint('b.spec.ts', 'setTimeout(() => waitFor(x), 10);');
    expect(rules(findings)).not.toContain('FLAKE-002');
  });

  // #1088: `test.setTimeout(ms)` is Playwright's per-test time BUDGET, not a
  // timer that could have a corresponding waitFor. FLAKE-002 is `critical` on a
  // commonly-blocking gate, so the false positive failed builds on correct code
  // and its suggestion ("wrap in page.waitForFunction()") is incoherent advice
  // for a budget. The exclusion is receiver-specific on purpose: a genuine
  // `window.setTimeout(...)` sleep MUST still fire.
  describe('FLAKE-002 distinguishes a timeout budget from a timer', () => {
    const budgets = [
      'test.setTimeout(120000);',
      '    test.setTimeout(120_000);',
      'test . setTimeout(5000);',
    ];
    for (const line of budgets) {
      it(`does not flag ${line.trim()}`, () => {
        expect(rules(lint('budget.spec.ts', line))).not.toContain('FLAKE-002');
      });
    }

    const timers = [
      'setTimeout(fn, 100);',
      'window.setTimeout(fn, 100);',
      'globalThis.setTimeout(fn, 100);',
      'ctx.setTimeout(fn, 100);',
    ];
    for (const line of timers) {
      it(`still flags ${line.trim()}`, () => {
        expect(rules(lint('timer.spec.ts', line))).toContain('FLAKE-002');
      });
    }
  });

  // The proof-first pilot: two awaited timers in Vitest unit tests were called
  // critical, with advice to use a Playwright call that is not there.
  describe('FLAKE-002 in a unit test', () => {
    const UNIT = "import { it, expect } from 'vitest';\n";
    const BROWSER = "import { test } from '@playwright/test';\n";
    const flake = (source: string) =>
      lint('t.test.ts', source).filter((f) => f.rule === 'FLAKE-002');

    const awaited = [
      'await new Promise(r => setTimeout(r, 0));',
      'await new Promise((resolve) => setTimeout(resolve, 5));',
      'await new Promise<void>((r) => window.setTimeout(r, 5));',
      'await new Promise((r) => { setTimeout(r, 5); });',
      'await new Promise((r) => {\n  setTimeout(r, 5);\n});',
    ];
    it.each(awaited)('does not flag the awaited timer %j', (line) => {
      expect(flake(UNIT + line)).toEqual([]);
    });

    it.each(awaited)('still flags %j in a browser test', (line) => {
      expect(flake(BROWSER + line)).toHaveLength(1);
    });

    it.each([
      [
        'a page fixture',
        "import { test } from './fixtures';\ntest('x', async ({ page }) => {\n",
      ],
      ['a cypress global', "cy.visit('/');\n"],
    ])('reads %s as a browser test', (_, head) => {
      expect(flake(head + awaited[0])).toHaveLength(1);
    });

    it.each([
      'setTimeout(done, 50);',
      'new Promise((r) => setTimeout(r, 5));',
      'await new Promise((r) => setTimeout(r, 5)); setTimeout(fn, 5);',
      'await new Promise((r) => {\n  setTimeout(r, 5); setTimeout(fn, 5);\n});',
      'await save();\nsetTimeout(fn, 5);',
    ])('still flags the timer nothing awaits in %j', (line) => {
      expect(flake(UNIT + line)).toHaveLength(1);
    });

    it('gives advice that fits the test it is on', () => {
      expect(
        flake(`${UNIT}setTimeout(done, 50);`)[0]!.suggestion,
      ).not.toContain('page.');
      expect(flake(`${BROWSER}setTimeout(done, 50);`)[0]!.suggestion).toContain(
        'page.waitForFunction()',
      );
    });

    it('flake-check agrees with review-test', () => {
      expect(lint('agree.test.ts', UNIT + awaited[1])).toEqual([]);
      const path = `${project!.root}/agree.test.ts`;
      expect(new StaticLinter().flakeCheck(path)).toEqual([]);
    });
  });

  it('flags brittle selectors (class, id, xpath) on locator calls', () => {
    expect(rules(lint('c.spec.ts', "page.locator('.btn').click();"))).toContain(
      'LINT-001',
    );
    expect(rules(lint('d.spec.ts', "page.locator('#id');"))).toContain(
      'LINT-002',
    );
    expect(rules(lint('e.spec.ts', "page.locator('//div[@id]');"))).toContain(
      'LINT-003',
    );
  });

  it('flags a Playwright action without await', () => {
    expect(rules(lint('f.spec.ts', "page.click('x');"))).toContain('LINT-004');
    expect(rules(lint('g.spec.ts', "await page.click('x');"))).not.toContain(
      'LINT-004',
    );
  });

  // LINT-005 is scoped to TIMING values. Dogfooding measured it at 0-for-157
  // actionable on real test code: "extract the magic number" is a
  // production-code principle that inverts in a test, where the literal IS the
  // specification -- `expect(len).toBe(2048)` states the contract that
  // `expect(len).toBe(MAX)` hides. Since this linter only ever reads test
  // files, the unscoped rule was misapplied across its entire domain.
  describe('LINT-005 is scoped to timing values', () => {
    const timing = [
      'setTimeout(fn, 5000);',
      'await page.waitForTimeout(3000);',
      'const opts = { retryDelay: 250 };',
      'const cfg = { timeout: 4321 };',
      'await sleep(1500);',
      'const t = { interval: 750 };',
    ];
    for (const line of timing) {
      it(`flags a timing value: ${line.trim()}`, () => {
        expect(rules(lint('t.spec.ts', line))).toContain('LINT-005');
      });
    }

    const testData = [
      "expect(index['a.py']).toEqual({ 13: 2 });",
      "const ck = loadData({ mcp_servers: ['a'.repeat(129)] });",
      'const ck = loadData({ field: 123 });',
      'const run = { duration_s: 1.5 };',
      'const rows = Array.from({ length: 20 });',
    ];
    for (const line of testData) {
      it(`ignores test data: ${line.trim().slice(0, 42)}`, () => {
        expect(rules(lint('d.spec.ts', line))).not.toContain('LINT-005');
      });
    }

    // #2128: a title in backticks is as much text as one in quotes.
    it.each([
      ['a title', 'test(`reader (#6535): a throttle on page ${at + 1}`, f);'],
      ['a title over lines', 'test(`reader:\n  timeout #6535 on ${at}`, f);'],
      ['its first line', 'test(`timeout #6535\n  on ${at}`, f);'],
    ])('ignores a number in %s in backticks', (_name, code) => {
      expect(rules(lint('title.spec.ts', code))).not.toContain('LINT-005');
    });

    it.each([
      ['an interpolation', 'f(`${sleep(750)}`);'],
      ['code between two templates', 'f(`a\nb`, { timeout: 750 }, `c\nd`);'],
      ['a trailing comment', 'f(); // timeout 750'],
    ])('still flags a timing value in %s', (_name, code) => {
      expect(rules(lint('value.spec.ts', code))).toContain('LINT-005');
    });

    it('still honours the small-number and HTTP-status allowlists', () => {
      expect(
        rules(lint('i.spec.ts', 'const t = { timeout: 200 };')),
      ).not.toContain('LINT-005');
      expect(rules(lint('j.spec.ts', 'setTimeout(fn, 5);'))).not.toContain(
        'LINT-005',
      );
    });
  });

  it('flags a real timing value but allows small/HTTP-status numbers', () => {
    expect(rules(lint('h.spec.ts', 'const x = { timeout: 42 };'))).toContain(
      'LINT-005',
    );
    expect(rules(lint('i.spec.ts', 'const s = 200;'))).not.toContain(
      'LINT-005',
    );
    expect(rules(lint('j.spec.ts', 'const n = 5;'))).not.toContain('LINT-005');
    expect(rules(lint('k.spec.ts', 'const h = 100;'))).not.toContain(
      'LINT-005',
    );
  });

  it('detects assertion-free JS tests and passes ones with expect()', () => {
    expect(
      rules(lint('l.spec.ts', "test('x', () => { const a = 1; });")),
    ).toContain('LINT-006');
    expect(
      rules(lint('m.spec.ts', "test('y', () => { expect(1).toBe(1); });")),
    ).not.toContain('LINT-006');
  });

  // Third dogfood finding, same family as #499 on the skills side: the FLAKE
  // rules and the missing-await rule matched the RAW line, so a pattern sitting
  // inside a string literal -- i.e. test DATA -- was reported as real code.
  // Canary's own linter tests are the worst case, since they necessarily carry
  // the bad patterns as fixture strings. `scanMagicNumbers` already stripped
  // strings; these scanners never did.
  describe('code rules do not match inside string literals', () => {
    const dataLines: Array<[string, string]> = [
      ["const src = 'const t = Date.now();';", 'FLAKE-004'],
      ["heal(pyFile('import time\\ntime.sleep(2)\\n'));", 'FLAKE-001'],
      ["const src = 'setTimeout(fn, 100);';", 'FLAKE-002'],
      ["const src = 'const r = Math.random();';", 'FLAKE-003'],
      ['const src = "page.click(\'#x\');";', 'LINT-004'],
    ];
    for (const [line, rule] of dataLines) {
      it(`${rule} ignores the pattern inside a string`, () => {
        expect(rules(lint('d.spec.ts', line))).not.toContain(rule);
      });
    }

    const codeLines: Array<[string, string]> = [
      ['const t = Date.now();', 'FLAKE-004'],
      ['await page.waitForTimeout(2000);', 'FLAKE-001'],
      ['setTimeout(fn, 100);', 'FLAKE-002'],
      ['const r = Math.random();', 'FLAKE-003'],
      ["page.click('#x');", 'LINT-004'],
    ];
    for (const [line, rule] of codeLines) {
      it(`${rule} still fires on real code`, () => {
        expect(rules(lint('c.spec.ts', line))).toContain(rule);
      });
    }

    it('selector rules are NOT string-stripped -- their match IS the quotes', () => {
      // LINT-001/002/003 deliberately look inside quotes: the selector is a
      // string by construction. Stripping would delete the rules entirely.
      expect(
        rules(lint('s.spec.ts', "page.locator('.btn').click();")),
      ).toContain('LINT-001');
      expect(rules(lint('u.spec.ts', "page.locator('#id');"))).toContain(
        'LINT-002',
      );
    });
  });

  // Second dogfood finding: `scanMagicNumbers` (and every other per-line rule)
  // works line by line, so the INTERIOR of a multi-line string reads as code.
  // Canary's own diff fixtures are template literals, so `100644` -- a git file
  // mode, inside test DATA -- was reported as a magic number 30 times.
  describe('per-line rules do not read inside multi-line strings', () => {
    it('ignores numbers inside a multi-line template literal', () => {
      const code = [
        'const diff = `',
        'diff --git a/x.ts b/x.ts',
        'index 1111111..2222222 100644',
        '@@ -1,1 +1,7 @@',
        '`;',
        "it('x', () => { expect(diff).toBeTruthy(); });",
      ].join('\n');
      expect(rules(lint('a.spec.ts', code))).not.toContain('LINT-005');
    });

    it('ignores numbers inside a python triple-quoted string', () => {
      const code = [
        'DIFF = """',
        'index 1111111..2222222 100644',
        '"""',
        'def test_x():',
        '    assert DIFF',
      ].join('\n');
      expect(rules(lint('test_x.py', code))).not.toContain('LINT-005');
    });

    it('STILL flags a magic number in real code after the string closes', () => {
      const code = [
        'const diff = `',
        'index 1111111..2222222 100644',
        '`;',
        "it('x', () => { expect(timeout).toBe(4321); });",
      ].join('\n');
      const five = lint('b.spec.ts', code).filter((f) => f.rule === 'LINT-005');
      expect(five).toHaveLength(1);
      expect(five[0]!.message).toContain('4321');
    });

    it('LINT-006 does not read tests inside a multi-line string either', () => {
      // The assertion scanners took the RAW source while the per-line rules
      // took the blanked one, so a diff fixture full of `it(...)` lines was
      // still mined for assertion-free tests. Canary's katana tests carry
      // exactly that shape (deleted `it(` lines inside a diff string).
      const code = [
        'const diff = `',
        'diff --git a/t.spec.ts b/t.spec.ts',
        "-  it('adds to cart', async () => {",
        '-    await page.goto("/");',
        '-  });',
        '`;',
        "it('real', () => { expect(diff).toBeTruthy(); });",
      ].join('\n');
      expect(rules(lint('k.spec.ts', code))).not.toContain('LINT-006');
    });

    it('LINT-006 names the test exactly when an emoji literal precedes it', () => {
      // #861: blanking collapsed each surrogate pair to one unit, so names
      // sliced from the original source were shifted by one per emoji.
      const code = [
        "const GLYPHS = ['🟢', '👍'];",
        "it('keeps sections of their own', () => {",
        '  GLYPHS.join();',
        '});',
      ].join('\n');
      const six = lint('e.spec.ts', code).filter((f) => f.rule === 'LINT-006');
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toBe(
        'Test "keeps sections of their own" contains no assertions.',
      );
    });

    it('does not let a lone backtick swallow the rest of the file', () => {
      // An unbalanced backtick (e.g. inside a comment) must not blank every
      // following line -- that would silently disable the rule file-wide, which
      // is the abstention shape one layer down.
      const code = [
        '// a stray ` in a comment',
        "it('x', () => { expect(timeout).toBe(4321); });",
      ].join('\n');
      expect(rules(lint('c.spec.ts', code))).toContain('LINT-005');
    });

    // #1313: the delimiter was counted per line without asking whether it was
    // quoted, so real code went dark until the next odd count.
    const SLOW =
      "it('x', async () => {\n  await page.waitForTimeout(5000);\n});";
    const at = (findings: LintFinding[]): string[] =>
      findings.map((f) => `${f.rule}@${f.line}`);

    it.each([
      ['a quoted backtick run', "const fence = '```';"],
      ['a backtick in a regex', 'const tick = /`/;'],
      ['a backtick in a comment', '// a stray ` here'],
      ['a Python triple quote in JS', `const q = "'''";`],
    ])('%s does not hide the code after it (#1313)', (_label, opener) => {
      const code = `${opener}\n${SLOW}\n${opener}\n`;
      expect(at(lint('fence.spec.ts', code))).toEqual(
        expect.arrayContaining(['FLAKE-001@3', 'LINT-005@3']),
      );
      const flake = new StaticLinter().flakeCheck(
        `${project!.root}/fence.spec.ts`,
      );
      expect(at(flake)).toEqual(['FLAKE-001@3']);
    });

    it('a quoted triple quote or backtick in Python hides nothing (#1313)', () => {
      const code = `Q = "'''"\nT = '\`'\ndef test_a():\n    time.sleep(5)\n    assert f()\nQ2 = "'''"\nT2 = '\`'\n`;
      expect(at(lint('test_q.py', code))).toContain('FLAKE-001@4');
    });

    it('still blanks a real Python block, in lint and flakeCheck', () => {
      const code =
        'SRC = """\ntime.sleep(5)\n"""\ndef test_a():\n    time.sleep(5)\n    assert f()\n';
      const found = at(lint('test_b.py', code));
      expect(found).toContain('FLAKE-001@5');
      expect(found).not.toContain('FLAKE-001@2');
      const flake = new StaticLinter().flakeCheck(`${project!.root}/test_b.py`);
      expect(at(flake)).toEqual(['FLAKE-001@5']);
    });

    it('an unterminated quote ends at its line, not at the next quote (#1313)', () => {
      // Run on to the next quote and every literal after it is inverted: the
      // code between becomes "string content" and LINT-006 goes quiet.
      const code =
        "const bad = 'oops;\nit('no assertion', () => {\n  f();\n});\n";
      expect(at(lint('u.spec.ts', code))).toContain('LINT-006@2');
    });
  });

  // Found by dogfooding canary on canary (#508 follow-up): `review-test` over
  // canary's own suites reported 216 assertion-free tests, of which 13 were
  // real -- 6% precision. Two independent defects, both pinned below.
  describe('LINT-006 precision (dogfood findings)', () => {
    it('sees node:assert style -- assert.equal is an assertion', () => {
      // 200 of the 216 false positives: ASSERT_JS matched only expect()-style,
      // so every `node:test` + `node:assert` suite read as assertion-free.
      const code = "it('x', () => { assert.equal(1, 1); });";
      expect(rules(lint('a.test.js', code))).not.toContain('LINT-006');
    });

    it('sees the other common node:assert forms', () => {
      for (const call of [
        'assert.ok(x)',
        'assert.deepEqual(a, b)',
        'assert.strictEqual(a, b)',
        'assert.match(s, /x/)',
        'assert.throws(fn)',
        'assert(x)',
      ]) {
        expect(
          rules(lint('b.test.js', `it('x', () => { ${call}; });`)),
        ).not.toContain(`LINT-006`);
      }
    });

    it('counts an expectX()/assertX() helper as an assertion', () => {
      // A test that delegates its assertion to a named helper
      // (`expectAuthoringAllowed(...)`) is asserting; a regex linter cannot
      // follow the call, so the NAME is the signal. 9 of canary's own 16
      // residual LINT-006 findings were this. Same "union of shapes" trade
      // ASSERT_JS already documents -- an import-aware parse is the wrong cost
      // for a static linter.
      for (const call of [
        'expectAuthoringAllowed(r)',
        'assertRecorded(x, y)',
        'expectAbstained(res)',
      ]) {
        expect(
          rules(lint('h.spec.ts', `it('x', () => { ${call}; });`)),
        ).not.toContain('LINT-006');
      }
    });

    it('does not treat an unrelated camelCase call as an assertion', () => {
      // The convention is expect*/assert* specifically; a generic verb must not
      // buy a free pass, or the rule silently stops firing.
      expect(
        rules(lint('i.spec.ts', "it('x', () => { checkoutBranch('main'); });")),
      ).toContain('LINT-006');
    });

    it('finds an assertion PAST the old 2000-char window', () => {
      // 3 of the false positives: the scanner read a fixed 2000-char slice, so
      // a long test whose first assertion came later was flagged.
      const filler = "      const pad = 'x'.repeat(1);\n".repeat(120);
      const code = `it('long', () => {\n${filler}      expect(1).toBe(1);\n});\n`;
      expect(code.length).toBeGreaterThan(2000);
      expect(rules(lint('c.spec.ts', code))).not.toContain('LINT-006');
    });

    it("does NOT borrow the NEXT test's assertion (the false-negative half)", () => {
      // The fixed window also read forward past the end of the test, so an
      // empty test followed by an asserting one could be silently excused.
      const code = [
        "it('empty', () => {",
        '  const a = 1;',
        '});',
        "it('asserts', () => {",
        '  expect(1).toBe(1);',
        '});',
      ].join('\n');
      const six = lint('d.spec.ts', code).filter((f) => f.rule === 'LINT-006');
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toContain('empty');
    });

    it('still flags a genuinely assertion-free test', () => {
      expect(
        rules(lint('e.spec.ts', "it('x', () => { const a = 1; });")),
      ).toContain('LINT-006');
    });
  });

  // #590. A downstream overlay adopting 6.7.0 got 4 LINT-006 findings on one
  // suite and all 4 were false. The cases below fall through the seam between
  // the two blanking mechanisms: `blankMultilineInteriors` blanks only the
  // lines strictly inside a literal, so a template literal that opens AND closes
  // on the same physical line is untouched; and the single-line stripper
  // (STRING_LITERAL) has no backtick in its character class and was never
  // applied to the assertion scanners at all. A `\n`-escaped fixture is
  // therefore invisible to both, which is why the multi-line test above passes
  // while the reported shape does not.
  //
  // Latent until #566 (6.7.0) made `.mjs` readable -- these files had never
  // been scanned before.
  describe('LINT-006 does not mine tests out of string literals (#590)', () => {
    it('ignores test() inside a single-line template literal fixture', () => {
      const code = [
        "describe('scanner', () => {",
        '  function specDir() {',
        '    writeFileSync(',
        "      join(dir, 'auth.spec.ts'),",
        "      `test.describe('auth', () => {\\n  test('a', async () => {});\\n  test('b', async () => {});\\n});\\n`,",
        '    );',
        '    return dir;',
        '  }',
        "  it('counts direct tests', () => {",
        '    expect(scan(specDir()).count).toBe(2);',
        '  });',
        '});',
      ].join('\n');
      const six = lint('scanner.test.mjs', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toEqual([]);
    });

    it('does not report a test that DOES assert as assertion-free', () => {
      // The worse direction: the embedded `test(` opens a phantom scope, so the
      // real expect() is attributed past the end of the enclosing test and a
      // test carrying an assertion is told to add one.
      const code = [
        "it('comment matches indentation', () => {",
        '  const src =',
        '    "test.describe(\'suite\', () => {\\n" +',
        "    \"  test('failed login', {tag: ['@smoke']}, async () => {});\\n});\\n\";",
        "  const out = inject(src, 'failed login');",
        "  expect(out.split('\\n')[idx - 1].startsWith('  //')).toBe(true);",
        '});',
      ].join('\n');
      const six = lint('inject.test.mjs', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toEqual([]);
    });

    it('ignores a test name inside a plain single-quoted string', () => {
      const code = [
        "const fixture = 'it(\\'fake\\', () => {})';",
        "it('real', () => { expect(fixture).toBeTruthy(); });",
      ].join('\n');
      expect(rules(lint('f.spec.ts', code))).not.toContain('LINT-006');
    });

    it('STILL flags a real assertion-free test in the same file', () => {
      // The guard must reject matches inside strings, never disable the rule:
      // a suppression that also silences real findings is the abstention shape
      // this rule exists to catch.
      const code = [
        "const fixture = `test('embedded', () => {});`;",
        "it('genuinely empty', () => { const a = fixture; });",
      ].join('\n');
      const six = lint('g.spec.ts', code).filter((f) => f.rule === 'LINT-006');
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toContain('genuinely empty');
    });

    it('ignores a pytest def inside a triple-quoted fixture', () => {
      // The pytest half takes the same blanked source, with `python: true` so
      // ''' and """ blocks are literals. A conftest or codemod test carrying
      // sample test source in a docstring is the Python shape of #590.
      const code = [
        'SAMPLE = """',
        'def test_generated():',
        '    value = compute()',
        '"""',
        '',
        'def test_real():',
        '    assert SAMPLE',
      ].join('\n');
      const six = lint('test_gen.py', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toEqual([]);
    });

    it('STILL flags a real assertion-free pytest test alongside a fixture', () => {
      const code = [
        'SAMPLE = """',
        'def test_generated():',
        '    value = compute()',
        '"""',
        '',
        'def test_empty():',
        '    value = SAMPLE',
      ].join('\n');
      const six = lint('test_gen2.py', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toContain('test_empty');
    });
  });

  // #633. `TEST_FN_JS` opens with `(?:^|\s)`, which CONSUMES the character
  // before `it`/`test`. For any test not at the very start of the file that
  // character is the newline ending the previous line, so `m.index` points at
  // the previous line and the reported coordinate came up one short. Every
  // fixture in the suite happened to put the subject test on line 1, which is
  // the one position where the bug is invisible -- so both directions are
  // pinned below: line 1 must stay 1, and a test well down the file must
  // report its own line.
  describe('LINT-006 reports the line the test is actually on (#633)', () => {
    it('reports line 1 for a test on the first line', () => {
      const six = lint(
        'line1.spec.ts',
        "it('empty one', () => { const b = 2; });\n",
      ).filter((f) => f.rule === 'LINT-006');
      expect(six).toHaveLength(1);
      expect(six[0]!.line).toBe(1);
    });

    it('reports line 2 for a test on the second line', () => {
      // The minimal reproducer from the issue: one line of preamble is enough
      // for the swallowed newline to shift the coordinate.
      const code = [
        'const a = 1;',
        "it('empty one', () => { const b = 2; });",
      ].join('\n');
      const six = lint('line2.spec.ts', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.line).toBe(2);
    });

    it('reports line 12 for a top-level test twelve lines down', () => {
      // Deliberately far from line 1: a naive `+1` that "fixes" the reproducer
      // would break the line-1 case above, and a fixture on line 1 would never
      // catch a fix applied in the wrong direction. Top level on purpose -- an
      // `it(` at column 0 is preceded by the previous line's NEWLINE, which is
      // the character `(?:^|\s)` swallows.
      const lines = [
        "import { it, expect } from 'vitest';",
        '',
        "it('first asserts', () => {",
        '  expect(1).toBe(1);',
        '});',
        '',
        "it('second asserts', () => {",
        '  expect(2).toBe(2);',
        '});',
        '',
        '// a comment line, so the subject sits well down the file',
        "it('empty one', () => {",
        '  const b = 2;',
        '});',
      ];
      expect(lines[11]).toContain('empty one'); // line 12, 1-based
      const six = lint('deep.spec.ts', lines.join('\n')).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toContain('empty one');
      expect(six[0]!.line).toBe(12);
    });

    it('reports the right line for an INDENTED test inside a describe', () => {
      // The other side of the same coin: an indented `it(` is preceded by a
      // SPACE, not a newline, so this shape was already correct. It is the
      // shape a wrong-direction `+1` fix would break, so it is pinned.
      const lines = [
        "describe('suite', () => {",
        "  it('asserts', () => {",
        '    expect(1).toBe(1);',
        '  });',
        '',
        "  it('empty one', () => {",
        '    const b = 2;',
        '  });',
        '});',
      ];
      expect(lines[5]).toContain('empty one'); // line 6, 1-based
      const six = lint('nested.spec.ts', lines.join('\n')).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.line).toBe(6);
    });

    it('reports the right line for each of two assertion-free tests', () => {
      const code = [
        "it('first empty', () => {", // 1
        '  const a = 1;', // 2
        '});', // 3
        '', // 4
        "it('second empty', () => {", // 5
        '  const b = 2;', // 6
        '});', // 7
      ].join('\n');
      const six = lint('two.spec.ts', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six.map((f) => f.line)).toEqual([1, 5]);
    });

    it('pytest findings report their own line too', () => {
      // The pytest half was reported as unaffected because `TEST_FN_PY` is
      // `^`-anchored -- but its indent group was `\s*`, and `\s` matches a
      // newline, so the match started at the first of the blank lines ABOVE
      // the def. PEP 8 mandates those blank lines, so this was the normal case.
      const code = [
        'import pytest', // 1
        '', // 2
        '', // 3
        'def test_no_assert():', // 4
        '    value = compute()', // 5
      ].join('\n');
      const six = lint('test_line.py', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.line).toBe(4);
    });

    it("pytest does NOT borrow the next test's assert across a blank line", () => {
      // The `\s*` indent group also inflated `indent` (it counted the swallowed
      // newlines), so the "next def at the same indent" boundary could not
      // match and the empty test's body ran to end-of-file -- silently excused
      // by the FOLLOWING test's assert. The false-negative half of the same bug.
      const code = [
        'import pytest', // 1
        '', // 2
        '', // 3
        'def test_empty():', // 4
        '    value = compute()', // 5
        '', // 6
        '', // 7
        'def test_asserts():', // 8
        '    assert compute() == 1', // 9
      ].join('\n');
      const six = lint('test_pair.py', code).filter(
        (f) => f.rule === 'LINT-006',
      );
      expect(six).toHaveLength(1);
      expect(six[0]!.message).toContain('test_empty');
      expect(six[0]!.line).toBe(4);
    });
  });

  it('detects assertion-free pytest tests (framework via .py extension)', () => {
    const code = [
      'def test_no_assert():',
      '    value = compute()',
      '',
      'def test_has_assert():',
      '    assert compute() == 1',
    ].join('\n');
    const findings = lint('test_thing.py', code);
    const six = findings.filter((f) => f.rule === 'LINT-006');
    expect(six).toHaveLength(1);
    expect(six[0]!.message).toContain('test_no_assert');
  });

  it('detectFramework: playwright-named file uses the JS assertion path', () => {
    const findings = lint(
      'login.playwright.ts',
      "test('x', () => { const a = 1; });",
    );
    expect(rules(findings)).toContain('LINT-006');
  });

  // Was: "unknown extension falls back to pytest". That fallback is the #566
  // false clean at its source -- it made a `.mjs` file get the Python scanners,
  // which find nothing in ESM JavaScript, so the CLI printed "No issues found"
  // over a file it had never really read. A guess indistinguishable from a
  // clean result is a false green; refusing is the honest answer.
  it('an extension no ruleset parses throws rather than guessing pytest', () => {
    expect(() => lint('weird.txt', 'def test_x():\n    y = 1\n')).toThrow(
      UnsupportedTestFileError,
    );
  });

  it('reads .mjs and .cjs with the JS scanners', () => {
    for (const ext of ['mjs', 'cjs', 'mts', 'cts']) {
      const findings = lint(
        `a.test.${ext}`,
        "test('x', () => { const a = 1; });",
      );
      expect(rules(findings), ext).toContain('LINT-006');
    }
  });

  it('respects an explicit framework override', () => {
    const findings = lint('n.ts', 'def test_x():\n    y = 1\n', 'pytest');
    expect(rules(findings)).toContain('LINT-006');
  });

  it('flakeCheck returns only flakiness findings, sorted by line', () => {
    project = makeProject({
      'o.spec.ts': ['const x = 42;', 'const r = Math.random();'].join('\n'),
    });
    const findings = new StaticLinter().flakeCheck(`${project.root}/o.spec.ts`);
    expect(rules(findings)).toEqual(['FLAKE-003']);
  });

  it('formatFinding renders a readable string', () => {
    // A timing position, since LINT-005 no longer fires on a bare literal.
    const [f] = lint('p.spec.ts', 'const cfg = { timeout: 42 };');
    expect(formatFinding(f!)).toContain('[INFO]');
    expect(formatFinding(f!)).toContain('LINT-005');
  });
});

describe('component tests in .tsx/.jsx (#1180)', () => {
  // An apostrophe in JSX text used to open a phantom string that swallowed
  // the next line's expect(...), so a real assertion read as missing.
  const RTL = `import { render, screen } from '@testing-library/react';
import { Button } from './Button';

it('shows the label', () => {
  render(<Button><p>It's {count} items</p></Button>);
  expect(screen.getByText("It's 3 items")).toBeInTheDocument();
});
`;

  it('sees the assertion after a JSX apostrophe', () => {
    for (const name of ['Button.test.tsx', 'Button.test.jsx']) {
      expect(rules(lint(name, RTL))).not.toContain('LINT-006');
    }
  });

  it('still flags a component test that asserts nothing', () => {
    const empty = `it('renders', () => {\n  render(<p>It's here</p>);\n});\n`;
    expect(rules(lint('Empty.test.tsx', empty))).toContain('LINT-006');
  });

  // Review repros on the first cut (#1180): each made the masker give up on
  // the whole file, or let JSX prose reach the rules.
  const GENERIC_HELPER = `const renderWith = <P extends object>(ui: unknown, _p?: P) => render(ui);
it('shows the warning', () => {
  renderWith(<Banner>Don't panic</Banner>);
  expect(screen.getByRole('alert')).toBeVisible();
});
it('has a label', () => {
  expect(screen.getByText('x')).toBeVisible();
});
`;

  it('sees assertions in a file with a generic helper', () => {
    expect(rules(lint('Fab.test.tsx', GENERIC_HELPER))).not.toContain(
      'LINT-006',
    );
  });

  it('sees assertions after a comment that precedes JSX', () => {
    const code = `it('empty', () => {\n  render(\n    // no messages yet\n    <Inbox>You're all caught up</Inbox>,\n  );\n  expect(screen.getByRole('list')).toBeEmptyDOMElement();\n});\n`;
    expect(rules(lint('Inbox.test.tsx', code))).not.toContain('LINT-006');
  });

  it('does not read JSX prose as an assertion or a timing value', () => {
    const code = `it('renders', () => {\n  render(<Notice>Your session timeout is 45 minutes, so save as you should.</Notice>);\n});\n`;
    const found = rules(lint('Notice.test.tsx', code));
    expect(found).toContain('LINT-006');
    expect(found).not.toContain('LINT-005');
  });

  it('keeps assertions after a type-level generic and a closing tag in a string (#1193)', () => {
    // A closing tag used to close ANY open element, so `<T>` read as JSX was
    // "closed" by the `</b>` in the string and the expect between was blanked.
    const code = `it('renders bold', () => {\n  const render: <T>(x: T) => string = String;\n  expect(render(html)).toBe('</b>');\n});\n`;
    expect(rules(lint('Bold.test.tsx', code))).not.toContain('LINT-006');
    expect(rules(lint('Bold.test.ts', code))).not.toContain('LINT-006');
  });

  it('flakeCheck masks JSX text the same way lint does', () => {
    // Two lone backticks in JSX text make the line-based multiline blanker
    // read the lines between them as a template literal, so without masking
    // flakeCheck blanks the setTimeout line that lint sees.
    const code =
      "it('a', (done) => {\n  render(<p>Press <kbd>`</kbd> to open</p>);\n  setTimeout(done, 50);\n  render(<p>Press <kbd>`</kbd> to close</p>);\n  expect(1).toBe(1);\n});\n";
    project = makeProject({ 'Flake.test.tsx': code });
    const path = `${project.root}/Flake.test.tsx`;
    const flake = new StaticLinter()
      .flakeCheck(path)
      .map((f) => `${f.rule}@${f.line}`);
    const viaLint = new StaticLinter()
      .lint(path)
      .filter((f) => f.rule.startsWith('FLAKE-'))
      .map((f) => `${f.rule}@${f.line}`);
    expect(viaLint).toEqual(['FLAKE-002@3']);
    expect(flake).toEqual(viaLint);
  });
});

// bug-fleet A6 repro (base b0e258bd).
describe('unittest-style assertions', () => {
  it('a self.assertEqual test is not LINT-006', () => {
    const code =
      'import unittest\n\nclass TestAdd(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(1, 2), 3)\n';
    expect(rules(lint('test_add.py', code))).not.toContain('LINT-006');
  });
});

// #1312: a declaration the enumerator does not recognise is not merely left
// unscanned -- the test above it absorbs its body and borrows its assertions,
// so an assertion-free test escapes LINT-006 and the VAC rules.
describe('test declarations the enumerator must not skip', () => {
  it('a template-literal title still ends the previous test', () => {
    const code =
      "it('a', () => {\n  doThing();\n});\nit(`b`, () => {\n  expect(1).toBe(1);\n});\n";
    expect(
      lint('tpl.spec.ts', code).filter((f) => f.rule === 'LINT-006'),
    ).toMatchObject([{ line: 1 }]);
  });

  it('a .only modifier still ends the previous test', () => {
    const code =
      "it('a', () => {\n  doThing();\n});\nit.only('b', () => {\n  expect(1).toBe(1);\n});\n";
    expect(
      lint('only.spec.ts', code).filter((f) => f.rule === 'LINT-006'),
    ).toMatchObject([{ line: 1 }]);
  });

  it('a .skip modifier still ends the previous test', () => {
    const code =
      "test('a', () => {\n  doThing();\n});\ntest.skip('b', () => {\n  expect(1).toBe(1);\n});\n";
    expect(
      lint('skip.spec.ts', code).filter((f) => f.rule === 'LINT-006'),
    ).toMatchObject([{ line: 1 }]);
  });

  it('a python async def test still ends the previous test', () => {
    const code =
      'def test_a():\n    do()\n\nasync def test_b():\n    assert await f()\n';
    expect(
      lint('test_async.py', code).filter((f) => f.rule === 'LINT-006'),
    ).toMatchObject([{ line: 1 }]);
  });

  it('enumerates every form with its name and line', () => {
    const js =
      "it('a', () => {});\nit(`b ${n}`, () => {});\nit.only('c', () => {});\ntest.skip(\"d\", () => {});\n";
    expect(
      enumerateTests(blankStringContent(js), js, false).map((t) => [
        t.name,
        t.line,
      ]),
    ).toEqual([
      ['a', 1],
      ['b ${n}', 2],
      ['c', 3],
      ['d', 4],
    ]);
    const py = 'def test_a():\n    pass\nasync def test_b():\n    pass\n';
    expect(enumerateTests(py, py, true).map((t) => [t.name, t.line])).toEqual([
      ['test_a', 1],
      ['test_b', 3],
    ]);
  });

  // A backtick is common in prose comments, so recognising backtick titles
  // must not turn a comment mentioning "test (`x`)" into a declaration.
  it('a declaration-shaped comment is not a test', () => {
    const code =
      "/**\n * every signal is about the test (`single-test-run`).\n */\nit('a', () => {\n  // see it(`b`) below\n  expect(1).toBe(1);\n});\n";
    expect(
      enumerateTests(blankStringContent(code), code, false).map((t) => t.name),
    ).toEqual(['a']);
  });

  // A skipped test never runs, so it cannot pass vacuously; before #1312 it was
  // not enumerated at all, and a parked placeholder must not start flagging.
  it('an empty .skip placeholder is not LINT-006', () => {
    const code =
      "test.skip('parked', async () => {});\ntest('b', () => {\n  expect(1).toBe(1);\n});\n";
    expect(rules(lint('parked.spec.ts', code))).not.toContain('LINT-006');
  });
});

it.each(['lint', 'flakeCheck'] as const)(
  '%s is linear in a line of unclosed regex classes (#2117)',
  (check) => {
    const files: TempProject[] = [];
    try {
      expectScaling((m) => {
        const made = makeProject({ 'a.test.ts': "'[/".repeat(1_500 * m) });
        files.push(made);
        return () => new StaticLinter()[check](`${made.root}/a.test.ts`);
      });
    } finally {
      for (const made of files) made.cleanup();
    }
  },
  SCALING_TIMEOUT_MS,
);

// #1703 follow-up: the healer reads these spellings (#2127), so a wait it would
// replace or name must not pass the linter.
describe('FLAKE-001 reads a page wait however it is spelled', () => {
  const report = (call: string) => {
    project = makeProject({ 'a.test.ts': `${call}\n` });
    const file = `${project.root}/a.test.ts`;
    const linter = new StaticLinter();
    const healed = new PatternHealer().heal(file);
    return {
      flake: rules(linter.flakeCheck(file)),
      lint: rules(linter.lint(file)).includes('FLAKE-001'),
      healer: healed.changes.length + healed.skipped.length,
    };
  };

  it.each([
    'await page.waitForTimeout(750);',
    'await page?.waitForTimeout(750);',
    'await page . waitForTimeout(750);',
    'await page ?. waitForTimeout (750);',
    'await page\t.\twaitForTimeout(750);',
    'await page!.waitForTimeout(750);',
    'await page ! . waitForTimeout(750);',
    'await this.page?.waitForTimeout(750);',
  ])('%s', (call) => {
    expect(report(call)).toEqual({
      flake: ['FLAKE-001'],
      lint: true,
      healer: 1,
    });
  });

  it.each([
    'await page.waitForTimeouts(750);',
    'await page?.waitForSelector(sel);',
    'const wait = page?.waitForTimeout;',
    'page ? waitForTimeout(750) : 0;',
    "const text = 'page?.waitForTimeout(750)';",
    '// page?.waitForTimeout(750)',
  ])('not %s', (call) => {
    expect(report(call)).toMatchObject({ flake: [], lint: false, healer: 0 });
  });
});
