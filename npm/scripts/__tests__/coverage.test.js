/**
 * #1444: `scripts/coverage.mjs` measures the package it runs in. Each test
 * gives it a small package of its own, with real tsc and c8 runs, because the
 * parts that can go quietly wrong are the source maps and the report.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'coverage.mjs');
const JUNIT_REPORTER = path.join(
  __dirname,
  '../../../scripts/node-junit-reporter.mjs',
);
const TSC = require.resolve('typescript/bin/tsc');
const CONFIG = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '.c8rc.json'), 'utf8'),
);
const NO_FLOOR = { lines: 0, statements: 0, functions: 0, branches: 0 };

const USED = [
  '// Module-level code that runs must read as covered.',
  'export const ONE: number = 1;',
  'export function used(): number {',
  '  return ONE;',
  '}',
];
const SOURCES = {
  'src/used.ts': USED.join('\n'),
  'src/test-named.ts': 'export const named = () => 1;\n',
  'src/deep/untested.ts': 'export const never = () => 2;\n',
  'src/shapes.ts': '/** Only a shape. */\nexport interface A {\n  a: 1;\n}\n',
};
const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2022',
    module: 'node16',
    rootDir: 'src',
    outDir: 'dist',
    inlineSourceMap: true,
    types: [],
  },
  include: ['src/**/*.ts'],
});
const PASSING =
  "const { used } = require('../../dist/used.js');\n" +
  "require('node:test')('t', () => { if (used() !== 1) throw 1; });\n";

/** Run the script in a fresh package; `after` may break it once compiled. */
function measure(
  t,
  { files = SOURCES, tests = PASSING, config, after, args = [] } = {},
) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cov-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const cwd = path.join(tmp, 'pkg');
  const all = {
    ...files,
    'scripts/__tests__/a.test.js': tests,
    'tsconfig.json': TSCONFIG,
    '.c8rc.json': JSON.stringify({ ...CONFIG, ...NO_FLOOR, ...config }),
  };
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  for (const [name, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
    fs.writeFileSync(path.join(cwd, name), text);
  }
  if (Object.keys(files).length > 0) {
    const tsc = spawnSync(process.execPath, [TSC], { cwd, encoding: 'utf8' });
    assert.equal(tsc.status, 0, tsc.stdout);
  }
  after?.(cwd);
  const env = { ...process.env };
  // Set for this process when the suite itself runs as a node:test child.
  delete env.NODE_TEST_CONTEXT;
  // Set when the suite itself runs under c8, and c8 would then empty the outer
  // run's data directory. Deleting the key is not enough: node adds it back.
  env.NODE_V8_COVERAGE = undefined;
  const run = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
  const report = path.join(cwd, 'coverage', 'lcov.info');
  const lcov = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
  const xml = path.join(cwd, 'npm.xml');
  const junit = fs.existsSync(xml) ? fs.readFileSync(xml, 'utf8') : '';
  return { status: run.status, out: run.stdout + run.stderr, lcov, junit };
}

/** The `DA:` lines of one file's record. */
function hits(lcov, file) {
  const record = lcov.split('end_of_record').find((r) => r.includes(file));
  return record?.match(/^DA:.*$/gm) ?? null;
}

test('the report maps to src/*.ts, with paths relative to the repo', (t) => {
  const { status, out, lcov } = measure(t);
  assert.equal(status, 0, out);
  const covered = USED.map((_, i) => `DA:${i + 1},1`);
  assert.deepEqual(hits(lcov, 'SF:pkg/src/used.ts\n'), covered);
  assert.match(out, /3 source file\(s\) measured, 1 type-only skipped/);
  assert.equal(hits(lcov, 'src/shapes.ts'), null);
});

test('a file no test loads counts as uncovered', (t) => {
  const { lcov } = measure(t);
  assert.deepEqual(hits(lcov, 'SF:pkg/src/deep/untested.ts\n'), ['DA:1,0']);
  assert.deepEqual(hits(lcov, 'SF:pkg/src/test-named.ts\n'), ['DA:1,0']);
});

test('arguments reach node --test, and the floors still hold', (t) => {
  const args = [
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${JUNIT_REPORTER}`,
    '--test-reporter-destination=npm.xml',
  ];
  const passed = measure(t, { args });
  assert.equal(passed.status, 0, passed.out);
  assert.match(
    passed.junit,
    /<testcase name="t" file="[^"]*a\.test\.js" time=/,
  );
  assert.match(passed.out, /3 source file\(s\) measured/);
  assert.notEqual(measure(t, { args, config: { lines: 90 } }).status, 0);
});

test('coverage under the floor fails', (t) => {
  const { status, out } = measure(t, { config: { lines: 90 } });
  assert.notEqual(status, 0);
  assert.match(out, /does not meet global threshold \(90%\)/);
});

test('a failing test fails the run', (t) => {
  const tests = `${PASSING}require('node:test')('f', () => { throw 1; });\n`;
  assert.notEqual(measure(t, { tests }).status, 0);
});

test('zero source files is a failure, not a pass', (t) => {
  const { status, out } = measure(t, { files: {} });
  assert.equal(status, 1);
  assert.match(out, /0 source files to measure/);
});

test('a source file the report leaves out fails the run', (t) => {
  const { status, out } = measure(t, {
    config: { include: ['src/used.ts'] },
  });
  assert.equal(status, 1);
  assert.match(out, /src\/deep\/untested\.ts is not in the report/);
});

test('a run that writes no lcov fails, even with an old report there', (t) => {
  const { status, out } = measure(t, {
    config: { reporter: ['text'] },
    after: (cwd) => {
      fs.mkdirSync(path.join(cwd, 'coverage'));
      fs.writeFileSync(
        path.join(cwd, 'coverage/lcov.info'),
        'SF:src/used.ts\n',
      );
    },
  });
  assert.equal(status, 1);
  assert.match(out, /lcov\.info was not written/);
});

test('a source file with no compiled output stops the run', (t) => {
  const { status, out } = measure(t, {
    after: (cwd) => fs.rmSync(path.join(cwd, 'dist/used.js')),
  });
  assert.notEqual(status, 0);
  assert.match(out, /dist\/used\.js is missing; compile first/);
});

test('code between two comments is not type-only', (t) => {
  const between = '/* 1 */ isNaN(1);\nexport {};\n/* 2 */\n';
  const { out, lcov } = measure(t, {
    files: { ...SOURCES, 'src/between.ts': between },
  });
  assert.match(out, /4 source file\(s\) measured, 1 type-only skipped/);
  assert.equal(hits(lcov, 'SF:pkg/src/between.ts\n')?.[0], 'DA:1,0');
});
