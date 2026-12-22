/**
 * The evidence pack renders text taken from ledgers, run history and saved
 * reports, and auditors and agents read it (#855). Every such value must come
 * out as inert text: no table break, no markup, no link, no terminal control.
 * Fixtures are synthetic.
 */
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildPack, exportPack } from '../src/analysis/evidence/pack.js';
import { renderMarkdown, writePack } from '../src/analysis/evidence/render.js';
import {
  CAUSES,
  readBatwoman,
  readHistory,
  readLedger,
} from '../src/analysis/evidence/sources.js';
import type {
  CatalogueRow,
  EvidenceItem,
  Scope,
  SourceReport,
} from '../src/analysis/evidence/types.js';
import { mkTmp, rmTmp } from './canary-cli-testkit.js';

const SHA = 'a'.repeat(40);
const AT = '2026-02-01T00:00:00.000Z';

const CATALOGUE: CatalogueRow[] = [
  {
    id: 'soc2-cc8.1',
    framework: 'SOC 2',
    reference: 'CC8.1, change management',
    supports: 'Removed tests were recorded',
    sources: ['katana'],
  },
];

const SCOPE: Scope = {
  since: '2026-01-01T00:00:00.000Z',
  until: '2026-06-15T12:00:00.000Z',
  root: '/repo',
  out: '/repo/out',
  at: '2026-06-15T12:00:00.000Z',
  commit: SHA,
};

function item(
  summary: string,
  ref: Partial<EvidenceItem['ref']>,
): EvidenceItem {
  return {
    source: 'katana',
    at: AT,
    summary,
    ref: { kind: 'ledger-entry', id: 'a.test.ts::adds', ...ref },
  };
}

function katana(items: EvidenceItem[], reason?: string): SourceReport {
  return {
    id: 'katana',
    path: '.canary/quarantine.json',
    state: reason === undefined ? 'read' : 'partial',
    ...(reason === undefined ? {} : { reason }),
    read: items.length,
    inWindow: items.length,
    undated: 0,
    items,
  };
}

function render(items: EvidenceItem[], reason?: string): string {
  return renderMarkdown(buildPack([katana(items, reason)], SCOPE, CATALOGUE));
}

const lineWith = (md: string, text: string): string =>
  md.split('\n').find((line) => line.includes(text)) ?? '';

describe('untrusted text in the Markdown pack', () => {
  it('keeps a trailing backslash and a pipe inside one table cell', () => {
    const row = lineWith(render([], 'tail\\|more|end\\'), 'katana (');
    expect(row).toContain('tail');
    // Five cells: six unescaped pipes once every `\x` escape pair is set
    // aside, so the input's own backslash cannot un-escape a pipe (#1993).
    expect(row.replace(/\\./g, '').split('|')).toHaveLength(7);
    expect(row).toContain('tail\\\\\\|more\\|end\\\\');
  });

  it('keeps a newline followed by a heading on the row it came from', () => {
    const md = render([], 'ok\n# Owned\n\n## Also owned');
    const headings = md.split('\n').filter((line) => /^#+ /.test(line));
    expect(headings.join(' ')).not.toContain('wned');
    expect(lineWith(md, 'katana (')).toContain('Owned');
  });

  it('renders an HTML tag and an entity as text', () => {
    const md = render([item('<img src=x onerror=alert(1)> &lt;b&gt;', {})]);
    expect(md).not.toMatch(/(?<!\\)<img/);
    // `\&` keeps the entity from decoding: it shows as typed (#1993).
    expect(md).not.toMatch(/(?<!\\)&lt;b/);
    expect(md).toContain('\\&lt;b');
    expect(lineWith(md, 'onerror')).toContain('\\<img');
  });

  it('renders Markdown link, image and emphasis syntax as text', () => {
    const md = render([
      item('[click](https://evil.example) ![i](x) *b* _c_', {}),
    ]);
    expect(md).not.toContain('[click]');
    expect(md).not.toContain('![');
    expect(md).not.toContain('*b*');
    expect(md).not.toContain('_c_');
  });

  // #1780: GFM autolinks need no metacharacter, so each trigger is broken
  // with escaped brackets, the ADR 0051 policy's style (#1993).
  it.each([
    [
      'a scheme URL',
      'see https://evil.example/x',
      'https\\[:\\]//evil.example/x',
    ],
    ['a www host', 'see www.evil.example', 'www\\[.\\]evil.example'],
    [
      'a WWW host in capitals',
      'see WWW.evil.example',
      'WWW\\[.\\]evil.example',
    ],
    ['a bare e-mail address', 'ask a@b.example', 'a\\[@\\]b.example'],
    ['a mailto link', 'mailto:a@b.example', 'mailto:a\\[@\\]b.example'],
  ])('defangs %s so no viewer autolinks it', (_name, summary, shown) => {
    const md = render([item(summary, {})]);
    expect(md).toContain(shown);
    expect(md).not.toContain('://');
    expect(md).not.toMatch(/www\.evil/i);
    expect(md.replaceAll('\\[@\\]', '')).not.toContain('@');
  });

  it('keeps a backtick in a ledger id or a commit inside its code span', () => {
    const md = render([
      item('skipped', { id: 'a.test.ts::adds `x` [y](z)', commit: '`rm`' }),
    ]);
    const line = lineWith(md, 'skipped');
    // Two code spans, so exactly four backticks.
    expect(line.split('`')).toHaveLength(5);
    expect(line).toContain("`a.test.ts::adds 'x' [y](z)`");
  });

  it.each([
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a non-GitHub URL', `https://evil.example/acme/widgets/commit/${SHA}`],
    [
      'a GitHub URL with a trailing path',
      `https://github.com/acme/widgets/commit/${SHA}/../x`,
    ],
    [
      'a GitHub URL that closes the link',
      `https://github.com/acme/widgets/commit/${SHA}) [x](y`,
    ],
  ])('renders no link for %s', (_name, url) => {
    const md = render([item('skipped', { commit: SHA, url })]);
    expect(md).not.toContain('](');
    expect(md).not.toContain('javascript');
    expect(md).not.toContain('evil.example');
  });

  it('still links the exact GitHub commit URL', () => {
    const url = `https://github.com/acme/widgets/commit/${SHA}`;
    const md = render([item('skipped', { commit: SHA, url })]);
    expect(md).toContain(`([commit](${url}))`);
  });
});

describe('header values are checked at the boundary', () => {
  it.each([
    ['since', { since: '2026-01-01\n# Owned' }],
    ['until', { until: 'tomorrow' }],
    ['the export time', { at: '2026-06-15 12:00' }],
    ['the commit', { commit: `${SHA}\n# Owned` }],
    ['a commit that is not hex', { commit: 'main; rm -rf' }],
  ])('buildPack refuses a malformed %s', (_name, patch) => {
    const scope = { ...SCOPE, ...patch };
    expect(() => buildPack([], scope, CATALOGUE)).toThrow(/evidence:/);
  });

  it('buildPack refuses an item whose time is not an ISO instant', () => {
    const odd = { ...item('skipped', {}), at: '2026-02-01\n# Owned' };
    expect(() => buildPack([katana([odd])], SCOPE, CATALOGUE)).toThrow(
      /evidence:/,
    );
  });

  it('exportPack exits 2 on a malformed commit and writes nothing', () => {
    const root = mkTmp();
    try {
      const scope = { ...SCOPE, root, out: join(root, 'out'), commit: 'zz zz' };
      const done = exportPack(scope, () => {
        throw new Error('the scorer must not run');
      });
      expect(done.exit).toBe(2);
      expect(done.lines.join('\n')).toContain('commit');
    } finally {
      rmTmp(root);
    }
  });
});

describe('untrusted text on stdout', () => {
  let root: string;
  beforeEach(() => {
    root = mkTmp();
  });
  afterEach(() => rmTmp(root));

  it('prints one inert line per source for a reason with a newline and an ANSI escape', () => {
    const reason =
      'line 2\nsource history: read\u001B[31m red \u001B]0;title\u0007\r!';
    const pack = buildPack([katana([], reason)], SCOPE, CATALOGUE);
    const done = writePack(join(root, 'out'), pack);
    expect(done.exit).toBe(0);
    for (const line of done.lines) {
      // eslint-style control check without a regex literal of control chars.
      const codes = [...line].map((ch) => ch.charCodeAt(0));
      expect(codes.every((c) => c >= 32 && (c < 127 || c > 159))).toBe(true);
    }
    const sources = done.lines.filter((line) => line.startsWith('source '));
    expect(sources).toHaveLength(1);
    expect(sources[0]).toContain('red');
    expect(sources[0]).not.toContain('[31m');
  });

  it('clamps a very long reason', () => {
    const pack = buildPack([katana([], 'x'.repeat(5000))], SCOPE, CATALOGUE);
    const done = writePack(join(root, 'out'), pack);
    const [line] = done.lines.filter((l) => l.startsWith('source '));
    expect(line?.length).toBeLessThan(500);
  });
});

describe('repository identity comes from the caller, never from a data file', () => {
  let root: string;
  const scope = (): Scope => ({ ...SCOPE, root, out: join(root, 'out') });

  function saveReport(repo: string | undefined): void {
    const file = join(root, '.canary', 'batwoman', '12.json');
    mkdirSync(dirname(file), { recursive: true });
    const report = {
      issue: 12,
      pullRequest: 34,
      ...(repo === undefined ? {} : { repo }),
      mergeSha: SHA,
      mergedAt: '2026-03-01T00:00:00Z',
      files: [{ file: 'a.yml', status: 'exercised' }],
    };
    writeFileSync(file, JSON.stringify(report));
  }

  beforeEach(() => {
    root = mkTmp();
  });
  afterEach(() => rmTmp(root));

  it('links a report that names the repository the caller gave', () => {
    saveReport('acme/widgets');
    const [got] = readBatwoman({ ...scope(), repo: 'acme/widgets' }).items;
    expect(got?.ref.url).toBe(`https://github.com/acme/widgets/commit/${SHA}`);
    expect(got?.summary).not.toContain('unverified');
  });

  it('does not link a report that names a different repository, and says so', () => {
    saveReport('evil/widgets');
    const [got] = readBatwoman({ ...scope(), repo: 'acme/widgets' }).items;
    expect(got?.ref.url).toBeUndefined();
    expect(got?.summary).toContain('unverified');
    expect(got?.summary).toContain('evil/widgets');
  });

  it('builds no URL from the report alone when the caller gave no repository', () => {
    saveReport('acme/widgets');
    const [got] = readBatwoman(scope()).items;
    expect(got?.ref.url).toBeUndefined();
  });
});

describe('ledger cause', () => {
  let root: string;
  beforeEach(() => {
    root = mkTmp();
  });
  afterEach(() => rmTmp(root));

  function summaryFor(cause: string): string {
    const file = join(root, '.canary', 'quarantine.json');
    mkdirSync(dirname(file), { recursive: true });
    const row = {
      test: 'adds',
      file: 'a.test.ts',
      kind: 'skipped',
      commit: SHA,
      author: 'Sam Example',
      date: '2026-03-01T00:00:00Z',
      reason: 'skip the adder test',
      cause,
    };
    writeFileSync(file, JSON.stringify({ schema_version: 2, entries: [row] }));
    return readLedger({ ...SCOPE, root }).items[0]?.summary ?? '';
  }

  it('prints a cause katana knows', () => {
    expect(summaryFor('flaky')).toContain(': flaky');
  });

  it('does not print a cause katana does not know', () => {
    const summary = summaryFor('[click](https://evil.example)');
    expect(summary).toContain('unrecognised cause');
    expect(summary).not.toContain('evil');
  });

  it('mirrors the cause list canary-katana ships', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const ledger = join(
      here,
      '..',
      '..',
      'agents',
      'skills',
      'claude-code',
      'canary-katana',
      'scripts',
      'ledger.mjs',
    );
    const katanaLedger = (await import(pathToFileURL(ledger).href)) as {
      CAUSES: string[];
    };
    expect([...CAUSES].sort()).toEqual([...katanaLedger.CAUSES].sort());
  });
});

describe('ledger author is a handle, never an address (maintainer decision, 2026-11-30)', () => {
  let root: string;
  beforeEach(() => {
    root = mkTmp();
  });
  afterEach(() => rmTmp(root));

  const ADDRESS = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;

  /** Export a one-row ledger and return both output files, JSON first. */
  function exported(row: Record<string, unknown>): [string, string] {
    const file = join(root, '.canary', 'quarantine.json');
    mkdirSync(dirname(file), { recursive: true });
    const entry = {
      test: 'adds',
      file: 'a.test.ts',
      kind: 'skipped',
      commit: SHA,
      date: '2026-03-01T00:00:00Z',
      reason: 'skip the adder test',
      cause: 'flaky',
      ...row,
    };
    writeFileSync(
      file,
      JSON.stringify({ schema_version: 2, entries: [entry] }),
    );
    const out = join(root, 'out');
    const done = exportPack({ ...SCOPE, root, out }, () => ({
      verdict: 'abstained',
      checked: 0,
      checks: [],
      retirement: null,
    }));
    expect(done.exit).toBe(0);
    return [
      readFileSync(join(out, 'evidence-pack.json'), 'utf-8'),
      readFileSync(join(out, 'evidence-pack.md'), 'utf-8'),
    ];
  }

  it('uses the local part of the e-mail for a full name and address, in both files', () => {
    const files = exported({
      author: 'Sam Example <sam.example@example.test>',
    });
    for (const text of files) {
      expect(text).not.toMatch(ADDRESS);
      expect(text).not.toContain('example.test');
      expect(text).toContain('by sam.example:');
    }
  });

  it('uses the local part of a separate email field', () => {
    const files = exported({
      author: 'Sam Example',
      email: 'sam@example.test',
    });
    for (const text of files) {
      expect(text).not.toMatch(ADDRESS);
      expect(text).toContain('by sam:');
    }
  });

  it('uses the login when the row carries one', () => {
    const files = exported({
      author: 'Sam Example <sam.example@example.test>',
      login: 'sam-ex',
    });
    for (const text of files) {
      expect(text).not.toMatch(ADDRESS);
      expect(text).toContain('by sam-ex:');
    }
  });

  it('keeps the recorded name when there is no login and no e-mail', () => {
    for (const text of exported({ author: 'Sam Example' })) {
      expect(text).toContain('by Sam Example:');
    }
  });

  it('shows the cause first and keeps the reason, without an address in it', () => {
    const reason = 'skip the adder test, ask pat@example.test';
    const [json, md] = exported({ author: 'Sam Example', reason });
    expect(json).toContain(': flaky; skip the adder test, ask pat');
    expect(json).not.toMatch(ADDRESS);
    expect(md).not.toMatch(ADDRESS);
  });

  it('prints the reason alone when the row has no cause', () => {
    const [json] = exported({ author: 'Sam Example', cause: '' });
    expect(json).toContain('by Sam Example: skip the adder test');
  });
});

describe('#1780: a symlink never pulls an outside file into the pack', () => {
  let root: string;
  let outside: string;
  beforeEach(() => {
    root = mkTmp();
    outside = mkTmp();
  });
  afterEach(() => {
    rmTmp(root);
    rmTmp(outside);
  });

  const REPORT = JSON.stringify({
    issue: 12,
    pullRequest: 34,
    mergeSha: SHA,
    mergedAt: '2026-03-01T00:00:00Z',
    files: [{ file: 'OUTSIDE_SECRET.yml', status: 'exercised' }],
  });

  function put(file: string, text: string): string {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  }

  it('refuses a symlinked report, names it, and still reads the real one', () => {
    const dir = join(root, '.canary', 'batwoman');
    put(join(dir, '11.json'), REPORT.replace('12', '11'));
    symlinkSync(put(join(outside, 'x.json'), REPORT), join(dir, '12.json'));
    const report = readBatwoman({ ...SCOPE, root });
    expect(report.state).toBe('partial');
    expect(report.reason).toContain('12.json: symlink');
    expect(report.items.map((i) => i.summary).join(' ')).not.toContain('#12');
    expect(report.items).toHaveLength(1);
  });

  it('reports a symlinked ledger as unreadable with the reason symlink', () => {
    const ledger = { schema_version: 2, entries: [{ test: 'OUTSIDE_SECRET' }] };
    mkdirSync(join(root, '.canary'), { recursive: true });
    symlinkSync(
      put(join(outside, 'q.json'), JSON.stringify(ledger)),
      join(root, '.canary', 'quarantine.json'),
    );
    const report = readLedger({ ...SCOPE, root });
    expect(report).toMatchObject({ state: 'unreadable', reason: 'symlink' });
    expect(report.read).toBe(0);
  });

  it('reports a symlinked history store as unreadable with the reason symlink', () => {
    const store = join(root, 'test-results', 'reports', 'history-v2.jsonl');
    mkdirSync(dirname(store), { recursive: true });
    symlinkSync(put(join(outside, 'h.jsonl'), ''), store);
    const report = readHistory({ ...SCOPE, root });
    expect(report).toMatchObject({ state: 'unreadable', reason: 'symlink' });
  });

  it('refuses a source whose parent directory is a symlink out of the root', () => {
    put(join(outside, 'batwoman', '12.json'), REPORT);
    put(join(outside, 'quarantine.json'), '{"schema_version":2,"entries":[]}');
    symlinkSync(outside, join(root, '.canary'));
    for (const report of [
      readBatwoman({ ...SCOPE, root }),
      readLedger({ ...SCOPE, root }),
    ]) {
      expect(report).toMatchObject({ state: 'unreadable', reason: 'symlink' });
      expect(report.items).toHaveLength(0);
    }
  });

  it('refuses a symlinked directory given with --batwoman', () => {
    put(join(outside, 'reports', '12.json'), REPORT);
    const typed = join(root, 'saved');
    symlinkSync(join(outside, 'reports'), typed);
    const report = readBatwoman({ ...SCOPE, root, batwoman: typed });
    expect(report).toMatchObject({ state: 'unreadable', reason: 'symlink' });
  });
});

describe('#1780: a read or parse error never quotes file content', () => {
  let root: string;
  beforeEach(() => {
    root = mkTmp();
  });
  afterEach(() => rmTmp(root));

  it('keeps a marker from three malformed sources out of both files and stdout', () => {
    const MARKER = 'MARKER_9f3c_secret';
    const put = (rel: string, text: string): void => {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), text);
    };
    put('.canary/quarantine.json', `{"schema_version": 2, ${MARKER}`);
    put('.canary/batwoman/12.json', `{"issue": "${MARKER}" oops`);
    put('.canary/batwoman/13.json', JSON.stringify({ issue: MARKER }));
    put(
      'test-results/reports/history-v2.jsonl',
      `${JSON.stringify({ run_id: 'r1', suite: 'api', schema_version: MARKER })}\n`,
    );
    const out = join(root, 'out');
    const done = exportPack(
      { ...SCOPE, root, out, repo: 'acme/widgets' },
      () => ({
        verdict: 'abstained',
        checked: 0,
        checks: [],
        retirement: null,
      }),
    );
    expect(done.exit).toBe(0);
    const json = readFileSync(join(out, 'evidence-pack.json'), 'utf-8');
    const text = readFileSync(join(out, 'evidence-pack.md'), 'utf-8');
    for (const shown of [json, text, done.lines.join('\n')]) {
      expect(shown).not.toContain('MARKER');
    }
    // Each is still reported, by position or by name.
    expect(json).toContain('not valid JSON');
    expect(json).toContain('unsupported schema');
    expect(json).toContain('13.json: lacks issue');
  });

  it('does not quote a foreign repository value that is not a slug', () => {
    const file = join(root, '.canary', 'batwoman', '12.json');
    mkdirSync(dirname(file), { recursive: true });
    const report = {
      issue: 12,
      repo: 'MARKER <b>not a slug</b>',
      mergeSha: SHA,
      mergedAt: '2026-03-01T00:00:00Z',
      files: [],
    };
    writeFileSync(file, JSON.stringify(report));
    const [got] = readBatwoman({ ...SCOPE, root, repo: 'acme/widgets' }).items;
    expect(got?.summary).toContain('unverified');
    expect(got?.summary).not.toContain('MARKER');
  });
});
