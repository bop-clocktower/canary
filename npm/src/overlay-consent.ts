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
import { argv, text, visible } from './inert.js';

/** Sink for command output — the write() slice of a WritableStream. */
interface Writer {
  write(chunk: string): void;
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
 * check list is printed and confirmed.
 */
export function collectConsent(
  dest: string,
  name: string,
  confirm: (question: string) => boolean,
  out: Writer,
): { consent: boolean | null; consentCommandsHash: string | null } {
  const load = loadManifest(dest);
  if (!load.ok) {
    out.write(
      `Overlay "${name}" ships a .canary/doctor.json that canary refuses, ` +
        `so 'canary doctor' will run none of its checks: ` +
        `${text(load.failure.remedy)}\n`,
    );
    return { consent: null, consentCommandsHash: null };
  }
  const hash = commandSucceedsHash(load.checks);
  if (hash === null) {
    return { consent: null, consentCommandsHash: null };
  }
  const cmds = load.checks.filter((c) => c.type === 'command-succeeds');
  out.write(
    `Overlay "${name}" ships ${cmds.length} command check(s) that 'canary doctor' can run:\n`,
  );
  for (const c of cmds) {
    out.write(`  - ${visible(c.id)}: ${argv(c.command ?? [])}\n`);
  }
  const granted = confirm(
    `Allow 'canary doctor' to run these commands for "${name}"? [y/N] `,
  );
  if (!granted) {
    out.write(
      "Declined — 'canary doctor' will skip these command checks. Run the same " +
        "'canary overlay add' again to change this; it re-asks consent and " +
        'never re-clones.\n',
    );
  }
  return { consent: granted, consentCommandsHash: hash };
}
