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
