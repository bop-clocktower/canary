/** Where a regex read from each offset of one stretch of a line would end. */
let ends = { code: '', from: 0, to: -1, at: new Int32Array(0) };

/**
 * A regex literal: to the next unescaped `/` outside a class, on one line.
 *
 * A line can hold many a `/` that opens no regex, and reading on from each is
 * quadratic (#2117). So one pass, right to left, works out the end for every
 * offset, and the rest of the line looks its answers up.
 */
export function regexEnd(code: string, i: number): number | null {
  if (i < ends.from || i >= ends.to || ends.code !== code)
    ends = regexEnds(code, i);
  // The same text read from the file again: keep this copy, or every later
  // question compares the two in full.
  ends.code = code;
  return ends.at[i + 1 - ends.from]! || null;
}

function regexEnds(code: string, from: number): typeof ends {
  const eol = code.indexOf('\n', from);
  const to = eol === -1 ? code.length : eol;
  // The end seen from each offset, outside a `[...]` class and in one; 0 for
  // none. Two spare places, for what an escape at the end of the line skips.
  const at = new Int32Array(to - from + 2);
  const inClass = new Int32Array(to - from + 2);
  for (let k = to - from - 1; k >= 0; k -= 1) {
    const c = code[from + k];
    const next = c === '\\' ? k + 2 : k + 1;
    at[k] = c === '[' ? inClass[next]! : at[next]!;
    inClass[k] = c === ']' ? at[next]! : inClass[next]!;
    if (c === '/') at[k] = from + k + 1;
  }
  return { code, from, to, at };
}
