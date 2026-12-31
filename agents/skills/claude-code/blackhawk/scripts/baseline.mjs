// BH001 exemption (#2096): a clock value captured only to bracket a call.
//
//   const before = Date.now();
//   const row = save();
//   expect(row.at).toBeGreaterThanOrEqual(before);
//   expect(row.at).toBeLessThanOrEqual(Date.now());
//
// Only BOTH ends count. A value held between two reads of this run was made by
// this run, so no date can change the answer. One end alone is the shape of a
// calendar bomb: `expect(FIXTURE.expiresAt).toBeGreaterThan(now)`.

const READ = String.raw`(?:Date\.now\(\)|new Date\(\)(?:\.getTime\(\))?|time\.time\(\)|(?:datetime\.)?datetime\.(?:now|utcnow)\([\w.]*\))`;
// A JS name needs a declaration: a bare `now = Date.now()` sets state that
// other blocks read. The whole right-hand side is the read, with no offset.
const BASELINE = new RegExp(
  String.raw`^\s*(?:(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*${READ}\s*;?|([A-Za-z_]\w*)\s*=\s*(?:time|datetime)\.[\w.]*\([\w.]*\))\s*$`,
);
const CLOCK = new RegExp(`^${READ}$`);
const MATCHER =
  /^\s*expect\((.*)\)\s*\.toBe(Greater|Less)Than(?:OrEqual)?\((.*?),?\s*\)\s*;?\s*$/;
// `assert x`, `assert(x)` and `assert.ok(x)`, each with an optional message.
const ASSERTED = [
  /^\s*assert(?:\.ok)?\((.*?)(?:,\s*(['"`])[^'"`]*\2)?\)\s*;?$/,
  /^\s*assert\s+(.*?)(?:,\s*(['"])[^'"]*\2)?$/,
];
// Past these the block is generated or module-level code: leave it reported.
const MAX_BLOCK = 200;
const MAX_LINE = 500;

/** The line without its comment. `this.#field` is not one. */
const uncommented = (line) =>
  line.replace(/(?:\/\/|(?<![\w.$])#(?![\w$])).*$/, '').trimEnd();

const indentOf = (line) => line.length - line.trimStart().length;

/** The lines of the block holding line `i`: nothing indented less than it. */
function blockAround(lines, i) {
  const depth = indentOf(lines[i]);
  const inside = (j) => !uncommented(lines[j]) || indentOf(lines[j]) >= depth;
  let start = i;
  while (start > 0 && i - start <= MAX_BLOCK && inside(start - 1)) start -= 1;
  let end = i + 1;
  while (end < lines.length && end - i <= MAX_BLOCK && inside(end)) end += 1;
  return lines.slice(start, end);
}

/** Lines joined back into statements, as prettier wraps them. */
function statements(block) {
  const out = [];
  for (const line of block.map(uncommented)) {
    const wrapped =
      out.length > 0 &&
      (/[([,&|]$/.test(out.at(-1)) || /^\s*[.)\]<>=]/.test(line));
    if (wrapped) out[out.length - 1] += ` ${line.trim()}`;
    else if (line) out.push(line);
  }
  return out;
}

/** `[smaller, larger]` for each ordered comparison a statement asserts. */
function orderings(statement) {
  const matcher = MATCHER.exec(statement);
  if (matcher) {
    const [, subject, direction, operand] = matcher;
    const pair = [operand.trim(), subject.trim()];
    return direction === 'Greater' ? [pair] : [pair.reverse()];
  }
  const asserted = ASSERTED.map((re) => re.exec(statement)).find(Boolean);
  if (!asserted) return [];
  const terms = asserted[1].split(/\s*(<=|>=|<|>)\s*/);
  const pairs = [];
  for (let k = 1; k < terms.length; k += 2) {
    const pair = [terms[k - 1], terms[k + 1]];
    pairs.push(terms[k].startsWith('<') ? pair : pair.reverse());
  }
  return pairs;
}

/** Is `term` a clock value, allowing only a small slack in the safe direction? */
function isClock(term, names, sign) {
  const slack = new RegExp(`\\s*[${sign}]\\s*\\d{1,5}$`);
  const core = term.replace(slack, '');
  return names.has(core) || CLOCK.test(core);
}

const mentions = (text, name) =>
  (text.match(new RegExp(String.raw`(?<![\w$])${name}(?![\w$])`, 'g')) ?? [])
    .length;

/**
 * Is every mention of `name` in the statement an end of a bracket? `held` has
 * the values asserted to lie between two clock reads.
 */
function onlyBrackets(statement, name, held) {
  const ends = orderings(statement)
    .flat()
    .filter((term, k, all) => {
      const other = all[k % 2 ? k - 1 : k + 1];
      return held.has(other) && mentions(term, name) > 0;
    });
  // A chain repeats its middle term, never the clock at either end.
  return ends.length === mentions(statement, name);
}

/** The baseline names, and the values the block holds between two clocks. */
function brackets(all) {
  const names = new Set(
    all.map((s) => BASELINE.exec(s)).flatMap((m) => m?.[1] ?? m?.[2] ?? []),
  );
  const pairs = all.flatMap(orderings);
  const lower = pairs.filter(([small]) => isClock(small, names, '-'));
  const upper = new Set(
    pairs.filter(([, big]) => isClock(big, names, '+')).map(([small]) => small),
  );
  const held = new Set(
    lower.map(([, big]) => big).filter((big) => upper.has(big)),
  );
  return { names, held };
}

/** An inline read that closes a bracket: `toBeLessThanOrEqual(Date.now())`. */
function closesBracket(statement, held) {
  const reads = statement.match(new RegExp(READ, 'g')) ?? [];
  const closing = orderings(statement).filter(
    ([small, big]) => held.has(small) && CLOCK.test(big),
  );
  return reads.length > 0 && reads.length === closing.length;
}

/** Is the clock read on line `i` only there to bracket a later result? */
export function isComparisonBaseline(lines, i) {
  const own = uncommented(lines[i]);
  const block = blockAround(lines, i);
  if (block.length > MAX_BLOCK || block.some((l) => l.length > MAX_LINE)) {
    return false;
  }
  const all = statements(block);
  const { names, held } = brackets(all);
  const declared = BASELINE.exec(own);
  if (!declared) {
    const statement = all.find((s) => s.includes(own.trim()));
    return statement !== undefined && closesBracket(statement, held);
  }
  const name = declared[1] ?? declared[2];
  const using = all.filter((s) => !BASELINE.test(s) && mentions(s, name) > 0);
  return using.length > 0 && using.every((s) => onlyBrackets(s, name, held));
}
