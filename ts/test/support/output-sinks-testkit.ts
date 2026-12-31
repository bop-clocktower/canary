/**
 * What the two output-sink guards (../raw-output-sinks.test.ts and
 * ../bare-output-sinks.test.ts) share: the parsed program, the types that
 * cannot carry a control character, and which calls are an output sink.
 *
 * A sink is `x.out(...)` / `x.err(...)` on any receiver (#2015), and also a
 * call through another name for one (#2089): `const say = json ? deps.err :
 * deps.out; say(...)`. Names are followed by symbol, not by spelling, until
 * nothing new turns up: a declaration, a later assignment, a destructured
 * `{ out }` or `{ out: say }`, an object field, and a parameter that some call
 * site hands a sink. (A path in `opts.out` is followed too, but never called.)
 * NOT followed: a sink returned from a function, or kept in an array or a Map.
 *
 * Not a suite (no `*.test.ts` name), so vitest never collects it.
 */
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

export const TS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

const SAFE_FLAGS =
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.StringLiteral |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Null;

/** Whether a value's type rules out a control character. */
export function safeType(checker: ts.TypeChecker, e: ts.Expression): boolean {
  const type = checker.getTypeAtLocation(e);
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((t) => (t.flags & SAFE_FLAGS) !== 0);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
};

type SinkCall = { sf: ts.SourceFile; call: ts.CallExpression };
export type SinkScan = {
  checker: ts.TypeChecker;
  files: number;
  sinks: SinkCall[];
};

function each(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => each(child, visit));
}

/** `(e)`, `e!`, `e as T` -> `e`. */
function unwrap(e: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isAsExpression(e)
    ? unwrap(e.expression)
    : e;
}

/** The operands `e` may evaluate to: `c ? a : b`, `a ?? b`. */
function branches(e: ts.Expression): ts.Expression[] {
  if (ts.isConditionalExpression(e)) return [e.whenTrue, e.whenFalse];
  return ts.isBinaryExpression(e) ? [e.left, e.right] : [];
}

const isSinkName = (name: string) => name === 'out' || name === 'err';

/** Follows sinks through the names that hold them. */
class Sinks {
  // By declaration: the checker clones an object type's property symbols.
  private readonly held = new Set<ts.Node>();

  constructor(private readonly checker: ts.TypeChecker) {}

  /** Whether `raw` evaluates to a sink, as far as is known so far. */
  has(raw: ts.Expression): boolean {
    const e = unwrap(raw);
    const either = branches(e);
    if (either.length > 0) return either.some((b) => this.has(b));
    if (ts.isElementAccessExpression(e))
      return (
        ts.isStringLiteral(e.argumentExpression) &&
        isSinkName(e.argumentExpression.text)
      );
    if (ts.isPropertyAccessExpression(e))
      return isSinkName(e.name.text) || this.holds(e.name);
    if (ts.isCallExpression(e)) return this.isBound(e);
    return ts.isIdentifier(e) && this.holds(e);
  }

  /** `deps.out.bind(deps)`. */
  private isBound(e: ts.CallExpression): boolean {
    const c = e.expression;
    return (
      ts.isPropertyAccessExpression(c) &&
      c.name.text === 'bind' &&
      this.has(c.expression)
    );
  }

  private holds(name: ts.Node): boolean {
    return this.isHeld(this.checker.getSymbolAtLocation(name));
  }

  private isHeld(symbol: ts.Symbol | undefined): boolean {
    const at = symbol?.valueDeclaration;
    return at !== undefined && this.held.has(at);
  }

  /** Record that `symbol` holds a sink; true when that is news. */
  private hold(symbol: ts.Symbol | undefined): boolean {
    const at = symbol?.valueDeclaration;
    if (at === undefined || this.held.has(at)) return false;
    this.held.add(at);
    return true;
  }

  private take(value: ts.Expression, ...names: (ts.Node | undefined)[]) {
    if (!this.has(value)) return false;
    return names
      .map((n) => n && this.hold(this.checker.getSymbolAtLocation(n)))
      .some(Boolean);
  }

  /** What one node newly names as a sink. */
  learn(n: ts.Node): boolean {
    if (ts.isVariableDeclaration(n) && n.initializer)
      return this.take(n.initializer, n.name);
    if (ts.isBindingElement(n)) return this.learnElement(n);
    if (ts.isBinaryExpression(n)) return this.learnAssignment(n);
    if (ts.isPropertyAssignment(n)) return this.learnField(n, n.initializer);
    if (ts.isShorthandPropertyAssignment(n)) return this.learnField(n, n.name);
    return ts.isCallExpression(n) || ts.isNewExpression(n)
      ? this.learnParameters(n)
      : false;
  }

  /** `say = deps.out`, `io.say = deps.out`. */
  private learnAssignment(n: ts.BinaryExpression): boolean {
    if (n.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
    const to = unwrap(n.left);
    return this.take(n.right, ts.isPropertyAccessExpression(to) ? to.name : to);
  }

  /** `const { out } = deps`, `({ err: say }) => ...`. */
  private learnElement(n: ts.BindingElement): boolean {
    const from = n.propertyName ?? n.name;
    if (!ts.isIdentifier(from) || !ts.isObjectBindingPattern(n.parent))
      return false;
    if (!isSinkName(from.text)) return false;
    return this.hold(this.checker.getSymbolAtLocation(n.name));
  }

  /** `{ say: deps.out }`: the field as written, and as its type declares it. */
  private learnField(
    n: ts.PropertyAssignment | ts.ShorthandPropertyAssignment,
    value: ts.Expression,
  ): boolean {
    const known = ts.isShorthandPropertyAssignment(n)
      ? this.isHeld(this.checker.getShorthandAssignmentValueSymbol(n))
      : this.has(value);
    if (!known) return false;
    const field = n.name.getText();
    const own = this.checker.getTypeAtLocation(n.parent).getProperty(field);
    const declared = this.checker
      .getContextualType(n.parent)
      ?.getProperty(field);
    return [own, declared].map((s) => this.hold(s)).some(Boolean);
  }

  /** `announce(paths, deps.out)`: the callee's parameter is a sink. */
  private learnParameters(n: ts.CallExpression | ts.NewExpression): boolean {
    const given = (n.arguments ?? []).map((a) => this.has(a));
    if (!given.includes(true)) return false;
    const params =
      this.checker.getResolvedSignature(n)?.getDeclaration()?.parameters ?? [];
    return given
      .map(
        (is, i) =>
          is &&
          params[i] !== undefined &&
          this.take(n.arguments![i]!, params[i].name),
      )
      .some(Boolean);
  }
}

function scan(program: ts.Program, files: readonly string[]): SinkScan {
  const checker = program.getTypeChecker();
  const sources = files.map((f) => program.getSourceFile(f)!);
  const sinks = new Sinks(checker);
  for (let more = true; more;) {
    more = false;
    for (const sf of sources)
      each(sf, (n) => {
        if (sinks.learn(n)) more = true;
      });
  }
  const found: SinkCall[] = [];
  for (const sf of sources)
    each(sf, (n) => {
      if (
        ts.isCallExpression(n) &&
        n.arguments.length > 0 &&
        sinks.has(n.expression)
      )
        found.push({ sf, call: n });
    });
  return { checker, files: files.length, sinks: found };
}

/** Every output sink in ts/src. */
export function scanSource(): SinkScan {
  const files = sourceFiles(join(TS_ROOT, 'src'));
  return scan(ts.createProgram(files, OPTIONS), files);
}

const PLANT_HEAD = `
interface Deps { out(s: string): void; err(s: string): void }
declare const deps: Deps, sink: Deps, ctx: { deps: Deps };
declare const p: { err?: (s: string) => void }, opts: { out: string };
declare const ok: boolean, name: string, a: string, b: string, c: string;
declare const NOTICE: string;
declare function text(v: unknown): string;
declare function md(v: unknown): string;
declare const pc: { bold(s: string): string };
`;

/**
 * A plant needs the ES library only. Without `lib` and `types`, each one-line
 * plant also loads the DOM and @types/node.
 */
const PLANT_OPTIONS: ts.CompilerOptions = {
  ...OPTIONS,
  lib: ['lib.es2022.d.ts'],
  types: [],
};

/** The library files, parsed once: a guard scans dozens of plants. */
const plantLibs = new Map<string, ts.SourceFile | undefined>();

/** Every output sink in a planted source that may use PLANT_HEAD's names. */
export function scanPlant(src: string): SinkScan {
  const file = '/plant.ts';
  const host = ts.createCompilerHost(PLANT_OPTIONS);
  const { getSourceFile } = host;
  const planted = ts.createSourceFile(
    file,
    `${PLANT_HEAD}${src}\nexport {};`,
    ts.ScriptTarget.ES2022,
    true,
  );
  host.getSourceFile = (path, ...rest) => {
    if (path === file) return planted;
    if (!plantLibs.has(path))
      plantLibs.set(path, getSourceFile.call(host, path, ...rest));
    return plantLibs.get(path);
  };
  host.fileExists = (path) => path === file || ts.sys.fileExists(path);
  return scan(ts.createProgram([file], PLANT_OPTIONS, host), [file]);
}

/** Aliases of a sink, each printing its argument through it (#2089). */
export const ALIASED: Record<string, (arg: string) => string> = {
  'a const': (v) => `const say = deps.out; say(${v});`,
  'a ternary': (v) => `const say = ok ? deps.out : deps.err; say(${v});`,
  'a ternary called in place': (v) => `(ok ? deps.out : deps.err)(${v});`,
  'a fallback': (v) => `const say = p.err ?? deps.out; say(${v});`,
  'an alias of an alias': (v) => `const x = deps.err; const y = x; y(${v});`,
  'a later assignment': (v) =>
    `let say: (s: string) => void; say = deps.out; say(${v});`,
  'a destructured name': (v) => `const { out } = deps; out(${v});`,
  'a renamed destructured name': (v) => `const { err: say } = deps; say(${v});`,
  'a destructured parameter': (v) =>
    `function f({ out }: Deps) { out(${v}); } f(deps);`,
  'a parameter a caller hands a sink': (v) =>
    `function f(say: (s: string) => void) { say(${v}); } f(deps.err);`,
  'a parameter passed on, declared before its first caller': (v) =>
    `function f(x: (s: string) => void) { g(x); }
     function g(y: (s: string) => void) { y(${v}); } f(deps.out);`,
  'an object field': (v) =>
    `const io: { say(s: string): void } = { say: deps.out }; io.say(${v});`,
  'a shorthand field': (v) =>
    `const say = deps.out; const io = { say }; io.say(${v});`,
  'a bound method': (v) => `const say = deps.out.bind(deps); say(${v});`,
  'an element access': (v) => `deps['out'](${v});`,
  'an optional call': (v) => `const say = p.err; say?.(${v});`,
};
