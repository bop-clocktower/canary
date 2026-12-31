// canary-barda --sites: a picker and one complete site per feed (#1151,
// criteria 17, 18 and 30).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSites } from '../claude-code/barda/scripts/build.mjs';
import { page } from '../claude-code/barda/scripts/page.mjs';
import { validateText } from '../lib/contracts/document.mjs';
import { projectShape } from '../lib/contracts/shapes/index.mjs';
import { standardItems } from '../lib/site-kit/standard.js';

const CLI = fileURLToPath(
  new URL('../claude-code/barda/scripts/cli.mjs', import.meta.url),
);
const NOW = Date.parse('2026-12-19T06:00:00Z');
const feedOf = (name: string): any => projectShape(name, { now: NOW }).site;
const sample = { ...feedOf('full'), sample: true };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true });
});

/** Runs the real CLI over `entries`; a feed given as data gets its own file. */
function build(entries: unknown, args: string[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barda-sites-'));
  dirs.push(dir);
  const list = Array.isArray(entries)
    ? entries.map((e, i) => {
        if (typeof e?.feed !== 'object') return e;
        fs.writeFileSync(path.join(dir, `f${i}.json`), JSON.stringify(e.feed));
        return { ...e, feed: `f${i}.json` };
      })
    : entries;
  fs.writeFileSync(path.join(dir, 'sites.json'), JSON.stringify(list));
  const out = path.join(dir, 'out');
  // Another directory: a feed path is relative to the list, not to the shell.
  const r = spawnSync(
    process.execPath,
    [CLI, '--sites', path.join(dir, 'sites.json'), '--out', out, ...args],
    { encoding: 'utf8', timeout: 20_000, cwd: os.tmpdir() },
  );
  const read = (f: string) => fs.readFileSync(path.join(out, f), 'utf8');
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out, read };
}

const two = [
  { slug: 'web', title: 'Web <shop>', feed: feedOf('sparse') },
  { slug: 'demo', title: 'Demo shop', feed: sample },
];

describe('canary-barda --sites --case-review (criterion 18)', () => {
  const taken = [two[0], { ...two[1], slug: 'case-review' }];

  it('refuses the slug case-review and builds nothing', () => {
    const { code, stderr, out } = build(taken, ['--case-review']);
    expect(code).toBe(1);
    expect(stderr).toContain(
      'site 2: slug "case-review" is taken by the review page',
    );
    expect(stderr).toContain('nothing built');
    expect(fs.existsSync(out)).toBe(false);
  });

  it('leaves the slug free without the option', () => {
    const { code, stderr, read } = build(taken);
    expect(code, stderr).toBe(0);
    expect(read('case-review/index.html')).toContain('<title>Demo shop');
  });
});

describe('canary-barda --sites (criterion 17)', () => {
  it('builds a picker and two complete sites, each with its own kit', () => {
    const { code, stdout, stderr, out, read } = build(two);
    expect(code, stderr).toBe(0);
    expect(stdout).toContain('2 site(s): web, demo');
    expect(fs.readdirSync(out).sort()).toEqual([
      'demo',
      'index.html',
      'kit',
      'sites.json',
      'web',
    ]);
    for (const { slug, feed } of two) {
      expect(fs.readdirSync(path.join(out, slug)).sort()).toEqual([
        'index.html',
        'kit',
        'site.json',
      ]);
      expect(JSON.parse(read(`${slug}/site.json`))).toEqual(feed);
      expect(read(`${slug}/index.html`)).toContain(
        '<a href="../">All sites</a>',
      );
    }
    expect(read('web/index.html')).toContain('<title>Web &#60;shop&#62;');
    expect(read('index.html')).toContain('src="kit/picker.js"');
    expect(read('index.html')).toContain(
      '<meta name="canary-sites" content="sites.json">',
    );
  });

  it('writes nothing when one feed is invalid, and names that feed', () => {
    const { code, stderr, out } = build([two[0], { ...two[1], feed: {} }]);
    expect(code).toBe(1);
    expect(stderr).toContain('demo (f1.json)');
    expect(stderr).not.toContain('web (');
    expect(stderr).toContain('nothing built');
    expect(fs.existsSync(out)).toBe(false);
  });

  it.each([
    ['an upper-case slug', [{ ...two[0], slug: 'Web' }], 'slug must be'],
    ['a path as a slug', [{ ...two[0], slug: '../up' }], 'slug must be'],
    ['no slug', [{ title: 'x', feed: 'x' }], 'slug must be'],
    ['the slug kit', [{ ...two[0], slug: 'kit' }], '"kit" is taken'],
    ['a repeated slug', [two[0], two[0]], 'used twice'],
    ['no title', [{ ...two[0], title: ' ' }], 'title is missing'],
    ['no feed', [{ slug: 'a', title: 'A' }], 'feed is missing'],
    ['a text flag', [{ ...two[0], unlisted: 'yes' }], 'unlisted must be'],
    ['nothing listed', [{ ...two[0], unlisted: true }], 'only unlisted'],
    ['an absent feed', [{ ...two[0], feed: 'gone.json' }], 'cannot read'],
    ['an empty list', [], 'at least one site'],
    ['not a list', { web: 1 }, 'at least one site'],
    ['null as an entry', [null], 'slug must be'],
  ])('refuses %s', (_what, entries, message) => {
    const { code, stderr, out } = build(entries);
    expect(code).toBe(1);
    expect(stderr).toContain(message);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('names a site with no runs, and exits 3 under --strict', () => {
    const entries = [two[0], { ...two[1], feed: feedOf('empty') }];
    const soft = build(entries);
    expect(soft.code).toBe(0);
    expect(soft.stdout).toMatch(/ABSTAINED: built .* from demo with 0 runs/);
    expect(soft.stdout).toContain('Also built, with runs: web.');
    expect(build(entries, ['--strict']).code).toBe(3);
  });

  // Nothing links to an unlisted site, so nobody would notice it was empty.
  it('exits 3 under --strict when the empty site is unlisted', () => {
    const entries = [
      two[0],
      { ...two[1], feed: feedOf('empty'), unlisted: true },
    ];
    expect(build(entries, ['--strict']).code).toBe(3);
  });

  // A null title makes page() throw, here after the picker and the first site
  // are already written.
  it('removes what it wrote when a later site fails, and nothing else', () => {
    const tmp = () => {
      dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'barda-part-')));
      return dirs.at(-1)!;
    };
    const job = (meanwhile = () => {}) => ({
      index: {},
      sites: [
        { slug: 'web', title: 'Web', doc: feedOf('sparse') },
        {
          slug: 'demo',
          doc: sample,
          get title() {
            meanwhile();
            return null as unknown as string;
          },
        },
      ],
    });
    const fresh = path.join(tmp(), 'site');
    expect(() => buildSites(job(), fresh, { title: 'x' })).toThrow();
    expect(fs.existsSync(fresh)).toBe(false);

    const shared = tmp();
    const peer = () => fs.writeFileSync(path.join(shared, 'peer.txt'), 'x');
    expect(() => buildSites(job(peer), shared, { title: 'x' })).toThrow();
    expect(fs.readdirSync(shared)).toEqual(['peer.txt']);
  });

  it('reads a feed saved with a byte order mark', () => {
    const { code, out } = build([two[0]]);
    expect(code).toBe(0);
    const file = path.join(path.dirname(out), 'f0.json');
    fs.writeFileSync(file, `\uFEFF${JSON.stringify(two[0].feed)}`);
    const again = spawnSync(
      process.execPath,
      [CLI, '--feed', file, '--out', path.join(out, '..', 'bom')],
      { encoding: 'utf8', timeout: 20_000 },
    );
    expect(again.status, again.stderr.slice(0, 200)).toBe(0);
  });
});

describe('an unlisted site', () => {
  const mixed = [{ ...two[0], unlisted: true }, two[1]];
  const robots = '<meta name="robots" content="noindex">';

  it('is built, with no way to it from the picker', () => {
    const { code, stderr, read } = build(mixed);
    expect(code, stderr).toBe(0);
    expect(JSON.parse(read('web/site.json'))).toEqual(two[0].feed);
    const { sites } = JSON.parse(read('sites.json'));
    expect(sites.map((s: any) => s.slug)).toEqual(['demo']);
    expect(read('index.html')).not.toContain('web');
  });

  it('asks search engines to skip it, and only it', () => {
    const { read } = build(mixed);
    expect(read('web/index.html')).toContain(robots);
    expect(read('web/index.html')).not.toContain('All sites');
    expect(read('demo/index.html')).not.toContain(robots);
    expect(read('demo/index.html')).toContain('All sites');
    expect(read('index.html')).not.toContain(robots);
  });
});

describe('--home', () => {
  const logo = (html: string) => html.match(/<a class="home" href="([^"]*)"/);
  const PAGES = ['', 'web/', 'demo/', 'case-review/'];

  it('links the logo home from every page', () => {
    const { code, stderr, read } = build(two, [
      '--case-review',
      '--home',
      'https://example.com/?a=1&b="2"',
    ]);
    expect(code, stderr).toBe(0);
    for (const p of PAGES)
      expect(logo(read(`${p}index.html`))?.[1], p).toBe(
        'https://example.com/?a=1&#38;b=&#34;2&#34;',
      );
  });

  it('links it on a single-feed build too', () => {
    const { out } = build([two[0]]);
    const dir = path.join(out, '..', 'one');
    const r = spawnSync(
      process.execPath,
      [
        CLI,
        '--feed',
        path.join(out, 'web', 'site.json'),
        '--home',
        '/',
        '--out',
        dir,
      ],
      { encoding: 'utf8', timeout: 20_000 },
    );
    expect(r.status, r.stderr).toBe(0);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    expect(logo(html)?.[1]).toBe('/');
  });

  it('leaves the logo as plain text when not given', () => {
    const { read } = build(two, ['--case-review']);
    for (const p of PAGES) {
      expect(logo(read(`${p}index.html`)), p).toBeNull();
      expect(read(`${p}index.html`), p).toContain('<span>Canary</span>');
    }
  });

  it.each([
    'javascript:alert(1)',
    '../',
    '//example.com',
    '/\\example.com',
    '/\t/example.com',
    '/\n/example.com',
    '',
  ])('refuses %j and builds nothing', (home) => {
    const { code, stderr, out } = build(two, [`--home=${home}`]);
    expect(code).toBe(2);
    expect(stderr).toContain('--home');
    expect(fs.existsSync(out)).toBe(false);
  });
});

describe('sites.json', () => {
  const sites = () => JSON.parse(build(two).read('sites.json')).sites;

  it("carries each site's standard as its own panel works it out (criterion 30)", () => {
    expect(sites().map((s: any) => s.standard)).toEqual(
      two.map((t) => standardItems(t.feed)),
    );
  });

  it('trims each feed to the latest run per suite, breaking no rule but the length of a test list', () => {
    for (const { latest } of sites()) {
      const v = validateText(JSON.stringify(latest), { layer: 'site' });
      expect(
        v.errors.filter(
          (e) => !/^is \d+ but results has \d+ entr/.test(e.message),
        ),
      ).toEqual([]);
    }
    const runs = sites()[1].latest.runs;
    expect(runs.map((r: any) => r.run.suite).sort()).toEqual([
      'browser',
      'services',
      'units',
    ]);
  });

  it('keeps every shard of the latest run', () => {
    const entry = { slug: 'b', title: 'B', feed: feedOf('browser-only') };
    const { latest } = JSON.parse(build([entry]).read('sites.json')).sites[0];
    expect(latest.runs).toHaveLength(6);
  });
});

describe('sample data (criterion 18)', () => {
  it('puts the banner on the page and the label on the card, with no flag', () => {
    const { read } = build(two);
    expect(read('demo/index.html')).toContain(
      '<strong>Sample data.</strong> This shop and its tests are invented.',
    );
    expect(read('web/index.html')).not.toContain('Sample data');
    const { sites } = JSON.parse(read('sites.json'));
    expect(sites.map((s: any) => s.sample)).toEqual([false, true]);
  });

  it('shows the banner on a single-feed build too', () => {
    expect(page({ title: 'x', doc: sample })).toContain('Sample data.');
    expect(page({ title: 'x', doc: sample })).not.toContain('All sites');
  });
});
