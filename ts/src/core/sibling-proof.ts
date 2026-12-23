/**
 * Does another test in the same `describe` prove the target runs (#1363)?
 *
 * "Refuses a delivery with no zone" asserts only `expect(credit).not
 * .toHaveBeenCalled()`. Alone it cannot tell "refused" from "never ran", but a
 * sibling asserting what a successful call produces can, so the suite is not
 * vacuous. In a 30-test sample from a consumer repo, all 30 findings of this
 * shape failed under mutation.
 */

import {
  isAssertion,
  isThrowingQuery,
  isWeakAssertion,
} from './assertion-vocabulary.js';
import { scanStructure } from './js-literals.js';
import type { LocalDecl } from './local-decls.js';
import type { TestBlock } from './static-linter.js';

export type SiblingFinder = (
  block: TestBlock,
  targets: ReadonlySet<string>,
  queriesThrow: boolean,
) => boolean;

const SUITE_CALL = /(?<![\w$.])(?:describe|suite|context)(?:\.\w+)*\s*\(/g;

/** `[open, close]` of every suite call: for `.each(table)(...)`, the second. */
function suiteSpans(code: string): [number, number][] {
  const { parens } = scanStructure(code);
  const spans: [number, number][] = [];
  for (const m of code.matchAll(SUITE_CALL)) {
    let open = m.index + m[0].length - 1;
    const first = parens.get(open);
    if (first === undefined) continue;
    const next = /^\s*\(/.exec(code.slice(first + 1, first + 80));
    if (next) open = first + next[0].length;
    const close = parens.get(open);
    if (close !== undefined) spans.push([open, close]);
  }
  return spans;
}

/** What one test contributes to the question, computed once per test. */
interface TestFacts {
  suite: number;
  words: Set<string>;
  /**
   * Names bound inside the test: two tests' `const r` are different things. A
   * target imported inside a test keeps its identity, so `direct` is exempt.
   */
  locals: Set<string>;
  /** Holds an assertion stronger than an absence or a trivial presence. */
  asserts: boolean;
  queries: boolean;
}

/**
 * A finder over one JS/TS file's runnable tests. The work is deferred to the
 * first question, since most files never raise one, and each test is read once
 * however many ask: a file of 1,200 absence-only tests took over 50 s when
 * every question re-read every sibling.
 */
export function siblingFinder(
  code: string,
  blocks: TestBlock[],
  inference: { direct: Set<string>; decls: LocalDecl[] } | null,
  linesOf: (block: TestBlock) => string[],
): SiblingFinder {
  let spans: [number, number][] | null = null;
  const cache = new Map<TestBlock, TestFacts>();

  /** The innermost suite's `(`, or -1 at the top level of the file. */
  const suiteOf = (at: number): number =>
    (spans ??= suiteSpans(code)).reduce(
      (inner, [open, close]) =>
        at > open && at < close && open > inner ? open : inner,
      -1,
    );

  const read = (block: TestBlock): TestFacts => {
    const lines = linesOf(block);
    const end = block.bodyStart + block.body.length;
    const inside = (inference?.decls ?? []).filter(
      (d) => d.start >= block.bodyStart && d.start < end,
    );
    return {
      suite: suiteOf(block.bodyStart),
      words: new Set(lines.join('\n').match(/[A-Za-z_$][\w$]*/g) ?? []),
      locals: new Set(inside.flatMap((d) => d.names)),
      asserts: lines.some(
        (l) => isAssertion(l, false) && !isWeakAssertion(l, false),
      ),
      queries: lines.some(isThrowingQuery),
    };
  };
  const factsOf = (block: TestBlock): TestFacts => {
    const facts = cache.get(block) ?? read(block);
    cache.set(block, facts);
    return facts;
  };

  return (block, targets, queriesThrow) => {
    const own = factsOf(block);
    const isDirect = (t: string) => inference?.direct.has(t) ?? false;
    const named = [...targets].filter(
      (t) => own.words.has(t) && (isDirect(t) || !own.locals.has(t)),
    );
    return blocks.some((other) => {
      if (other === block) return false;
      const theirs = factsOf(other);
      return (
        theirs.suite === own.suite &&
        (theirs.asserts || (queriesThrow && theirs.queries)) &&
        named.some(
          (t) => theirs.words.has(t) && (isDirect(t) || !theirs.locals.has(t)),
        )
      );
    });
  };
}
