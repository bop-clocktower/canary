/**
 * Lint guard: repository text must not be interpolated raw into
 * `deps.out` / `deps.err` (#1966).
 *
 * Every `deps.out(...)` / `deps.err(...)` call in ts/src is parsed with the
 * TypeScript checker. When its argument is composed (a template literal, a `+`
 * concatenation, a ternary, or a picocolors `pc.*(...)` wrapper around one),
 * each interpolated value must be one of:
 *
 *   - a call to a neutraliser (NEUTRALISERS: core/hardening, showPath, the
 *     `ensureAscii` JSON writers);
 *   - a literal or a SCREAMING_CASE constant (canary's own glyphs);
 *   - typed number, boolean, null/undefined or a string-literal union, which
 *     cannot carry a control character.
 *
 * Anything else is a raw sink. Sinks not yet migrated are listed per file in
 * fixtures/raw-output-sinks-allowlist.json, and the count must match EXACTLY:
 * a new raw sink fails here, and so does a migrated one until its entry is
 * lowered, so the allowlist only ever shrinks. To remove an entry, wrap the
 * values at the call site (`text(x)`, `block(x)`, `md(x)`), run this file,
 * and lower or delete the file's count to what the failure message reports.
 *
 * Every receiver is scanned (#2015): `deps.out`, `ctx.deps.out`, `sink.out`,
 * `probe.err?.(...)`. A bare argument (`deps.out(report)`) is not composed,
 * so this file does not count it; ./bare-output-sinks.test.ts does, against
 * a reviewed list of canary-owned identifiers.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const TS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWLIST = join(
  TS_ROOT,
  'test/fixtures/raw-output-sinks-allowlist.json',
);

const NEUTRALISERS = new Set([
  'text',
  'block',
  'runnerOutput',
  'plain',
  'md',
  'visible',
  'showPath',
  'jsonIndent2',
  'ensureAscii',
  // WorkflowMapping.toJson: ensureAscii(JSON.stringify(...)), like jsonIndent2.
  'toJson',
  // #2004: content-free error reasons, built from an errno code, an error
  // name and a parser position only, never the message's quoted bytes.
  'jsonErrorReason',
  'systemErrorReason',
  // guardian/safe-text.ts: `plain(warning, 2000)`, a config warning's own clamp.
  'configWarning',
]);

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

const isPc = (e: ts.Expression): e is ts.CallExpression =>
  ts.isCallExpression(e) &&
  ts.isPropertyAccessExpression(e.expression) &&
  ts.isIdentifier(e.expression.expression) &&
  e.expression.expression.text === 'pc';

const isConcat = (e: ts.Expression): e is ts.BinaryExpression =>
  ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** The values a composed argument interpolates; [] when it is not composed. */
function interpolated(e: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(e)) return interpolated(e.expression);
  if (ts.isTemplateExpression(e))
    return e.templateSpans.flatMap((s) => leaf(s.expression));
  if (isConcat(e)) return [...leaf(e.left), ...leaf(e.right)];
  if (ts.isConditionalExpression(e))
    return [...leaf(e.whenTrue), ...leaf(e.whenFalse)];
  if (isPc(e)) return e.arguments.flatMap((a) => leaf(a));
  return [];
}

function leaf(e: ts.Expression): ts.Expression[] {
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [];
  const inner = interpolated(e);
  const composed =
    ts.isParenthesizedExpression(e) ||
    ts.isTemplateExpression(e) ||
    isConcat(e) ||
    ts.isConditionalExpression(e) ||
    isPc(e);
  return composed ? inner : [e];
}

function calleeName(call: ts.CallExpression): string {
  const c = call.expression;
  if (ts.isIdentifier(c)) return c.text;
  return ts.isPropertyAccessExpression(c) ? c.name.text : '';
}

function safeType(checker: ts.TypeChecker, e: ts.Expression): boolean {
  const type = checker.getTypeAtLocation(e);
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((t) => (t.flags & SAFE_FLAGS) !== 0);
}

function isSafe(checker: ts.TypeChecker, e: ts.Expression): boolean {
  if (ts.isNumericLiteral(e)) return true;
  if (ts.isIdentifier(e) && /^[A-Z][A-Z0-9_]*$/.test(e.text)) return true;
  if (ts.isCallExpression(e) && NEUTRALISERS.has(calleeName(e))) return true;
  const pad = ts.isCallExpression(e) && /^pad(End|Start)$/.test(calleeName(e));
  if (pad && ts.isPropertyAccessExpression(e.expression))
    return isSafe(checker, e.expression.expression);
  return safeType(checker, e);
}

// Any receiver (#2015): `deps.out`, `ctx.deps.out`, `sink.out`, `probe.err?.`.
// A non-stream `err` (a validator's reporter) holds only literals today, so
// it passes as one; were it to interpolate, its message would reach a stream.
const isSink = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) &&
  ts.isPropertyAccessExpression(n.expression) &&
  /^(out|err)$/.test(n.expression.name.text) &&
  n.arguments.length > 0;

type Scan = {
  files: number;
  sinks: number;
  values: number;
  raw: Record<string, string[]>;
};

/** Count one sink and file each raw value it interpolates under its path. */
function record(
  checker: ts.TypeChecker,
  sf: ts.SourceFile,
  sink: ts.CallExpression,
  result: Scan,
): void {
  const rel = relative(TS_ROOT, sf.fileName);
  result.sinks++;
  for (const value of interpolated(sink.arguments[0]!)) {
    result.values++;
    if (isSafe(checker, value)) continue;
    const line = sf.getLineAndCharacterOfPosition(value.getStart()).line;
    (result.raw[rel] ??= []).push(`${rel}:${line + 1} ${value.getText()}`);
  }
}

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
  const result: Scan = { files: files.length, sinks: 0, values: 0, raw: {} };
  for (const file of files) {
    const sf = program.getSourceFile(file)!;
    const visit = (n: ts.Node): void => {
      if (isSink(n)) record(checker, sf, n, result);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return result;
}

const result = scan();
const allowed = JSON.parse(readFileSync(ALLOWLIST, 'utf8')) as {
  files: Record<string, number>;
};

describe('raw output sinks (#1966)', () => {
  it('scans a real denominator, so it cannot pass by matching nothing', () => {
    expect(result.files).toBeGreaterThan(200);
    expect(result.sinks).toBeGreaterThan(300);
    expect(result.values).toBeGreaterThan(300);
  });

  it('flags a planted raw sink and passes its wrapped twin', () => {
    const probe = (src: string): string[] => {
      const sf = ts.createSourceFile('p.ts', src, ts.ScriptTarget.ES2022, true);
      const found: string[] = [];
      const visit = (n: ts.Node): void => {
        if (isSink(n))
          for (const v of interpolated(n.arguments[0]!))
            if (!NEUTRALISERS.has(ts.isCallExpression(v) ? calleeName(v) : ''))
              found.push(v.getText());
        ts.forEachChild(n, visit);
      };
      visit(sf);
      return found;
    };
    expect(probe('deps.out(`a ${pc.bold(name)} ${x + y}`)')).toEqual([
      'name',
      'x',
      'y',
    ]);
    expect(probe('deps.err(`a ${pc.bold(text(name))} ${md(x)}`)')).toEqual([]);
  });

  it('lists every file with a raw sink in the allowlist', () => {
    const extra = Object.keys(result.raw).filter((f) => !(f in allowed.files));
    expect(extra.map((f) => result.raw[f]!.join('\n'))).toEqual([]);
  });

  // #2015 migrated the last two sites, so the list is empty and stays so: a
  // new raw sink is wrapped where it is interpolated, never listed here.
  it('keeps the allowlist empty', () => {
    expect(allowed.files).toEqual({});
  });

  it('finds no raw sink anywhere in ts/src', () => {
    expect(Object.values(result.raw).flat()).toEqual([]);
  });
});
