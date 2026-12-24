// junit-cases -- the <testcase> elements of a JUnit XML report. Shared by
// canary-unquarantine and canary-savant, so the two read one case's identity
// the same way (#2084). test/fixtures/junit-conformance.json holds them and the
// engine's and npm's own readers to the same keys and outcomes.

const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };

/** One entity or character reference; an unknown one is kept as written. */
function decodeOne(raw, ref) {
  if (!ref.startsWith('#')) return ENTITIES[ref];
  const cp = Number(ref[1] === 'x' ? `0${ref.slice(1)}` : ref.slice(1));
  return cp <= 0x10ffff ? String.fromCodePoint(cp) : raw;
}

const decode = (s) =>
  s.replace(/&(#x[0-9A-Fa-f]+|#\d+|quot|apos|lt|gt|amp);/g, decodeOne);

/** A tag's attributes, whole names only: `name` is never read off `classname`. */
const attrsOf = (tag) =>
  new Map(
    [...tag.matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
      (m) => [m[1], decode(m[2] ?? m[3])],
    ),
  );

/** CDATA and comments: a test's own output there can quote any tag. */
const QUOTED = /<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<!--[\s\S]*?(?:-->|$)/g;

// A suite opening, or a whole case. Quoted values are skipped as units: a raw
// `>` is legal inside one.
const TOKEN =
  /<testsuite(?=[\s>])|<testcase\b((?:"[^"]*"|'[^']*'|[^'"<>])*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;

/**
 * Every <testcase>, in report order, with its attributes decoded. `file` is ''
 * when the report names none, as pytest's default xunit2 does not; it is never
 * guessed from `classname`, which also holds the test's classes. `suite`
 * numbers the last <testsuite> opened before the case.
 *
 * @param {string} xml
 * @returns {{classname: string, name: string, file: string, suite: number,
 *            body: string}[]}
 */
export function junitTestcases(xml) {
  const cases = [];
  let suite = 0;
  for (const [, tag, body] of xml.replace(QUOTED, '').matchAll(TOKEN)) {
    if (tag === undefined) {
      suite += 1;
      continue;
    }
    const attrs = attrsOf(tag);
    const of = (name) => attrs.get(name) ?? '';
    cases.push({
      classname: of('classname'),
      name: of('name'),
      file: of('file'),
      suite,
      body: body ?? '',
    });
  }
  return cases;
}
