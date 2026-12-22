// lib/parse-args.mjs echoes an argv value in its usage errors. Every skill CLI
// prints that error on stderr, so a value holding ESC, a newline or a bidi
// control would reach the terminal raw (#1906). The echo goes through the
// shared `visible` (lib/hardening, ADR 0051): odd characters are shown as
// `\xHH` / `\u{H}`, and an ordinary value prints exactly as argparse would.
import { describe, expect, it } from 'vitest';

import { createParser } from '../lib/parse-args.mjs';

const parse = createParser({
  prog: 'canary-x',
  booleans: { '--json': 'json' },
  values: { '--seed': { key: 'seed', type: 'int' } },
});

const RAW = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

describe('parse-args: argv echoes are terminal-safe', () => {
  it('shows an unknown argument with its controls made visible', () => {
    const r = parse(['--x\u001b[2J\n\u202e']);
    expect(r.error).toBe('unrecognized arguments: --x\\x1b[2J\\x0a\\u{202e}');
    expect(r.error).not.toMatch(RAW);
  });

  it('shows an invalid int value with its controls made visible', () => {
    const r = parse(['--seed', '4\u009b2J']);
    expect(r.error).toBe("argument --seed: invalid int value: '4\\x9b2J'");
  });

  it('shows an unknown --flag=value whole, value included', () => {
    const r = parse(['--nope=\u200bhidden']);
    expect(r.error).toBe('unrecognized arguments: --nope=\\u{200b}hidden');
  });

  it('leaves an ordinary argument exactly as argparse prints it', () => {
    expect(parse(['stray']).error).toBe('unrecognized arguments: stray');
    expect(parse(['--seed', 'x1']).error).toBe(
      "argument --seed: invalid int value: 'x1'",
    );
  });
});
