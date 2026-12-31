// BH001 exemption (#2096): a clock value captured only to bracket a call.
//
//   const before = Date.now();
//   const row = save();
//   expect(row.at).toBeGreaterThanOrEqual(before);
//
// The assertion holds on any date, so there is nothing to freeze. The bar is
// deliberately narrow, because `expect(FIXTURE.expiresAt).toBeGreaterThan(now)`
// looks almost the same and IS a calendar bomb.

// The whole right-hand side is one clock read: an offset is not a baseline.
const BASELINE =
  /^\s*(?:(?:const|let|var)\s+)?([A-Za-z_]\w*)\s*=\s*(?:Date\.now\(\)|new Date\(\)(?:\.getTime\(\))?|time\.time\(\)|(?:datetime\.)?datetime\.(?:now|utcnow)\([\w.]*\))\s*;?\s*$/;

// Names bound to the result of a call, which is what a bracket surrounds.
const PRODUCED = [
  /\b(?:const|let|var)\s+([A-Za-z_]\w*)\s*=[^=].*(?:\(|\bawait\b)/,
  /\b(?:const|let|var)\s*[{[]([^}\]]*)[}\]]\s*=.*(?:\(|\bawait\b)/,
  /^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=[^=].*(?:\(|\bawait\b)/,
];

const ORDERED = String.raw`(?:<=|>=|(?<![=<>-])[<>](?![<>=]))`;
const MATCHER = String.raw`\.toBe(?:Greater|Less)Than(?:OrEqual)?\s*\(`;
const STATEMENT_LINES = 5;

/** The line with strings and trailing comments dropped. */
const bare = (line) =>
  line
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""')
    .replace(/(?:\/\/|#).*$/, '');

const indentOf = (line) => line.length - line.trimStart().length;

/** Line indexes of the block holding line `i`: nothing indented less than it. */
function blockAround(lines, i) {
  const depth = indentOf(lines[i]);
  const inside = (j) => !lines[j].trim() || indentOf(lines[j]) >= depth;
  let start = i;
  while (start > 0 && inside(start - 1)) start -= 1;
  let end = i + 1;
  while (end < lines.length && inside(end)) end += 1;
  return { start, end };
}

/** The line, plus the earlier ones of a statement prettier wrapped. */
function statementAt(lines, j) {
  let from = j;
  while (
    from > 0 &&
    j - from < STATEMENT_LINES &&
    (/[([,&|]\s*$/.test(bare(lines[from - 1])) ||
      /^\s*[.)\]<>=]/.test(lines[from]))
  ) {
    from -= 1;
  }
  return lines
    .slice(from, j + 1)
    .map(bare)
    .join(' ');
}

/** True when every mention of `name` is an operand of an ordered comparison. */
function onlyCompared(statement, name) {
  const id = String.raw`(?<![\w$.])${name}(?![\w$])`;
  const offset = String.raw`(?:\s*[-+]\s*[\w.]+)?`;
  const operand = [
    String.raw`${ORDERED}\s*${id}${offset}`,
    String.raw`${id}${offset}\s*${ORDERED}`,
    String.raw`${MATCHER}\s*${id}${offset}\s*,?\s*\)`,
    String.raw`\bexpect\(\s*${id}\s*\)\s*(?=${MATCHER})`,
  ].join('|');
  const rest = statement.replace(new RegExp(operand, 'g'), ' ');
  return rest !== statement && !new RegExp(id).test(rest);
}

const mentions = (text, name) =>
  new RegExp(String.raw`(?<![\w$])${name}(?![\w$])`).test(text);

function producedNames(lines, from, to) {
  return lines.slice(from, to).flatMap((line) => {
    if (BASELINE.test(line)) return [];
    const hit = PRODUCED.map((re) => re.exec(bare(line))).find(Boolean);
    return hit ? hit[1].match(/[A-Za-z_]\w*/g) : [];
  });
}

/** Is the clock read on line `i` kept only to order a later result against? */
export function isComparisonBaseline(lines, i) {
  const name = BASELINE.exec(bare(lines[i]))?.[1];
  if (!name) return false;
  const { start, end } = blockAround(lines, i);
  // The upper end of a bracket follows the call, so count from the lower end.
  const opening = lines
    .slice(start, i + 1)
    .findIndex((line) => BASELINE.test(bare(line)));
  let compared = false;
  for (let j = i + 1; j < end; j += 1) {
    if (BASELINE.exec(bare(lines[j]))?.[1] === name) break;
    if (!mentions(bare(lines[j]), name)) continue;
    const statement = statementAt(lines, j);
    if (!/\b(?:expect|assert)/.test(statement)) return false;
    if (!onlyCompared(statement, name)) return false;
    const produced = producedNames(lines, start + opening, j + 1);
    if (!produced.some((other) => mentions(statement, other))) return false;
    compared = true;
  }
  return compared;
}
