/** `canary verify`: no form of a secret gets through (criterion 13). */
import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { hider } from '../src/verify/secrets.js';

const VALUE = 'p@ss "w\\1&\u00f6<k>\'';
const hide = hider(['KEY'], { KEY: VALUE });
const show = (said: string): string => hide(said, 300);

const percent = encodeURIComponent(VALUE);
const lower = percent.replace(/%../g, (hex) => hex.toLowerCase());
const ascii = JSON.stringify(VALUE).replace('\u00f6', '\\u00f6');
const html = VALUE.replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

describe('verify: every way a secret can be written', () => {
  it.each([
    ['as it is', VALUE],
    ['percent-encoded', percent],
    ['percent-encoded in lower case', lower],
    ['in a form body', new URLSearchParams([['', VALUE]]).toString().slice(1)],
    [
      'in the path of a URL',
      new URL(`https://a.test/${VALUE}`).pathname.slice(1),
    ],
    ['in JSON', JSON.stringify(VALUE).slice(1, -1)],
    ['in JSON inside JSON', JSON.stringify(JSON.stringify(VALUE)).slice(3, -3)],
    ['in ASCII-only JSON', ascii.slice(1, -1)],
    ['by console.log', inspect({ VALUE }).slice(10, -3)],
    ['in HTML', html],
  ])('%s', (_, written) => {
    expect(show(`before ${written} after`)).toBe('before *** after');
  });

  it.each(['', 'u:', 'me:', 'bob:'])('in base64 after "%s"', (before) => {
    for (const as of ['base64', 'base64url'] as const) {
      const said = Buffer.from(`${before}${VALUE}`).toString(as);
      const shown = show(`Basic ${said} end`);
      expect(shown).toMatch(/^Basic \S{0,7}\*\*\* end$/);
    }
  });

  it('hides a value that holds another one', () => {
    const both = hider(['A', 'B'], { A: 'abc', B: 'abc-def' });
    expect(both('x abc-def y abc', 300)).toBe('x *** y ***');
  });

  it('hides each line of a long key, and a value of symbols', () => {
    const both = hider(['A', 'B'], { A: 'one1\r\n--\r\ntwo2', B: '!?' });
    expect(both('one1 then two2 -- !?', 300)).toBe('*** then *** -- ***');
  });

  it('hides before it cuts', () => {
    expect(hide(`${'x'.repeat(8)}${VALUE}`, 14)).toBe('xxxxxxxx***');
  });

  it('leaves text alone when there is nothing to hide', () => {
    expect(hider(['A'], { A: ' ' })('a b', 300)).toBe('a b');
  });

  it('stays quick on a value of backslashes', () => {
    const slashes = hider(['A'], {
      A: `${'\\a'.repeat(60)}${'\\'.repeat(60)}b`,
    });
    const started = performance.now();
    slashes('\\'.repeat(20_000), 300);
    slashes('\\a'.repeat(10_000), 300);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
