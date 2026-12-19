/**
 * What a suite says about its tests in plain words (#1151, qa-site-showcase
 * phase 1): `description` annotations and `@case:` links. Driven through the
 * real reporter hooks, asserting what reaches the wire and the run file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { CI_ENV, fakeResult, fakeTest, runReporter } = require("./ingest-harness.js");

const describedAs = (...texts) => texts.map((description) => ({ type: "description", description }));

/** One passing test's row in the request, and the request itself. */
async function sentFor(testOptions, env = {}) {
  const t = fakeTest({ title: "buys a birdhouse", ...testOptions });
  const { payload, logs } = await runReporter({ env: { ...CI_ENV, ...env }, tests: [[t, fakeResult("passed")]] });
  assert.equal(payload.results.length, 1, logs.join("\n"));
  return { row: payload.results[0], payload };
}

test("crit 2: a description annotation is sent as one description note", async () => {
  const { row } = await sentFor({ annotations: describedAs("Pays with a saved card.") });
  assert.deepEqual(row.annotations, [{ type: "description", description: "Pays with a saved card." }]);
});

test("a description is one line, and the first of two wins", async () => {
  const { row } = await sentFor({ annotations: describedAs("  Pays with\n  a saved card.\n", "Something else.") });
  assert.deepEqual(row.annotations, [{ type: "description", description: "Pays with a saved card." }]);
});

for (const [label, annotations] of [
  ["no annotation", []],
  ["a blank description", describedAs(" \n ")],
  ["an annotation with no description", [{ type: "description" }]],
  ["a description that is not text", describedAs(42)],
]) {
  test(`${label} sends no annotations key, and still sends the result`, async () => {
    const { row } = await sentFor({ annotations });
    assert.equal("annotations" in row, false);
  });
}

test("a description is cut to 500 characters, never through a character", async () => {
  const long = await sentFor({ annotations: describedAs("a".repeat(600)) });
  assert.equal(long.row.annotations[0].description, "a".repeat(500));
  // The bird is two UTF-16 units, at 499 and 500: half of it is not text.
  const bird = await sentFor({ annotations: describedAs(`${"a".repeat(499)}\u{1F426} sings`) });
  assert.equal(bird.row.annotations[0].description, "a".repeat(499));
});

test("crit 2: a credential across character 500 leaves no fragment", async () => {
  const secret = "hunter2-Sup3rS3cretValue";
  // Starts at 490, so a cut before redaction would keep its first 10 characters.
  const text = `${"word ".repeat(98)}${secret} trailing`;
  const { payload } = await sentFor(
    { annotations: describedAs(text) },
    { CANARY_INGEST_REDACT_ENV: "SHOP_PASSWORD", SHOP_PASSWORD: secret },
  );
  assert.equal(text.indexOf(secret), 490);
  assert.equal(JSON.stringify(payload).includes(secret.slice(0, 5)), false);
  assert.match(payload.results[0].annotations[0].description, /<secret:SH/);
});

for (const secret of ["correct  horse  battery", "line-one\nline-two"]) {
  test(`crit 2: a named secret holding ${JSON.stringify(secret)} is redacted before the text is made one line`, async () => {
    const { row } = await sentFor(
      { annotations: describedAs(`Signs in with\n${secret} now.`) },
      { CANARY_INGEST_REDACT_ENV: "PW", PW: secret },
    );
    assert.equal(row.annotations[0].description, "Signs in with <secret:PW> now.");
  });
}

test("crit 2: a secret that only appears once the text is one line is redacted too", async () => {
  const { row } = await sentFor(
    { annotations: describedAs("Signs in with correct\n  horse now.") },
    { CANARY_INGEST_REDACT_ENV: "PW", PW: "correct horse" },
  );
  assert.equal(row.annotations[0].description, "Signs in with <secret:PW> now.");
});

test("the collected catalog carries no description (P5)", async () => {
  const { payload } = await sentFor({ annotations: describedAs("Pays with a saved card.") });
  assert.equal(payload.collected.length, 1);
  assert.equal("annotations" in payload.collected[0], false);
});

test("buildPayload redacts notes with the caller's environment", () => {
  const { reporterModule, T } = require("./ingest-harness.js");
  const { buildPayload, resolveConfig } = reporterModule;
  const row = {
    full_title: "a",
    test_file: "a.spec.ts",
    status: "passed",
    retries: 0,
    tags: [],
    annotations: [{ type: "description", description: "Signs in with opensesame." }],
  };
  const env = { CANARY_INGEST_REDACT_ENV: "DOOR", DOOR: "opensesame" };
  const payload = buildPayload([row], resolveConfig({ suite: "web" }, {}), T, env);
  assert.deepEqual(payload.results[0].annotations, [
    { type: "description", description: "Signs in with <secret:DOOR>." },
  ]);
});

test("crit 4: @case:ABC-1 is the tag case:ABC-1 in the request and the run file", async () => {
  const runFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "canary-case-")), "run.json");
  const t = fakeTest({ title: "buys a birdhouse", tags: ["@case:ABC-1"] });
  const { payload } = await runReporter({
    options: { runFile, scopeId: "shop", scopeEnv: "staging" },
    tests: [[t, fakeResult("passed")]],
  });
  assert.ok(payload.results[0].tags.includes("case:ABC-1"));
  assert.ok(JSON.parse(fs.readFileSync(runFile, "utf8")).results[0].tags.includes("case:ABC-1"));
});

// --- crit 29: one line a run, saying what the suite reports -------------------

const reportingLines = (logs) => logs.flatMap((l) => l.split("\n")).filter((l) => l.includes("reporting: "));

test("crit 29: the reporting line's counts are the request's", async () => {
  const tests = [
    fakeTest({ title: "a", annotations: [{ type: "feature", description: "checkout" }, ...describedAs("Pays.")] }),
    fakeTest({ title: "b", annotations: [{ type: "feature", description: "checkout" }] }),
    fakeTest({ title: "c" }),
  ].map((t) => [t, fakeResult("passed")]);
  const { logs, payload } = await runReporter({ options: { level: "e2e" }, tests });
  assert.deepEqual(reportingLines(logs), [
    "canary ingest: reporting: level e2e · features 2/3 · descriptions 1/3 · full test list yes",
  ]);
  assert.equal(payload.results.filter((r) => r.features).length, 2);
  assert.equal(payload.results.filter((r) => r.annotations).length, 1);
  assert.equal(payload.collected.length, 3);
});

test("a suite that reports nothing reads as gaps, not as a warning", async () => {
  const { logs } = await runReporter({ tests: [[fakeTest({ title: "a" }), fakeResult("passed")]] });
  const [line] = reportingLines(logs);
  assert.match(line, /level not set · features 0\/1 · descriptions 0\/1 · full test list yes$/);
  assert.doesNotMatch(logs.join("\n"), /WARNING/);
});

test("features: [] is an answer, so it counts as reported", async () => {
  const { logs } = await runReporter({
    options: { featureMap: { "tests/**": [] } },
    tests: [[fakeTest({ title: "a" }), fakeResult("passed")]],
  });
  assert.match(reportingLines(logs)[0], /features 1\/1/);
});

test("a run with zero results reads 0/0", async () => {
  const { logs } = await runReporter({ tests: [] });
  assert.match(reportingLines(logs)[0], /features 0\/0 · descriptions 0\/0/);
});

test("a filtered run has no full test list", async () => {
  const { logs, payload } = await runReporter({
    config: { shard: null, projects: [], grep: /smoke/ },
    tests: [[fakeTest({ title: "a" }), fakeResult("passed")]],
  });
  assert.equal("collected" in payload, false);
  assert.match(reportingLines(logs)[0], /full test list no$/);
});

test("a run that only writes the run file logs the line once too", async () => {
  const runFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "canary-line-")), "run.json");
  const { logs, pushes } = await runReporter({
    options: { url: "", runFile, scopeId: "shop", scopeEnv: "staging" },
    tests: [[fakeTest({ title: "a" }), fakeResult("passed")]],
  });
  assert.equal(pushes.length, 0);
  assert.equal(reportingLines(logs).length, 1);
});

test("crit 29: a line that cannot be built does not stop the push", async () => {
  // A plain-JS config can put anything in `level`, here something unprintable.
  const level = {
    toString() {
      throw new Error("no line today");
    },
  };
  const { pushes, logs } = await runReporter({
    options: { level },
    tests: [[fakeTest({ title: "a" }), fakeResult("passed")]],
  });
  assert.equal(pushes.length, 1);
  assert.match(logs.join("\n"), /reporting line unavailable — no line today/);
});
