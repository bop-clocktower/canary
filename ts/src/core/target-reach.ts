/**
 * Does a test reach its target, directly or through the file's own helpers?
 *
 * Shared by both ways the vacuity scanner knows a target: names inferred from
 * the imports, and the name an author wrote after `@covers`. They were judged by
 * different code, so a helper that cleared an unannotated test got the same
 * test reported once somebody annotated it (#1982).
 *
 * Every function reads STRING-BLANKED code (see `blankStringContent`).
 */

import type { LocalDecl } from './local-decls.js';

/** The names that stand for a target in one file, by how far away they are. */
export interface TargetReach {
  direct: Set<string>;
  /** Helpers whose own body names the target. */
  oneLevel: Set<string>;
  /** Everything above, plus helpers any number of levels away. */
  reaching: Set<string>;
  /** Same-file names whose body could not be read. */
  unresolved: Set<string>;
}

/** How a test reaches its target, if it does (#1170). */
export type HelperVerdict = 'invoked' | 'deeper' | 'unresolved' | 'never';

export const HELPER_ABSTAIN_REASON = {
  deeper:
    'target reached only through more than one level of same-file helpers, so VAC-002 abstains rather than guess',
  unresolved:
    'test calls a same-file helper whose body could not be resolved, so VAC-002 abstains rather than guess',
} as const;

/**
 * A pattern matching `name` as a whole identifier.
 *
 * NOT `\b${name}\b`, which is wrong for the `$` that JS identifiers allow and
 * `\w` does not. `\b` sits between a `\w` and a non-`\w`, so `\b$fetch\b` can
 * only match after a word character -- a `$`-prefixed import never matched at
 * all, and `\bfoo$bar\b` can never match. That silently shrank the target set,
 * producing a `VAC-002` false positive on a test invoking its target on the only
 * line it had. Lookarounds over `[\w$]` give the boundary JS actually has.
 *
 * `name` may be a member path (`list.GET`, from `@covers`): its dots also match
 * `?.`, `!.` and a line break, because Prettier wraps a chain that way. Each
 * part is escaped, so a `$` in a name is never read as a metacharacter.
 */
export function identifierPattern(name: string): RegExp {
  const path = name
    .split('.')
    .map((part) => part.replace(/[*+?^${}()|[\]\\]/g, '\\$&'))
    .join(MEMBER_DOT);
  return new RegExp(`(?<![\\w$])${path}(?![\\w$])`);
}

const MEMBER_DOT = '\\s*(?:\\?|!)?\\.\\s*';

/** Does `text` name any symbol in `targets`? */
export function mentionsAny(
  text: string,
  targets: Set<string> | null,
): boolean {
  return (
    targets !== null &&
    [...targets].some((t) => identifierPattern(t).test(text))
  );
}

/**
 * Grow `targets` with local declarations that themselves reach a target, to a
 * fixpoint.
 *
 * This is the concession the issue asked for. Without it, a test that goes
 * through a helper defined in the same file -- `roundTrip()` calling
 * `load(save(v))` -- reads as never touching its target, and the rule
 * confidently reports a correct test as vacuous. One hop covers the common
 * case; the fixpoint covers a chain of them.
 *
 * VAC-003/VAC-005 read this closure. VAC-002 does not: since #1170 it credits
 * one helper level only and treats the rest of the chain as an abstention (see
 * `helperVerdict`).
 */
export function closeOverLocals(
  decls: LocalDecl[],
  targets: Set<string>,
): Set<string> {
  const reaching = new Set(targets);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of decls) {
      if (d.names.every((n) => reaching.has(n))) continue;
      if (!mentionsAny(d.body, reaching)) continue;
      for (const n of d.names) reaching.add(n);
      grew = true;
    }
  }
  return reaching;
}

/** Local names whose OWN body names a direct target: one level, no further. */
export function oneLevelHelpers(
  decls: LocalDecl[],
  direct: Set<string>,
): Set<string> {
  const names = new Set<string>();
  for (const d of decls) {
    if (!mentionsAny(d.body, direct)) continue;
    for (const n of d.names) if (!direct.has(n)) names.add(n);
  }
  return names;
}

/**
 * `let parse;` / `let parse: Parser;` -- a module-scope name with no
 * initializer, typically assigned later (usually in a hook) by a plain
 * assignment. Unless
 * that assignment reaches the target (see `reachingHookAssigns`, #1672), its
 * body cannot be resolved, so a test that calls it abstains (#1170) rather
 * than being judged on a helper nobody read.
 */
const JS_UNINITIALIZED_DECL =
  /(?:^|\n)[^\S\n]*(?:let|var)\s+([A-Za-z_$][\w$]*)\s*(?::(?:[^=;\n]|=>)+)?;/g;

export function unresolvedNames(code: string, decls: LocalDecl[]): Set<string> {
  const resolved = new Set(decls.flatMap((d) => d.names));
  const names = new Set<string>();
  JS_UNINITIALIZED_DECL.lastIndex = 0;
  for (const m of code.matchAll(JS_UNINITIALIZED_DECL)) {
    if (!resolved.has(m[1]!)) names.add(m[1]!);
  }
  return names;
}

/**
 * `const { a, b } = mod as T` -- a rebinding of a direct target is itself
 * direct, not a helper level (#1751). Without this the describe.each module
 * above sat one level down, so every helper over its destructured functions
 * was two levels down and abstained (#1170).
 */
export function bindAliases(decls: LocalDecl[], direct: Set<string>): void {
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of decls) {
      const [, root, members] = ALIAS_RHS.exec(d.body) ?? [];
      if (root === undefined) continue;
      const path = (root + members!).replace(/\s/g, '');
      if (!direct.has(root) && !direct.has(path)) continue;
      if (d.names.every((n) => direct.has(n))) continue;
      for (const n of d.names) direct.add(n);
      grew = true;
    }
  }
}

/** `mod`, `(mod)`, `mod.default`, `mod as T`, `mod satisfies T`. */
const ALIAS_RHS =
  /^\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?((?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*(?:(?:as|satisfies)\b[\s\S]*)?$/;

/**
 * The approved contract for #1170, in order:
 *
 * 1. the body names an imported target -- invoked;
 * 2. it names a same-file helper whose OWN body names one -- invoked, exactly
 *    one level deep;
 * 3. it names a helper that reaches only through further helpers -- `deeper`;
 * 4. it CALLS a same-file name whose body could not be read -- `unresolved`;
 * 5. otherwise `never`, which is the real VAC-002 and still reported.
 *
 * 3 and 4 abstain rather than pass: the fixpoint closure used to answer them
 * silently, and a helper chain the scanner cannot see the end of is not proof
 * the target ran.
 */
export function helperVerdict(
  body: string,
  reach: TargetReach | null,
): HelperVerdict {
  if (reach === null) return 'invoked';
  if (mentionsAny(body, reach.direct)) return 'invoked';
  if (mentionsAny(body, reach.oneLevel)) return 'invoked';
  if (mentionsAny(body, reach.reaching)) return 'deeper';
  const calls = [...reach.unresolved].some((n) =>
    new RegExp(`${identifierPattern(n).source}\\s*\\(`).test(body),
  );
  return calls ? 'unresolved' : 'never';
}
