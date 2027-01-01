/**
 * The product site publishes the repo's own docs (site/scripts/). These checks
 * need no Astro install, so they run on every PR: a doc that moves, or a link
 * in a published guide that breaks, fails here.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { load as loadYaml } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SITE = join(REPO_ROOT, 'site');
const script = (name: string) => join(SITE, 'scripts', name);
const load = (name: string) => import(pathToFileURL(script(name)).href);

const { convertPage } = await load('convert.mjs');
const { PAGES, SECTIONS, URLS } = await load('pages.mjs');
const { readExamples } = await load('examples.mjs');

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
function tree(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'site-docs-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}
function run(name: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [script(name), ...args], {
    encoding: 'utf8',
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** The ids Starlight gives a page's headings: GitHub's rules. */
function headingIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const [, raw] of markdown.matchAll(/^#{2,6} +(.+?) *#*$/gm)) {
    const base = raw!
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replaceAll(' ', '-');
    let id = base;
    for (let n = 1; ids.has(id); n += 1) id = `${base}-${n}`;
    ids.add(id);
  }
  return ids;
}

const GITHUB = 'https://github.com/bop-clocktower/canary';
const RAW = 'https://raw.githubusercontent.com/bop-clocktower/canary/main';

describe('convertPage', () => {
  const kinds: Record<string, string> = {
    'docs/guides/other.md': 'file',
    'docs/private.md': 'file',
    'docs/shot.png': 'file',
    'ts/src': 'dir',
  };
  const convert = (body: string, page = {}): string =>
    convertPage(
      `# Old title\n\n${body}`,
      {
        src: 'docs/guides/a.md',
        title: 'New "title"',
        about: 'About',
        ...page,
      },
      {
        urls: new Map([['docs/guides/other.md', '/guides/other/']]),
        kindOf: (path: string) => kinds[path] ?? null,
      },
    );

  it('puts the title in frontmatter and drops the heading and old frontmatter', () => {
    const page = convertPage(
      '---\nowner: us\n---\n\n# Old title\n\nBody\n',
      { src: 'docs/guides/a.md', title: 'New "title"', about: 'About' },
      { urls: new Map(), kindOf: () => null },
    );
    expect(page).toBe(
      '---\ntitle: "New \\"title\\""\ndescription: "About"\n' +
        `editUrl: "${GITHUB}/edit/main/docs/guides/a.md"\n---\n\nBody\n`,
    );
  });

  it.each([
    ['a published page', '[x](other.md)', '[x](/guides/other/)'],
    ['its heading', '[x](other.md#top)', '[x](/guides/other/#top)'],
    [
      'an unpublished file',
      '[x](../private.md)',
      `[x](${GITHUB}/blob/main/docs/private.md)`,
    ],
    ['a directory', '[x](../../ts/src/)', `[x](${GITHUB}/tree/main/ts/src)`],
    ['an image', '![x](../shot.png)', `![x](${RAW}/docs/shot.png)`],
    [
      'an image that is itself a link',
      '[![x](../shot.png)](other.md)',
      `[![x](${RAW}/docs/shot.png)](/guides/other/)`,
    ],
    ['a reference', '[x]: other.md', '[x]: /guides/other/'],
    ['this page', '[x](#top)', '[x](#top)'],
    ['another site', '[x](https://a.test/b.md)', '[x](https://a.test/b.md)'],
  ])('points a link to %s at the right place', (_what, from, to) => {
    expect(convert(from)).toContain(`\n\n${to}`);
  });

  it.each([
    ['inline code', '`[x](gone.md)`'],
    ['fenced code', '```md\n# Not a title\n[x](gone.md)\n```'],
    ['a longer fence', '````md\n```\n[x](gone.md)\n```\n````'],
    // A closing fence has no language, so the second line here is still code.
    ['a fence that shows a fence', '```md\n```js\n[x](gone.md)\n```'],
  ])('leaves a link shown in %s alone', (_what, code) => {
    expect(convert(code)).toContain(code);
  });

  it('sends a diagram to GitHub, which draws it', () => {
    const page = convert('Before\n\n```mermaid\nA --> B\n```\n\nAfter');
    expect(page).toContain(
      `Before\n\n[See this diagram on GitHub](${GITHUB}/blob/main/docs/guides/a.md)\n\nAfter`,
    );
    expect(page).not.toContain('A --> B');
  });

  it('refuses a link to a file that is not in the repo, naming each one', () => {
    expect(() => convert('[x](gone.md) [y](../../../out.md)')).toThrow(
      'docs/guides/a.md: gone.md is not in the repo\n' +
        'docs/guides/a.md: ../../../out.md is not in the repo',
    );
  });

  it('refuses a file with no heading to replace', () => {
    expect(() =>
      convertPage(
        'Body',
        { src: 'a.md', title: 'T', about: 'A' },
        { urls: new Map(), kindOf: () => null },
      ),
    ).toThrow('a.md: does not start with a # heading');
  });

  it('puts the note about unreleased parts first', () => {
    expect(convert('Body', { note: 'Needs the next release.' })).toContain(
      ':::note\nNeeds the next release.\n:::\n\nBody',
    );
    expect(convert('Body')).not.toContain(':::note');
  });
});

describe("the repo's own docs", () => {
  it('all convert, one page each', () => {
    const out = tree();
    const r = run('sync-docs.mjs', out);
    expect(r.status, r.out).toBe(0);
    expect(PAGES.length).toBeGreaterThan(20);
    const written = readdirSync(out, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replaceAll('\\', '/').replace(/\.md$/, ''));
    expect(written.sort()).toEqual(PAGES.map((p: any) => p.slug).sort());
  });

  it('leave out a page built by hand, but link to it', () => {
    const listed = SECTIONS.flatMap((s: any) =>
      s.groups.flatMap((g: any) => g.pages),
    );
    const slug = 'examples/prompts';
    expect(listed.map((p: any) => p.slug)).toContain(slug);
    expect(PAGES.map((p: any) => p.slug)).not.toContain(slug);
    expect(URLS.get('examples/README.md')).toBe(`/${slug}/`);

    const out = tree();
    expect(run('sync-docs.mjs', out).status).toBe(0);
    expect(
      readFileSync(join(out, 'features', 'write-tests.md'), 'utf8'),
    ).toContain(`](/${slug}/)`);
  });

  it('replace the last build, so a page that was dropped is gone', () => {
    const out = tree({ 'guides/dropped.md': 'old' });
    expect(run('sync-docs.mjs', out).status).toBe(0);
    expect(existsSync(join(out, 'guides', 'dropped.md'))).toBe(false);
  });

  // The real check is check-links, on the built site. This one is required on
  // every PR, and it catches a heading renamed in a published doc.
  it('link only to headings that exist', () => {
    const out = tree();
    expect(run('sync-docs.mjs', out).status).toBe(0);
    const prose = new Map<string, string>(
      PAGES.map((p: any) => [
        `/${p.slug}/`,
        readFileSync(join(out, `${p.slug}.md`), 'utf8').replace(
          /^ *(`{3,}|~{3,}).*\n[\s\S]*?^ *\1 *$/gm,
          '',
        ),
      ]),
    );
    const headings = new Map(
      [...prose].map(([url, text]) => [url, headingIds(text)]),
    );
    const broken: string[] = [];
    let checked = 0;
    for (const [url, text] of prose)
      for (const [, path, id] of text.matchAll(
        /\]\((\/[^)#\s]*)?#([^)\s]+)\)/g,
      )) {
        checked += 1;
        if (!headings.get(path ?? url)?.has(decodeURIComponent(id!)))
          broken.push(`${url} -> ${path ?? ''}#${id}`);
      }
    expect(broken).toEqual([]);
    expect(checked).toBeGreaterThan(0);
  });

  it('list the examples, each with its prompt', () => {
    const readme = readFileSync(
      join(REPO_ROOT, 'examples', 'README.md'),
      'utf8',
    );
    const examples = readExamples(readme);
    // A row the parser cannot read would be missing from the site, silently.
    const rows = readme.match(/^\|(?! *(Example |-)).*$/gm)!;
    expect(examples.length).toBe(rows.length);
    // The site prints the prompt of each top-level example.
    const top = examples.filter(({ path }: any) => !path.includes('/'));
    expect(top.length).toBeGreaterThan(3);
    for (const { path } of top)
      expect(
        existsSync(join(REPO_ROOT, 'examples', path, 'prompt.txt')),
        path,
      ).toBe(true);
    for (const { path } of examples)
      expect(existsSync(join(REPO_ROOT, 'examples', path)), path).toBe(true);
  });

  it('refuses an examples page with no table', () => {
    expect(() => readExamples('# Examples\n')).toThrow('no example table rows');
  });
});

describe('check-links', () => {
  const COUNTER = '<script defer src="/_vercel/insights/script.js"></script>';
  const check = (html: string, counter = COUNTER) =>
    run(
      'check-links.mjs',
      tree({
        'index.html': html + COUNTER,
        'guides/a/index.html': `<h2 id="one">One</h2>${counter}`,
        'page.css': '',
        'a file.txt': '',
      }),
    );

  it('passes links to a page, a heading, a file, the reports and other sites', () => {
    const r = check(
      '<a href="/guides/a/"></a><a href="guides/a/#one"></a>' +
        '<link href="/page.css"><a href="/reports/demo/"></a>' +
        '<a href="/reports/canary/"></a>' +
        '<a href="https://github.com/x"></a>',
    );
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('7 links on 2 pages');
  });

  it.each([
    ['a missing page', '/guides/b/', 'is not on the site'],
    ['a missing heading', '/guides/a/#two', 'has no such heading'],
    ['a folder with no page', '/guides/', 'is not on the site'],
    ['the reports front page', '/reports/', 'is not on the site'],
  ])('fails on %s', (_what, href, message) => {
    const r = check(`<a href="${href}"></a>`);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`/: ${href} ${message}`);
  });

  it('reads an address with a space in it', () => {
    expect(check('<a href="/a%20file.txt"></a>').status).toBe(0);
  });

  it('fails on a page that does not count visits', () => {
    const r = check('', '');
    expect(r.status).toBe(1);
    expect(r.out).toContain(
      '/guides/a/: does not load /_vercel/insights/script.js',
    );
  });

  it('fails when it found no links to check', () => {
    const r = run('check-links.mjs', tree({ 'index.html': '<p>Hello</p>' }));
    expect(r.status).toBe(1);
    expect(r.out).toContain('no links found');
  });

  it('exits 2 without a built site', () => {
    expect(run('check-links.mjs').status).toBe(2);
    expect(run('check-links.mjs', join(tree(), 'gone')).status).toBe(2);
  });
});

describe('when the site is checked', () => {
  it('is on every build, after the pages are made', () => {
    const { scripts } = JSON.parse(
      readFileSync(join(SITE, 'package.json'), 'utf8'),
    );
    expect(scripts.build).toBe(
      'node scripts/sync-docs.mjs && astro build && node scripts/check-links.mjs dist',
    );
  });

  // Required, so workflow-false-green.test.ts holds its triggers: every PR and
  // every queue commit, with no path filter.
  it('is a required check that builds the site', () => {
    const wf = loadYaml(
      readFileSync(join(REPO_ROOT, '.github/workflows/site-build.yml'), 'utf8'),
    ) as any;
    expect(wf.jobs.build.steps.map((s: any) => s.run)).toContain(
      'npm run build --prefix site',
    );
    const { required } = JSON.parse(
      readFileSync(join(REPO_ROOT, '.github/required-checks.json'), 'utf8'),
    );
    expect(required).toContainEqual({
      check: wf.jobs.build.name,
      workflow: 'site-build.yml',
    });
  });
});

describe('what every page must carry', () => {
  it('loads Vercel Web Analytics at the address Vercel serves', () => {
    expect(
      readFileSync(join(SITE, 'src/components/Analytics.astro'), 'utf8'),
    ).toContain('<script is:inline defer src="/_vercel/insights/script.js">');
  });

  it.each(['Inter', 'Montserrat'])('ships the %s font licence', (font) => {
    const kit = join(REPO_ROOT, 'agents/skills/lib/site-kit');
    const licence = readdirSync(kit, {
      recursive: true,
      encoding: 'utf8',
    }).find((f) => f.endsWith(`OFL-${font}.txt`))!;
    expect(
      readFileSync(join(SITE, `public/licenses/OFL-${font}.txt`), 'utf8'),
    ).toBe(readFileSync(join(kit, licence), 'utf8'));
  });

  it('shows the same picture for a shared link as the repo does', () => {
    const shared = readFileSync(join(SITE, 'public/social-preview.jpg'));
    const repo = join(REPO_ROOT, 'docs/assets/social-preview.jpg');
    expect(shared.equals(readFileSync(repo))).toBe(true);
  });
});
