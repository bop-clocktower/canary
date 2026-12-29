// What a run and each test ran against: in the canary.run/1 file, never in the push.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { reporterModule, fakeTest, fakeResult, runReporter } = require("./ingest-harness.js");
const { resolveConfig } = reporterModule;

const VALIDATE = pathToFileURL(path.resolve(__dirname, "../../../agents/skills/lib/contracts/validate.mjs")).href;
const said = (description) => [{ type: "ran-against", description }];

/** One reporter run; returns the run file it wrote, the payload and the log. */
async function run(t, ranAgainst, tests) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ran-against-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const runFile = path.join(dir, "run.json");
  const options = { runFile, scopeId: "web-app", scopeEnv: "staging", ...(ranAgainst ? { ranAgainst } : {}) };
  const { payload, logs } = await runReporter({
    options,
    tests: tests.map((spec) => [fakeTest(spec), fakeResult("passed")]),
  });
  const record = JSON.parse(fs.readFileSync(runFile, "utf8"));
  const { validateDocument } = await import(VALIDATE);
  assert.deepEqual(validateDocument(record, { layer: "run" }).errors, []);
  return { record, payload, logs };
}

const labels = (record) => record.results.map((r) => ("ran_against" in r ? r.ran_against : "absent"));

test("the ranAgainst option beats CANARY_RAN_AGAINST", () => {
  const env = { CANARY_RAN_AGAINST: "live" };
  assert.equal(resolveConfig({ suite: "web" }, env).ranAgainst, "live");
  assert.equal(resolveConfig({ suite: "web", ranAgainst: "mocked" }, env).ranAgainst, "mocked");
  assert.equal(resolveConfig({ suite: "web" }, {}).ranAgainst, undefined);
});

test("a label that is not valid warns and is left out", () => {
  const cfg = resolveConfig({ suite: "web", ranAgainst: "staging" }, {});
  assert.equal(cfg.ranAgainst, undefined);
  assert.match(cfg.configWarnings.join(), /live, fake-backend, mocked/);
});

test("the run file holds the run's label and each test's own", async (t) => {
  const { record } = await run(t, "live", [
    { title: "plain" },
    { title: "stubbed", annotations: said("mocked") },
    { title: "typo", annotations: said("staging") },
  ]);
  assert.equal(record.run.ran_against, "live");
  assert.deepEqual(labels(record), ["absent", "mocked", null]);
});

test("two tests with one title share the weaker label", async (t) => {
  const pair = (annotations) => [{ title: "same", id: "1" }, { title: "same", id: "2", annotations }];
  assert.deepEqual(labels((await run(t, "live", pair(said("mocked")))).record), ["mocked"]);
  // No run label: one test said live and the other said nothing.
  assert.deepEqual(labels((await run(t, undefined, pair(said("live")))).record), ["absent"]);
  assert.deepEqual(labels((await run(t, "live", pair(said("staging")))).record), [null]);
});

test("the push is the same with and without labels", async (t) => {
  const plain = await run(t, undefined, [{ title: "a" }]);
  const labelled = await run(t, "live", [{ title: "a", annotations: said("mocked") }]);
  assert.deepEqual(Object.keys(labelled.payload), Object.keys(plain.payload));
  assert.deepEqual(labelled.payload.results, plain.payload.results);
});

test("a run label that is not valid is left out, and the push still happens", async (t) => {
  const { record, payload, logs } = await run(t, "staging", [{ title: "a" }]);
  assert.equal("ran_against" in record.run, false);
  assert.match(logs.join("\n"), /ranAgainst must be one of/);
  assert.equal(payload.results.length, 1);
});
