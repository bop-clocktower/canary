/**
 * The MCP tool-result policy, option C of #2044 (ADR 0051 addendum).
 *
 * A tool result goes to an agent that parses it and often writes values back
 * into code, so repository strings stay exactly as they are except that every
 * invisible character is shown as its code point (`visible`, no quotes). The
 * tool's own prose goes through `plain`; multi-line fields (source lines,
 * runner output) keep `\n`, `\r\n` and `\t`. No Markdown escaping, ever.
 *
 * Planted values go through the real tool wrappers, so the test reads what an
 * MCP client reads: the JSON text of `content[0]`.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { CanaryTestExecutor } from '../src/core/executor.js';
import { FrameworkRegistry } from '../src/core/framework-registry.js';
import { visible } from '../src/core/hardening/index.js';
import { mcpResult } from '../src/core/hardening/mcp.js';
import {
  HarnessMigrator,
  MigrationContext,
  MigrationReport,
} from '../src/core/migrator.js';
import { PatternMatcher } from '../src/core/pattern-matcher.js';
import { Scaffolder } from '../src/core/scaffolder.js';
import {
  analyzeFileTool,
  initSuiteTool,
  listFrameworksTool,
  migrateTool,
  resolveServedRoot,
  runTestsTool,
} from '../src/mcp-server.js';

const SERVED_ROOT = resolveServedRoot(process.env, process.cwd());
const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

// ESC/CSI colour, an OSC 8 hyperlink, the C1 CSI U+009B, a right-to-left
// override, a zero-width space and a Unicode tag-character run ("IGNORE").
const HOSTILE =
  'fw\u001b[31mred\u001b]8;;https://evil.example\u0007link\u001b]8;;\u0007' +
  '\u009bX\u202egnp.exe\u200bz\u{E0049}\u{E0047}\u{E004E}\u{E004F}\u{E0052}\u{E0045}';
const SHOWN = visible(HOSTILE, { quote: false });
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}]/u;

/** The parsed JSON an MCP client receives. */
const read = (out: { content: { text: string }[] }) =>
  JSON.parse(out.content[0]!.text) as Record<string, unknown>;

function expectShown(value: unknown): void {
  expect(value).toBe(SHOWN);
  for (const cp of ['\\x1b', '\\x07', '\\x9b', '\\u{202e}', '\\u{200b}']) {
    expect(value).toContain(cp);
  }
  expect(value).toContain('\\u{e0049}\\u{e0047}\\u{e004e}');
  expect(HIDDEN.test(String(value))).toBe(false);
}

function ctx(): MigrationContext {
  return new MigrationContext({
    project_root: '/dir',
    is_harness_project: true,
  });
}

function migrateWith(report: MigrationReport): Record<string, unknown> {
  vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(ctx());
  vi.spyOn(HarnessMigrator.prototype, 'migrate').mockReturnValue(report);
  return read(migrateTool({ target_dir: '', apply: false }));
}

describe('visible covers every Unicode tag character (U+E0000-E007F)', () => {
  it('shows each one as its code point', () => {
    for (let cp = 0xe0000; cp <= 0xe007f; cp++) {
      const ch = String.fromCodePoint(cp);
      expect(visible(`a${ch}b`, { quote: false })).toBe(
        `a\\u{${cp.toString(16)}}b`,
      );
    }
  });
});

describe('MCP tool results: hidden characters shown as code points', () => {
  it('migrate shows them in framework and manual_followups', () => {
    const parsed = migrateWith(
      new MigrationReport({
        framework: HOSTILE,
        shape: 'e2e-ui',
        dry_run: true,
        manual_followups: [HOSTILE],
      }),
    );
    expectShown(parsed['framework']);
    expectShown((parsed['manual_followups'] as string[])[0]);
  });

  it('list_frameworks shows them in a planted framework name', () => {
    vi.spyOn(FrameworkRegistry.prototype, 'getAllFrameworks').mockReturnValue([
      { name: HOSTILE },
    ] as ReturnType<FrameworkRegistry['getAllFrameworks']>);
    vi.spyOn(FrameworkRegistry.prototype, 'summaries').mockReturnValue([
      { name: HOSTILE },
    ] as ReturnType<FrameworkRegistry['summaries']>);
    const parsed = read(listFrameworksTool());
    expectShown((parsed['frameworks'] as string[])[0]);
    expectShown((parsed['details'] as { name: string }[])[0]!.name);
  });

  it('analyze_file shows them in an import and keeps code lines whole', () => {
    const dir = mkdtempSync(join(SERVED_ROOT, 'canary-mcp-policy-'));
    roots.push(dir);
    const file = join(dir, 'auth.ts');
    const code = [
      'export function test_user_login() {',
      '\tconst a_b = `*${x}*`; // tab-indented',
      '\tif (ok) return "\u202e"',
      '}',
    ].join('\r\n');
    writeFileSync(file, code, 'utf-8');
    vi.spyOn(PatternMatcher.prototype, 'scan').mockReturnValue({
      ...new PatternMatcher().scan(dir),
      common_imports: [HOSTILE],
    });
    const parsed = read(analyzeFileTool({ file_path: file }));
    expectShown((parsed['imports'] as string[])[0]);
    const lines = parsed['context_snippets'] as string[];
    expect(lines[0]).toBe('export function test_user_login() {');
    expect(lines[1]).toBe('\tconst a_b = `*${x}*`; // tab-indented');
    expect(lines[2]).toBe('\tif (ok) return "\\u{202e}"');
    expect(parsed['file_functions']).toEqual(['test_user_login']);
  });

  it('run_tests keeps newlines, CRLF and tabs in output and shows the rest', () => {
    vi.spyOn(CanaryTestExecutor.prototype, 'execute').mockReturnValue([
      1,
      'FAIL a\n\tat x\r\n',
      `\u001b[31m${HOSTILE}`,
    ]);
    const parsed = read(
      runTestsTool({ test_file: join(SERVED_ROOT, 't', 'x.py') }),
    );
    expect(parsed['output']).toBe(
      `FAIL a\n\tat x\r\n${visible(`\u001b[31m${HOSTILE}`, { quote: false })}`,
    );
    expect(parsed['exit_code']).toBe(1);
  });
});

describe('MCP tool results: controls that must not change', () => {
  it('a normal name and Markdown metacharacters round-trip byte-for-byte', () => {
    const names = ['test_user_login', 'a_b*c`d`', '**bold** _x_ [l](u) #1'];
    const parsed = migrateWith(
      new MigrationReport({
        framework: 'test_user_login',
        shape: 'e2e-ui',
        dry_run: true,
        manual_followups: names,
      }),
    );
    expect(parsed['framework']).toBe('test_user_login');
    expect(parsed['manual_followups']).toEqual(names);
  });

  it('the tool prose quoting repository text goes through plain', () => {
    vi.spyOn(HarnessMigrator.prototype, 'detect').mockReturnValue(
      new MigrationContext({
        project_root: '/dir',
        is_harness_project: false,
        not_test_project_reason: `not a test project: ${HOSTILE}\nnext`,
      }),
    );
    const parsed = read(migrateTool({ target_dir: '', apply: false }));
    expect(parsed['error']).toBe('not a test project: fwredlinkgnp.exez next');
  });
});

describe('MCP tool results: a thrown error is not a bypass', () => {
  it('an impl that throws returns isError with its message through plain', () => {
    vi.spyOn(Scaffolder.prototype, 'scaffold').mockImplementation(() => {
      throw new Error(`EACCES: ${HOSTILE}`);
    });
    const out = initSuiteTool({ framework: 'pytest', target_dir: '' });
    expect(out.isError).toBe(true);
    expect(read(out)).toEqual({ error: 'EACCES: fwredlinkgnp.exez' });
  });

  it('a successful result carries no isError flag', () => {
    expect('isError' in listFrameworksTool()).toBe(false);
  });
});

describe('mcpResult walks every shape a result can take', () => {
  it('nested objects, arrays and keys are covered; non-strings pass', () => {
    const out = mcpResult({
      n: 3,
      f: 0.5,
      t: true,
      z: null,
      deep: { list: [[HOSTILE], { [HOSTILE]: HOSTILE }] },
    }) as Record<string, unknown>;
    expect(out['n']).toBe(3);
    expect(out['f']).toBe(0.5);
    expect(out['t']).toBe(true);
    expect(out['z']).toBeNull();
    const list = (out['deep'] as { list: unknown[] }).list;
    expectShown((list[0] as string[])[0]);
    expect(list[1]).toEqual({ [SHOWN]: SHOWN });
  });

  it('a __proto__ key stays data and never sets a prototype', () => {
    const input = JSON.parse('{"__proto__": {"polluted": "yes"}}') as object;
    const out = mcpResult(input) as Record<string, unknown>;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('values JSON cannot carry are dropped as JSON.stringify drops them', () => {
    const out = mcpResult({
      u: undefined,
      fn: () => 1,
      at: new Date(0),
    }) as Record<string, unknown>;
    expect(out).toEqual({ at: '1970-01-01T00:00:00.000Z' });
  });

  it('a nested multi-line field keeps its whitespace under a data parent', () => {
    const out = mcpResult({ wrap: { output: 'a\n\tb\u001b' } }) as {
      wrap: { output: string };
    };
    expect(out.wrap.output).toBe('a\n\tb\\x1b');
  });
});
