// @vitest-environment happy-dom
// The review page's browser files (#1884 phase 3). What happy-dom cannot show
// -- requests, layout, a closing tab -- is left to test/e2e/.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { choicesForm } from '../lib/site-kit/case-review-choices.js';
import { fileControl, openFile } from '../lib/site-kit/case-review-file.js';
import {
  caseForm,
  isEmpty,
  readDraft,
  writtenList,
} from '../lib/site-kit/case-review-form.js';
import { readCases } from '../lib/site-kit/case-review/cases.js';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const bytes = (...b: number[]) => new Uint8Array(b);

describe('openFile', () => {
  it('reads UTF-8, with or without a byte order mark', async () => {
    const utf8 = new TextEncoder().encode('Title\ncafé');
    const withBom = new File([bytes(0xef, 0xbb, 0xbf), utf8], 'a.csv');
    expect(await openFile(withBom)).toEqual({
      name: 'a.csv',
      source: 'Title\ncafé',
      fallback: false,
    });
    expect((await openFile(new File([utf8], 'b.csv'))).fallback).toBe(false);
  });

  it('falls back to Windows-1252 for bytes that are not UTF-8', async () => {
    const file = new File([bytes(0x63, 0x61, 0x66, 0xe9)], 'old.csv');
    expect(await openFile(file)).toEqual({
      name: 'old.csv',
      source: 'café',
      fallback: true,
    });
  });

  it('refuses a file over 20 MB without reading it', async () => {
    const file = new File([new Uint8Array(20_000_001)], 'big.csv');
    const read = vi.spyOn(file, 'arrayBuffer');
    expect(await openFile(file)).toEqual({
      problem: 'big.csv is over 20 MB. Split it and open each part.',
    });
    expect(read).not.toHaveBeenCalled();
    const limit = new File([new Uint8Array(20_000_000)], 'limit.csv');
    expect((await openFile(limit)).problem).toBeUndefined();
  });
});

describe('fileControl', () => {
  it('is a labelled file input that hands over the chosen file once', () => {
    const onFile = vi.fn();
    const node = fileControl(onFile);
    document.body.append(node);
    const input = node.querySelector('input')!;
    expect(input.type).toBe('file');
    expect(node.querySelector(`label[for="${input.id}"]`)!.textContent).toBe(
      'Open a CSV file ',
    );
    const file = new File(['x'], 'cases.csv');
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true,
    });
    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('empties the input, so the same file can be chosen again', () => {
    const node = fileControl(vi.fn());
    const input = node.querySelector('input')!;
    const set = vi.fn();
    Object.defineProperty(input, 'value', { set, get: () => '' });
    Object.defineProperty(input, 'files', { value: [] });
    input.dispatchEvent(new Event('change'));
    expect(set).toHaveBeenCalledWith('');
  });

  it('does nothing when no file was chosen', () => {
    const onFile = vi.fn();
    const input = fileControl(onFile).querySelector('input')!;
    Object.defineProperty(input, 'files', { value: [] });
    input.dispatchEvent(new Event('change'));
    expect(onFile).not.toHaveBeenCalled();
  });
});

describe('choicesForm', () => {
  const shown = (read: ReturnType<typeof readCases>, onChoose = vi.fn()) => {
    const node = choicesForm(read, onChoose);
    document.body.append(node);
    return { node, onChoose };
  };
  const select = (node: Element, field: string) =>
    node.querySelector<HTMLSelectElement>(`#column-${field}`)!;

  it('asks for a title column it could not find', () => {
    const read = readCases('Thing,Action,Other\nA,Open it,x\n');
    expect(read.missing).toEqual(['title']);
    const { node, onChoose } = shown(read);
    const title = select(node, 'title');
    expect(title.required).toBe(true);
    expect(title.value).toBe('');
    expect(title.options[0].textContent).toBe('Choose a column');
    expect(node.querySelector('label[for="column-title"]')!.textContent).toBe(
      'Title (required) ',
    );
    // Title and steps cannot be "none"; the others can.
    const labels = (s: HTMLSelectElement) =>
      [...s.options].map((o) => o.textContent);
    expect(labels(title)).not.toContain('Not in this file');
    expect(labels(select(node, 'steps'))).not.toContain('Not in this file');
    expect(labels(select(node, 'id'))).toContain('Not in this file');
    expect(select(node, 'steps').value).toBe('1');
    // No layout or preview until the cases can be read.
    expect(node.querySelector('input[type="radio"]')).toBeNull();
    title.value = '2';
    title.dispatchEvent(new Event('change'));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose.mock.calls[0][0].columns.title).toBe(2);
    expect(onChoose.mock.calls[0][0].columns.steps).toBe(1);
  });

  it('sends "Not in this file" as -1', () => {
    const read = readCases('Title,Action,Expected result\nA,Open it,Shown\n');
    const { node, onChoose } = shown(read);
    const expected = select(node, 'expected');
    expect(expected.value).toBe('2');
    expected.value = '-1';
    expected.dispatchEvent(new Event('change'));
    expect(onChoose.mock.calls[0][0].columns.expected).toBe(-1);
  });

  const five = [
    'Title,Step,Action,Expected result',
    ...['A', 'B', 'C', 'D', 'E'].map((t) => `${t},1,Open ${t},${t} opens`),
  ].join('\n');

  it('shows the layout, and switching it asks again', () => {
    const read = readCases(five);
    const { node, onChoose } = shown(read);
    const radios = [...(node as Element).querySelectorAll('input')];
    expect(radios.map((r) => [r.value, r.checked])).toEqual([
      ['steps', read.layout === 'steps'],
      ['cases', read.layout === 'cases'],
    ]);
    const other = radios.find((r) => !r.checked)!;
    other.checked = true;
    other.dispatchEvent(new Event('change'));
    expect(onChoose).toHaveBeenCalledWith({
      columns: read.columns,
      layout: other.value,
    });
    expect(node.querySelector(`label[for="${other.id}"]`)).not.toBeNull();
  });

  it('previews the first three cases as read', () => {
    const { node } = shown(readCases(five));
    const cases = node.querySelectorAll('.preview section');
    expect(cases).toHaveLength(3);
    expect(cases[0].querySelector('h4')!.textContent).toBe('Row 2 · A');
    expect(cases[0].querySelector('li')!.textContent).toBe(
      'Open A Expected: A opens',
    );
    expect(node.querySelector('.preview h3')!.textContent).toBe(
      'The first 3 of 5 cases, as read',
    );
  });

  it('shows header text as text', () => {
    const read = readCases('<b>x</b>,Action\nA,Open it\n');
    const { node } = shown(read);
    expect(node.querySelector('b')).toBeNull();
    expect(
      [...select(node, 'title').options].map((o) => o.textContent),
    ).toContain('<b>x</b>');
  });
});

describe('caseForm', () => {
  const made = () => {
    const onAdd = vi.fn();
    const onLeave = vi.fn();
    const form = caseForm({ onAdd, onLeave });
    document.body.append(form.node);
    return { form, onAdd, onLeave, node: form.node as HTMLElement };
  };
  const button = (node: Element, text: string) =>
    [...node.querySelectorAll('button')].find((b) => b.textContent === text)!;
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const named = (node: Element, name: string) =>
    node.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

  it('says what was written when the person leaves a field', () => {
    const { node, onLeave } = made();
    type(named(node, 'title'), 'Log in');
    named(node, 'title').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true }),
    );
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onLeave.mock.calls[0][0]).toEqual({
      id: '',
      title: 'Log in',
      steps: [],
      expected: '',
    });
  });

  it('adds and removes step rows', () => {
    const { node, onLeave } = made();
    expect(node.querySelectorAll('li.step')).toHaveLength(0);
    button(node, 'Add step').click();
    button(node, 'Add step').click();
    expect(node.querySelectorAll('li.step')).toHaveLength(2);
    // The new row's action field has the focus, for the keyboard.
    const rows = node.querySelectorAll('li.step');
    expect(document.activeElement).toBe(rows[1].querySelector('input'));
    button(rows[0], 'Remove step').click();
    expect(node.querySelectorAll('li.step')).toHaveLength(1);
    expect(document.activeElement).toBe(button(node, 'Add step'));
    // Removing a step changes the case, so the advice is asked for again.
    expect(onLeave).toHaveBeenLastCalledWith(readDraft(node));
  });

  it('reads steps, leaving out a row with nothing in it', () => {
    const { node } = made();
    button(node, 'Add step').click();
    button(node, 'Add step').click();
    button(node, 'Add step').click();
    const [first, , third] = node.querySelectorAll('li.step');
    type(first.querySelectorAll('input')[0], 'Open the page');
    type(third.querySelectorAll('input')[1], 'The form shows');
    expect(readDraft(node).steps).toEqual([
      { action: 'Open the page', expected: '' },
      { action: '', expected: 'The form shows' },
    ]);
  });

  it('adds the case once and empties the form', () => {
    const { node, onAdd } = made();
    type(named(node, 'title'), 'Log in');
    type(named(node, 'id'), 'ABC-1');
    type(named(node, 'expected'), 'Home shows');
    button(node, 'Add step').click();
    button(node, 'Add case').click();
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(
      { id: 'ABC-1', title: 'Log in', steps: [], expected: 'Home shows' },
      undefined,
    );
    expect(named(node, 'title').value).toBe('');
    expect(node.querySelectorAll('li.step')).toHaveLength(0);
    expect(isEmpty(readDraft(node))).toBe(true);
  });

  it('fills the form to edit a case, and says which one on add', () => {
    const { form, node, onAdd } = made();
    const c = {
      id: 'A-1',
      title: 'Log out',
      steps: [{ action: 'Press Log out', expected: 'The login page shows' }],
      expected: '',
    };
    form.edit(c, 3);
    expect(named(node, 'title').value).toBe('Log out');
    expect(readDraft(node)).toEqual(c);
    button(node, 'Add case').click();
    expect(onAdd).toHaveBeenCalledWith(c, 3);
    button(node, 'Add case').click();
    expect(onAdd.mock.calls[1][1]).toBeUndefined();
  });

  it('labels every input, and needs no tabindex of ours', () => {
    const { node } = made();
    button(node, 'Add step').click();
    const inputs = [...node.querySelectorAll('input')];
    expect(inputs.length).toBeGreaterThan(3);
    for (const input of inputs)
      expect(
        node.querySelector(`label[for="${input.id}"]`),
        input.name,
      ).not.toBeNull();
    expect(node.querySelector('[tabindex]')).toBeNull();
    for (const b of node.querySelectorAll('button'))
      expect(b.getAttribute('type')).toBe('button');
  });

  it('knows a blank form is empty', () => {
    const { node } = made();
    expect(isEmpty(readDraft(node))).toBe(true);
    button(node, 'Add step').click();
    expect(isEmpty(readDraft(node))).toBe(true);
    expect(isEmpty({ title: ' ', id: '', steps: [{ action: 'x' }] })).toBe(
      false,
    );
    expect(isEmpty({ title: '', id: 'A', steps: [] })).toBe(false);
  });
});

describe('writtenList', () => {
  it('lists cases by name, each with Edit and Remove', () => {
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    const cases = [
      { title: 'Log in', steps: [] },
      { id: 'B-2', title: '<img src=x>', steps: [] },
    ];
    const node = writtenList(cases, { onEdit, onRemove });
    document.body.append(node);
    const items = node.querySelectorAll('li');
    expect(items[1].querySelector('span')!.textContent).toBe(
      'Case 2 · B-2 <img src=x>',
    );
    expect(node.querySelector('img')).toBeNull();
    const [edit, remove] = items[1].querySelectorAll('button');
    expect(edit.getAttribute('aria-label')).toBe(
      'Edit Case 2 · B-2 <img src=x>',
    );
    edit.click();
    expect(onEdit).toHaveBeenCalledWith(1);
    remove.click();
    expect(onRemove).toHaveBeenCalledWith(1);
    expect(writtenList([], { onEdit, onRemove }).textContent).toBe('');
  });
});
