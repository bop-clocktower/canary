/**
 * Stand-in notifiers for tests that run `hooks/canary-deep-siren.sh`.
 *
 * The siren posts a macOS banner with `terminal-notifier` or `osascript`, and
 * `/usr/bin/osascript` is on every test PATH. Without these stubs, each local
 * test run posted a real "Canary deep siren" banner built from fixture data,
 * which reads exactly like a real finding.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NOTIFIERS = ['osascript', 'terminal-notifier'];

/**
 * Writes the stubs under `dir` and returns the PATH entry to put first, plus a
 * reader for what the siren tried to post. Each stub logs its name and args.
 */
export function stubNotifiers(dir: string): {
  bin: string;
  posted: () => string;
} {
  const bin = join(dir, 'notifier-bin');
  const log = join(dir, 'notifier.log');
  mkdirSync(bin, { recursive: true });
  for (const name of NOTIFIERS) {
    writeFileSync(
      join(bin, name),
      `#!/bin/sh\nprintf '%s %s\\n' ${name} "$*" >> '${log}'\n`,
      { mode: 0o755 },
    );
  }
  return {
    bin,
    posted: () => (existsSync(log) ? readFileSync(log, 'utf-8') : ''),
  };
}
