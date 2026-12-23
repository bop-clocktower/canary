'use strict';

/**
 * The `overlay add` consent gate for an overlay's `command-succeeds` doctor
 * checks (moved out of overlay-commands.ts for #1963).
 *
 * The list printed here is what the user says yes to, and every byte of it
 * comes from the overlay's own `.canary/doctor.json`. So each id and argv
 * element is shown with `visible` (quoted, every hidden character escaped),
 * and a manifest whose command holds a control or format character is refused
 * at load time (`commandProblem` in ./inert.ts): no consent is asked for, and
 * `canary doctor` reports the manifest instead of running anything from it.
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { loadManifest, type ManifestCheck } from './doctor-manifest.js';
import { argv, gitOutput, text, visible } from './inert.js';

/** Sink for command output — the write() slice of a WritableStream. */
interface Writer {
  write(chunk: string): void;
}

/**
 * The slice of overlay-commands' `GitRunner` this module needs. Structural, so
 * this module never imports overlay-commands (which imports it).
 */
type Git = (
  args: string[],
  opts?: { cwd?: string },
) => { status: number; stdout: string; stderr: string };

/** A full commit id as `git rev-parse` prints it (SHA-1 or SHA-256). */
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The clone's HEAD commit, which consent is bound to (#2029), or null with
 * git's own words when it cannot be read. A dir with no `.git` of its own is
 * unreadable rather than resolved against some enclosing repository.
 */
export function cloneHead(
  dir: string,
  git: Git,
): { commit: string | null; detail: string } {
  // A plain `/` (not node:path) keeps this module's imports, and its
  // coupling ratio, where they were; fs accepts it on every platform.
  if (!fs.existsSync(`${dir}/.git`)) {
    return { commit: null, detail: '' };
  }
  const r = git(['rev-parse', '--verify', 'HEAD'], { cwd: dir });
  const sha = r.stdout.trim();
  return r.status === 0 && FULL_SHA.test(sha)
    ? { commit: sha, detail: '' }
    : { commit: null, detail: gitOutput(r.stderr) };
}

/** A commit id as a message shows it: 12 characters, inert. */
const short = (commit: string): string => text(commit.slice(0, 12));

/**
 * What `overlay update` says when it moved an overlay whose commands were
 * approved off the approved commit, or '' when HEAD did not move.
 */
export function movedNotice(
  entry: { name: string; source: string },
  before: string,
  after: string | null,
): string {
  if (after === before) {
    return '';
  }
  const to = after === null ? 'a commit canary cannot read' : short(after);
  return (
    `overlay "${text(entry.name)}": moved from ${short(before)} to ${to}, so ` +
    "'canary doctor' skips its command checks until you approve them again: " +
    `run 'canary overlay add ${text(entry.source)}'.\n`
  );
}

/**
 * Why approved consent no longer covers the clone, when the commit is what
 * failed (#2029): HEAD moved, HEAD is unreadable, or the record predates
 * commit binding. Null otherwise — granted, declined, never asked, or an
 * argv change, which keep doctor's generic consent message.
 */
export function staleConsentReason(
  entry: {
    consent: boolean | null;
    consentCommandsHash: string | null;
    consentCommit: string | null;
  },
  liveHash: string | null,
  liveCommit: string | null,
): string | null {
  if (
    entry.consent !== true ||
    liveHash === null ||
    entry.consentCommandsHash !== liveHash ||
    (liveCommit !== null && entry.consentCommit === liveCommit)
  ) {
    return null;
  }
  if (liveCommit === null) {
    return "cannot verify the overlay's commit, so its commands are not run";
  }
  return entry.consentCommit === null
    ? 'these commands were approved before consent was tied to a commit, ' +
        'so they are asked for once more'
    : `the overlay moved from ${short(entry.consentCommit)} to ` +
        `${short(liveCommit)} since you approved its commands`;
}

/**
 * Stable fingerprint of a manifest's `command-succeeds` checks — the (id,
 * command) pairs, sorted by id. Returns null when there are no such checks
 * (nothing to gate). Consent is re-requested when this value changes.
 * It lives with the consent gate it keys, and `doctor` reads it from here.
 */
export function commandSucceedsHash(checks: ManifestCheck[]): string | null {
  const cmds = checks
    .filter((c) => c.type === 'command-succeeds')
    .map((c) => ({ id: c.id, command: c.command ?? [] }))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (cmds.length === 0) {
    return null;
  }
  return createHash('sha256').update(JSON.stringify(cmds)).digest('hex');
}

/** Default consent prompt: reads a line from the TTY; declines when non-interactive. */
export function defaultConfirm(question: string): boolean {
  if (!process.stdin.isTTY) {
    return false;
  }
  process.stdout.write(question);
  const buf = Buffer.alloc(256);
  try {
    const n = fs.readSync(0, buf, 0, buf.length, null);
    const answer = buf.toString('utf8', 0, n).trim().toLowerCase();
    return answer === 'y' || answer === 'yes';
  } catch {
    return false;
  }
}

/**
 * Consent for an overlay's `command-succeeds` doctor checks, collected at add
 * time. Overlays with no such checks (or a malformed manifest) record no
 * consent (`null`): there is nothing to gate, and a bad manifest surfaces
 * later in `doctor`; a malformed one is named here too, inert. Otherwise the
 * check list is printed and confirmed for the clone's current commit, which
 * is recorded with the answer (#2029). A clone whose HEAD cannot be read is
 * not asked at all: consent that cannot name a commit would never be honoured.
 */
export function collectConsent(
  dest: string,
  name: string,
  confirm: (question: string) => boolean,
  out: Writer,
  git: Git,
): {
  consent: boolean | null;
  consentCommandsHash: string | null;
  consentCommit: string | null;
} {
  const none = {
    consent: null,
    consentCommandsHash: null,
    consentCommit: null,
  };
  const load = loadManifest(dest);
  if (!load.ok) {
    out.write(
      `Overlay "${name}" ships a .canary/doctor.json that canary refuses, ` +
        `so 'canary doctor' will run none of its checks: ` +
        `${text(load.failure.remedy)}\n`,
    );
    return none;
  }
  const hash = commandSucceedsHash(load.checks);
  if (hash === null) {
    return none;
  }
  const cmds = load.checks.filter((c) => c.type === 'command-succeeds');
  const head = cloneHead(dest, git);
  const at = head.commit === null ? '' : ` at commit ${short(head.commit)}`;
  out.write(
    `Overlay "${name}" ships ${cmds.length} command check(s) that 'canary doctor' can run${at}:\n`,
  );
  for (const c of cmds) {
    out.write(`  - ${visible(c.id)}: ${argv(c.command ?? [])}\n`);
  }
  if (head.commit === null) {
    out.write(
      `Cannot verify the overlay's commit at ${text(dest)}, so consent is not ` +
        "asked for and 'canary doctor' will skip these command checks.\n" +
        head.detail,
    );
    return { consent: false, consentCommandsHash: hash, consentCommit: null };
  }
  out.write(
    'Consent covers these commands at this commit: once ' +
      "'canary overlay update' moves the overlay, it is asked for again.\n",
  );
  const granted = confirm(
    `Allow 'canary doctor' to run these commands for "${name}" at this commit? [y/N] `,
  );
  if (!granted) {
    out.write(
      "Declined — 'canary doctor' will skip these command checks. Run the same " +
        "'canary overlay add' again to change this; it re-asks consent and " +
        'never re-clones.\n',
    );
  }
  return {
    consent: granted,
    consentCommandsHash: hash,
    consentCommit: head.commit,
  };
}
