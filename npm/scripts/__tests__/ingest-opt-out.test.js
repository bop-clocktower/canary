/**
 * Criterion 3 of the QA site showcase (#1151): a suite that adopts none of the
 * new inputs sends the request it sent before them, byte for byte. The fixture
 * was captured from main at be0ddef1, before the reporter learned descriptions;
 * never regenerate it to make this test pass. Names in it are invented.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CI_ENV, fakeResult, fakeTest, runReporter } = require("./ingest-harness.js");

const FIXTURE = path.join(__dirname, "fixtures", "ingest", "opt-out-request.json");

/** One of each kind of row the reporter could already describe. */
function optOutRun() {
  const buys = fakeTest({
    title: "buys a birdhouse",
    describes: ["checkout"],
    tags: ["@smoke"],
    annotations: [{ type: "feature", description: "checkout" }],
  });
  const fails = fakeTest({ title: "applies a coupon", file: "tests/coupon.spec.ts" });
  const flaky = fakeTest({ title: "filters by size", file: "tests/search.spec.ts" });
  const skipped = fakeTest({
    title: "ships abroad",
    annotations: [{ type: "fixme", description: "waiting on rates" }],
    expectedStatus: "skipped",
  });
  const error = { message: "expected 10 to be 9", stack: "at tests/coupon.spec.ts:4:2" };
  return runReporter({
    env: { ...CI_ENV, GITHUB_REF_NAME: "main", GITHUB_SHA: "0ba2dd6818ee23df211f799ce714cb92983f65b1" },
    options: { environment: "staging", workflow: "nightly", level: "e2e", areaMap: { "tests/coupon*": "pricing" } },
    tests: [
      [buys, fakeResult("passed")],
      [fails, fakeResult("failed", { errors: [error] })],
      [flaky, fakeResult("failed", { errors: [error] })],
      [flaky, fakeResult("passed", { retry: 1 })],
      [skipped, fakeResult("skipped")],
    ],
    fullResult: { status: "failed", startTime: new Date("2026-10-05T00:00:00Z"), duration: 60000 },
  });
}

test("crit 3: a suite that uses nothing new sends the request it sent before", async () => {
  const { pushes } = await optOutRun();
  assert.equal(pushes.length, 1);
  const sent = `${JSON.stringify(pushes[0].body, null, 2)}\n`;
  assert.equal(sent, fs.readFileSync(FIXTURE, "utf8"));
});
