/**
 * Does a test reach the target its `@covers` tag names (#1982, #1986)?
 *
 * The tag is the author's own claim, and an unmet one may block a promotion. So
 * a plain "no" needs evidence: when the target sits behind something this file
 * cannot show, the answer is a counted abstention, never a finding.
 */

import type { LocalDecl } from './local-decls.js';
import {
  closeOverLocals,
  type HelperVerdict,
  helperVerdict,
  identifierPattern,
  mentionsAny,
  type TargetReach,
} from './target-reach.js';

/** One `@covers` symbol, as one test sees it. */
export interface AnnotatedTarget {
  /** As written: `save`, or a member path such as `list.GET`. */
  symbol: string;
  /** Declarations outside every test. */
  shared: LocalDecl[];
  /** Declarations inside this test. */
  own: LocalDecl[];
  reach: TargetReach;
  /** Names reaching the first name of the path: `list`, or `s = new Store()`. */
  root: Set<string>;
}

export type AnnotatedVerdict = HelperVerdict | 'opaque';

export const OPAQUE_MEMBER_REASON =
  'the object named in the @covers tag is handed on or read dynamically, so the member it calls cannot be seen and VAC-002 abstains rather than guess';

/** `list.GET` split into the object it is read from and the member. */
function splitMember(symbol: string): [string, string] | null {
  const dot = symbol.lastIndexOf('.');
  return dot < 0 ? null : [symbol.slice(0, dot), symbol.slice(dot + 1)];
}

/**
 * The local names a destructuring gives the member: `GET` or `read`, from
 * `const { POST, GET: read } = list`. `skip` drops a match by its offset.
 */
export function destructuredMember(
  code: string,
  symbol: string,
  skip: (at: number) => boolean = () => false,
): string[] {
  const split = splitMember(symbol);
  if (split === null) return [];
  const [object, member] = split;
  const re = new RegExp(
    `\\{([^{}]*)\\}\\s*(?::[^=;\\n]+)?=\\s*\\(?\\s*${identifierPattern(object).source}(?!\\s*[?!]?[.([])`,
    'g',
  );
  return [...code.matchAll(re)]
    .filter((m) => !skip(m.index))
    .flatMap((m) => m[1]!.split(','))
    .flatMap((piece) => {
      const [key, local = key] = piece.split('=')[0]!.split(':');
      return key!.trim() === member ? [local!.trim()] : [];
    });
}

/** Every name this test may use for the target, its own bindings included. */
export function ownTargets(target: AnnotatedTarget): Set<string> {
  return closeOverLocals(
    target.own,
    new Set([...target.reach.reaching, ...ownRoot(target)]),
  );
}

export function annotatedVerdict(
  body: string,
  target: AnnotatedTarget,
): AnnotatedVerdict {
  const { reach, own, symbol } = target;
  if (destructuredMember(body, symbol).length > 0) return 'invoked';
  // A name this test binds for itself is not the file's helper of that name.
  const mine = new Set(own.flatMap((d) => d.names));
  const outer = (names: Set<string>) =>
    new Set([...names].filter((n) => reach.direct.has(n) || !mine.has(n)));
  const verdict = helperVerdict(body, {
    direct: reach.direct,
    oneLevel: outer(reach.oneLevel),
    reaching: outer(reach.reaching),
    unresolved: outer(reach.unresolved),
  });
  return verdict === 'never' ? memberVerdict(body, target) : verdict;
}

function ownRoot({ own, root }: AnnotatedTarget): Set<string> {
  return closeOverLocals(own, root);
}

/**
 * A member path not written out: `Store.save` run as `s.save()`, or `list`
 * passed to something that may call `GET`. Read over the test and the bodies of
 * the helpers it names.
 */
function memberVerdict(
  body: string,
  target: AnnotatedTarget,
): AnnotatedVerdict {
  const split = splitMember(target.symbol);
  if (split === null) return 'never';
  const root = ownRoot(target);
  const text = [
    body,
    ...target.shared
      .filter((d) => mentionsAny(body, new Set(d.names)))
      .map((d) => d.body),
  ].join('\n');
  const used = [...root].filter((n) => identifierPattern(n).test(text));
  if (used.length === 0) return 'never';
  const access = `\\s*[?!]?\\.\\s*${identifierPattern(split[1]).source}`;
  const reads = used.some((n) =>
    new RegExp(`${identifierPattern(n).source}(?:\\([^()]*\\))?${access}`).test(
      text,
    ),
  );
  if (reads) return 'invoked';
  // `.save` on something else, `list[method]`, or `callAll(list)`.
  const opaque =
    new RegExp(access).test(text) ||
    objectNames(target).some((n) =>
      new RegExp(
        `(?:[(,[]|\\.\\.\\.)\\s*${identifierPattern(n).source}\\s*[,)\\]}]|${identifierPattern(n).source}\\s*(?:\\?\\.)?\\[`,
      ).test(text),
    );
  return opaque ? 'opaque' : 'never';
}

/** The path's object, and the names bound to it or to an instance of it. */
function objectNames({ symbol, own, shared }: AnnotatedTarget): string[] {
  const names = [splitMember(symbol)![0]];
  for (const d of [...shared, ...own]) {
    const bound = names.some((n) =>
      new RegExp(
        `^\\s*(?:new\\s+)?${identifierPattern(n).source}\\s*(?:\\([^()]*\\))?\\s*$`,
      ).test(d.body),
    );
    // One name only: a destructured part is not the object.
    if (bound && d.names.length === 1) names.push(d.names[0]!);
  }
  return names;
}
