/**
 * The planted sources both output-sink guards scan, to prove that each one
 * still catches a sink. Not a suite, like ./output-sinks-testkit.ts.
 */
import ts from 'typescript';

import { OPTIONS, scan, type SinkScan } from './output-sinks-testkit.js';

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
