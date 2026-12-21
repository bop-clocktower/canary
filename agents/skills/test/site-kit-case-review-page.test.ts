// @vitest-environment happy-dom
// The review page's browser files (#1884 phase 3). What happy-dom cannot show
// -- requests, layout, a closing tab -- is left to test/e2e/.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { choicesForm } from '../lib/site-kit/case-review-choices.js';
import { fileControl, openFile } from '../lib/site-kit/case-review-file.js';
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
