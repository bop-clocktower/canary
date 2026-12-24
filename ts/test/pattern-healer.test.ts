/**
 * Tests for the `pattern-healer` port (`agent/core/pattern_healer.py`,
 * `tests/unit/test_pattern_healer.py`). Every Python case is preserved. Python's
 * `textwrap.dedent` inputs contain no leading indentation here, so the literals
 * are written already-dedented.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PatternHealer } from '../src/core/pattern-healer.js';
import { invokeCanary } from './canary-cli-testkit.js';
import { SCALING_TIMEOUT_MS, expectScaling } from './scaling-ratio-testkit.js';

let tmp: string;
const healer = new PatternHealer();

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'canary-healer-'));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function pyFile(content: string): string {
  const f = join(tmp, 'test_sample.py');
  writeFileSync(f, content, 'utf-8');
  return f;
}

function tsFile(content: string): string {
  const f = join(tmp, 'sample.spec.ts');
  writeFileSync(f, content, 'utf-8');
  return f;
}

describe('heal sleep', () => {
  it('heals time.sleep', () => {
    const result = healer.heal(pyFile('import time\ntime.sleep(2)\n'));
    expect(result.changed).toBe(true);
    expect(result.changes.some((c) => c.rule === 'HEAL-001')).toBe(true);
    expect(result.patched_content).not.toContain('time.sleep');
    expect(result.patched_content).toContain('TODO(canary)');
  });

  it('preserves indentation', () => {
    const result = healer.heal(pyFile('def test_foo():\n    time.sleep(1)\n'));
    expect(result.changed).toBe(true);
    for (const line of result.patched_content.split('\n')) {
      if (line.includes('TODO(canary)')) {
        expect(line.startsWith('    ')).toBe(true);
      }
    }
  });
});

describe('heal waitForTimeout', () => {
  it('heals wait for timeout', () => {
    const result = healer.heal(tsFile('await page.waitForTimeout(3000);\n'));
    expect(result.changed).toBe(true);
    expect(result.changes.some((c) => c.rule === 'HEAL-002')).toBe(true);
    expect(result.patched_content).not.toContain('waitForTimeout');
    expect(result.patched_content).toContain('TODO(canary)');
  });

  it('heals wait for timeout without await', () => {
    const result = healer.heal(tsFile('page.waitForTimeout(500);\n'));
    expect(result.changed).toBe(true);
    expect(result.changes.some((c) => c.rule === 'HEAL-002')).toBe(true);
  });
});

describe('heal missing await', () => {
  it('heals missing await', () => {
    const result = healer.heal(tsFile("page.click('#btn');\n"));
    expect(result.changed).toBe(true);
    expect(result.changes.some((c) => c.rule === 'HEAL-003')).toBe(true);
    expect(result.patched_content).toContain('await page.click');
  });

  it('no change when await present', () => {
    const result = healer.heal(tsFile("  await page.click('#btn');\n"));
    expect(result.changes.some((c) => c.rule === 'HEAL-003')).toBe(false);
  });

  // Regression (adversarial review, Divergence B): the HEAL-003 description
  // slices the call to 40 chars. Python slices by code point; JS `slice` by
  // UTF-16 unit, so a leading astral char would truncate 2x early. Assert the
  // whole call survives (40 code points >> its length).
  it('description slices by code point, not UTF-16 unit', () => {
    const result = healer.heal(tsFile("page.click('\u{1F600}');\n"));
    const h3 = result.changes.find((c) => c.rule === 'HEAL-003');
    expect(h3).toBeDefined();
    expect(h3!.description).toContain("page.click('\u{1F600}')");
  });
});

// Regression (adversarial review, Divergence C): Python `re.MULTILINE` anchors
// on `\n` ONLY. JS `^`/`$` under `/m` also break on lone `\r` (and U+2028/9),
// which would fire the healer — and rewrite the file — on input the oracle
// leaves untouched. A CR-only "line" must produce no change.
describe('line-terminator fidelity (\\r is not a line boundary)', () => {
  it('does not heal across a lone CR', () => {
    // `\r` is not a Python line boundary, so `time.sleep(1)` here is not a
    // full line by itself and the `$` anchor never matches.
    const result = healer.heal(pyFile('x=1\rtime.sleep(1)\rfoo\n'));
    expect(result.changed).toBe(false);
    expect(result.changes).toEqual([]);
  });

  it('still heals normal \\n lines', () => {
    const result = healer.heal(pyFile('x=1\ntime.sleep(1)\nfoo\n'));
    expect(result.changed).toBe(true);
    expect(result.changes.some((c) => c.rule === 'HEAL-001')).toBe(true);
  });
});

describe('skipped selectors', () => {
  it('skips brittle selectors', () => {
    const result = healer.heal(
      tsFile('await page.locator(".submit-btn").click();\n'),
    );
    expect(result.skipped.length).toBeGreaterThan(0);
    expect(
      result.skipped.some((s) => s.toLowerCase().includes('selector')),
    ).toBe(true);
    expect(result.patched_content).toContain('.submit-btn');
  });
});

describe('apply writes to disk', () => {
  it('apply writes to disk', () => {
    const f = pyFile('time.sleep(1)\n');
    const result = healer.apply(f);
    expect(result.changed).toBe(true);
    expect(readFileSync(f, 'utf-8')).not.toContain('time.sleep');
  });
});

describe('clean file', () => {
  it('clean file no changes', () => {
    const result = healer.heal(
      pyFile('def test_foo():\n    assert 1 + 1 == 2\n'),
    );
    expect(result.changed).toBe(false);
    expect(result.changes).toEqual([]);
  });
});

describe('multiple fixes', () => {
  it('multiple sleep fixes', () => {
    const result = healer.heal(
      pyFile('import time\ntime.sleep(1)\ntime.sleep(2)\n'),
    );
    const heal001 = result.changes.filter((c) => c.rule === 'HEAL-001');
    expect(heal001).toHaveLength(2);
  });
});

describe('HealResult properties', () => {
  it('changed false when no changes', () => {
    const result = healer.heal(pyFile('def test_foo():\n    assert True\n'));
    expect(result.changed).toBe(false);
  });

  it('file path recorded', () => {
    const f = pyFile('time.sleep(1)\n');
    const result = healer.heal(f);
    expect(result.file).toBe(f);
  });
});

// bug-fleet A6 repro (base b0e258bd): sync Python Playwright has no await.
describe('HEAL-003 on python', () => {
  it('does not add await inside a sync python test', () => {
    const result = healer.heal(
      pyFile('def test_login(page):\n    page.click("#submit")\n'),
    );
    expect(result.patched_content).not.toContain('await');
  });
});

// bug-fleet A6: the `(\s*)` indent group and the trailing `\s*` both cross
// newlines, so a blank line above a healed call became its reported line and
// blank lines below a healed wait were deleted from the patched file.
describe('blank lines around a healed line', () => {
  it('reports the line of the call, not a blank line above it', () => {
    const result = healer.heal(
      tsFile("test('x', async ({ page }) => {\n\n  page.click('#b');\n});\n"),
    );
    expect(result.changes.map((c) => [c.rule, c.line])).toEqual([
      ['HEAL-003', 3],
    ]);
  });

  it('keeps the blank lines that follow a healed wait', () => {
    const source =
      "test('x', async ({ page }) => {\n  await page.waitForTimeout(100);\n\n\n  expect(1).toBe(1);\n});\n";
    const result = healer.heal(tsFile(source));
    expect(result.patched_content.split('\n')).toHaveLength(
      source.split('\n').length,
    );
  });
  it('does not insert a blank line after a healed wait with none below it', () => {
    const source =
      "test('x', async ({ page }) => {\n  await page.waitForTimeout(100);\n  expect(1).toBe(1);\n});\n";
    const result = healer.heal(tsFile(source));
    expect(result.patched_content).toBe(
      "test('x', async ({ page }) => {\n  // TODO(canary): replace with an event-based wait (e.g. await expect(locator).toBeVisible())\n  expect(1).toBe(1);\n});\n",
    );
  });

  it("counts a later rule's line against the original file, not the rewritten one", () => {
    // If the HEAL-002 rewrite changed the line count, the click's reported line would drift.
    const source =
      "test('x', async ({ page }) => {\n  await page.waitForTimeout(100);\n  page.click('#b');\n});\n";
    const result = healer.heal(tsFile(source));
    expect(result.changes.map((c) => [c.rule, c.line])).toEqual([
      ['HEAL-002', 2],
      ['HEAL-003', 3],
    ]);
    const lines = source.split('\n');
    for (const c of result.changes) {
      expect(lines[c.line - 1]?.startsWith(c.before)).toBe(true);
    }
  });

  it('leaves a multi-line wait call alone rather than collapsing its lines', () => {
    // Collapsing the call would shift every line below it (#1310).
    const source =
      "test('x', async ({ page }) => {\n  await page.waitForTimeout(\n    100,\n  );\n  page.click('#b');\n});\n";
    const result = healer.heal(tsFile(source));
    expect(result.changes.map((c) => [c.rule, c.line])).toEqual([
      ['HEAL-003', 5],
    ]);
    expect(result.patched_content.split('\n')).toHaveLength(
      source.split('\n').length,
    );
  });

  it('keeps CRLF line endings and still heals the line', () => {
    const source = 'import time\r\ntime.sleep(2)\r\nassert True\r\n';
    const result = healer.heal(pyFile(source));
    expect(result.changes.map((c) => [c.rule, c.line])).toEqual([
      ['HEAL-001', 2],
    ]);
    expect(result.patched_content).toBe(
      'import time\r\n# TODO(canary): replace with an event-based wait (e.g. waitFor, wait_for_selector)\r\nassert True\r\n',
    );
  });
});

// A multi-line wait is left alone (#1310), so the output has to say so: with no
// note the CLI called a file that still sleeps clean (#1743).
describe('multi-line sleeps and waits are reported as skipped (#1743)', () => {
  it.each([
    ['time.sleep(', 'def test_a():\n    time.sleep(\n        2\n    )\n', 2],
    [
      'page.waitForTimeout(',
      "test('x', async () => {\n\n  await page.waitForTimeout(\n    100,\n  );\n});\n",
      3,
    ],
    [
      'time.sleep(',
      'def test_a():\n    time.sleep(delay(1) +  # settle :)\n        2)\n',
      2,
    ],
    ['time.sleep(', 'import time\r\ntime.sleep(\r\n    2\r\n)\r\n', 2],
    // Never closed: a file cut off mid-call.
    ['time.sleep(', 'import time\ntime.sleep(\n', 2],
  ])('names the file and line of %s', (call, source, line) => {
    const file = pyFile(source);
    const result = healer.heal(file);
    expect(result.changed).toBe(false);
    expect(result.skipped).toEqual([
      expect.stringContaining(`${file}:${line}: ${call}...) spans lines`),
    ]);
  });

  it('counts lines in the original file when another wait was healed', () => {
    const file = pyFile('time.sleep(1)\ntime.sleep(\n    2\n)\n');
    const result = healer.heal(file);
    expect(result.changes.map((c) => c.line)).toEqual([1]);
    expect(result.skipped).toEqual([expect.stringContaining(`${file}:2:`)]);
  });

  it('adds no note for a one-line wait, a comment or another call', () => {
    const result = healer.heal(
      pyFile('time.sleep(1)\n# time.sleep(\nmy.time.sleep(\n2)\nrun(\n3)\n'),
    );
    expect(result.skipped).toEqual([]);
  });

  it.each([
    ['nested call', 'await page.waitForTimeout(d(1));\n'],
    ['paren in a string', 'await page.waitForTimeout(len("("));\n'],
    ['mid-line', 'const p = page.waitForTimeout(5);\n'],
  ])(
    'names a one-line wait it cannot heal, but not as multi-line: %s',
    (_n, s) => {
      const { skipped } = healer.heal(tsFile(s));
      expect(skipped).toEqual([expect.stringContaining('sample.spec.ts:1: ')]);
      expect(skipped[0]).toContain('shares its line or takes a nested call');
      expect(skipped[0]).not.toContain('spans lines');
    },
  );

  it('names both waits when a one-line and a multi-line share a line', () => {
    const { skipped } = healer.heal(
      tsFile('await page.waitForTimeout(1); await page.waitForTimeout(\n2);\n'),
    );
    expect(skipped.map((n) => n.includes('spans lines'))).toEqual([
      false,
      true,
    ]);
  });

  it.each([
    ['a string', 'const s = "page.waitForTimeout(";\n'],
    ['a doc comment', '/**\n * page.waitForTimeout(5)\n */\n'],
    ['a line comment', 'f(); // page.waitForTimeout(5)\n'],
  ])('does not read a wait inside %s', (_name, source) => {
    expect(healer.heal(tsFile(source)).skipped).toEqual([]);
  });

  it(
    'scales linearly with the number of waits (#2063)',
    () => {
      expectScaling((m) => {
        const file = join(tmp, `n${m}.spec.ts`);
        const waits = 1_000 * m;
        writeFileSync(file, 'page.waitForTimeout(\n'.repeat(waits), 'utf-8');
        expect(healer.heal(file).skipped).toHaveLength(waits);
        return () => healer.heal(file);
      });
    },
    SCALING_TIMEOUT_MS,
  );

  it.each([
    ['a multi-line sleep', 'time.sleep(\n    2\n)\n', false],
    ['nothing to heal', 'x = 1\n', true],
  ])('the CLI on %s', async (_name, source, clean) => {
    const file = pyFile(source);
    const res = await invokeCanary(['heal-test', file]);
    expect(res.code).toBe(0);
    expect(res.stdout.includes('No auto-fixable patterns found')).toBe(clean);
    expect(res.stdout.includes(`${file}:1: time.sleep(`)).toBe(!clean);
  });
});
