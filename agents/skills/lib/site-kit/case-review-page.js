// case-review-page -- the review page: write cases, open a CSV file, and see
// the advice (#1884 phase 3, spec "The page"). The one script the page loads.
//
// Nothing leaves the page: there is no request in this code, the page's own
// policy refuses any connection, and site-kit-rules.test.ts refuses the names
// that could load or navigate (spec "Privacy and safety"). Text reaches the
// page only through el(). Each part lives in its own case-review-*.js file; this
// one holds the state and puts them together.

import { adviceArea, viewOf } from './case-review-advice.js';
import { downloadLink } from './case-review-download.js';
import { filePart } from './case-review-file.js';
import { caseForm, isEmpty, writtenList } from './case-review-form.js';
import { el } from './panel.js';

/** @import { Case } from './case-review/review.d.mts' */

/**

 * @typedef {{
 *   written: Case[],
 *   draft: Case | null,
 *   editing: number | undefined,
 *   saved: boolean,
 * }} State
 * @typedef {{
 *   state: State,
 *   handlers: { onEdit: (at: number) => void, onRemove: (at: number) => void },
 *   form: ReturnType<typeof caseForm>,
 *   file: ReturnType<typeof filePart>,
 *   download: ReturnType<typeof downloadLink>,
 *   advice: ReturnType<typeof adviceArea>,
 *   list: HTMLElement,
 * }} Page
 */

/**
 * The written cases with the draft in its place: over the case being edited,
 * else after the rest, and left out while the form is blank. `at` is the
 * draft's place, for draftAdvice.
 *
 * @param {State} state
 */
function listed({ written, draft, editing }) {
  if (!draft || isEmpty(draft)) return { cases: written, at: undefined };
  if (editing === undefined)
    return { cases: [...written, draft], at: written.length };
  const cases = written.map((c, i) => (i === editing ? draft : c));
  return { cases, at: editing };
}

/**
 * Reviews everything and shows it; the form itself is left alone.
 * @param {Page} page
 */
function render(page) {
  const { cases, at } = listed(page.state);
  page.advice.show(viewOf(cases, at, page.file.cases(), page.file.lines()));
  page.list.replaceChildren(writtenList(page.state.written, page.handlers));
  page.download.refresh();
}

/**
 * "Add case": a new case, or the one being edited, replaced. It adds whatever
 * the advice says, even a blank case (spec "The page"); the advice then says
 * what it lacks.
 * @param {Page} page
 * @param {Case} c
 * @param {number | undefined} at
 */
function add(page, c, at) {
  const { state } = page;
  if (at === undefined) state.written.push(c);
  else state.written[at] = c;
  state.draft = null;
  state.editing = undefined;
  state.saved = false;
  render(page);
}

/**
 * @param {Page} page
 * @param {number} at
 */
function edit(page, at) {
  const { state } = page;
  state.editing = at;
  state.draft = state.written[at];
  page.form.edit(state.written[at], at);
  page.form.node.querySelector('input')?.focus();
  render(page);
}

/**
 * @param {Page} page
 * @param {number} at
 */
function remove(page, at) {
  const { state } = page;
  state.written.splice(at, 1);
  if (state.editing === at) {
    page.form.clear();
    state.draft = null;
    state.editing = undefined;
  } else if (state.editing !== undefined && state.editing > at)
    state.editing -= 1;
  state.saved = false;
  page.form.node.querySelector('input')?.focus();
  render(page);
}

/**
 * The page's state and parts, wired together.
 *
 * @returns {Page}
 */
function newPage() {
  /** @type {Page} */
  const page = /** @type {Page} */ ({});
  /** @type {State} */
  const state = { written: [], draft: null, editing: undefined, saved: true };
  page.state = state;
  page.handlers = {
    onEdit: (at) => edit(page, at),
    onRemove: (at) => remove(page, at),
  };
  page.form = caseForm({
    // One index for the case being edited: the page's, which remove() keeps
    // in step. The form's own copy would go stale when an earlier case goes.
    onAdd: (c) => add(page, c, state.editing),
    onLeave: (draft) => {
      state.draft = draft;
      render(page);
    },
  });
  page.file = filePart(() => render(page));
  page.download = downloadLink(
    () => state.written,
    () => (state.saved = true),
  );
  page.advice = adviceArea();
  page.list = el('div', { class: 'written-cases' });
  return page;
}

/**
 * A titled part of the page.
 * @param {string} name
 * @param {string} title
 * @param {...Node} nodes
 */
const part = (name, title, ...nodes) =>
  el('section', { class: name }, el('h2', {}, title), ...nodes);

/**
 * Builds the page into `root`. Returns a function that takes the page's
 * leave-page question away again (for tests, which mount more than once).
 *
 * @param {HTMLElement} root
 */
export function mount(root) {
  const page = newPage();
  root.replaceChildren(
    part('write', 'Write a case', page.form.node),
    part('written-section', 'Written cases', page.list, page.download.node),
    part('open', 'Open a file', page.file.node),
    page.advice.node,
  );
  render(page);
  const ask = (/** @type {BeforeUnloadEvent} */ e) => {
    if (page.state.written.length === 0 || page.state.saved) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', ask);
  return () => window.removeEventListener('beforeunload', ask);
}

const root = document.getElementById('case-review');
if (root) mount(root);
