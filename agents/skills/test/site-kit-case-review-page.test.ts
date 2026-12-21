// @vitest-environment happy-dom
// The review page's browser files (#1884 phase 3). What happy-dom cannot show
// -- requests, layout, a closing tab -- is left to test/e2e/.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { adviceArea } from '../lib/site-kit/case-review-advice.js';
import { choicesForm } from '../lib/site-kit/case-review-choices.js';
import { downloadLink } from '../lib/site-kit/case-review-download.js';
import { fileControl, openFile } from '../lib/site-kit/case-review-file.js';
import { mount } from '../lib/site-kit/case-review-page.js';
import {
  caseForm,
  isEmpty,
  readDraft,
  writtenList,
} from '../lib/site-kit/case-review-form.js';
import { readCases, writeCases } from '../lib/site-kit/case-review/cases.js';
import { summaryLine } from '../lib/site-kit/case-review/notes.js';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const bytes = (...b: number[]) => new Uint8Array(b);

/**
 * `html` with its script and stylesheet tags removed, so happy-dom loads
 * nothing. They are removed in an inert <template>, whose content never
 * loads, not by a regex, which misses tags written in ways it does not
 * expect (CodeQL js/bad-tag-filter). DOMParser itself would start loading.
 */
function withoutLoads(html: string) {
  const t = document.createElement('template');
  t.innerHTML = html;
  for (const node of t.content.querySelectorAll('script, link')) node.remove();
  return t.innerHTML;
}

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

describe('adviceArea', () => {
  const area = () => {
    const a = adviceArea();
    document.body.append(a.node);
    return a;
  };
  const liveOf = (node: Element) =>
    node.querySelector('[role="status"][aria-live="polite"]')!;
  const groups = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      at: i,
      name: `Case ${i + 1}`,
      notes: [`Note ${i + 1}`],
    }));

  it('keeps one live region, holding only the summary (criterion 15)', () => {
    const a = area();
    const live = liveOf(a.node);
    a.show({
      summary: '1 case reviewed.',
      extra: ['A line'],
      groups: groups(1),
    });
    a.show({ summary: '2 cases reviewed.', extra: [], groups: groups(2) });
    expect(liveOf(a.node)).toBe(live);
    expect(live.textContent).toBe('2 cases reviewed.');
    expect(a.node.textContent).not.toContain('A line');
    expect(a.node.querySelectorAll('h3')).toHaveLength(2);
  });

  it('shows extra lines above the notes', () => {
    const a = area();
    a.show({
      summary: '1 case reviewed.',
      extra: ['old.csv was read as Windows-1252.'],
      groups: groups(1),
      unread: [{ row: 4, reason: 'No title, ID or steps.' }],
    });
    const text = a.node.textContent!;
    expect(text.indexOf('Windows-1252')).toBeLessThan(text.indexOf('Note 1'));
    expect(text).toContain('Row 4: No title, ID or steps.');
  });

  it('shows ten cases, then the rest behind Show more', () => {
    const a = area();
    a.show({ summary: '12 cases reviewed.', extra: [], groups: groups(12) });
    expect(a.node.querySelector('details summary')!.textContent).toBe(
      'Show 2 more of 12 cases',
    );
    const outside = [...a.node.querySelectorAll('h3')].filter(
      (h) => !h.closest('details'),
    );
    expect(outside).toHaveLength(10);
  });

  it('keeps an open Show more open', () => {
    const a = area();
    const view = {
      summary: '12 cases reviewed.',
      extra: [],
      groups: groups(12),
    };
    a.show(view);
    a.node.querySelector('details')!.open = true;
    a.show({ ...view, groups: groups(13) });
    expect(a.node.querySelector('details')!.open).toBe(true);
    a.node.querySelector('details')!.open = false;
    a.show(view);
    expect(a.node.querySelector('details')!.open).toBe(false);
  });

  it('keeps the Show more of each list apart', () => {
    const a = area();
    const unread = Array.from({ length: 11 }, (_, i) => ({
      row: i + 2,
      reason: 'No title, ID or steps.',
    }));
    const view = { summary: 'x', extra: [], groups: groups(12), unread };
    a.show(view);
    const list = (name: string) =>
      (a.node as Element).querySelector<HTMLDetailsElement>(
        `[data-list="${name}"] details`,
      );
    expect(list('unread')!.querySelector('summary')!.textContent).toBe(
      'Show 1 more of 11 unread rows',
    );
    list('unread')!.open = true;
    a.show({ ...view, unread: [] });
    expect(list('unread')).toBeNull();
    expect(list('cases')!.open).toBe(false);
  });

  it('shows a note as text, never as HTML (criterion 14)', () => {
    const a = area();
    const bad = '<img src=x onerror="window.ran=1">';
    a.show({
      summary: bad,
      extra: [bad],
      groups: [{ at: 0, name: bad, notes: [bad] }],
    });
    expect(a.node.querySelector('img')).toBeNull();
    expect(a.node.querySelector('li')!.textContent).toBe(bad);
  });

  it('says nothing was reviewed for zero cases (criterion 20)', () => {
    const a = area();
    a.show({ summary: summaryLine(0, 0, 0), extra: [], groups: [] });
    expect(liveOf(a.node).textContent).toMatch(/^Nothing was reviewed/);
  });
});

describe('downloadLink', () => {
  const cases = [
    {
      id: 'A-1',
      title: '=Log in',
      steps: [{ action: 'Open', expected: 'Opens' }],
    },
    { title: 'No steps yet', steps: [] },
  ];
  /** Clicks without following the link: happy-dom has nowhere to save to. */
  const click = (link: HTMLElement) => {
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener('click', stop);
    link.click();
    window.removeEventListener('click', stop);
  };
  const urls = () => {
    let n = 0;
    const blobs: Blob[] = [];
    const create = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation((b) => (blobs.push(b as Blob), `blob:test/${++n}`));
    const revoke = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {});
    return { blobs, create, revoke };
  };

  it('saves the written cases as the CSV readCases reads back', async () => {
    const { blobs } = urls();
    const onSaved = vi.fn();
    const { node } = downloadLink(() => cases, onSaved);
    document.body.append(node);
    click(node);
    expect(blobs).toHaveLength(1);
    expect(await blobs[0].text()).toBe(writeCases(cases));
    expect(blobs[0].type).toBe('text/csv');
    expect(node.getAttribute('href')).toBe('blob:test/1');
    expect(node.getAttribute('download')).toBe('cases.csv');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('makes a new address on each click and releases the one before', () => {
    const { revoke } = urls();
    const onSaved = vi.fn();
    const { node } = downloadLink(() => cases, onSaved);
    click(node);
    click(node);
    expect(onSaved).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:test/1');
    expect(node.getAttribute('href')).toBe('blob:test/2');
  });

  it('says how many cases it holds, and hides with none', () => {
    let list = cases.slice(0, 1);
    const { node, refresh } = downloadLink(() => list, vi.fn());
    refresh();
    expect(node.textContent).toBe('Download 1 written case');
    expect(node.hidden).toBe(false);
    list = cases;
    refresh();
    expect(node.textContent).toBe('Download 2 written cases');
    list = [];
    refresh();
    expect(node.hidden).toBe(true);
  });
});

// The whole page (criteria 16, 19, 20, 21), in the HTML the real CLI writes.
// The script is the source module, so coverage counts it; the build's own copy
// is checked to be the same bytes. Built under node_modules/, as in
// canary-barda-render.test.ts.
describe('the review page', () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(process.cwd(), 'node_modules', '.barda-review');
  let out = '';
  let html = '';

  beforeAll(() => {
    fs.mkdirSync(ROOT, { recursive: true });
    out = path.join(fs.mkdtempSync(path.join(ROOT, 'r-')), 'site');
    const built = spawnSync(
      process.execPath,
      [
        path.join(HERE, '../claude-code/canary-barda/scripts/cli.mjs'),
        '--feed',
        path.join(HERE, 'fixtures/contracts/site.optional-fields.valid.json'),
        '--out',
        out,
        '--case-review',
      ],
      { encoding: 'utf8', timeout: 20_000 },
    );
    expect(built.status, built.stderr).toBe(0);
    html = fs.readFileSync(path.join(out, 'case-review', 'index.html'), 'utf8');
  });
  afterAll(() =>
    fs.rmSync(path.dirname(out), { recursive: true, force: true }),
  );

  const leaves: (() => void)[] = [];
  afterEach(() => {
    while (leaves.length) leaves.pop()!();
  });

  /** The built page's body, mounted; its scripts and styles are not fetched. */
  function opened() {
    const parsed = new DOMParser().parseFromString(
      withoutLoads(html),
      'text/html',
    );
    document.body.innerHTML = parsed.body.innerHTML;
    const root = document.getElementById('case-review')!;
    leaves.push(mount(root));
    return root;
  }
  const text = (root: Element) => root.querySelector('.advice')!.textContent!;
  const live = (root: Element) =>
    root.querySelector('.advice [role="status"]')!.textContent!;
  const field = (root: Element, name: string) =>
    root.querySelector<HTMLInputElement>(`.case-form [name="${name}"]`)!;
  const press = (root: Element, label: string) =>
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent === label)!
      .click();
  /** Types into a field and leaves it, as Tab would. */
  function write(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }
  function addStep(root: Element, action: string, expected = '') {
    press(root, 'Add step');
    const rows = root.querySelectorAll('.case-form li.step');
    const [a, e] = rows[rows.length - 1].querySelectorAll('input');
    write(a, action);
    write(e, expected);
  }
  async function open(root: Element, name: string, body: BlobPart) {
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File([body], name)],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(text(root)).toContain(name));
  }
  const unload = () => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  const FILE = [
    'Title,Step,Action,Expected result',
    'Log in,1,Open the login page,The form shows',
    'Log in,2,Press Log in,The home page shows',
    'Search,1,Type a word,Results show',
  ].join('\n');

  it('is the kit the build copied', () => {
    expect(
      fs.readFileSync(path.join(out, 'kit', 'case-review-page.js'), 'utf8'),
    ).toBe(
      fs.readFileSync(
        path.join(HERE, '../lib/site-kit/case-review-page.js'),
        'utf8',
      ),
    );
    expect(html).toContain('<div id="case-review">');
  });

  it('says nothing was reviewed until something is written (criterion 20)', () => {
    const root = opened();
    expect(root.textContent).not.toContain('did not load');
    expect(live(root)).toMatch(/^Nothing was reviewed/);
    // A form left blank is not a case.
    write(field(root, 'title'), '  ');
    expect(live(root)).toMatch(/^Nothing was reviewed/);
  });

  it('shows a title the file already has on leaving the field (criterion 19)', async () => {
    const root = opened();
    await open(root, 'cases.csv', FILE);
    expect(live(root)).toMatch(/^2 cases reviewed\. No notes/);
    expect(text(root)).toContain(
      'cases.csv: 2 cases from 3 rows, one row per step.',
    );
    write(field(root, 'title'), 'Search');
    expect(live(root)).toBe('3 cases reviewed.');
    expect(text(root)).toContain('Same title as case 1.');
    expect(text(root)).toContain('Row 4 · Search');
  });

  it('shows filler on leaving the field, and missing steps only on Add case (16, 19)', () => {
    const root = opened();
    write(field(root, 'title'), 'New case');
    expect(text(root)).not.toContain('No steps.');
    write(field(root, 'expected'), 'works as expected');
    expect(text(root)).toContain(
      'Expected result: "works as expected" doesn\'t say what to look for.',
    );
    press(root, 'Add case');
    expect(text(root)).toContain('No steps.');
    expect(field(root, 'title').value).toBe('');
  });

  it('does not compare a case being edited with its own old copy', () => {
    const root = opened();
    write(field(root, 'title'), 'Log in');
    addStep(root, 'Open the page', 'The form shows');
    press(root, 'Add case');
    press(root, 'Edit');
    expect(field(root, 'title').value).toBe('Log in');
    write(field(root, 'title'), 'Log in');
    expect(live(root)).toBe(
      '1 case reviewed. No notes from 6 checks. Cases reworded to say the same thing are not looked for.',
    );
    write(field(root, 'title'), 'Log out');
    press(root, 'Add case');
    expect(root.querySelector('.written')!.textContent).toContain(
      'Case 1 · Log out',
    );
    expect(root.querySelectorAll('.written li')).toHaveLength(1);
  });

  /** Writes cases with just these titles, then says what is written. */
  const names = (root: Element) =>
    [...root.querySelectorAll('.written li')].map((li) =>
      li.textContent!.replace(/EditRemove$/, ''),
    );
  function writeTitles(root: Element, ...titles: string[]) {
    for (const t of titles) {
      write(field(root, 'title'), t);
      press(root, 'Add case');
    }
  }
  const nth = (root: Element, label: string, n: number) =>
    [...root.querySelectorAll<HTMLButtonElement>('.written button')]
      .filter((b) => b.textContent === label)
      [n].click();

  it('saves an edit to its own case after an earlier case is removed', () => {
    const root = opened();
    writeTitles(root, 'A', 'B', 'C');
    nth(root, 'Edit', 2);
    nth(root, 'Remove', 0);
    write(field(root, 'title'), 'C2');
    press(root, 'Add case');
    expect(names(root)).toEqual(['Case 1 · B', 'Case 2 · C2']);
  });

  it('never overwrites a later case when an earlier one is removed mid-edit', () => {
    const root = opened();
    writeTitles(root, 'A', 'B', 'C');
    nth(root, 'Edit', 1);
    nth(root, 'Remove', 0);
    write(field(root, 'title'), 'B2');
    press(root, 'Add case');
    expect(names(root)).toEqual(['Case 1 · B2', 'Case 2 · C']);
  });

  it('counts a form with only a whole-case result as written (criterion 19)', () => {
    const root = opened();
    write(field(root, 'expected'), 'works as expected');
    expect(text(root)).toContain("doesn't say what to look for");
  });

  it('names each step in its labels and its Remove button (criterion 15)', () => {
    const root = opened();
    addStep(root, 'Open the page');
    addStep(root, 'Press Save');
    const labels = () =>
      [...root.querySelectorAll('.case-form li.step label')].map(
        (l) => l.textContent,
      );
    expect(labels()).toEqual([
      'Step 1 action',
      'Step 1 expected result',
      'Step 2 action',
      'Step 2 expected result',
    ]);
    const removes = () =>
      [...root.querySelectorAll('.case-form li.step button')].map((b) =>
        b.getAttribute('aria-label'),
      );
    expect(removes()).toEqual(['Remove step 1', 'Remove step 2']);
    root.querySelector<HTMLButtonElement>('.case-form li.step button')!.click();
    expect(labels()).toEqual(['Step 1 action', 'Step 1 expected result']);
    expect(removes()).toEqual(['Remove step 1']);
  });

  it('keeps the choices when a choice makes the file unreadable', async () => {
    const root = opened();
    const rows = Array.from({ length: 5001 }, (_, i) => `Log in,Step ${i}`);
    await open(root, 'long.csv', ['Title,Action', ...rows].join('\n'));
    expect(live(root)).toMatch(/^1 case reviewed/);
    const cases = root.querySelector<HTMLInputElement>('#layout-cases')!;
    cases.checked = true;
    cases.dispatchEvent(new Event('change'));
    expect(text(root)).toContain('the limit is 5000');
    // The person can switch back without opening the file again.
    const steps = root.querySelector<HTMLInputElement>('#layout-steps')!;
    expect(steps).not.toBeNull();
    steps.checked = true;
    steps.dispatchEvent(new Event('change'));
    expect(live(root)).toMatch(/^1 case reviewed/);
  });

  it('asks before closing while written cases are not downloaded (criterion 21)', () => {
    const root = opened();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test/1');
    expect(unload()).toBe(false);
    write(field(root, 'title'), 'Log in');
    press(root, 'Add case');
    expect(unload()).toBe(true);
    const link = root.querySelector<HTMLAnchorElement>('a.download')!;
    expect(link.textContent).toBe('Download 1 written case');
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener('click', stop);
    link.click();
    window.removeEventListener('click', stop);
    expect(unload()).toBe(false);
    write(field(root, 'title'), 'Log out');
    press(root, 'Add case');
    expect(unload()).toBe(true);
    press(root, 'Remove');
    press(root, 'Remove');
    expect(root.querySelectorAll('.written li')).toHaveLength(0);
    expect(link.hidden).toBe(true);
    expect(unload()).toBe(false);
  });

  it('says a file was read as Windows-1252', async () => {
    const root = opened();
    await open(
      root,
      'old.csv',
      new Uint8Array([
        ...new TextEncoder().encode('Title,Action\nCaf'),
        0xe9,
        ...new TextEncoder().encode(',Open it\n'),
      ]),
    );
    expect(text(root)).toContain(
      'old.csv is not UTF-8, so it was read as Windows-1252.',
    );
    // The preview of the file shows the decoded title.
    expect(root.querySelector('.preview')!.textContent).toContain(
      'Row 2 · Café',
    );
  });

  it('says once that a file has no expected results, and lists unread rows', async () => {
    const root = opened();
    write(field(root, 'title'), 'Written');
    addStep(root, 'Do a thing');
    press(root, 'Add case');
    await open(root, 'plain.csv', 'Title,Action\nA,Open it\nB,Close it\n,\n');
    const all = text(root);
    expect(all.split('plain.csv has no expected-result column')).toHaveLength(
      2,
    );
    // The written case keeps its note; the file's cases get none.
    expect(all.split('Ends without saying what should happen.')).toHaveLength(
      2,
    );
    await open(
      root,
      'gaps.csv',
      'Title,Step,Action\nA,1,Open\n,,\nx,,\n,,,extra\n',
    );
    expect(live(root)).toMatch(/couldn't be read\.$/);
    expect(text(root)).toMatch(/Row \d+: /);
  });

  it('asks for a column it cannot find, and reviews once it is chosen', async () => {
    const root = opened();
    await open(root, 'odd.csv', 'Thing,Action\nLog in,Open it\n');
    expect(text(root)).toContain('Choose which column holds the title');
    const select = root.querySelector<HTMLSelectElement>('#column-title')!;
    select.focus();
    select.value = '0';
    select.dispatchEvent(new Event('change'));
    expect(live(root)).toMatch(/^1 case reviewed\./);
    expect(text(root)).toContain('odd.csv: 1 case from 1 row');
    // The person's place is kept for the keyboard.
    expect(document.activeElement?.id).toBe('column-title');
    const radio = root.querySelector<HTMLInputElement>('#layout-steps')!;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    expect(root.querySelector<HTMLInputElement>('#layout-steps')!.checked).toBe(
      true,
    );
  });

  it("puts a file problem above the written cases' notes", async () => {
    const root = opened();
    write(field(root, 'title'), 'Written');
    press(root, 'Add case');
    await open(root, 'broken.csv', 'Title,Action\n"Log in,Open it\n');
    const all = text(root);
    const problem =
      'broken.csv: A quote that opens on row 2 never closes. Nothing was reviewed.';
    expect(all).toContain(problem);
    expect(all.indexOf(problem)).toBeLessThan(all.indexOf('No steps.'));
    expect(live(root)).toBe('1 case reviewed.');
  });

  it('refuses a file over 20 MB', async () => {
    const root = opened();
    await open(root, 'big.csv', new Uint8Array(20_000_001));
    expect(text(root)).toContain('big.csv is over 20 MB.');
  });
});
