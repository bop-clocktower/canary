/**
 * An import through a `tsconfig` path alias is first-party code (#2134, #1915).
 *
 * The scanner tests all hold one property: a test that imports through an alias
 * gets exactly what its twin gets that imports by relative path.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { aliasResolver, dotAliases } from '../src/core/path-aliases.js';
import { blankStringContent } from '../src/core/string-literals.js';
import { buildInventory } from '../src/core/test-inventory.js';
import { scanVacuity } from '../src/core/vacuity-scanner.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'canary-alias-'));
  mkdirSync(join(root, '.git'));
  put('src/add.ts', 'export const add = (a, b) => a + b;\n');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function put(path: string, content: string): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

const config = (options: object, rest: object = {}) =>
  JSON.stringify({ ...rest, compilerOptions: options });

const AT = { paths: { '@/*': ['./src/*'] } };

const target = (specifier: string, from = 'test/a.test.ts') =>
  aliasResolver(join(root, from))(specifier);

describe('aliasResolver', () => {
  it.each([
    ['a wildcard', AT, '@/add', 'src/add'],
    ['a .js import of a .ts file', AT, '@/add.js', 'src/add.js'],
    ['a .mjs import of a .mts file', AT, '@/esm.mjs', 'src/esm.mjs'],
    ['an exact key', { paths: { adder: ['./src/add.ts'] } }, 'adder', 'src/add.ts'], // prettier-ignore
    ['a suffix', { paths: { '*/lib': ['./src/*'] } }, 'add/lib', 'src/add'],
    ['the second place', { paths: { '@/*': ['./gone/*', './src/*'] } }, '@/add', 'src/add'], // prettier-ignore
    ['baseUrl with paths', { baseUrl: './src', paths: { '@/*': ['./*'] } }, '@/add', 'src/add'], // prettier-ignore
    ['baseUrl alone', { baseUrl: '.' }, 'src/add', 'src/add'],
    ['configDir', { paths: { '@/*': ['${configDir}/src/*'] } }, '@/add', 'src/add'], // prettier-ignore
  ])('follows %s', (_, options, specifier, expected) => {
    put('src/esm.mts', '');
    put('tsconfig.json', config(options));
    expect(target(specifier)).toBe(join(root, expected));
  });

  it('uses the longest matching prefix, as TypeScript does', () => {
    put('lib/add.ts', '');
    put(
      'tsconfig.json',
      config({ paths: { '@/*': ['./src/*'], '@/lib/*': ['./lib/*'] } }),
    );
    expect(target('@/lib/add')).toBe(join(root, 'lib/add'));
  });

  it('finds a folder by its index file', () => {
    put('src/cart/index.tsx', '');
    put('tsconfig.json', config(AT));
    expect(target('@/cart')).toBe(join(root, 'src/cart'));
  });

  it.each([
    ['a package', AT, 'vitest'],
    ['a scoped package', AT, '@scope/pkg'],
    ['a file that is not there', AT, '@/gone'],
    ['a .json file that is not there', AT, '@/add.json'],
    ['a relative path', AT, './add'],
    ['a name too long for a file', AT, `@/${'x'.repeat(5000)}`],
    ['a mapping into node_modules', { paths: { react: ['./node_modules/react'] } }, 'react'], // prettier-ignore
    ['a Node built-in under baseUrl', { baseUrl: './src' }, 'events'],
    ['paths that are not lists', { paths: { '@/*': './src/*' } }, '@/add'],
  ])('does not follow %s', (_, options, specifier) => {
    put('node_modules/react/index.js', '');
    put('src/events.ts', '');
    put('src/addon.ts', '');
    put('tsconfig.json', config(options));
    expect(target(specifier)).toBeNull();
  });

  it('reads comments, trailing commas and a byte order mark', () => {
    put(
      'tsconfig.json',
      `\uFEFF{
  // "@/*" is ours
  "compilerOptions": { /* paths */
    "paths": { "@/*": ["./src/*",], },
  },
}`,
    );
    expect(target('@/add')).toBe(join(root, 'src/add'));
  });

  it.each([
    ['one parent', '../base'],
    ['a list of parents', ['../other.json', '../base.json']],
    [
      'a list whose last parent has no paths',
      ['../base.json', '../other.json'],
    ],
  ])('follows extends: %s', (_, parent) => {
    put('base.json', config(AT));
    put('other.json', config({}));
    put('test/tsconfig.json', config({}, { extends: parent }));
    expect(target('@/add')).toBe(join(root, 'src/add'));
  });

  it('keeps a baseUrl it extends when a later parent has none', () => {
    put('base.json', config({ baseUrl: '.' }));
    put('other.json', config({}));
    put(
      'test/tsconfig.json',
      config({}, { extends: ['../base.json', '../other.json'] }),
    );
    expect(target('src/add')).toBe(join(root, 'src/add'));
  });

  it('does not read extends from a package as a local file', () => {
    put('shared/base.json', config({ paths: { '@/*': ['../src/*'] } }));
    put('tsconfig.json', config({}, { extends: 'shared/base.json' }));
    expect(target('@/add')).toBeNull();
  });

  it('lets a child replace the paths it extends', () => {
    put('base.json', config({ paths: { '~/*': ['./src/*'] } }));
    put('tsconfig.json', config(AT, { extends: './base.json' }));
    expect(target('@/add')).not.toBeNull();
    expect(target('~/add')).toBeNull();
  });

  it('follows references, where a split config keeps its paths', () => {
    put(
      'tsconfig.json',
      JSON.stringify({ files: [], references: [{ path: './app.json' }] }),
    );
    put('app.json', config(AT));
    expect(target('@/add')).toBe(join(root, 'src/add'));
  });

  it('uses the nearest config that has aliases, and jsconfig.json too', () => {
    put('tsconfig.json', config({ paths: { '@/*': ['./wrong/*'] } }));
    put('pkg/src/add.ts', '');
    put('pkg/jsconfig.json', config(AT));
    put('pkg/test/tsconfig.json', config({ strict: true }));
    expect(target('@/add', 'pkg/test/a.test.ts')).toBe(
      join(root, 'pkg/src/add'),
    );
  });

  it('does not read a config above the repo', () => {
    put('tsconfig.json', config(AT));
    mkdirSync(join(root, 'inner/.git'), { recursive: true });
    expect(target('@/add', 'inner/test/a.test.ts')).toBeNull();
  });

  it.each([
    ['is not JSON', '{ nope'],
    ['is not an object', '[]'],
    ['extends itself', '{ "extends": "./tsconfig.json" }'],
    ['refers to itself', '{ "references": [{ "path": "." }] }'],
    ['extends a file that is not there', '{ "extends": "./gone.json" }'],
  ])('follows nothing when the config %s', (_, text) => {
    put('tsconfig.json', text);
    expect(target('@/add')).toBeNull();
  });
});

describe('dotAliases', () => {
  const dotted = (source: string) => {
    const path = join(root, 'test/a.test.ts');
    const code = blankStringContent(source, { python: false, path });
    return dotAliases(source, code, path);
  };

  it('marks each aliased import with a dot and moves nothing', () => {
    put('tsconfig.json', config(AT));
    const source = [
      `import { add } from '@/add';`,
      `import { it } from 'vitest';`,
      `const a = require("@/add");`,
      `const b = await import('@/add');`,
    ].join('\n');
    expect(dotted(source)).toBe(source.replaceAll('@/add', './add'));
  });

  it('leaves the text of a string alone', () => {
    put('tsconfig.json', config(AT));
    const source = `it("reads from '@/add'", () => {});\n`;
    expect(dotted(source)).toBe(source);
  });
});

describe('a test that imports through an alias', () => {
  const body = (add: string, fixture: string) => `
import { expect, it } from 'vitest';
${add}
${fixture}
it('adds', () => { expect(add(1, 2)).toBe(3); });
it('makes a user', () => { expect(makeUser().id).toBe(1); });
it('proves nothing', () => { expect(1 + 1).toBe(2); });
it('only checks an absence', () => { add(1, 2); expect(makeUser.x).toBeUndefined(); });
`;
  const FIXTURE = `import { makeUser } from './fixture';`;

  it.each([
    ['import', (s: string) => `import { add } from '${s}';`],
    ['namespace import', (s: string) => `import * as add from '${s}';`],
    ['require', (s: string) => `const { add } = require('${s}');`],
    ['await import', (s: string) => `const { add } = await import('${s}');`],
    [
      'import inside a helper',
      (s: string) => `const add = async () => (await import('${s}')).add();`,
    ],
  ])('is checked like a relative one: %s', (_, line) => {
    put('tsconfig.json', config(AT));
    put('test/fixture.ts', '');
    const scan = (specifier: string, fixture: string) => {
      const path = put('test/a.test.ts', body(line(specifier), fixture));
      return scanVacuity(path);
    };
    for (const fixture of [FIXTURE, '']) {
      const relative = scan('../src/add', fixture);
      expect(relative.findings.map((f) => f.test)).toContain('proves nothing');
      expect(scan('@/add', fixture)).toEqual(relative);
    }
  });

  it('is not judged on its fixture alone (#2134)', () => {
    put('tsconfig.json', config(AT));
    const path = put(
      'test/a.test.ts',
      body(`import { add } from '@/add';`, FIXTURE),
    );
    const tests = scanVacuity(path).findings.map((f) => f.test);
    expect(tests).not.toContain('adds');
  });

  it('gets the same inventory targets as a relative one (#1915)', () => {
    put('tsconfig.json', config(AT));
    const targets = (specifier: string) => {
      const path = put(
        'test/a.test.ts',
        `import { add } from '${specifier}';\nimport { it } from 'vitest';\nit('a', () => {});\n`,
      );
      return buildInventory(root, [path], 'now').files[0]!.targets;
    };
    expect(targets('@/add.js')).toEqual(['src/add']);
    expect(targets('@/add')).toEqual(targets('../src/add'));
  });
});
