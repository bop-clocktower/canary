/** `canary trace-outline`: a Playwright trace's last DOM, page text masked. */

import { readFileSync } from 'node:fs';

import { Command } from 'commander';

import { CliExitError, normalizeUsageExit } from '../cli-common.js';
import { EXIT_ABSTAINED } from '../core/gate-result.js';
import { text, visible } from '../core/hardening/human.js';
import { knownText, outline } from '../core/trace/outline.js';
import { lastSnapshots } from '../core/trace/snapshots.js';
import { readZipEntries } from '../core/trace/zip.js';

interface Deps {
  out(s: string): void;
  err(s: string): void;
}

const EXIT_HELP = `
Exit codes:
  0  outline printed
  2  the trace or a --known file could not be read
  3  abstained: the trace holds no DOM snapshot, so nothing was examined`;

function attempt<T>(deps: Deps, failure: string, run: () => T): T {
  try {
    return run();
  } catch {
    // The cause is not echoed: a parser error can quote what it was reading.
    deps.err(`trace-outline: ${text(failure)}`);
    throw new CliExitError(2);
  }
}

function traceOutlineCmd(deps: Deps, trace: string, files: string[]): void {
  const known = attempt(deps, 'cannot read a --known file', () =>
    knownText(files.map((f) => readFileSync(f, 'utf8'))),
  );
  const frames = attempt(deps, 'cannot read the trace archive', () =>
    lastSnapshots(
      readZipEntries(readFileSync(trace), (name) => name.endsWith('.trace')),
    ),
  );
  const result = outline(frames, known);
  if (result.elements === 0) {
    deps.err('trace-outline: abstained, no DOM snapshot in this trace');
    throw new CliExitError(EXIT_ABSTAINED);
  }
  const { elements, masked, shown, omitted } = result;
  deps.out(
    `${elements} element(s) in ${frames.length} frame(s); ` +
      `${masked} text value(s) masked, ${shown} shown from --known files`,
  );
  for (const line of result.lines) deps.out(visible(line, { quote: false }));
  if (omitted > 0) deps.out(`... ${omitted} more line(s) not shown`);
}

export function buildTraceOutlineCommand(deps: Deps): Command {
  return new Command('trace-outline')
    .description(
      'Outline the last DOM in a Playwright trace with page text masked.',
    )
    .argument('<trace>', 'Path to a Playwright trace.zip.')
    .option(
      '--known <files...>',
      'Source files whose literal text is safe to show.',
      [],
    )
    .addHelpText('after', EXIT_HELP)
    .exitOverride(normalizeUsageExit)
    .action((trace: string, opts: { known: string[] }) =>
      traceOutlineCmd(deps, trace, opts.known),
    );
}
