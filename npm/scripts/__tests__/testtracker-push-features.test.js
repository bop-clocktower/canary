/**
 * `canary testtracker push --level <level> --features-map <file>`: the suite
 * says what it is. Each test's file is matched against a glob → feature-slug
 * map (first match wins, like the area map) and the run carries the suite's
 * level, so a dashboard can place every result on a feature × level matrix
 * without keeping its own copy of the mapping.
 *
 * The distinction pinned throughout: an unmatched test sends NO `features` key
 * (the suite said nothing), while a glob mapped to `[]` sends `features: []`
 * (the suite says it covers no feature). Collapsing the two would make a
 * dashboard treat silence as an answer.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { PUSH_ENV, fixture, push, row } = require('./testtracker-harness.js');
const {
  reporterModule,
  fakeTest,
  fakeResult,
  runReporter,
} = require('./ingest-harness.js');

const MATH_ADDS = 'tests/cart/math.test.ts > math > adds';

function mapFile(contents) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-features-'));
  const file = path.join(dir, 'features.json');
  fs.writeFileSync(
    file,
    typeof contents === 'string' ? contents : JSON.stringify(contents),
  );
  return file;
}

const titleOf = (payload, pattern) =>
  payload.results.find((r) => pattern.test(r.full_title))?.full_title;

test('--level is sent as the run level; without it the key is absent', async () => {
  const on = await push([fixture('vitest.xml')], ['--level', 'unit']);
  assert.equal(on.code, 0);
  assert.equal(on.payload.level, 'unit');
  const off = await push([fixture('vitest.xml')]);
  assert.equal('level' in off.payload, false);
});

test('CANARY_INGEST_LEVEL sets the level, and --level wins over it', async () => {
  const env = { ...PUSH_ENV, CANARY_INGEST_LEVEL: 'integration' };
  const fromEnv = await push([fixture('vitest.xml')], [], { env });
  assert.equal(fromEnv.payload.level, 'integration');
  const flag = await push([fixture('vitest.xml')], ['--level', 'contract'], {
    env,
  });
  assert.equal(flag.payload.level, 'contract');
});

test("--features-map puts the first matching glob's slugs on each result and its catalog entry", async () => {
  const file = mapFile({
    'tests/cart/**': ['cart', 'checkout'],
    'tests/**': ['everything-else'],
  });
  const { code, payload } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
  );
  assert.equal(code, 0);
  const title = titleOf(payload, /adds/);
  assert.deepEqual(row(payload, title).features, ['cart', 'checkout']);
  const listed = payload.collected.find((c) => c.full_title === title);
  assert.deepEqual(listed.features, ['cart', 'checkout']);
});

test('a test no glob matches sends no features key at all: silence is not "covers none"', async () => {
  const file = mapFile({ 'src/billing/**': ['billing'] });
  const { payload } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
  );
  for (const r of payload.results)
    assert.equal('features' in r, false, r.full_title);
  for (const c of payload.collected)
    assert.equal('features' in c, false, c.full_title);
});

test('a glob mapped to [] sends features: [] — the suite saying the test covers no feature', async () => {
  const file = mapFile({ 'tests/**': [] });
  const { payload } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
  );
  assert.deepEqual(row(payload, titleOf(payload, /adds/)).features, []);
});

test('a bare string value is one slug', async () => {
  const file = mapFile({ 'tests/cart/**': 'cart' });
  const { payload } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
  );
  assert.deepEqual(row(payload, titleOf(payload, /adds/)).features, ['cart']);
});

test('CANARY_INGEST_FEATURE_MAP is read when no --features-map is given', async () => {
  const env = {
    ...PUSH_ENV,
    CANARY_INGEST_FEATURE_MAP: JSON.stringify({ 'tests/cart/**': ['cart'] }),
  };
  const { payload } = await push([fixture('vitest.xml')], [], { env });
  assert.deepEqual(row(payload, titleOf(payload, /adds/)).features, ['cart']);
});

for (const [label, file, pattern] of [
  [
    'a missing --features-map file',
    path.join(os.tmpdir(), 'no-such-features.json'),
    /could not read --features-map/,
  ],
  [
    'a --features-map that is not JSON',
    mapFile('{not json'),
    /feature map must be a JSON object/,
  ],
  [
    'a --features-map with a non-string slug',
    mapFile({ 'tests/**': [1] }),
    /feature map must be a JSON object/,
  ],
]) {
  test(`${label} exits 1 with nothing pushed`, async () => {
    const { code, pushes, err } = await push(
      [fixture('vitest.xml')],
      ['--features-map', file],
    );
    assert.equal(code, 1);
    assert.equal(pushes.length, 0);
    assert.match(err, pattern);
    assert.match(err, /Nothing was pushed/);
  });
}

test('resolveFeatures: feature annotations win over the map, deduplicated', () => {
  const { resolveFeatures } = reporterModule;
  const map = { 'tests/**': ['mapped'] };
  assert.deepEqual(
    resolveFeatures(
      [
        { type: 'feature', description: 'a' },
        { type: 'feature', description: 'a' },
        { type: 'feature', description: 'b' },
      ],
      'tests/x.spec.ts',
      map,
    ),
    ['a', 'b'],
  );
  assert.deepEqual(resolveFeatures([], 'tests/x.spec.ts', map), ['mapped']);
  assert.equal(resolveFeatures([], 'src/x.ts', map), undefined);
});

test('a title merged across reports covers what either copy said', () => {
  const { dedupeByFullTitle } = reporterModule;
  const base = {
    full_title: MATH_ADDS,
    test_file: 'f',
    status: 'passed',
    retries: 0,
    tags: [],
  };
  const [merged] = dedupeByFullTitle([
    { ...base, features: ['a'] },
    { ...base, features: ['b', 'a'] },
  ]);
  assert.deepEqual(merged.features, ['a', 'b']);
  const [neither] = dedupeByFullTitle([{ ...base }, { ...base }]);
  assert.equal('features' in neither, false);
});

test('the inline --features-map=<file> form works like the spaced one', async () => {
  const file = mapFile({ 'tests/cart/**': ['cart'] });
  const { payload } = await push(
    [fixture('vitest.xml')],
    [`--features-map=${file}`],
  );
  assert.deepEqual(row(payload, titleOf(payload, /adds/)).features, ['cart']);
});

test('a --features-map glob with {a,b} syntax warns, as the env map does', async () => {
  const file = mapFile({ 'tests/{cart,checkout}/**': ['cart'] });
  const { code, err, logs } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
  );
  assert.equal(code, 0);
  assert.match(err + logs.join('\n'), /featureMap glob .* unsupported/);
});

test('a valid --features-map silences a malformed env map\'s "sending no features" warning', async () => {
  const file = mapFile({ 'tests/cart/**': ['cart'] });
  const env = { ...PUSH_ENV, CANARY_INGEST_FEATURE_MAP: '{broken' };
  const { payload, err, logs } = await push(
    [fixture('vitest.xml')],
    ['--features-map', file],
    { env },
  );
  assert.deepEqual(row(payload, titleOf(payload, /adds/)).features, ['cart']);
  assert.doesNotMatch(err + logs.join('\n'), /sending no features/);
});

// --- one merge rule everywhere: results, JUnit catalog, redaction, Playwright catalog

test('the JUnit catalog unions features across reports that share a title, like results do', () => {
  const { junitCatalog } = require('../../dist/reporters/ingest/junit-run.js');
  const base = {
    full_title: 't',
    test_file: 'f',
    status: 'passed',
    retries: 0,
    tags: [],
  };
  const [merged] = junitCatalog([
    { ...base, features: ['a'] },
    { ...base, features: ['b'] },
  ]);
  assert.deepEqual(merged.features, ['a', 'b']);
  const [kept] = junitCatalog([{ ...base }, { ...base, features: [] }]);
  assert.deepEqual(kept.features, [], '[] on one copy survives as an answer');
  const [none] = junitCatalog([{ ...base }, { ...base }]);
  assert.equal('features' in none, false);
});

test('catalog redaction unions the features of titles that redact alike, as results do', () => {
  const { redactCatalog } = require('../../dist/reporters/ingest/redact.js');
  const env = { CANARY_INGEST_TOKEN: 'sekret-token-value' };
  const entries = [
    {
      full_title: 'login sekret-token-value A',
      test_file: 'f',
      tags: [],
      features: ['auth'],
    },
    {
      full_title: 'login sekret-token-value A',
      test_file: 'f',
      tags: [],
      features: ['sso'],
    },
  ];
  // Same raw title is the simplest collision; the merge rule is what is under test.
  const [one] = redactCatalog(entries, env);
  assert.deepEqual(one.features, ['auth', 'sso']);
  const [kept] = redactCatalog(
    [
      { full_title: 'x', test_file: 'f', tags: [] },
      { full_title: 'x', test_file: 'f', tags: [], features: [] },
    ],
    env,
  );
  assert.deepEqual(kept.features, []);
});

test('the Playwright reporter sends level on the run and features on results and catalog', async () => {
  const cart = fakeTest({ title: 'adds', file: 'tests/cart/a.spec.ts' });
  const tagged = fakeTest({
    title: 'annotated',
    file: 'tests/other/b.spec.ts',
    annotations: [{ type: 'feature', description: 'billing' }],
  });
  const loose = fakeTest({ title: 'loose', file: 'misc/c.spec.ts' });
  const { payload } = await runReporter({
    options: { featureMap: { 'tests/cart/**': ['cart'] }, level: 'e2e' },
    collected: [cart, tagged, loose],
    tests: [
      [cart, fakeResult('passed')],
      [tagged, fakeResult('passed')],
      [loose, fakeResult('passed')],
    ],
  });
  assert.equal(payload.level, 'e2e');
  const byTitle = (rows) =>
    Object.fromEntries(rows.map((r) => [r.full_title.split(' > ').at(-1), r]));
  for (const rows of [payload.results, payload.collected]) {
    const r = byTitle(rows);
    assert.deepEqual(r.adds.features, ['cart']);
    assert.deepEqual(r.annotated.features, ['billing']);
    assert.equal('features' in r.loose, false);
  }
});

test('the Playwright catalog unions features when one title spans projects', async () => {
  // Clean titles drop the project, so the same test in two projects is one
  // catalog row. The copies can differ when an annotation is set per project.
  const a = fakeTest({
    title: 'adds',
    project: 'chromium',
    annotations: [{ type: 'feature', description: 'cart' }],
  });
  const b = fakeTest({
    title: 'adds',
    project: 'webkit',
    annotations: [{ type: 'feature', description: 'checkout' }],
  });
  const { payload } = await runReporter({
    options: { titleFormat: 'clean' },
    collected: [a, b],
    tests: [[a, fakeResult('passed')]],
  });
  assert.equal(payload.collected.length, 1);
  assert.deepEqual(payload.collected[0].features, ['cart', 'checkout']);
});

// --- review-assist (#1649): positive control and the documented bare-string form

test('a malformed CANARY_INGEST_FEATURE_MAP alone warns "sending no features" and still pushes', async () => {
  // Positive control for the silencing test above: without it, a warning that
  // was never emitted would make "silenced" pass vacuously.
  const env = { ...PUSH_ENV, CANARY_INGEST_FEATURE_MAP: '{broken' };
  const { code, payload, err, logs } = await push([fixture('vitest.xml')], [], {
    env,
  });
  assert.equal(code, 0);
  assert.match(err + logs.join('\n'), /sending no features/);
  assert.equal('features' in row(payload, titleOf(payload, /adds/)), false);
});

test('the featureMap option takes a bare string as one slug, as the env map does', () => {
  const { resolveConfig } = reporterModule;
  const c = resolveConfig(
    { suite: 's', featureMap: { 'src/billing/**': 'billing' } },
    {},
  );
  assert.deepEqual(c.featureMap, { 'src/billing/**': ['billing'] });
  assert.deepEqual(
    reporterModule.resolveFeatures([], 'src/billing/a.ts', c.featureMap),
    ['billing'],
  );
});

test('a featureMap option with a non-string slug warns and sends no features', () => {
  const { resolveConfig } = reporterModule;
  const c = resolveConfig({ suite: 's', featureMap: { 'tests/**': [1] } }, {});
  assert.deepEqual(c.featureMap, {});
  assert.match(c.configWarnings.join('\n'), /feature map must be/);
});

// --- the reporting line (#1151, qa-site-showcase criterion 29) ----------------

test('push says what the suite reports, after the denominator, with the request counts', async () => {
  const file = mapFile({ 'tests/cart/**': ['cart'] });
  const { code, out, payload } = await push(
    [fixture('vitest.xml')],
    ['--level', 'unit', '--features-map', file],
  );
  assert.equal(code, 0);
  const total = payload.results.length;
  const withFeatures = payload.results.filter((r) => r.features).length;
  assert.ok(withFeatures > 0);
  const lines = out.trimEnd().split('\n');
  assert.equal(
    lines.at(-1),
    `canary testtracker: reporting: level unit · features ${withFeatures}/${total} · descriptions 0/${total} · full test list yes`,
  );
  assert.match(lines[0], /read \d+ testcases/);
});

test('--dry-run prints the reporting line before the JSON', async () => {
  const { code, out } = await push([fixture('vitest.xml')], ['--dry-run']);
  assert.equal(code, 0);
  const line = out.indexOf('reporting: level not set');
  assert.ok(line > out.indexOf('testcases from'));
  assert.ok(line < out.indexOf('\n{'));
  assert.doesNotThrow(() => JSON.parse(out.slice(out.indexOf('\n{'))));
});

test('--no-collected reads "full test list no"', async () => {
  const { out } = await push([fixture('vitest.xml')], ['--no-collected']);
  assert.match(out, /full test list no\n/);
});

test('a reporting line that cannot be built does not stop the push', async () => {
  const reporting = require('../../dist/reporters/ingest/entry/reporting.js');
  const real = reporting.reportingLine;
  reporting.reportingLine = () => {
    throw new Error('no line today');
  };
  try {
    const { code, pushes, out } = await push([fixture('vitest.xml')]);
    assert.equal(code, 0);
    assert.equal(pushes.length, 1);
    assert.match(out, /reporting line unavailable — no line today/);
  } finally {
    reporting.reportingLine = real;
  }
});
