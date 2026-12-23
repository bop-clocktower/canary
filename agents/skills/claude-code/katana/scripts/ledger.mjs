// ledger -- the quarantine record for tests that are out of the suite.
//
// Every captured deletion is written with its provenance (who, when, what
// commit, why) so a test that vanishes leaves a trail instead of a silent gap.
// The ledger is de-duplicated: re-running the capture on the same change adds
// nothing, and a batch of new entries is sorted for a stable on-disk order.
//
// SCHEMA v2 (#771) adds the WHY a row is out, alongside the provenance of how it
// left: `cause`, `issue`, `expiry`. Two fields deserve their separation --
// `reason` is DERIVED (the commit subject, "what change did this"), `cause` is
// ASSERTED (a judgement someone made, "why is it out"). Collapsing them would
// dress an auto-derived string up as a claim a person stands behind.
//
// v2 also makes the ledger no longer purely append-only, for one narrow case
// documented at `appendEntries`: a row that states a cause SUPERSEDES a causeless
// row for the same (test, file). See the comment there for why leaving both is
// worse than replacing one.

import fs from 'node:fs';
import path from 'node:path';

import {
  physicalWithin,
  writeFileNoFollow,
} from '../../../lib/hardening/paths.mjs';

export const SCHEMA_VERSION = 2;

// The fields, in the order they define a row's identity for de-duplication.
const FIELDS = [
  'test',
  'file',
  'kind',
  'marker',
  'commit',
  'author',
  'date',
  'reason',
  'cause',
  'issue',
  'expiry',
];

/**
 * Why a test is out of the suite. The middle values (product-defect,
 * blocked-data, pending-feature) are the ones where the TEST IS CORRECT and
 * someone else owns the fix -- a product defect, missing test data, or a
 * feature that has not shipped (or is flag-disabled). A producer must
 * require an `issue` for them: an untracked "the product is broken" or "the
 * feature isn't built" note decays into an unexplained skip within a
 * release. Release rule for every cause: remove the row when the test
 * passes live, not when the ticket closes (#1330).
 *
 * `env-gated` is the one cause where nothing is wrong: the test skips itself
 * in this run because something it needs is absent (a native library, an
 * opt-in flag), and it runs for real somewhere else (a nightly job, a
 * dedicated runner). Nobody owns a fix, so it needs no `issue`; a producer
 * may still put where the test really runs there (a workflow path). Before
 * this cause, producers either left such skips unledgered (so dashboards
 * escalated them as "coverage switched off") or filed them under a cause with
 * a release trigger that never comes.
 *
 * manhunter mirrors CAUSES_REQUIRING_ISSUE in
 * ts/src/analysis/manhunter/ledger.ts; the parity test
 * ts/test/manhunter-ledger-cause-parity.test.ts fails if they disagree.
 */
export const CAUSES = [
  'flaky',
  'product-defect',
  'blocked-data',
  'pending-feature',
  'obsolete',
  'env-gated',
];

/** Causes for which a row without an `issue` is not a real record. */
export const CAUSES_REQUIRING_ISSUE = [
  'product-defect',
  'blocked-data',
  'pending-feature',
];

/**
 * What a row quarantines when it is not a test in a test file (#1323): a
 * Postman `collection` or a Maestro or data-driven `flow`. `test` then holds
 * the unit's name, so every reader keyed on (test, file) works unchanged.
 *
 * `unit` is OPTIONAL, unlike the FIELDS above: a row is written with it only
 * when it has one. Filling `unit: ''` into every row would rewrite every
 * existing ledger on its next append -- a whole-file diff that hides a real
 * loss (#1569) -- and claim a schema change v2 readers never asked for.
 */
const UNITS = ['collection', 'flow'];

/**
 * Whether a row quarantines a unit. Only the two kinds count (D7): a row with
 * any other `unit` (a typo, '') is an ordinary test row to every reader. Its
 * field is still kept on disk as written -- dropping it would be a loss (#1569).
 */
export const isUnit = (row) => UNITS.includes(row?.unit);

/**
 * @typedef {{test: string, file: string, kind: string, marker: string,
 *            commit: string, author: string, date: string, reason: string,
 *            cause: string, issue: string, expiry: string,
 *            unit?: string}} LedgerRow
 */

/** Normalize an entry-like object into a row with the canonical field order. */
export function LedgerEntry(fields) {
  const row = {};
  for (const f of FIELDS) row[f] = fields[f] ?? '';
  if (fields.unit) row.unit = fields.unit;
  // v1 wrote the tracker link as `ticket` (#781). It is the same fact under a
  // different name, so it migrates onto `issue` rather than being dropped or
  // kept alongside -- two fields answering "what is this waiting on" is how a
  // consumer ends up reading the empty one. `Ticket:` survives as the name of
  // the COMMIT TRAILER that populates it, which is a mechanism, not a schema.
  if (!row.issue && typeof fields.ticket === 'string')
    row.issue = fields.ticket;
  return row;
}

/**
 * Normalize a row READ FROM DISK: the canonical fields are guaranteed present,
 * but everything else about the row is left as it was written (#1569).
 *
 * Unlike `LedgerEntry`, which builds a row katana is about to create, this
 * keeps fields outside the schema (a consumer's `scope`, say) and the row's own
 * key order. Dropping them would be the silent loss the append-only ledger
 * exists to prevent, and re-ordering them would turn every append into a
 * whole-file diff that hides such a loss from review. The one rewrite kept is
 * the v1 `ticket` -> `issue` migration, which renames a known field.
 */
function normalizeLoaded(fields) {
  const row = { ...fields };
  for (const f of FIELDS) row[f] = row[f] ?? '';
  if ('ticket' in row) {
    if (!row.issue && typeof row.ticket === 'string') row.issue = row.ticket;
    delete row.ticket;
  }
  return row;
}

const DEFAULT_INDENT = 2;

/**
 * The indentation an existing ledger is written with, so a rewrite keeps it:
 * the leading whitespace of the first indented line. A missing, empty, or
 * single-line file has none to keep, and gets the default.
 */
function detectIndent(filePath) {
  if (!fs.existsSync(filePath)) return DEFAULT_INDENT;
  const m = /\n([ \t]+)\S/.exec(fs.readFileSync(filePath, 'utf8'));
  return m ? m[1] : DEFAULT_INDENT;
}

// The subset that defines a row's IDENTITY for de-duplication.
//
// `issue` and `expiry` are excluded, for the reason #781 excluded `ticket`:
// identity is what happened -- which test, in which file, muted how, by which
// commit and why -- and a tracker link is an attribute of that event rather
// than part of it. Including them would also break the append-only guarantee
// across this schema change, since rows written before the fields existed key
// as `''` and the same capture re-run with an issue present would hash
// differently and append a duplicate of a row already on disk.
//
// `cause` IS identity, and deliberately so: `appendEntries` decides supersede
// on whether a row states one, so a caused and a causeless row for the same
// test must remain distinguishable here for that decision to have anything to
// act on.
//
// `unit` is identity too (#1323): what kind of thing is out. A row without one
// keys it as '', on disk and in a new batch alike, so no existing row re-keys.
const IDENTITY_FIELDS = [
  ...FIELDS.filter((f) => f !== 'issue' && f !== 'expiry'),
  'unit',
];

const key = (row) => IDENTITY_FIELDS.map((f) => row[f] ?? '').join('\u0000');

/** The (test, file) pair a supersede decision is made on. */
const pair = (row) => `${row.test ?? ''}\u0000${row.file ?? ''}`;

/**
 * Load the ledger document, or an empty one when the file is absent.
 * Throws on unparseable JSON or a non-object top level -- a corrupt ledger is a
 * hard error the caller must surface, not silently overwrite.
 *
 * Every row is normalized through `normalizeLoaded`, so a v1 file read here
 * comes back with the v2 fields present and empty -- and with any field outside
 * the schema passed through untouched (#1569). That is what makes writing
 * `schema_version: 2` honest: the version claims "these rows have these fields",
 * and after normalization they do. Stamping the version over un-migrated rows
 * would make it a promise the file does not keep.
 * @returns {{schema_version: number, entries: LedgerRow[]}}
 */
export function load(filePath) {
  if (!fs.existsSync(filePath)) {
    return { schema_version: SCHEMA_VERSION, entries: [] };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (exc) {
    throw new Error(`ledger is not valid JSON: ${filePath}: ${exc.message}`);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`ledger top level must be an object: ${filePath}`);
  }
  if (!('schema_version' in data)) data.schema_version = SCHEMA_VERSION;
  if (!('entries' in data)) data.entries = [];
  if (!Array.isArray(data.entries)) {
    throw new Error(`ledger entries must be an array: ${filePath}`);
  }
  data.entries = data.entries.map((e) => normalizeLoaded(e));
  return data;
}

/**
 * The physical path of the ledger at `filePath`, for a ledger that belongs to
 * the repository at `root`. Throws when the path reaches a symlink that sits
 * inside `root` (CWE-59): the checked-out branch decides what is a link there,
 * so a committed `.canary` link, a dangling ledger link, or a `link/..` in the
 * path would point the write at a file the operator never named. A link outside
 * `root` is the operator's own and is followed. Read and write the returned
 * path, so the path that was checked is the path that is used.
 */
export function resolveLedger(root, filePath) {
  const { path: physical, link } = physicalWithin(root, filePath);
  if (link)
    throw new Error(
      `ledger path is or passes through a symlink inside the repository (${link}); refusing to read or write it: ${filePath}`,
    );
  return physical;
}

/**
 * Append `entries` to the ledger at `filePath` and persist it. With `root`,
 * the path is first held to `resolveLedger`; every writer of an in-repo
 * ledger (katana run and --check, unquarantine quarantine and migrate) passes
 * it. New entries are
 * sorted by (file, test) and de-duplicated against the batch and disk.
 *
 * ONE ROW PER (test, file) MAY STATE A CAUSE, and a caused row wins:
 *
 *   - a new row WITH a cause replaces a causeless row for the same pair
 *   - a new row WITHOUT a cause is dropped when a caused row already exists
 *
 * Without this, katana recording `{kind: 'skipped', cause: ''}` and a quarantine
 * writer recording `{kind: 'skipped', cause: 'product-defect', issue: '#123'}`
 * differ in `key()` and BOTH persist. A consumer that fails on an unlinked
 * quarantine (canary-ci-ready does) then fails on the causeless row while the
 * linked row sits beside it -- the ledger contradicting itself about one test.
 *
 * History is not lost to this: rows that differ in cause-bearing state are the
 * only ones that collapse. Two caused rows, or two causeless rows, keep the
 * full-field identity and both remain.
 */
export function appendEntries(givenPath, entries, { root } = {}) {
  const filePath = root ? resolveLedger(root, givenPath) : givenPath;
  const indent = detectIndent(filePath);
  const doc = load(filePath);
  const existing = doc.entries;
  const seen = new Set(existing.map(key));
  const causedPairs = new Set(existing.filter((r) => r.cause).map(pair));

  const newRows = entries
    .map((e) => LedgerEntry(e))
    .sort(
      (a, b) => a.file.localeCompare(b.file) || a.test.localeCompare(b.test),
    );

  for (const row of newRows) {
    const k = key(row);
    if (seen.has(k)) continue;
    const p = pair(row);

    if (row.cause) {
      // Supersede: drop any causeless row for this pair, then take its place.
      for (let i = existing.length - 1; i >= 0; i--) {
        if (!existing[i].cause && pair(existing[i]) === p) {
          seen.delete(key(existing[i]));
          existing.splice(i, 1);
        }
      }
      causedPairs.add(p);
    } else if (causedPairs.has(p)) {
      // A causeless row must never sit next to a caused one for the same test.
      continue;
    }

    seen.add(k);
    existing.push(row);
  }

  doc.schema_version = SCHEMA_VERSION;
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  // Never through a link at the file itself (CWE-59): a dangling one would
  // create the file it names, a live one rewrite it.
  writeFileNoFollow(filePath, `${JSON.stringify(doc, null, indent)}\n`);
  return doc;
}
