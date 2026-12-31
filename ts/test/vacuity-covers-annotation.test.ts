/**
 * What `// @covers` claims has to be what the scanner checks.
 *
 * Two issues, opposite directions. #1982 is a false block: a correct annotation
 * was reported because the test reaches its target through a same-file helper,
 * which import inference has credited since #1170. #1986 is a false green: only
 * the first name of `list.GET` was checked, and only the last of several tags.
 * An annotated VAC-002 is the one vacuity finding allowed to block a promotion
 * on a target, so both directions matter.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { scanVacuity } from '../src/core/vacuity-scanner.js';
import { makeProject, type TempProject } from './scanner-testkit.js';

let project: TempProject | null = null;
afterEach(() => {
  project?.cleanup();
  project = null;
});

function scan(content: string, name = 'a.test.ts') {
  project = makeProject({ [name]: content });
  return scanVacuity(`${project.root}/${name}`);
}

/** The targets VAC-002 says are never referenced. */
function unreferenced(content: string, name?: string): string[] {
  return scan(content, name)
    .findings.filter((f) => f.rule === 'VAC-002')
    .map((f) => /`([^`]+)`/.exec(f.message)?.[1] ?? f.message);
}

const VITEST = `import { it, expect, beforeEach } from 'vitest';\n`;
const ROUTE = VITEST + `import { POST, other } from '@/app/route';\n`;
const LIST = VITEST + `import * as list from './list/route.js';\n`;

describe('@covers through a same-file helper (#1982)', () => {
  it.each([
    [
      'an arrow helper',
      `const post = (body: unknown) => POST(new Request('u', { body }));\n`,
      `expect((await post(1)).status).toBe(401);`,
    ],
    [
      'a function helper',
      `async function post(b: unknown) {\n  return POST(b);\n}\n`,
      `expect(await post(1)).toBe(401);`,
    ],
    [
      'a handler assigned in a hook',
      `let post;\nbeforeEach(() => {\n  post = wrap(POST);\n});\n`,
      `expect(await post(1)).toBe(401);`,
    ],
    [
      'a renamed target',
      `const handler = POST;\nconst post = () => handler();\n`,
      `expect(await post()).toBe(401);`,
    ],
  ])('credits %s', (_label, helper, body) => {
    const r = scan(
      `${ROUTE}${helper}// @covers POST\nit('rejects', async () => {\n  ${body}\n});\n`,
    );
    expect(r.checked).toBe(1);
    expect(r.findings).toEqual([]);
    expect(r.skipped ?? []).toEqual([]);
  });

  it('reads a python helper the same way', () => {
    const src =
      `from app import save\n\ndef run(v):\n    return save(v)\n\n` +
      `# @covers save\ndef test_a():\n    assert run(1) == 2\n`;
    expect(unreferenced(src, 'test_a.py')).toEqual([]);
  });

  it('still reports a helper that never touches the target', () => {
    const src =
      `${ROUTE}const post = () => other();\n` +
      `// @covers POST\nit('t', () => {\n  expect(post()).toBe(1);\n});\n`;
    expect(unreferenced(src)).toEqual(['POST']);
  });

  it('credits an `.each` parameter that receives the target', () => {
    const src =
      `${ROUTE}// @covers POST\nit.each([\n  ['a', POST],\n])('%s', (_n, run) => {\n` +
      `  expect(run()).toBe(1);\n});\n`;
    expect(unreferenced(src)).toEqual([]);
  });

  it('does not credit a name another test bound to the target', () => {
    const src =
      `${ROUTE}// @covers POST\nit('a', () => {\n  const res = POST();\n  expect(res).toBe(1);\n});\n` +
      `// @covers POST\nit('b', () => {\n  const res = other();\n  expect(res).toBe(1);\n});\n`;
    const found = scan(src).findings.filter((f) => f.rule === 'VAC-002');
    expect(found.map((f) => f.test)).toEqual(['b']);
  });

  it('abstains, and counts it, two helpers deep', () => {
    const r = scan(
      `${ROUTE}const inner = () => POST();\nconst outer = () => inner();\n` +
        `// @covers POST\nit('t', () => {\n  expect(outer()).toBe(1);\n});\n`,
    );
    expect(r.findings).toEqual([]);
    expect(r.helperAbstained).toBe(1);
  });

  it('lets an absence on the helper result count as observing the target', () => {
    const r = scan(
      `${ROUTE}const post = () => POST();\n` +
        `// @covers POST\nit('t', () => {\n  expect(post()).toBeNull();\n});\n`,
    );
    expect(r.findings).toEqual([]);
  });
});

describe('a qualified @covers names the member (#1986)', () => {
  const tagged = (body: string, setup = '', tag = 'list.GET') =>
    `${LIST}${setup}// @covers ${tag}\nit('t', async () => {\n  ${body}\n});\n`;

  it('reports a member the test never references', () => {
    expect(unreferenced(tagged(`expect(list.POST()).toBe(1);`))).toEqual([
      'list.GET',
    ]);
    expect(
      unreferenced(tagged(`expect(list.POST()).toBe(1);`, '', 'list.zzz')),
    ).toEqual(['list.zzz']);
  });

  it('does not read a longer member as the one named', () => {
    expect(unreferenced(tagged(`expect(list.GETALL()).toBe(1);`))).toEqual([
      'list.GET',
    ]);
  });

  it.each([
    ['a member call', `expect(list.GET()).toBe(1);`, ''],
    ['an optional call', `expect(list?.GET()).toBe(1);`, ''],
    ['a wrapped chain', `expect(\n    list\n      .GET(),\n  ).toBe(1);`, ''],
    [
      'a destructured name in the test',
      `const { GET } = list;\n  expect(GET()).toBe(1);`,
      '',
    ],
    [
      'a renamed destructured name',
      `expect(read()).toBe(1);`,
      `const { POST, GET: read } = list;\n`,
    ],
    [
      'a helper',
      `expect(get()).toBe(1);`,
      `const get = () => list.GET(new Request('u'));\n`,
    ],
  ])('accepts %s', (_label, body, setup) => {
    const r = scan(tagged(body, setup));
    expect(r.checked).toBe(1);
    expect(r.findings).toEqual([]);
    expect(r.skipped ?? []).toEqual([]);
  });

  it('does not credit another name destructured from the same module', () => {
    const src = tagged(`expect(POST()).toBe(1);`, `const { POST } = list;\n`);
    expect(unreferenced(src)).toEqual(['list.GET']);
  });

  it('reads Class.method through an instance', () => {
    const head = `${VITEST}import { Store } from './store.js';\n`;
    const own =
      `${head}// @covers Store.save\nit('t', () => {\n` +
      `  const s = new Store();\n  expect(s.save()).toBe(1);\n});\n`;
    const shared =
      `${head}const s = new Store();\n// @covers Store.save\nit('t', () => {\n` +
      `  expect(s.save()).toBe(1);\n});\n`;
    const never =
      `${head}// @covers Store.save\nit('t', () => {\n` +
      `  const s = new Store();\n  expect(s.load()).toBe(1);\n});\n`;
    expect(unreferenced(own)).toEqual([]);
    expect(unreferenced(shared)).toEqual([]);
    expect(unreferenced(never)).toEqual(['Store.save']);
  });

  it('abstains, and counts it, when the object is handed on whole', () => {
    const r = scan(tagged(`expect(callAll(list)).toBe(1);`));
    expect(r.findings).toEqual([]);
    expect(r.helperAbstained).toBe(1);
    expect(r.skipped?.[0]?.reason).toMatch(/handed on/);
  });

  it('reads a file name as the module, not as a member', () => {
    const src = tagged(`expect(list.POST()).toBe(1);`, '', 'list.ts');
    expect(unreferenced(src)).toEqual([]);
  });

  it('drops the full stop that ends a sentence', () => {
    expect(
      unreferenced(tagged(`expect(list.GET()).toBe(1);`, '', 'list.GET.')),
    ).toEqual([]);
  });
});

describe('every @covers line is checked (#1986)', () => {
  const two = (body: string) =>
    `${ROUTE}// @covers POST\n// @covers other\nit('t', () => {\n  ${body}\n});\n`;

  it('reports the first tag when only the last is true', () => {
    expect(unreferenced(two(`expect(other()).toBe(1);`))).toEqual(['POST']);
  });

  it('reports each untrue tag once', () => {
    expect(unreferenced(two(`expect(1 + 1).toBe(2);`))).toEqual([
      'POST',
      'other',
    ]);
  });

  it('passes when both are referenced', () => {
    expect(unreferenced(two(`expect(POST()).toBe(other());`))).toEqual([]);
  });

  it('does not report a repeated tag twice', () => {
    const src = `${ROUTE}// @covers POST\n// @covers POST\nit('t', () => {\n  expect(other()).toBe(1);\n});\n`;
    expect(unreferenced(src)).toEqual(['POST']);
  });
});
