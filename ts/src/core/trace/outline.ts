/**
 * Renders a DOM as an outline that shows structure and hides page text.
 *
 * A trace of a real app can hold member data, and a name or a diagnosis has no
 * shape a regex can find. So this fails closed: text is masked unless the same
 * text is a whole literal in a file the caller vouches for (the test, a
 * component, a locale file). Values, URLs, classes and unlisted attributes are
 * never shown. There is deliberately no switch to turn masking off.
 */

import type { DomNode } from './snapshots.js';

/** Subtrees that hold no locatable element. */
const SKIPPED = new Set(['head', 'script', 'style', 'noscript']);
/** Attributes a locator targets by identifier. */
const IDENTIFIERS = new Set([
  'id',
  'name',
  'for',
  'data-testid',
  'data-test-id',
  'data-test',
  'data-cy',
  'data-qa',
]);
/** Attributes whose value comes from a fixed vocabulary. */
const KEYWORDS = new Set([
  'role',
  'type',
  'aria-checked',
  'aria-disabled',
  'aria-expanded',
  'aria-hidden',
  'aria-pressed',
  'aria-selected',
]);
/** Attributes shown by name only. */
const FLAGS = new Set(['disabled', 'hidden', 'readonly', 'required']);
/** Attributes that carry human-readable text, so they follow the text rule. */
const LABELS = new Set(['aria-label', 'placeholder', 'alt', 'title']);

const TAG = /^[a-z][a-z0-9-]{0,40}$/;
const KEYWORD = /^[a-z][a-z-]{0,20}$/;
const IDENTIFIER = /^[A-Za-z0-9_:.-]{1,80}$/;
const MASK = '[masked]';
/** Outline lines printed; the rest is counted, never dropped silently. */
export const MAX_LINES = 400;

export interface Outline {
  lines: string[];
  /** Elements visited. Zero means nothing was examined. */
  elements: number;
  masked: number;
  shown: number;
  /** Lines past {@link MAX_LINES}. */
  omitted: number;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * Whole literals in the vouched-for files: quoted strings, `/regex/` bodies and
 * JSX/HTML text. Whole, so a member named `Al` is not "known" because the file
 * says `Also`.
 */
export function knownText(sources: string[]): ReadonlySet<string> {
  const known = new Set<string>();
  // Each delimiter is matched on its own, so an apostrophe in a comment cannot
  // swallow the literals after it.
  const literals = [
    /'([^'\n]{2,200})(?=')/g,
    /"([^"\n]{2,200})(?=")/g,
    /`([^`]{2,200})(?=`)/g,
    /\/([^/\n]{2,200})(?=\/)/g,
    />([^<>{}]{2,200})(?=<)/g,
  ];
  for (const source of sources)
    for (const literal of literals)
      for (const [, body] of source.matchAll(literal)) {
        const value = squash(body!);
        // A bare number proves nothing: an age or an id could match one.
        if (/\p{L}/u.test(value)) known.add(value);
      }
  return known;
}

/** Digits, and any token of 8+ characters holding one, become `#`. */
const maskNumbers = (id: string): string =>
  id.replace(/[A-Za-z0-9]+/g, (token) =>
    token.length >= 8 && /\d/.test(token) ? '#' : token.replace(/\d+/g, '#'),
  );

class Renderer {
  readonly lines: string[] = [];
  elements = 0;
  masked = 0;
  shown = 0;
  omitted = 0;

  constructor(private readonly known: ReadonlySet<string>) {}

  private text(raw: string): string {
    const value = squash(raw);
    if (this.known.has(value)) {
      this.shown++;
      return JSON.stringify(value);
    }
    this.masked++;
    return MASK;
  }

  private identifier(value: string): string {
    if (this.known.has(value)) return JSON.stringify(value);
    if (IDENTIFIER.test(value)) return JSON.stringify(maskNumbers(value));
    this.masked++;
    return MASK;
  }

  private keyword(value: string): string {
    if (KEYWORD.test(value)) return value;
    this.masked++;
    return MASK;
  }

  private attribute(name: string, value: string): string {
    if (IDENTIFIERS.has(name)) return ` ${name}=${this.identifier(value)}`;
    if (KEYWORDS.has(name)) return ` ${name}=${this.keyword(value)}`;
    if (FLAGS.has(name)) return ` ${name}`;
    if (LABELS.has(name) && squash(value))
      return ` ${name}=${this.text(value)}`;
    return '';
  }

  private emit(line: string): void {
    if (this.lines.length < MAX_LINES) this.lines.push(line);
    else this.omitted++;
  }

  visit(node: DomNode, depth: number): void {
    if (SKIPPED.has(node.tag)) return;
    this.elements++;
    const attrs = Object.entries(node.attrs)
      .map(([k, v]) => this.attribute(k.toLowerCase(), v))
      .join('');
    const texts = node.children
      .filter((c): c is string => typeof c === 'string' && squash(c) !== '')
      .map((c) => ` ${this.text(c)}`)
      .join('');
    const tag = TAG.test(node.tag) ? node.tag : MASK;
    // A bare wrapper says nothing about a locator; its children move up.
    const bare = attrs === '' && texts === '' && /^(div|span)$/.test(tag);
    if (!bare) this.emit(`${'  '.repeat(depth)}<${tag}${attrs}>${texts}`);
    for (const child of node.children)
      if (typeof child !== 'string')
        this.visit(child, bare ? depth : depth + 1);
  }
}

export function outline(
  frames: DomNode[],
  known: ReadonlySet<string>,
): Outline {
  const r = new Renderer(known);
  for (const frame of frames) r.visit(frame, 0);
  const { lines, elements, masked, shown, omitted } = r;
  return { lines, elements, masked, shown, omitted };
}
