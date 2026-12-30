#!/usr/bin/env node
// The only sanctioned way to run `harness roadmap sync` in this repo (#595).
//
// Always appends `--no-state-change`. That flag is upstream's CI-safe mode:
// planning fields and labels converge, but no issue's open/closed state is
// patched. Without it, `statusMap` maps a roadmap row of `done` to a CLOSED
// issue — so a hand-edited row that drifts ahead of reality acquires the
// authority to close someone's open bug, and `reverseStatusMap` reopens one in
// the other direction. Closure belongs to the PR-merge auto-done path, which is
// tied to work actually landing.
//
// The requirement is enforced, not remembered: ts/test/roadmap-sync-guard.test.ts
// fails on any executable surface that invokes the command without the flag.
//
// Everything else passes through, so `--json` and `--no-create` work as
// documented upstream. `--apply` additionally requires
// `--i-know-this-rewrites-bodies`, because a patch replaces issue bodies and
// upstream offers no way to turn that off (see below).
//
//   node scripts/roadmap-sync.mjs                  # dry run (the default)
//   node scripts/roadmap-sync.mjs --apply --i-know-this-rewrites-bodies
//
// Exit codes are forwarded unchanged, including 3 = ZERO DENOMINATOR (examined
// nothing — an abstention, never a pass). Refusing `--apply` exits 2.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REQUIRED_FLAG = '--no-state-change';
const OVERRIDE_FLAG = '--i-know-this-rewrites-bodies';
const passthrough = process.argv.slice(2);

/**
 * How many roadmap rows carry an `External-ID`, i.e. how many issue bodies a
 * bare `--apply` would overwrite. Phrased for the refusal message, so an
 * unreadable roadmap degrades to saying so rather than to a confident number.
 */
function linkedRowCount() {
  try {
    const roadmap = readFileSync(
      new URL('../docs/roadmap.md', import.meta.url),
      'utf8',
    );
    // Match the VALUE, not just the prefix. Harness's serializer emits the
    // field unconditionally and writes an em-dash placeholder when a row has
    // no tracker link, so a prefix match would count `- **External-ID:** —`
    // as linked and overstate the blast radius after any regen/unshard.
    const linked = roadmap.match(/^- \*\*External-ID:\*\* (?!—\s*$)\S/gm) ?? [];
    return linked.length > 0 ? String(linked.length) : null;
  } catch {
    return null;
  }
}

/** The refusal's two count phrases, degrading together when the file is unreadable. */
function blastRadius() {
  const n = linkedRowCount();
  if (n === null) {
    return {
      linked: 'An unknown number of rows are',
      bodies: 'an unknown number of hand-written bodies',
    };
  }
  // Pluralize: "1 rows are linked" reads like a bug in the safety message,
  // which is the last place a reader should be doubting the tooling.
  const plural = n === '1' ? '' : 's';
  return {
    linked: `${n} row${plural} ${n === '1' ? 'is' : 'are'}`,
    bodies: `${n} hand-written bod${n === '1' ? 'y' : 'ies'}`,
  };
}

// Computed once: the refusal message interpolates both phrases, and calling
// blastRadius() per phrase re-read and re-scanned the roadmap, which could
// also mix a concrete count with "an unknown number" if the file changed
// between the two reads.
const BLAST_RADIUS = blastRadius();

// The create hazard is gone — every row carries an External-ID as of #601-#619,
// so `--apply` files nothing new. What remains is worse and has no upstream
// flag: updateTicket sets `patch.body` from the row's Summary, so a patch
// REPLACES an issue's body with one roadmap paragraph. Every linked row is one
// issue body flattened — the evidence in #486, the design notes in #591-#594,
// the provenance in #601-#619. `--no-state-change` covers open/closed only,
// and there is no `--no-patch`.
//
// The count is READ FROM THE FILE, never restated here. It was hard-coded at
// "38" until #628 added seven rows, at which point the refusal spent a while
// understating its own blast radius by seven people's writing — a safety
// message that is quietly wrong is worse than a vague one. If the roadmap
// cannot be read, the message says so rather than printing a confident zero.
//
// A warning was not enough: a warning that scrolls past is indistinguishable
// from one nobody read, and the loss here is other people's writing. So
// `--apply` is gated behind a flag that cannot be typed by accident. It is a
// speed bump, not a prohibition — pushing the roadmap over the tracker is a
// legitimate thing to decide, once it is decided rather than defaulted into.
if (passthrough.includes('--apply') && !passthrough.includes(OVERRIDE_FLAG)) {
  console.error(
    `x Refusing --apply without ${OVERRIDE_FLAG}.\n` +
      '\n' +
      '  --apply patches every linked issue, and a patch REPLACES the issue\n' +
      `  body with the roadmap row summary. ${BLAST_RADIUS.linked} linked, so\n` +
      `  this would overwrite ${BLAST_RADIUS.bodies}\n` +
      '  (#486, #591-#594, #601-#619).\n' +
      '  Upstream has no flag to disable the body push.\n' +
      '\n' +
      `  If the roadmap really should win, re-run with ${OVERRIDE_FLAG}.\n` +
      '  See bop-clocktower/canary#595.',
  );
  process.exit(2);
}

// Stripped, not forwarded — upstream would reject an unknown option.
const forwarded = passthrough.filter((arg) => arg !== OVERRIDE_FLAG);

// Denominator preflight (#595). Sync filters the tracker by label and reports
// how many tickets that left it — the original bug was that number being 2 of
// 30 and nobody reading it. The check fails loudly instead, so a label filter
// that has gone structurally blind cannot be discovered by its consequences.
//
// Skipped only under HARNESS_BIN, which is the offline contract-test stub hook
// and already implies a trusted, non-production invocation. The skip is
// announced rather than silent — an unmentioned skip is the bug class itself.
// The check has its own contract tests in ts/test/roadmap-denominator.test.ts.
if (process.env.HARNESS_BIN) {
  console.error('i denominator preflight skipped: HARNESS_BIN stub mode');
} else {
  const preflight = spawnSync(
    process.execPath,
    // fileURLToPath, not URL.pathname: pathname percent-encodes, so a repo
    // checked out under a path with a space would spawn a file that isn't there.
    [fileURLToPath(new URL('roadmap-denominator-check.mjs', import.meta.url))],
    { stdio: 'inherit' },
  );
  if (preflight.status !== 0) {
    console.error('x refusing to run sync against an unverified tracker view.');
    process.exit(preflight.status ?? 2);
  }
}

// Appending REQUIRED_FLAG unconditionally is safe: it is idempotent, and
// commander offers no inverse that could turn state-change back on.
const args = ['roadmap', 'sync', REQUIRED_FLAG, ...forwarded];

// The installed CLI, as the other harness scripts here run it. Never a bare
// `npx harness`: that name belongs to an unrelated npm package, which npx would
// fetch and run with this environment's token (#1948). HARNESS_BIN lets the
// contract tests drive a stub offline.
const bin = process.env.HARNESS_BIN || 'harness';
const result = spawnSync(bin, args, { stdio: 'inherit' });

if (result.error) {
  // The code, not the message: that one quotes HARNESS_BIN, and a name in it
  // could open a CI command (#2129).
  const from = process.env.HARNESS_BIN ? ' (from HARNESS_BIN)' : '';
  console.error(`x failed to run harness${from}: ${result.error.code}`);
  if (result.error.code === 'ENOENT') {
    console.error('  Install it with: npm install -g @harness-engineering/cli');
  }
  process.exit(2);
}

// A signal death has no exit code; report it as an error rather than as 0.
if (result.status === null) {
  console.error(`x harness terminated by signal ${result.signal}`);
  process.exit(2);
}

process.exit(result.status);
