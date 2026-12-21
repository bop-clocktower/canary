// case-review-choices -- which column holds what, and how the file lays out
// its cases, shown so a person can correct a wrong guess (#1884 phase 3, spec
// "Reading a CSV file", steps 3 and 4).

import { caseName } from './case-review/notes.js';
import { el } from './panel.js';

/** Every field readCases reads, in the order a person thinks of them. */
const FIELDS = [
  ['title', 'Title'],
  ['steps', 'Steps'],
  ['expected', 'Expected result'],
  ['id', 'ID'],
  ['number', 'Step number'],
  ['caseExpected', 'Whole-case result'],
];
const REQUIRED = new Set(['title', 'steps']);
const LAYOUTS = [
  ['steps', 'One row per step'],
  ['cases', 'One row per case'],
];
const PREVIEWED = 3;

/** A labelled <select> of the headers; title and steps cannot be "none". */
function columnSelect(field, label, headers, at, onChange) {
  const required = REQUIRED.has(field);
  const id = `column-${field}`;
  const options = headers.map((h, i) => el('option', { value: String(i) }, h));
  if (!required)
    options.push(el('option', { value: '-1' }, 'Not in this file'));
  else if (at === -1)
    options.unshift(el('option', { value: '' }, 'Choose a column'));
  const select = /** @type {HTMLSelectElement} */ (
    el('select', required ? { id, required: '' } : { id }, ...options)
  );
  // The property, not a `selected` attribute: what the person sees is what
  // is sent, whatever order the options were added in.
  select.value = at === -1 && required ? '' : String(at);
  select.addEventListener('change', () => onChange(field, select.value));
  const named = required ? `${label} (required)` : label;
  return el('p', {}, el('label', { for: id }, `${named} `), select);
}

/** The layout as two radio buttons in a fieldset. */
function layoutChoice(layout, onChange) {
  const radios = LAYOUTS.map(([value, label]) => {
    const id = `layout-${value}`;
    const attrs = { type: 'radio', name: 'case-layout', id, value };
    const radio = el(
      'input',
      value === layout ? { ...attrs, checked: '' } : attrs,
    );
    radio.addEventListener('change', () => onChange(value));
    return el('p', {}, radio, el('label', { for: id }, ` ${label}`));
  });
  return el('fieldset', {}, el('legend', {}, 'Layout'), ...radios);
}

/** A step as read: the action, then what the tester should see. */
const stepItem = (s) =>
  el(
    'li',
    {},
    s.action,
    s.expected
      ? el('span', { class: 'expected' }, ` Expected: ${s.expected}`)
      : null,
  );

/** The first three cases as read, each its name and numbered steps. */
function preview(cases) {
  const shown = cases.slice(0, PREVIEWED);
  return el(
    'div',
    { class: 'preview' },
    el('h3', {}, `The first ${shown.length} of ${cases.length} cases, as read`),
    ...shown.map((c, i) =>
      el(
        'section',
        {},
        el('h4', {}, caseName(c, i)),
        el('ol', {}, ...c.steps.map(stepItem)),
      ),
    ),
  );
}

/**
 * The choices for one read of a file. Columns can always be changed; the
 * layout and a preview appear once the cases could be read. Every change
 * calls `onChoose({ columns, layout })`, which goes back to readCases.
 *
 * @param {import('./case-review/cases.js').Read} read
 * @param {(choices: { columns: Record<string, number>, layout?: string }) => void} onChoose
 */
export function choicesForm(read, onChoose) {
  const chosen = { columns: { ...read.columns }, layout: read.layout };
  const send = () =>
    onChoose({ columns: { ...chosen.columns }, layout: chosen.layout });
  const setColumn = (field, value) => {
    chosen.columns[field] = value === '' ? -1 : Number(value);
    send();
  };
  const headers = read.headers ?? [];
  const selects = FIELDS.map(([field, label]) =>
    columnSelect(field, label, headers, chosen.columns[field] ?? -1, setColumn),
  );
  const readable = read.cases
    ? [
        layoutChoice(read.layout, (layout) => {
          chosen.layout = layout;
          send();
        }),
        preview(read.cases),
      ]
    : [];
  return el(
    'div',
    { class: 'choices' },
    el('fieldset', {}, el('legend', {}, 'Columns'), ...selects),
    ...readable,
  );
}
