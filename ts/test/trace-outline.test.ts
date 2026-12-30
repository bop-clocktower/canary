/** `canary trace-outline`: page text stays hidden unless a source file holds it. */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { createCanaryCommand } from '../src/cli.js';
import { CliExitError } from '../src/cli-common.js';
import { MAX_LINES, knownText, outline } from '../src/core/trace/outline.js';
import { lastSnapshots } from '../src/core/trace/snapshots.js';

const dir = mkdtempSync(join(tmpdir(), 'trace-outline-'));

/** A one-entry zip; only the fields the reader uses are filled in. */
function zipOf(name: string, text: string, deflate = true): Buffer {
  const raw = Buffer.from(text);
  const body = deflate ? deflateRawSync(raw) : raw;
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(deflate ? 8 : 0, 10);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + file.length + body.length, 16);
  return Buffer.concat([local, file, body, central, file, end]);
}

const event = (html: unknown, frameId = 'f') =>
  JSON.stringify({ type: 'frame-snapshot', snapshot: { frameId, html } });

const PAGE = [
  'HTML',
  {},
  ['HEAD', {}, ['TITLE', {}, 'Member Jane Doe']],
  [
    'BODY',
    { class: 'jane-doe', 'data-member': 'Jane Doe' },
    ['H1', {}, 'Welcome, Jane Doe'],
    ['P', { 'data-testid': 'member-99887766' }, 'DOB 01/02/1960'],
    ['A', { href: '/m/99887766?name=Jane' }, 'Home'],
    ['INPUT', { id: 'em', value: 'jane@example.test', placeholder: 'Email' }],
    [
      'BUTTON',
      { 'data-testid': 'login-submit', 'aria-label': 'Message Dr. Doe' },
      'Log in',
    ],
    ['SCRIPT', {}, 'window.member = "Jane Doe"'],
  ],
];

const save = (name: string, data: Buffer | string): string => {
  const path = join(dir, name);
  writeFileSync(path, data);
  return path;
};

function run(...args: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const cli = createCanaryCommand({
    out: (s) => void out.push(s),
    err: (s) => void err.push(s),
  });
  let code = 0;
  try {
    cli.parse(['trace-outline', ...args], { from: 'user' });
  } catch (e) {
    if (!(e instanceof CliExitError)) throw e;
    code = e.code;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('canary trace-outline', () => {
  const trace = save('trace.zip', zipOf('0-trace.trace', event(PAGE)));

  it('shows structure and no page text when --known is omitted', () => {
    const { code, out } = run(trace);
    expect(code).toBe(0);
    expect(out).toContain('<button data-testid="login-submit"');
    expect(out).toContain('<input id="em" placeholder=[masked]>');
    expect(out).toContain('data-testid="member-#"');
    expect(out).not.toMatch(/jane|doe|1960|9988|example\.test|log in/i);
    expect(out).toContain('0 shown');
  });

  it('shows only text that is a whole literal in a --known file', () => {
    const known = save(
      'login.tsx',
      `const a = 'Log in';\nconst b = 'Welcome, Jane Doe and all';`,
    );
    const { out } = run(trace, '--known', known);
    expect(out).toContain('"Log in"');
    expect(out).not.toMatch(/jane|doe/i);
  });

  it('shows a control character in known text instead of emitting it', () => {
    const label = 'Log\u202ein';
    const known = save('bidi.ts', `const a = '${label}';`);
    const page = ['BODY', {}, ['BUTTON', {}, label]];
    const bidi = save('bidi.zip', zipOf('0-trace.trace', event(page)));
    const { out } = run(bidi, '--known', known);
    expect(out).toContain('1 shown');
    expect(out).not.toContain('\u202e');
  });

  it('prints no CI runner command held in known text (#2079)', () => {
    const label = '##[error]pwned';
    const known = save('command.ts', `const a = '${label}';`);
    const page = ['BODY', {}, ['BUTTON', {}, label]];
    const zip = save('command.zip', zipOf('0-trace.trace', event(page)));
    const { out } = run(zip, '--known', known);
    expect(out).toContain('"## [error]pwned"');
    expect(out).not.toContain('##[');
  });

  it('is not switched off by the reporter redaction opt-out', () => {
    process.env['CANARY_INGEST_REDACT'] = '0';
    try {
      expect(run(trace).out).not.toMatch(/jane/i);
    } finally {
      delete process.env['CANARY_INGEST_REDACT'];
    }
  });

  it('reads a stored entry as well as a deflated one', () => {
    const stored = zipOf('0-trace.trace', event(PAGE), false);
    expect(run(save('stored.zip', stored)).code).toBe(0);
  });

  it('abstains with exit 3 when the trace holds no snapshot', () => {
    const empty = save('empty.zip', zipOf('0-trace.trace', '{"type":"x"}'));
    expect(run(empty)).toMatchObject({ code: 3, out: '' });
  });

  it.each([
    ['missing from the directory', 0, 0],
    ['encrypted', 8, 1],
    ['compressed some other way', 10, 99],
    ['pointing outside the archive', 42, 0xffff],
  ])('exits 2 on an entry that is %s', (_, field, value) => {
    const zip = zipOf('0-trace.trace', event(PAGE));
    const central = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    zip.writeUInt16LE(value, central + field);
    expect(run(save('odd.zip', zip))).toMatchObject({ code: 2, out: '' });
  });

  it('exits 2, quoting no content, on an unreadable trace or known file', () => {
    const bad = run(save('bad.zip', 'Jane Doe '.repeat(9)));
    expect(bad.code).toBe(2);
    expect(bad.err).not.toContain('Jane');
    expect(run(trace, '--known', join(dir, 'absent.ts')).code).toBe(2);
  });
});

describe('lastSnapshots', () => {
  it('resolves references into earlier snapshots of the same frame', () => {
    // Post-order in the first: 'Old', P, B, BODY, HTML -> B is node 2.
    const first = ['HTML', {}, ['BODY', {}, ['P', {}, 'Old'], ['B', {}]]];
    const second = ['HTML', {}, ['BODY', {}, ['P', {}, 'New'], [[1, 2]]]];
    // Second counts New, P, BODY, HTML: a reference is not a node.
    const third = [[1, 3]];
    const other = event(['HTML', {}, ['I', {}]], 'iframe');
    const lines = [event(first), other, event(second), event(third)];
    const [main, iframe] = lastSnapshots([lines.join('\n')]);
    const body = main!.children[0];
    expect(body).toMatchObject({
      tag: 'body',
      children: [{ tag: 'p', children: ['New'] }, { tag: 'b' }],
    });
    expect(iframe).toMatchObject({ children: [{ tag: 'i' }] });
  });

  it('survives a self-reference and a truncated last line', () => {
    const loop = ['HTML', {}, [[0, 0]], ['B', {}]];
    const cut = event(loop).slice(0, -5);
    const [dom] = lastSnapshots([`${event(loop)}\n${cut}`]);
    expect(dom!.children).toHaveLength(1);
  });
});

describe('outline', () => {
  it('counts the lines it does not print', () => {
    const children = Array.from({ length: MAX_LINES + 10 }, () => ({
      tag: 'p',
      attrs: {},
      children: [],
    }));
    const result = outline([{ tag: 'body', attrs: {}, children }], new Set());
    expect(result.lines).toHaveLength(MAX_LINES);
    expect(result.omitted).toBe(11);
  });

  it('masks an identifier that is not shaped like one', () => {
    const attrs = { id: 'Jane Doe', 'data-testid': 'jane@example.test' };
    const node = { tag: 'p', attrs, children: [] };
    const result = outline([node], new Set());
    expect(result.lines).toEqual(['<p id=[masked] data-testid=[masked]>']);
    expect(result.masked).toBe(2);
  });

  it.each([
    ['single quotes', `x = 'Sign in';`],
    ['double quotes', `x = "Sign in";`],
    ['a template literal', 'x = `Sign in`;'],
    ['a regex', 'name: /Sign in/i'],
    ['JSX text, across lines', '<b>\n  Sign\n  in\n</b>'],
  ])('knows text written in %s, and only that text', (_, source) => {
    const known = knownText([source]);
    expect(known.has('Sign in')).toBe(true);
    expect(known.has('Sign')).toBe(false);
  });

  it('does not treat a bare number in a source file as known text', () => {
    expect(knownText([`f('Sign in')`]).has('Sign in')).toBe(true);
    expect(knownText([`'60'`]).has('60')).toBe(false);
  });

  it('masks a tag or role outside its vocabulary', () => {
    const node = { tag: 'Jane Doe', attrs: { role: 'Jane Doe' }, children: [] };
    expect(outline([node], new Set()).lines).toEqual([
      '<[masked] role=[masked]>',
    ]);
  });
});
