// #1321: the Playwright ingest reporter publishes quarantine state from the
// katana ledger (`quarantineLedger` / CANARY_INGEST_QUARANTINE_LEDGER).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fakeTest, fakeResult, runReporter } = require("./ingest-harness.js");

function ledger(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-ledger-"));
  const file = path.join(dir, "quarantine.json");
  fs.writeFileSync(file, JSON.stringify({ schema_version: 2, entries }));
  return file;
}

const quarantineTags = (r) => r.tags.filter((t) => t === "quarantined" || t.startsWith("quarantine:"));
const byTitle = (payload, title) => payload.results.find((r) => r.full_title.endsWith(title));

function skippedRun() {
  const skipped = fakeTest({ title: "checkout total", describes: ["cart"], expectedStatus: "skipped" });
  const other = fakeTest({ title: "checkout total", file: "tests/b.spec.ts", expectedStatus: "skipped" });
  const passed = fakeTest({ title: "adds" });
  return [
    [skipped, fakeResult("skipped")],
    [other, fakeResult("skipped")],
    [passed, fakeResult("passed")],
  ];
}

test("option: a skip with a matching ledger row is tagged; same title elsewhere is not", async () => {
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: "#77" }]);
  const { payload, logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), ["quarantined", "quarantine:#77"]);
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/b.spec.ts > checkout total")), []);
  assert.deepEqual(quarantineTags(byTitle(payload, "adds")), []);
  assert.ok(logs.some((l) => /quarantine: 1 skipped result tagged from 1 ledger row/.test(l)), logs.join("\n"));
});

test("env: CANARY_INGEST_QUARANTINE_LEDGER works like the option, and unmatched rows are logged", async () => {
  const file = ledger([
    { test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: "#77" },
    { test: "vanished", file: "tests/a.spec.ts", kind: "skipped", issue: "#78" },
  ]);
  const { payload, logs } = await runReporter({ env: { CANARY_INGEST_QUARANTINE_LEDGER: file }, tests: skippedRun() });
  assert.equal(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")).length, 2);
  assert.ok(logs.some((l) => /1 ledger row matched no skipped result: tests\/a\.spec\.ts › vanished/.test(l)), logs.join("\n"));
});

test("a missing ledger warns loudly and still pushes, untagged", async () => {
  const missing = path.join(os.tmpdir(), "no-such-dir-1321", "quarantine.json");
  const { pushes, payload, logs } = await runReporter({
    options: { quarantineLedger: missing },
    env: { GITHUB_ACTIONS: "true" },
    tests: skippedRun(),
  });
  assert.equal(pushes.length, 1);
  assert.ok(logs.some((l) => /::warning title=canary ingest::quarantine ledger .*not found/.test(l)), logs.join("\n"));
  assert.ok(payload.results.every((r) => quarantineTags(r).length === 0));
});

test("clean titles: skipped in one project, run in another, is not published as a quarantine", async () => {
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: "#9" }]);
  const webkit = fakeTest({ title: "checkout total", project: "webkit", expectedStatus: "skipped" });
  const chromium = fakeTest({ title: "checkout total", project: "chromium" });
  const { payload, logs } = await runReporter({
    options: { quarantineLedger: file, titleFormat: "clean" },
    tests: [
      [webkit, fakeResult("skipped")],
      [chromium, fakeResult("passed")],
    ],
  });
  const merged = byTitle(payload, "checkout total");
  assert.equal(merged.status, "passed");
  assert.deepEqual(quarantineTags(merged), []);
  assert.ok(logs.some((l) => /1 ledger row matched no skipped result/.test(l)), logs.join("\n"));
});

test("#1589: an over-long issue is cut like a reason: tag", async () => {
  const issue = `https://example.test/issues/77 ${"x".repeat(300)}`;
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue }]);
  const { payload } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  const tags = quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total"));
  assert.deepEqual(tags, ["quarantined", `quarantine:${issue.slice(0, 100)}`]);
});

test("#1589: a blank issue gets no quarantine:<issue> tag", async () => {
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: " \n " }]);
  const { payload } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), ["quarantined"]);
});

test("#1589: a numeric issue in a hand-edited ledger is still tagged", async () => {
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: 77 }]);
  const { payload } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), ["quarantined", "quarantine:77"]);
});

// #1323: a row with `unit` quarantines a Postman collection or Maestro flow.
// Their JUnit results carry the report's path as their file, so a unit row
// matches by title alone; and a unit parked in a quarantine folder never runs,
// so a unit row that matches nothing is "quarantined, not run", not unmatched.
test("#1323: a unit row tags a skip whose title ends with its test, in any file", async () => {
  const file = ledger([
    { test: "checkout total", file: "api/deferred/cart.postman_collection.json", kind: "skipped", issue: "#5", unit: "collection" },
  ]);
  const { payload, logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), ["quarantined", "quarantine:#5"]);
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/b.spec.ts > checkout total")), ["quarantined", "quarantine:#5"]);
  assert.deepEqual(quarantineTags(byTitle(payload, "adds")), []);
  assert.ok(!logs.some((l) => /matched no skipped result/.test(l)), logs.join("\n"));
});

/**
 * A ledger at `<repo>/.canary/quarantine.json` in a git checkout holding
 * `files`, as katana writes it; `git: false` leaves the `.git` out.
 */
function repoLedger(entries, files = [], { git = true } = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-repo-"));
  if (git) fs.mkdirSync(path.join(repo, ".git"));
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), "{}");
  }
  fs.mkdirSync(path.join(repo, ".canary"));
  const file = path.join(repo, ".canary", "quarantine.json");
  fs.writeFileSync(file, JSON.stringify({ schema_version: 2, entries }));
  return file;
}

const LOGIN = { test: "Login flow", file: "mobile/pending/login.yaml", kind: "skipped", unit: "flow" };
const VANISHED = { test: "vanished", file: "tests/a.spec.ts", kind: "skipped" };

test("#1323: a unit row that matches nothing is reported as quarantined, not run", async () => {
  const file = repoLedger([LOGIN, VANISHED], [LOGIN.file]);
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  const line = logs.join("\n");
  assert.match(line, /1 ledger row matched no skipped result: tests\/a\.spec\.ts › vanished/);
  assert.match(line, /1 unit quarantined, not run: mobile\/pending\/login\.yaml › Login flow/);
});

// D7 (security review): a unit row is "not run" only while its parked file is
// on disk, so a stale row whose file is gone stays visible as unmatched.
test("#1323 D7: a unit row whose file is gone stays unmatched", async () => {
  const file = repoLedger([LOGIN]);
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  const line = logs.join("\n");
  assert.match(line, /1 ledger row matched no skipped result: mobile\/pending\/login\.yaml › Login flow/);
  assert.doesNotMatch(line, /quarantined, not run/);
});

test("#1323 D7: a unit row whose file climbs out of the repo is never on disk", async () => {
  const file = repoLedger([{ ...LOGIN, file: "../outside.yaml" }]);
  const outside = path.join(path.dirname(file), "..", "..", "outside.yaml");
  fs.writeFileSync(outside, "appId: x\n");
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() }).finally(() => fs.rmSync(outside));
  assert.match(logs.join("\n"), /1 ledger row matched no skipped result: \.\.\/outside\.yaml › Login flow/);
});

test("#1323 D7: with no repo root to resolve, a unit row stays unmatched and says why", async () => {
  const file = repoLedger([LOGIN], [LOGIN.file], { git: false });
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  const line = logs.join("\n");
  assert.match(line, /1 ledger row matched no skipped result: mobile\/pending\/login\.yaml › Login flow/);
  assert.match(line, /no repository root \(a \.git\) above the ledger, so a unit row's file cannot be checked/);
  assert.doesNotMatch(line, /quarantined, not run/);
});

// D7: only `collection` and `flow` are units. A typo is an ordinary row: it
// needs its file to match, and lands in unmatched, never in "not run".
for (const unit of ["colection", ""]) {
  test(`#1323 D7: unit ${JSON.stringify(unit)} is not a unit: the file must match`, async () => {
    const row = { test: "checkout total", file: "api/deferred/cart.json", kind: "skipped", unit };
    const file = repoLedger([row], [row.file]);
    const { payload, logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
    assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), []);
    const line = logs.join("\n");
    assert.match(line, /1 ledger row matched no skipped result: api\/deferred\/cart\.json › checkout total/);
    assert.doesNotMatch(line, /quarantined, not run/);
  });
}

// D7: D4 matches a unit row by title in any file, so an over-broad name can tag
// many results. It still does, and the summary names the row and the count.
test("#1323 D7: a unit row that tags more than one result is reported as a wide match", async () => {
  const row = { test: "checkout total", file: "api/deferred/cart.postman_collection.json", kind: "skipped", unit: "collection" };
  const { logs } = await runReporter({ options: { quarantineLedger: repoLedger([row]) }, tests: skippedRun() });
  assert.match(
    logs.join("\n"),
    /1 unit row matched more than one result: api\/deferred\/cart\.postman_collection\.json › checkout total \(2 results\)/,
  );
});

test("#1323 D7: a unit row that tags one result is not a wide match", async () => {
  const row = { test: "cart > checkout total", file: "api/deferred/c.json", kind: "skipped", unit: "collection" };
  const { logs } = await runReporter({ options: { quarantineLedger: repoLedger([row]) }, tests: skippedRun() });
  assert.doesNotMatch(logs.join("\n"), /more than one result/);
});

// Review fix: a unit row that tags a result from a code test file (a .spec.ts,
// a test_*.py) was probably meant as an ordinary row. The tag stays; the
// summary names it as a suspect match, with the file.
test("#1323: a unit row matching a result in a code test file is a suspect match", async () => {
  const row = { test: "cart > checkout total", file: "api/deferred/c.json", kind: "skipped", unit: "collection" };
  const { payload, logs } = await runReporter({ options: { quarantineLedger: repoLedger([row]) }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "tests/a.spec.ts > cart > checkout total")), ["quarantined"]);
  assert.match(
    logs.join("\n"),
    /1 unit row matched a result in a code test file \(suspect\): api\/deferred\/c\.json › cart > checkout total in tests\/a\.spec\.ts/,
  );
});

test("#1323: a unit row matching a result from a JUnit report is not suspect", async () => {
  const row = { test: "checkout total", file: "api/deferred/c.json", kind: "skipped", unit: "collection" };
  const junit = fakeTest({ title: "checkout total", file: "reports/newman.xml", expectedStatus: "skipped" });
  const { logs } = await runReporter({ options: { quarantineLedger: repoLedger([row]) }, tests: [[junit, fakeResult("skipped")]] });
  assert.doesNotMatch(logs.join("\n"), /suspect/);
});

// Review fix: in a monorepo the ledger sits in a package, and katana writes a
// unit's `file` relative to that package, not to the checkout root.
test("#1323: a unit's file is found relative to the ledger's package first, then the checkout", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-mono-"));
  fs.mkdirSync(path.join(repo, ".git"));
  const pkg = path.join(repo, "packages", "api");
  const rows = [
    { ...LOGIN, test: "in package" },
    { ...LOGIN, test: "at root", file: "e2e/pending/root.yaml" },
  ];
  for (const abs of [path.join(pkg, LOGIN.file), path.join(repo, "e2e/pending/root.yaml")]) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, "appId: x\n");
  }
  fs.mkdirSync(path.join(pkg, ".canary"));
  const file = path.join(pkg, ".canary", "quarantine.json");
  fs.writeFileSync(file, JSON.stringify({ schema_version: 2, entries: rows }));
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  const line = logs.join("\n");
  assert.match(line, /2 units quarantined, not run: mobile\/pending\/login\.yaml › in package, e2e\/pending\/root\.yaml › at root/);
  assert.doesNotMatch(line, /matched no skipped result/);
});

test("#1323: a file whose name starts with `..` is inside the repo, not above it", async () => {
  const row = { ...LOGIN, file: "..fixtures/login.yaml" };
  const file = repoLedger([row], [row.file]);
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.match(logs.join("\n"), /1 unit quarantined, not run: \.\.fixtures\/login\.yaml › Login flow/);
});

test("#1323: an absolute unit file is never on disk, wherever it points", async () => {
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ingest-abs-")), "x.yaml");
  fs.writeFileSync(outside, "appId: x\n");
  const file = repoLedger([{ ...LOGIN, file: outside }]);
  const { logs } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.doesNotMatch(logs.join("\n"), /quarantined, not run/);
});

test("#1323: a unit row never matches a passed result", async () => {
  const file = ledger([{ test: "adds", file: "api/deferred/x.json", kind: "skipped", unit: "collection" }]);
  const { payload } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.deepEqual(quarantineTags(byTitle(payload, "adds")), []);
});

test("the catalog carries no quarantine tags: only results do", async () => {
  const file = ledger([{ test: "checkout total", file: "tests/a.spec.ts", kind: "skipped", issue: "#77" }]);
  const { payload } = await runReporter({ options: { quarantineLedger: file }, tests: skippedRun() });
  assert.ok(payload.collected.every((c) => quarantineTags(c).length === 0));
});

// #1588: which katana reader the compiled module loads. The built ingest
// directory is copied into a temp layout beside a stub `ledger.mjs` whose
// row's issue names the copy it came from. The stub is data-free: it reads
// its row from a sibling row.json, so no value is spliced into generated code.
const LEDGER_PARTS = ["agents", "skills", "claude-code", "canary-katana", "scripts", "ledger.mjs"];
const STUB_LEDGER =
  'import { readFileSync } from "node:fs";\n' +
  "export function load() {\n" +
  '  return { entries: [JSON.parse(readFileSync(new URL("./row.json", import.meta.url), "utf8"))] };\n' +
  "}\n";

function stubReader(root, who) {
  const file = path.join(root, ...LEDGER_PARTS);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const row = { test: "t", file: "a.spec.ts", kind: "skipped", issue: who };
  fs.writeFileSync(path.join(path.dirname(file), "row.json"), JSON.stringify(row));
  fs.writeFileSync(file, STUB_LEDGER);
}

async function readerUsed(pkg) {
  const reporters = path.join(pkg, "dist", "reporters");
  fs.cpSync(path.join(__dirname, "..", "..", "dist", "reporters"), reporters, { recursive: true });
  const file = path.join(pkg, "quarantine.json");
  fs.writeFileSync(file, "{}");
  const { quarantineResults } = require(path.join(reporters, "quarantine", "quarantine.js"));
  const skip = { full_title: "a.spec.ts > t", test_file: "a.spec.ts", status: "skipped", retries: 0, tags: [] };
  const { results } = await quarantineResults(file, [skip]);
  return results[0].tags.find((t) => t.startsWith("quarantine:"));
}

test("checkout: the repo's agents/skills wins over a stale staged npm/agents copy", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-checkout-"));
  fs.mkdirSync(path.join(repo, ".git"));
  stubReader(repo, "repo");
  stubReader(path.join(repo, "npm"), "staged");
  assert.equal(await readerUsed(path.join(repo, "npm")), "quarantine:repo");
});

test("published package: the bundled <pkg>/agents/skills is used", async () => {
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-published-"));
  fs.mkdirSync(path.join(consumer, ".git"));
  const pkg = path.join(consumer, "node_modules", "canary-test-cli");
  stubReader(pkg, "bundled");
  stubReader(path.dirname(pkg), "decoy"); // no `.git` beside it: not a checkout
  assert.equal(await readerUsed(pkg), "quarantine:bundled");
});
