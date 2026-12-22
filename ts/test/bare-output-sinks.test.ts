/**
 * Lint guard: a bare identifier handed to an output sink must be one a human
 * has reviewed as canary-owned (#2015, phase 3 of #1966).
 *
 * ./raw-output-sinks.test.ts checks every value COMPOSED into a `*.out` /
 * `*.err` argument. A bare argument (`deps.out(notice)`, `sink.err(line)`)
 * hides how its value was built, so that guard cannot see it by
 * construction. This one finds every such call in ts/src, on any receiver,
 * and requires each to be either:
 *
 *   - a SCREAMING_CASE constant (canary's own wording), or typed number,
 *     boolean or a string-literal union, which cannot carry a control
 *     character; or
 *   - listed in fixtures/bare-output-sinks-allowlist.json under
 *     `<file> <identifier>`, with the exact count and a reason that says why
 *     the value is canary-owned or neutralised field by field.
 *
 * A new bare sink fails until it is reviewed and listed, and a removed one
 * fails until its entry is lowered, so the list cannot rot silently.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const TS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWLIST = join(
  TS_ROOT,
  'test/fixtures/bare-output-sinks-allowlist.json',
);

const SAFE_FLAGS =
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.StringLiteral |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Null;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

/** `x.out(...)` / `x.err(...)` / `x.err?.(...)` on any receiver. */
const isSink = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) &&
  ts.isPropertyAccessExpression(n.expression) &&
  /^(out|err)$/.test(n.expression.name.text) &&
  n.arguments.length > 0;

/** The bare identifier a sink is handed, or null when the argument is not one. */
function bareArgument(call: ts.CallExpression): ts.Identifier | null {
  const arg = call.arguments[0]!;
  return ts.isIdentifier(arg) ? arg : null;
}

function selfEvidentlySafe(
  checker: ts.TypeChecker,
  id: ts.Identifier,
): boolean {
  if (/^[A-Z][A-Z0-9_]*$/.test(id.text)) return true;
  const type = checker.getTypeAtLocation(id);
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((t) => (t.flags & SAFE_FLAGS) !== 0);
}

type Scan = { sinks: number; bare: number; sites: Record<string, string[]> };

function scan(): Scan {
  const files = sourceFiles(join(TS_ROOT, 'src'));
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const result: Scan = { sinks: 0, bare: 0, sites: {} };
  for (const file of files) {
    const sf = program.getSourceFile(file)!;
    const rel = relative(TS_ROOT, file);
    const visit = (n: ts.Node): void => {
      if (isSink(n)) record(result, checker, sf, rel, n);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return result;
}

/** Count one sink call, and list it when its bare argument is not safe. */
function record(
  result: Scan,
  checker: ts.TypeChecker,
  sf: ts.SourceFile,
  rel: string,
  call: ts.CallExpression,
): void {
  result.sinks++;
  const id = bareArgument(call);
  if (id === null) return;
  result.bare++;
  if (selfEvidentlySafe(checker, id)) return;
  const line = sf.getLineAndCharacterOfPosition(id.getStart()).line;
  (result.sites[`${rel} ${id.text}`] ??= []).push(
    `${rel}:${line + 1} ${call.getText(sf)}`,
  );
}

const result = scan();
const allowed = JSON.parse(readFileSync(ALLOWLIST, 'utf8')) as {
  entries: Record<string, { count: number; reason: string }>;
};

describe('bare output sinks (#2015)', () => {
  it('scans a real denominator, so it cannot pass by matching nothing', () => {
    expect(result.sinks).toBeGreaterThan(300);
    expect(result.bare).toBeGreaterThan(20);
    expect(Object.keys(result.sites).length).toBeGreaterThan(5);
  });

  it('flags a planted bare sink on any receiver, and passes a constant', () => {
    const probe = (src: string): string[] => {
      const sf = ts.createSourceFile('p.ts', src, ts.ScriptTarget.ES2022, true);
      const found: string[] = [];
      const visit = (n: ts.Node): void => {
        const id = isSink(n) ? bareArgument(n) : null;
        if (id !== null && !/^[A-Z][A-Z0-9_]*$/.test(id.text))
          found.push(id.text);
        ts.forEachChild(n, visit);
      };
      visit(sf);
      return found;
    };
    expect(
      probe('deps.out(a); sink.err(b); ctx.deps.out(c); p.err?.(d)'),
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(probe('deps.out(NOTICE); deps.out(`x`); deps.out(f(y))')).toEqual(
      [],
    );
  });

  it('lists every unreviewed bare sink in the allowlist', () => {
    const extra = Object.keys(result.sites).filter(
      (k) => !(k in allowed.entries),
    );
    expect(extra.map((k) => result.sites[k]!.join('\n'))).toEqual([]);
  });

  it.each(Object.entries(allowed.entries))(
    '%s holds exactly its reviewed count, with a reason',
    (key, entry) => {
      expect(entry.reason.trim().length).toBeGreaterThan(20);
      const sites = result.sites[key] ?? [];
      // More: a new bare sink, listed in the message. Fewer: lower the entry.
      expect(sites.length, sites.join('\n')).toBe(entry.count);
    },
  );
});
