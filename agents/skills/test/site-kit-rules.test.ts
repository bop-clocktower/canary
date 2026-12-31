// Source rules for the QA site kit (#1151 phase 3, spec "Panels"): panels
// style only through tokens.css, and DARK_AFTER_DAYS is defined once.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const KIT = fileURLToPath(new URL('../lib/site-kit/', import.meta.url));
const files = (ext: string) =>
  readdirSync(KIT, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(ext))
    .map((f) => ({ file: f, text: readFileSync(join(KIT, f), 'utf8') }));
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
// Comments carry issue refs (#1151, #1148) that read as hex colors; the
// rule is about code, so comments are stripped before matching.
const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
const TOKENS = readFileSync(join(KIT, 'tokens.css'), 'utf8');
const defined = new Set(
  [...TOKENS.matchAll(/(--canary-[\w-]+)\s*:/g)].map((m) => m[1]),
);

describe('site-kit source rules', () => {
  it('reads the whole kit (a zero denominator here is an abstention, not a pass)', () => {
    expect(files('.js')).toHaveLength(35);
  });

  it.each(files('.js'))('$file holds no color literal', ({ text }) => {
    expect(code(text)).not.toMatch(COLOR);
  });

  it.each(files('.js'))(
    '$file uses only tokens tokens.css defines',
    ({ text }) => {
      for (const [, name] of text.matchAll(/var\((--canary-[\w-]+)\)/g))
        expect(defined, name).toContain(name);
    },
  );

  const sheets = files('.css').filter((f) => f.file !== 'tokens.css');
  it('styles page.css only through tokens', () => {
    expect(sheets.map((s) => s.file)).toEqual(['page.css']);
    for (const { text } of sheets) {
      expect(code(text)).not.toMatch(COLOR);
      for (const [, name] of text.matchAll(/var\((--canary-[\w-]+)\)/g))
        expect(defined, name).toContain(name);
    }
  });

  // The review page (#1884, spec "Privacy and safety"): nothing a person
  // writes or opens may become HTML, leave the page or be kept by it. The
  // page's policy refuses requests too; this keeps the code from trying.
  const review = files('.js').filter((f) => f.file.startsWith('case-review'));
  const FORBIDDEN =
    /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|cookieStore|caches|serviceWorker|Worker|SharedWorker|DOMParser|createContextualFragment|srcdoc|location|src)\b|\bopen\s*\(|\bimport\s*\(|\b(?:globalThis|window|self)\s*\[/;
  // The page's policy refuses connections (fetch and the like), but not a load
  // from its own host (an <img src>, an import()) or a navigation, which CSP
  // does not govern. Those are kept out here, by name. A name built at run
  // time (globalThis['fe' + 'tch']) is refused by the bracket rule.

  it('finds every review page file', () => {
    expect(review.map((f) => f.file).sort()).toEqual(
      expect.arrayContaining([
        'case-review-page.js',
        join('case-review', 'notes.js'),
      ]),
    );
    // Six page files beside case-review/, and its seven rule files.
    expect(review).toHaveLength(13);
  });

  it.each(review)(
    '$file writes no HTML, sends nothing and keeps nothing',
    ({ text }) => {
      expect(code(text)).not.toMatch(FORBIDDEN);
    },
  );

  it('the forbidden list catches what it names', () => {
    for (const bad of [
      'node.innerHTML = x;',
      "fetch('/x');",
      'navigator.sendBeacon(u);',
      'localStorage.setItem(k, v);',
      'document.cookie = c;',
      "el('img', { src: u });",
      "import('/x');",
      'location.href = u;',
      'window.open(u);',
      "globalThis['fe' + 'tch'];",
      'new Worker(u);',
    ])
      expect(bad).toMatch(FORBIDDEN);
    expect('node.textContent = x;').not.toMatch(FORBIDDEN);
  });

  it('wraps case text anywhere, so a long title cannot widen the page', () => {
    const css = readFileSync(join(KIT, 'page.css'), 'utf8');
    expect(css).toMatch(/#case-review[^{]*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it('defines DARK_AFTER_DAYS exactly once, in model.js', () => {
    const hits = files('.js').filter(({ text }) =>
      /DARK_AFTER_DAYS\s*=/.test(text),
    );
    expect(hits.map((h) => h.file)).toEqual(['model.js']);
  });
});
