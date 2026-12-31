// <canary-verdict> -- the band a project's page opens with: did the tests pass,
// and is there a current result to say so? The rules are verdict.js.
//
// The page puts its header and <h1> in the band through two slots, so both are
// there before the kit runs. The tone is an attribute on the element: a host
// can style by it, and the text always says what the color says.

import { CanaryPanel, el } from '../panel.js';
import { verdictOf } from '../verdict.js';
import { gapsOf } from '../standard.js';
import { count } from '../words.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */

const NO_ANSWER = 'No result to show';

export class Verdict extends CanaryPanel {
  #title = NO_ANSWER;
  #tone = 'unproven';

  constructor() {
    super();
    /** @type {ShadowRoot} */ (this.shadowRoot).prepend(
      el('slot', { name: 'top' }),
      el('slot', { name: 'project' }),
    );
  }

  get heading() {
    return this.#title;
  }

  get bodyClass() {
    return 'answer';
  }

  /** A feed that could not be read must not keep the last answer's color. */
  render() {
    this.#title = NO_ANSWER;
    this.#tone = 'unproven';
    super.render();
    this.setAttribute('data-tone', this.#tone);
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const { tone, title, lines, unproven } = verdictOf(doc, this.now());
    const gaps = gapsOf(doc).length;
    const id = this.ownerDocument.querySelector('canary-reporting')?.id;
    const text = `${count(gaps, 'thing')} not fully measured`;
    const nodes = [
      ...lines.map((line) => el('p', {}, line)),
      gaps ? el('p', {}, id ? el('a', { href: `#${id}` }, text) : text) : null,
    ].filter((node) => node !== null);
    this.#title = title;
    this.#tone = tone;
    return { nodes, abstentions: unproven };
  }
}
