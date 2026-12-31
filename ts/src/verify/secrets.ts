/**
 * Take secrets out of text copied from a test run. The values of the
 * variables the tests need go however short they are, on top of canary's own
 * redaction.
 */
import { plain } from '../core/hardening/text.js';
import { redactCredentials } from '../util/redact.js';

type Env = Readonly<Record<string, string | undefined>>;

/** One line of safe text, cut to `max`. */
export type Hide = (value: string, max: number) => string;

/** A `max` that cuts nothing. */
export const WHOLE = Number.POSITIVE_INFINITY;
const HIDDEN = '***';

export function hider(names: readonly string[], env: Env): Hide {
  const values = [...new Set(names.flatMap((n) => linesOf(env[n] ?? '')))];
  const forms = values
    .sort((a, b) => b.length - a.length)
    .flatMap((v) => [written(v), ...base64(v)]);
  const any = forms.length === 0 ? null : new RegExp(forms.join('|'), 'g');
  return (value, max) => {
    // Cut last: a cut first could leave half a secret.
    const line = plain(value, WHOLE);
    const hidden = any === null ? line : line.replace(any, HIDDEN);
    return plain(redactCredentials(hidden, env), max);
  };
}

export const escape = (s: string): string =>
  s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Text is read by line. A line of only symbols, such as `--`, is no secret. */
function linesOf(value: string): string[] {
  const lines = value.split(/[\r\n]+/).map((line) => plain(line, WHOLE));
  const words = lines.filter((line) => /[\p{L}\p{N}]/u.test(line));
  return words.length > 0 ? words : lines.filter((line) => line !== '');
}

/**
 * A pattern for a value however it is written: each character can be as it
 * is, or escaped for a URL, a string, JSON or HTML. One pattern per character
 * also covers a mix, such as a URL that encodes the space but not the quote.
 */
const written = (value: string): string =>
  (value.match(/\\+|[^\\]/gu) ?? []).map(oneOf).join('');

const NAMED: Record<string, string> = {
  '&': 'amp',
  '<': 'lt',
  '>': 'gt',
  '"': 'quot',
  "'": 'apos',
};

function oneOf(c: string): string {
  if (c.startsWith('\\')) {
    const n = c.length;
    // A URL turns it into `/`.
    return `(?:/{${n}}|\\\\{${n},${4 * n}}|(?:%5[cC]|\\\\u005[cC]){${n}})`;
  }
  if (/[A-Za-z0-9]/.test(c)) return c;
  const bytes = [...Buffer.from(c)].map((b) => `%${hex(b, 2)}`).join('');
  const units = c.split('').map((u) => `\\\\{1,2}u${hex(u.charCodeAt(0), 4)}`);
  const point = c.codePointAt(0)!;
  const html = [`#0*${point}`, `#[xX]0*${hex(point, 1)}`, NAMED[c]];
  return `(?:${[
    `\\\\{0,3}${escape(c)}`,
    bytes,
    units.join(''),
    `&(?:${html.filter(Boolean).join('|')});`,
    ...(c === ' ' ? ['\\+'] : []),
  ].join('|')})`;
}

const hex = (n: number, width: number): string =>
  n
    .toString(16)
    .padStart(width, '0')
    .replace(/[a-f]/g, (h) => `[${h}${h.toUpperCase()}]`);

/** Fewer characters than this would match ordinary words. */
const BASE64_MIN = 4;

/**
 * Base64 of text that holds the value, such as `user:password`. What comes
 * before shifts it by 0, 1 or 2 bytes, so look for the part each shift fixes.
 */
function base64(value: string): string[] {
  const bytes = Buffer.from(value);
  return [0, 1, 2].flatMap((shift) => {
    const all = Buffer.concat([Buffer.alloc(shift), bytes]).toString('base64');
    const whole = Math.floor(((shift + bytes.length) * 4) / 3);
    const fixed = all.slice(Math.ceil((shift * 4) / 3), whole);
    if (fixed.length < BASE64_MIN) return [];
    const either = fixed.replace(/\+/g, '[+-]').replace(/\//g, '[/_]');
    return [`${either}[A-Za-z0-9+/_-]*={0,2}`];
  });
}
