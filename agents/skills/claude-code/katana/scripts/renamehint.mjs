// renamehint -- was a removed test perhaps only retitled? (#1528)
//
// A guess for a person to check, never a verdict: nothing may read it to
// decide an alarm, an exit code or a ledger row. That is why it can stay
// simple. A test is its declaration line and the lines indented below it, and
// what else changed in the file is not looked at.

import { JS_DECL, Kind, PY_DEF_ANY } from './diffscan.mjs';
import { bothTexts } from './testindex.mjs';

const indentOf = (line) => line.length - line.trimStart().length;

/** The test a line declares: its title, and the `rest` of the line after it. */
function declaredOn(line) {
  const js = JS_DECL.exec(line);
  const m = js ?? PY_DEF_ANY.exec(line.trimStart());
  if (!m) return null;
  const name = js ? js[2] : m[1];
  if (!js && !name.startsWith('test')) return null;
  return { name, rest: line.slice(line.indexOf(m[0]) + m[0].length) };
}

/** The lines below line `i` that belong to it, with its own indent removed. */
function blockBelow(lines, i) {
  const at = indentOf(lines[i]);
  let end = i + 1;
  while (end < lines.length && (!lines[end] || indentOf(lines[end]) > at))
    end += 1;
  if (/^\s*[)}]/.test(lines[end] ?? '')) end += 1; // the closing `});`
  return lines.slice(i + 1, end).map((l) => l.slice(at));
}

/** Every test in `text`: its title, and all that follows the title. */
function testsIn(text) {
  const lines = text.split('\n').map((l) => l.trimEnd());
  return lines.flatMap((line, i) => {
    const test = declaredOn(line);
    if (!test) return [];
    const body = [test.rest, ...blockBelow(lines, i)].join('\n').trimEnd();
    return [{ name: test.name, body }];
  });
}

/** The one title a removed test's body has now, or undefined. */
function newTitle({ file, name }, repo, diff) {
  const texts = bothTexts(repo, diff, file);
  if (!texts) return undefined;
  const [was, now] = texts.map(testsIn);
  const body = was.find((t) => t.name === name)?.body;
  const same = (t) => t.body === body;
  const added = now
    .filter(same)
    .filter((t) => !was.some((o) => o.name === t.name));
  // Two tests that could be the one, on either side, are no hint at all.
  return added.length === 1 && was.filter(same).length === 1
    ? added[0].name
    : undefined;
}

/**
 * Deletion -> `{possible_rename}`, for the removals that have a likely new title.
 * Anything that goes wrong is no hint: the run does not depend on it.
 */
export function renameHints(deletions, repo, diff) {
  const hints = new Map();
  for (const d of deletions) {
    if (d.kind !== Kind.REMOVED) continue;
    try {
      const title = newTitle(d, repo, diff);
      if (title) hints.set(d, { possible_rename: title });
    } catch {
      // No hint.
    }
  }
  return hints;
}
