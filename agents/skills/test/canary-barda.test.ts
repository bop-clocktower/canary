import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSite, outProblem } from '../claude-code/barda/scripts/build.mjs';
import { main as bardaMain } from '../claude-code/barda/scripts/cli.mjs';
import { readFeed } from '../claude-code/barda/scripts/feed.mjs';
import {
  page,
  PANEL_TAGS,
  panelsFor,
  pickerPage,
  REVIEW_SLUG,
  reviewLink,
  reviewPage,
} from '../claude-code/barda/scripts/page.mjs';
import { siteFeed } from './site-feed-builders.js';

/** A feed that puts every panel on the page. */
const tagged = siteFeed({ tag_groups: [{ prefix: 'case', label: 'Cases' }] });

describe('canary-barda page', () => {
  const html = page({ title: 'QA', doc: tagged });

  it('places each of the registered panels once', () => {
    for (const tag of PANEL_TAGS)
      expect(html.match(new RegExp(`<${tag} id="${tag}">`, 'g'))).toHaveLength(
        1,
      );
  });

  // Review S2: a page opened from file:// (or with kit/ missing) never
  // upgrades its panels. Light-DOM text says why; the kit's shadow roots have
  // no default slot, so the text is hidden once a panel upgrades.
  it('says why inside each panel if the kit never runs', () => {
    for (const tag of PANEL_TAGS)
      expect(html).toMatch(
        new RegExp(
          `<${tag} id="${tag}">(?:(?!</${tag}>)[^])*<p>This panel did not load: [^<]*</p>\\s*</${tag}>`,
        ),
      );
  });

  it("puts the page's only h1 and its header in the verdict's band", () => {
    const band = html.match(/<canary-verdict[^]*<\/canary-verdict>/)![0];
    expect(band).toContain('<h1 slot="project">QA</h1>');
    expect(band).toContain('<header class="brand" slot="top">');
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<main>\s*<canary-verdict/);
  });

  it('leaves tag groups off a page whose project configures none', () => {
    const without = PANEL_TAGS.filter((t) => t !== 'canary-tag-groups');
    expect(panelsFor({})).toEqual(without);
    expect(panelsFor({ tag_groups: [] })).toEqual(without);
    const tag_groups = [{ prefix: 'case', label: 'Manual cases' }];
    expect(panelsFor({ tag_groups })).toEqual(PANEL_TAGS);
  });

  it('names the same tags the kit registers', () => {
    const kit = readFileSync(
      new URL('../lib/site-kit/canary-site.js', import.meta.url),
      'utf8',
    );
    for (const tag of PANEL_TAGS) expect(kit).toContain(`'${tag}'`);
  });

  it("has no inline script, style or handler, so script-src 'self' holds", () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/<style|\sstyle=|\son[a-z]+=/i);
    expect(html).toContain(
      '<script type="module" src="kit/canary-site.js"></script>',
    );
  });

  it('brands the page with the canary mark from its own kit', () => {
    // Decorative: the wordmark beside it already says "canary".
    expect(html).toContain('<img src="kit/mark.png" alt=""');
  });

  it('declares the feed for the kit', () => {
    expect(html).toContain('<meta name="canary-feed" content="site.json">');
  });

  it('escapes the title', () => {
    const out = page({ title: '<b>&"x\'', doc: tagged });
    expect(out).not.toContain('<b>');
    expect(out).toContain('&#60;b&#62;&#38;&#34;x&#39;');
  });
});

// The review page (#1884 phase 3, spec "Privacy and safety").
describe('canary-barda review page', () => {
  const html = reviewPage();
  const POLICY =
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
    "font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";

  it('carries its own policy, exactly as the spec writes it', () => {
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    );
  });

  it('loads the kit at the top of the build, and links back', () => {
    expect(html).toContain(
      '<script type="module" src="../kit/case-review-page.js"></script>',
    );
    expect(html).toContain('<link rel="stylesheet" href="../kit/page.css">');
    expect(html).toContain('<img src="../kit/mark.png" alt=""');
    expect(html).not.toMatch(/"kit\//);
    expect(html).toContain('<a href="../">Back to the site</a>');
    expect(html).toMatch(/<div id="case-review"><p>The review did not load/);
  });

  it("has no inline script, style or handler, so script-src 'self' holds", () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/<style|\sstyle=|\son[a-z]+=/i);
  });

  it('is linked from a page only when asked', () => {
    expect(reviewLink()).toContain('<a href="case-review/">Review cases</a>');
    const linked = page({
      title: 'QA',
      doc: tagged,
      review: reviewLink('../'),
    });
    expect(linked).toContain('<a href="../case-review/">Review cases</a>');
    expect(page({ title: 'QA', doc: tagged })).not.toContain('case-review');
    expect(pickerPage({ title: 'QA', review: reviewLink() })).toContain(
      '<a href="case-review/">Review cases</a>',
    );
    expect(REVIEW_SLUG).toBe('case-review');
  });
});

const tmps: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-barda-'));
  tmps.push(d);
  return d;
};
afterEach(() => {
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});
const fixture = (name: string) =>
  new URL(`./fixtures/contracts/${name}`, import.meta.url).pathname;
const write = (doc: unknown) => {
  const f = path.join(tmp(), 'site.json');
  fs.writeFileSync(f, typeof doc === 'string' ? doc : JSON.stringify(doc));
  return f;
};

describe('canary-barda build', () => {
  it('reads a valid feed', () => {
    const { doc, errors } = readFeed(fixture('site.valid.json'));
    expect(errors).toEqual([]);
    expect(doc!.contract).toBe('canary.site/1');
  });

  it.each([
    ['unparseable JSON', '{', 'not parseable JSON'],
    [
      'a run record, not a site feed',
      JSON.parse(fs.readFileSync(fixture('run.valid.json'), 'utf8')),
      'canary.run/1',
    ],
    [
      'a feed with a bare-string scope',
      { ...siteFeed(), scopes: ['canary'] },
      'scopes',
    ],
  ])('refuses %s', (_name, doc, needle) => {
    const { doc: got, errors } = readFeed(write(doc));
    expect(got).toBeNull();
    expect(errors.join('\n')).toContain(needle);
  });

  it('refuses a missing file', () => {
    expect(readFeed(path.join(tmp(), 'nope.json')).errors[0]).toMatch(
      /^cannot read /,
    );
  });

  it('accepts a missing or empty out dir and refuses anything else', () => {
    const base = tmp();
    expect(outProblem(path.join(base, 'new'))).toBeNull();
    expect(outProblem(base)).toBeNull();
    fs.writeFileSync(path.join(base, 'stale.txt'), 'x');
    expect(outProblem(base)).toMatch(/is not empty/);
    expect(outProblem(path.join(base, 'stale.txt'))).toMatch(
      /is not a directory/,
    );
  });

  // Review F2: cpSync does not detect copying the kit into itself; it
  // recursed until ENAMETOOLONG and left a nested tree in the kit source.
  it('refuses an out dir inside the site kit itself', () => {
    const kit = new URL('../lib/site-kit/', import.meta.url).pathname;
    expect(outProblem(path.join(kit, 'out'))).toMatch(/inside the site kit/);
    expect(outProblem(path.join(kit, 'a', 'b'))).toMatch(/inside the site kit/);
    expect(fs.existsSync(path.join(kit, 'out'))).toBe(false);
  });

  // Review S1: a build that fails part-way removes what it wrote, so a retry
  // is not refused over barda's own half-built output. A null title makes
  // page() throw after the kit has already been copied.
  it('removes its partial output when a build fails', () => {
    const fresh = path.join(tmp(), 'site');
    expect(() =>
      buildSite(siteFeed(), fresh, { title: null as unknown as string }),
    ).toThrow();
    expect(fs.existsSync(fresh)).toBe(false);

    const empty = tmp();
    expect(() =>
      buildSite(siteFeed(), empty, { title: null as unknown as string }),
    ).toThrow();
    expect(fs.readdirSync(empty)).toEqual([]);
  });

  it('writes index.html, the feed and the whole kit', () => {
    const out = path.join(tmp(), 'site');
    const doc = siteFeed();
    const count = buildSite(doc, out, { title: 'QA' });
    const kit = [
      'canary-site.js',
      'model.js',
      'panel.js',
      'tokens.css',
      'page.css',
      'mark.png',
    ];
    for (const f of ['index.html', 'site.json', ...kit.map((k) => `kit/${k}`)])
      expect(fs.existsSync(path.join(out, f)), f).toBe(true);
    // Panels are split over several files, so compare with the kit itself.
    expect(fs.readdirSync(path.join(out, 'kit/panels')).sort()).toEqual(
      fs
        .readdirSync(new URL('../lib/site-kit/panels/', import.meta.url))
        .sort(),
    );
    expect(
      JSON.parse(fs.readFileSync(path.join(out, 'site.json'), 'utf8')),
    ).toEqual(doc);
    // index.html + site.json, 40 kit files (five in fonts/, eight in case-review/), 11 in panels/.
    expect(count).toBe(2 + 40 + 11);
  });
});

function run(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(
    (...a) => void out.push(a.join(' ')),
  );
  vi.spyOn(console, 'error').mockImplementation(
    (...a) => void err.push(a.join(' ')),
  );
  const code = bardaMain(argv);
  vi.restoreAllMocks();
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('canary-barda cli', () => {
  it('builds a valid feed and says what it wrote', () => {
    const out = path.join(tmp(), 'site');
    const r = run([
      '--feed',
      fixture('site.valid.json'),
      '--out',
      out,
      '--title',
      'Canary QA',
    ]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/built .*: 53 file\(s\), 7 panels, 2 run\(s\)/);
    expect(fs.readFileSync(path.join(out, 'index.html'), 'utf8')).toContain(
      '<title>Canary QA</title>',
    );
  });

  it('builds nothing from an invalid feed (exit 1)', () => {
    const out = path.join(tmp(), 'site');
    const r = run(['--feed', write('{'), '--out', out]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('invalid feed');
    expect(r.stderr).toContain('nothing built');
    expect(fs.existsSync(out)).toBe(false);
  });

  it('refuses a non-empty out dir (exit 1)', () => {
    const out = tmp();
    fs.writeFileSync(path.join(out, 'keep.txt'), 'x');
    expect(run(['--feed', fixture('site.valid.json'), '--out', out]).code).toBe(
      1,
    );
    expect(fs.readdirSync(out)).toEqual(['keep.txt']);
  });

  it('reports an out path it cannot create (exit 1, no stack trace)', () => {
    const file = path.join(tmp(), 'plain.txt');
    fs.writeFileSync(file, 'x');
    const r = run([
      '--feed',
      fixture('site.valid.json'),
      '--out',
      path.join(file, 'site'),
    ]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('cannot build into');
  });

  it('abstains loudly on a feed with zero runs; exit 3 under --strict', () => {
    const feed = write(siteFeed());
    const soft = run(['--feed', feed, '--out', path.join(tmp(), 'a')]);
    expect(soft.code).toBe(0);
    expect(soft.stdout).toContain('ABSTAINED');
    expect(soft.stdout).not.toContain(' panels,');
    expect(
      run(['--feed', feed, '--out', path.join(tmp(), 'b'), '--strict']).code,
    ).toBe(3);
  });

  it('is a usage error with both --feed and --sites, or neither (exit 2)', () => {
    const feed = fixture('site.valid.json');
    const out = path.join(tmp(), 'site');
    for (const argv of [[], ['--feed', feed, '--sites', feed]]) {
      const r = run([...argv, '--out', out]);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain('exactly one of --feed and --sites');
    }
    expect(fs.existsSync(out)).toBe(false);
  });

  it('is a usage error without --out (exit 2)', () => {
    expect(run(['--feed', fixture('site.valid.json')]).code).toBe(2);
  });
});

// Criterion 17 (#1884): a build that does not ask for the review page writes
// the pages it wrote before the option existed. The golden copies were written
// by that build and are kept out of the formatter (.prettierignore).
const GOLDEN = fileURLToPath(
  new URL('./fixtures/barda-golden/', import.meta.url),
);

const countFilesIn = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile()).length;

/** Every file under `dir` outside a kit/ directory, sorted. */
const outsideKit = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.relative(dir, path.join(d.parentPath, d.name)))
    .filter((f) => !f.split(path.sep).includes('kit'))
    .map((f) => f.split(path.sep).join('/'))
    .sort();

/** Builds the golden feed, or a one-site list over it, with `extra` flags. */
function goldenBuild(kind: 'feed' | 'sites', extra: string[] = []) {
  const out = path.join(tmp(), 'out');
  const feed = fixture('site.optional-fields.valid.json');
  const source =
    kind === 'feed'
      ? feed
      : write([{ slug: 'demo', title: 'Demo shop', feed }]);
  const r = run([`--${kind}`, source, '--out', out, ...extra]);
  expect(r.code, r.stderr).toBe(0);
  return { out, stdout: r.stdout };
}

describe('canary-barda pages without --case-review (criterion 17)', () => {
  it.each([
    ['feed', ['index.html', 'site.json']],
    [
      'sites',
      ['demo/index.html', 'demo/site.json', 'index.html', 'sites.json'],
    ],
  ] as const)('a --%s build writes the pages main wrote', (kind, files) => {
    const { out } = goldenBuild(kind);
    expect(outsideKit(out)).toEqual(files);
    const pages = files.filter((f) => f.endsWith('index.html'));
    for (const f of pages)
      expect(fs.readFileSync(path.join(out, f), 'utf8'), f).toBe(
        fs.readFileSync(path.join(GOLDEN, kind, f), 'utf8'),
      );
    expect(outsideKit(path.join(GOLDEN, kind))).toEqual(pages);
  });
});

describe('canary-barda --case-review (#1884 phase 3)', () => {
  const read = (out: string, f: string) =>
    fs.readFileSync(path.join(out, f), 'utf8');

  it('adds the review page and a link from the top page', () => {
    const plain = goldenBuild('feed');
    const { out, stdout } = goldenBuild('feed', ['--case-review']);
    expect(outsideKit(out)).toEqual([
      'case-review/index.html',
      'index.html',
      'site.json',
    ]);
    expect(read(out, 'case-review/index.html')).toBe(reviewPage());
    expect(read(out, 'index.html')).toBe(
      read(plain.out, 'index.html').replace(
        '<span>Canary</span>',
        `<span>Canary</span>${reviewLink()}`,
      ),
    );
    expect(countFilesIn(out)).toBe(countFilesIn(plain.out) + 1);
    expect(stdout).toMatch(/2 run\(s\), a review page$/);
  });

  it('with --sites, adds one review page and links it from every page', () => {
    const { out, stdout } = goldenBuild('sites', ['--case-review']);
    expect(outsideKit(out)).toEqual([
      'case-review/index.html',
      'demo/index.html',
      'demo/site.json',
      'index.html',
      'sites.json',
    ]);
    expect(read(out, 'index.html')).toContain(
      '<a href="case-review/">Review cases</a>',
    );
    expect(read(out, 'demo/index.html')).toContain(
      '<a href="../">All sites</a></nav>\n        <nav><a href="../case-review/">Review cases</a>',
    );
    expect(fs.existsSync(path.join(out, 'case-review', 'kit'))).toBe(false);
    expect(stdout).toMatch(/1 site\(s\): demo, a review page$/);
  });

  it('leaves an empty out dir empty when a build with it fails', () => {
    const empty = tmp();
    expect(() =>
      buildSite(siteFeed(), empty, {
        title: null as unknown as string,
        caseReview: true,
      }),
    ).toThrow();
    expect(fs.readdirSync(empty)).toEqual([]);
  });
});
