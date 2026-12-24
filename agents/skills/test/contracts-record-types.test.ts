import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// #1593: a wrong field name on a feed record is a type error in the site kit
// and the contract validator. Two things have to hold for that. The types in
// records.d.mts say what the schemas say, and the kit's records really reach
// the code as those types: one `new Map()` with no type turns everything read
// from it into `any` again, with no error.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECORDS = path.join(ROOT, 'lib/contracts/records.d.mts');

/** Every error of the site-kit config, with `planted` files edited in memory. */
function siteKitErrors(planted: Planted[]): string[] {
  const raw = ts.readConfigFile(
    path.join(ROOT, 'tsconfig.site-kit.json'),
    ts.sys.readFile,
  );
  const parsed = ts.parseJsonConfigFileContent(raw.config, ts.sys, ROOT);
  const host = ts.createCompilerHost(parsed.options);
  const readFile = host.readFile.bind(host);
  const edits = new Map(planted.map((p) => [path.join(ROOT, p.file), p]));
  host.getSourceFile = (fileName, languageVersion) => {
    let text = readFile(fileName);
    if (text === undefined) return undefined;
    const edit = edits.get(path.resolve(fileName));
    if (edit) {
      // A plant that changes nothing would test nothing.
      expect(text, edit.file).toContain(edit.from);
      text = text.replace(edit.from, edit.to);
    }
    return ts.createSourceFile(fileName, text, languageVersion);
  };
  const kit = parsed.fileNames.filter((f) => f.includes('/lib/site-kit/'));
  const extra = path.join(ROOT, 'lib/contracts/validate.mjs');
  const program = ts.createProgram([...kit, extra], parsed.options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

interface Planted {
  file: string;
  from: string;
  to: string;
  error: string;
}

/** One misspelled field per record, each read a different way from the feed. */
const PLANTED: Planted[] = [
  {
    file: 'lib/site-kit/panels/flaky.js',
    from: 'f.flaky_runs}',
    to: 'f.flaky_run}',
    error: "Property 'flaky_run' does not exist on type 'FlakyTest'",
  },
  {
    file: 'lib/site-kit/model.js',
    from: 'r.run.finished_at',
    to: 'r.run.finishedAt',
    error: "Property 'finishedAt' does not exist on type 'RunInfo'",
  },
  {
    file: 'lib/site-kit/suites.js',
    from: 't.description)',
    to: 't.descripton)',
    error: "Property 'descripton' does not exist on type 'TestResult'",
  },
  {
    file: 'lib/site-kit/panels/summary.js',
    from: 'r.totals.timed_out',
    to: 'r.totals.timedOut',
    error: "Property 'timedOut' does not exist on type 'Totals'",
  },
  {
    file: 'lib/site-kit/panels/register.js',
    from: 'r.recorded_at',
    to: 'r.recorded',
    error: "Property 'recorded' does not exist on type 'RegisterEntry'",
  },
  {
    file: 'lib/site-kit/panels/pillars.js',
    from: 'a.metric',
    to: 'a.metrics',
    error: "Property 'metrics' does not exist on type 'Assessment'",
  },
  {
    file: 'lib/contracts/site-rules.mjs',
    from: 'r.run.suite',
    to: 'r.run.suit',
    error: "Property 'suit' does not exist on type 'RunInfo'",
  },
];

type Node = {
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  enum?: unknown[];
  type?: string | string[];
  $ref?: string;
  $defs?: Record<string, Node>;
};

const schemaOf = (name: string): Node =>
  JSON.parse(
    fs.readFileSync(
      path.join(ROOT, `lib/contracts/${name}.v1.schema.json`),
      'utf8',
    ),
  );
const run = schemaOf('run');
const assessment = schemaOf('assessment');
const site = schemaOf('site');

const SCHEMAS: Record<string, Node> = {
  Scope: run.$defs!.scope,
  TestRef: run.$defs!.testRef,
  TestResult: run.$defs!.result,
  Totals: run.properties!.totals,
  RunInfo: run.properties!.run,
  RunRecord: run,
  Assessment: assessment,
  DeclaredSuite: site.$defs!.suite,
  Feature: site.$defs!.feature,
  TagGroup: site.$defs!.tagGroup,
  NotApplicable: site.$defs!.notApplicable,
  FlakyTest: site.$defs!.flaky,
  RegisterEntry: site.$defs!.registerEntry,
  SiteFeed: site,
};

/** Unions the schemas spell as an enum. */
const ENUMS: Record<string, Node> = {
  TestStatus: run.$defs!.result.properties!.status,
  RunStatus: run.properties!.run.properties!.status,
  StandardItem: site.$defs!.standardItem,
};

const program = ts.createProgram([RECORDS], { strict: true });
const checker = program.getTypeChecker();
const exported = new Map(
  checker
    .getExportsOfModule(
      checker.getSymbolAtLocation(program.getSourceFile(RECORDS)!)!,
    )
    .map((s) => [s.name, checker.getDeclaredTypeOfSymbol(s)]),
);

const allowsNull = (type: ts.Type) =>
  type.isUnion() && type.types.some((t) => t.flags & ts.TypeFlags.Null);

/** `name`, `name?`, and `|null` when null is allowed. */
const fieldsOfType = (type: ts.Type) =>
  type
    .getProperties()
    .map((p) => {
      const optional = p.flags & ts.SymbolFlags.Optional ? '?' : '';
      const nullable = allowsNull(checker.getTypeOfSymbol(p)) ? '|null' : '';
      return `${p.name}${optional}${nullable}`;
    })
    .sort();

const fieldsOfSchema = ({ properties = {}, required = [] }: Node) =>
  Object.entries(properties)
    .map(([name, node]) => {
      const optional = required.includes(name) ? '' : '?';
      const nullable = [node.type].flat().includes('null') ? '|null' : '';
      return `${name}${optional}${nullable}`;
    })
    .sort();

describe('records.d.mts says what the schemas say (#1593)', () => {
  it('covers every exported type', () => {
    expect([...exported.keys()].sort()).toEqual(
      [...Object.keys(SCHEMAS), ...Object.keys(ENUMS)].sort(),
    );
  });

  it.each(Object.entries(SCHEMAS))('%s', (name, schema) => {
    const fields = fieldsOfType(exported.get(name)!);
    expect(fields.length).toBeGreaterThan(0);
    expect(fields).toEqual(fieldsOfSchema(schema));
  });

  it.each(Object.entries(ENUMS))('%s', (name, schema) => {
    const type = exported.get(name) as ts.UnionType;
    const values = type.types.map((t) => (t as ts.StringLiteralType).value);
    expect(values.sort()).toEqual([...schema.enum!].sort());
  });
});

/** A parameter that lost its type, which only noImplicitAny reports. */
const UNTYPED: Planted = {
  file: 'lib/site-kit/lists.js',
  from: '/** @param {Array<Node | string>} items */',
  to: '',
  error: "Parameter 'items' implicitly has an 'any' type.",
};

describe('a misspelled field on a feed record is a type error (#1593)', () => {
  it('finds nothing in the kit as it is', () => {
    expect(siteKitErrors([])).toEqual([]);
  }, 60_000);

  it('finds every planted misspelling', () => {
    const errors = siteKitErrors(PLANTED).join('\n');
    for (const { file, error } of PLANTED)
      expect(errors, file).toContain(error);
  }, 60_000);

  it('refuses a parameter with no type', () => {
    expect(siteKitErrors([UNTYPED])).toContain(UNTYPED.error);
  }, 60_000);
});
