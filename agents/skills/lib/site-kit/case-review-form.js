// case-review-form -- write a case, and the list of cases written so far
// (#1884 phase 3, spec "The page": writing).
//
// Every control is a labelled input or a <button type="button">, in reading
// order, so the keyboard reaches each one with no tabindex of ours. There is
// no <form>: the page's policy refuses a form's submission anyway, and Enter
// in a field should not look like it did something.

import { caseName } from './case-review/notes.js';
import { el } from './panel.js';

/** @import { Case, Step } from './case-review/review.d.mts' */

let made = 0;
/**
 * An id no other field on the page has.
 * @param {string} name
 */
const fresh = (name) => `case-${name}-${(made += 1)}`;

/**
 * A labelled text input, found again by its `name`.
 * @param {string} label
 * @param {string} name
 * @param {string} [value]
 */
function field(label, name, value = '') {
  const id = fresh(name);
  const input = /** @type {HTMLInputElement} */ (
    el('input', { type: 'text', id, name })
  );
  input.value = value;
  return el('p', {}, el('label', { for: id }, label), input);
}

/**
 * @param {string} label
 * @param {() => void} onClick
 * @param {Record<string, string>} [attrs]
 */
const button = (label, onClick, attrs = {}) => {
  const b = el('button', { type: 'button', ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
};

/**
 * Each step's fields and button say which step they belong to, so a screen
 * reader hears "Step 2 action", not three steps' worth of "Action".
 * @param {Element} steps
 */
function numberSteps(steps) {
  [...steps.children].forEach((row, i) => {
    const [action, expected] = row.querySelectorAll('label');
    action.textContent = `Step ${i + 1} action`;
    expected.textContent = `Step ${i + 1} expected result`;
    row
      .querySelector('button')
      ?.setAttribute('aria-label', `Remove step ${i + 1}`);
  });
}

/**
 * One step: its action, its expected result, and a way to remove it.
 * @param {Step} step
 * @param {(row: Element) => void} onRemove
 */
function stepRow(step, onRemove) {
  const row = el(
    'li',
    { class: 'step' },
    field('Action', 'action', step.action),
    field('Expected result', 'step-expected', step.expected ?? ''),
  );
  row.append(button('Remove step', () => onRemove(row)));
  return row;
}

/**
 * @param {Element} node
 * @param {string} name
 */
const valueOf = (node, name) =>
  /** @type {HTMLInputElement} */ (node.querySelector(`[name="${name}"]`))
    .value;

/**
 * The form's fields as a case; a step with both fields blank is left out.
 *
 * @param {Element} form
 * @returns {Case}
 */
export function readDraft(form) {
  const steps = [...form.querySelectorAll('li.step')]
    .map((row) => ({
      action: valueOf(row, 'action'),
      expected: valueOf(row, 'step-expected'),
    }))
    .filter((s) => s.action.trim() || s.expected.trim());
  return {
    id: valueOf(form, 'id'),
    title: valueOf(form, 'title'),
    steps,
    expected: valueOf(form, 'expected'),
  };
}

/** @param {string | undefined} v */
const blank = (v) => (v ?? '').trim() === '';

/**
 * No title, no ID, no result and no step text: a form nobody has written in.
 *
 * @param {Partial<Case>} c
 */
export const isEmpty = (c) =>
  blank(c.title) &&
  blank(c.id) &&
  blank(c.expected) &&
  (c.steps ?? []).every((s) => blank(s.action) && blank(s.expected));

/**
 * Sets the field called `name` in `node`.
 * @param {Element} node
 * @param {string} name
 * @param {string} [value]
 */
const setValue = (node, name, value = '') => {
  /** @type {HTMLInputElement} */ (
    node.querySelector(`[name="${name}"]`)
  ).value = value;
};

/**
 * The form for one case. `onLeave(draft)` runs when focus leaves any field,
 * `onAdd(case, at)` when "Add case" is pressed; `at` is the written case being
 * edited, or undefined for a new one. The fields and buttons are made once and
 * kept, so "Add case" keeps the focus after it empties the form.
 *
 * @param {{ onAdd: (c: Case, at?: number) => void, onLeave: (c: Case) => void }} handlers
 */
export function caseForm({ onAdd, onLeave }) {
  const steps = el('ol', { class: 'steps' });
  const more = button('Add step', () =>
    addStep().querySelector('input')?.focus(),
  );
  // A removed button takes the focus with it and may fire no focusout, so
  // the focus goes to "Add step" and the advice is asked for here.
  /** @param {Element} row */
  const removeStep = (row) => {
    row.remove();
    numberSteps(steps);
    more.focus();
    onLeave(readDraft(node));
  };
  const addStep = (/** @type {Step} */ step = { action: '' }) => {
    const row = steps.appendChild(stepRow(step, removeStep));
    numberSteps(steps);
    return row;
  };
  /** @type {number | undefined} */
  let at;
  const node = el(
    'div',
    { class: 'case-form' },
    field('Title', 'title'),
    field('ID (optional)', 'id'),
    el('h3', {}, 'Steps'),
    steps,
    more,
    field('Result for the whole case (optional)', 'expected'),
    button('Add case', () => {
      onAdd(readDraft(node), at);
      edit();
    }),
  );
  /**
   * Fills the form from `c`, the written case at `index` (or a new one).
   *
   * @param {Partial<Case>} [c]
   * @param {number} [index]
   */
  function edit(c = {}, index = undefined) {
    at = index;
    for (const name of /** @type {const} */ (['title', 'id', 'expected']))
      setValue(node, name, c[name]);
    steps.replaceChildren();
    for (const s of c.steps ?? []) addStep(s);
  }
  node.addEventListener('focusout', () => onLeave(readDraft(node)));
  return { node, edit, clear: () => edit() };
}

/**
 * The cases written so far, each by its name with Edit and Remove.
 *
 * @param {Partial<Case>[]} cases
 * @param {{ onEdit: (at: number) => void, onRemove: (at: number) => void }} handlers
 */
export function writtenList(cases, { onEdit, onRemove }) {
  const items = cases.map((c, i) => {
    const name = caseName(c, i);
    return el(
      'li',
      {},
      el('span', {}, name),
      button('Edit', () => onEdit(i), { 'aria-label': `Edit ${name}` }),
      button('Remove', () => onRemove(i), { 'aria-label': `Remove ${name}` }),
    );
  });
  return el('ul', { class: 'written' }, ...items);
}
