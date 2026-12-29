// panel -- the base every site-kit custom element extends (#1151 phase 3).
//
// One rule lives here so no panel can skip it: an abstention is visible text
// INSIDE a polite live region (criterion 11). The region is created once and
// kept across renders -- a region inserted together with its text is often
// not announced. Styles are one constructed stylesheet shared by every panel,
// not a <style> element, so a host's strict CSP cannot block them, and they
// read only tokens.css custom properties (no literal colors).

import { styles } from './styles.js';

/** @import { SiteFeed } from '../contracts/records.d.mts' */
/** @import { Built, LogicalRun } from '../site-kit.types.d.mts' */

/**
 * el('li', {'data-state': 'dark'}, 'text', child): null children are skipped.
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {Record<string, string>} [attrs]
 * @param {...(Node | string | null | undefined)} children
 * @returns {HTMLElementTagNameMap[T]}
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

/**
 * What a run ran against, for beside its result; `unknown` is said, not hidden.
 * @param {LogicalRun} run
 */
export const againstNode = (run) =>
  el(
    'div',
    { class: 'muted against' },
    `ran against: ${run.ranAgainst.join(', ')}`,
  );

/**
 * The page's feed, once canary-site.js has loaded it (or why it could not).
 * A panel connected AFTER the load -- a client-rendered route, an async
 * script -- adopts it instead of waiting forever on "No feed loaded yet."
 */
export const pageFeed = {
  doc: /** @type {SiteFeed | null} */ (null),
  problem: /** @type {string | null} */ (null),
};

/**
 * Subclasses provide `get heading()` and `build(doc)`, which returns
 * `{nodes, abstentions}`: the content, and every reason the panel could not
 * show something. Abstentions are never optional copy.
 */
export class CanaryPanel extends HTMLElement {
  #doc = /** @type {unknown} */ (null);
  #problem = /** @type {string | null} */ (null);
  #heading;
  #body;
  #live;
  /** 'card' wraps the body in one surface; a panel of cards sets ''. */
  get bodyClass() {
    return 'card';
  }
  /** Overridden by every panel; the base renders an empty heading. */
  get heading() {
    return '';
  }
  /**
   * Overridden by every panel. A subclass that forgets it lands in the
   * contained-error path in #content() with a message naming the element,
   * rather than "this.build is not a function".
   * @param {unknown} _doc
   * @returns {Built}
   */
  build(_doc) {
    throw new Error(`<${this.localName}> does not implement build()`);
  }
  /** Milliseconds since the epoch; tests pin it. */
  now = () => Date.now();

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [styles()];
    this.#heading = el('h2');
    this.#body = el('div', { part: 'body', class: this.bodyClass });
    this.#live = el('p', {
      role: 'status',
      'aria-live': 'polite',
      class: 'abstain',
    });
    // Attached once: a render replaces only the body, so the live region is
    // never removed and re-inserted (which can cost the announcement).
    root.append(this.#heading, this.#body, this.#live);
  }

  /** @param {unknown} doc a feed the page has checked is the panel's own */
  set feed(doc) {
    this.#doc = doc;
    this.#problem = null;
    this.render();
  }

  get feed() {
    return this.#doc;
  }

  /**
   * The feed could not be used at all (load failed, wrong contract).
   * @param {string | null} problem
   */
  refuse(problem) {
    this.#doc = null;
    this.#problem = problem;
    this.render();
  }

  connectedCallback() {
    if (this.#doc === null && this.#problem === null) {
      this.#doc = pageFeed.doc;
      this.#problem = pageFeed.problem;
    }
    this.render();
  }

  /**
   * build(), contained: a panel that throws refuses only itself.
   * @returns {Built}
   */
  #content() {
    if (!this.#doc)
      return {
        nodes: [],
        abstentions: [this.#problem ?? 'No feed loaded yet.'],
      };
    try {
      return this.build(this.#doc);
    } catch (exc) {
      return {
        nodes: [],
        abstentions: [
          `This panel could not render the feed: ${/** @type {Error} */ (exc).message}`,
        ],
      };
    }
  }

  render() {
    const { nodes, abstentions } = this.#content();
    this.#heading.textContent = this.heading;
    this.#body.replaceChildren(...nodes);
    this.#live.textContent = abstentions.join(' ');
  }
}
