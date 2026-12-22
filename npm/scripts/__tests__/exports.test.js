const test = require("node:test");
const assert = require("node:assert/strict");

// Validates the package "exports" map: consumers load the reporter as
// `canary-test-cli/reporter`. Node self-referencing resolves the package's own
// name against its exports, so this exercises the real consumer resolution path.
test("canary-test-cli/reporter resolves via the exports map", () => {
  const resolved = require.resolve("canary-test-cli/reporter");
  assert.match(resolved, /dist[\\/]reporters[\\/]ingest\.js$/);
  const mod = require(resolved);
  assert.equal(typeof mod.default, "function", "default export is the Reporter class");
  for (const name of ["mapStatus", "resolveConfig", "buildPayload", "shouldPush"]) {
    assert.equal(typeof mod[name], "function", `named export ${name}`);
  }
});

// The package lists its entry points, so a file that is shipped but not listed
// cannot be imported (#1884).
test("canary-test-cli/case-review resolves, runs and ships its types", async () => {
  const { reviewCases } = await import("canary-test-cli/case-review");
  const { reviewed, advice } = reviewCases([{ title: "Refund", steps: [] }]);
  assert.equal(reviewed, 1);
  assert.deepEqual(advice.map((a) => a.rule), ["no-steps"]);
  const manifest = require.resolve("canary-test-cli/package.json");
  const { types } = require(manifest).exports["./case-review"];
  const file = require("node:path").join(manifest, "..", types);
  assert.ok(require("node:fs").existsSync(file), file);
});
