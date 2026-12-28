/** `history record --ran-against`: refuse a wrong label, say when one is lost. */
import pc from 'picocolors';

import { CliExitError, text } from '../../cli-common.js';
import {
  isRanAgainst,
  RAN_AGAINST,
  type RanAgainst,
} from '../../core/ran-against.js';
import type { HistoryDeps } from '../cli-deps.js';

/** The label, or exit 1 before anything is read or written. */
export function resolveLabel(
  label: string | undefined,
  deps: HistoryDeps,
): RanAgainst | undefined {
  if (label === undefined || isRanAgainst(label)) return label;
  deps.out(
    `${pc.red('Invalid --ran-against:')} '${text(label)}' is not one of ` +
      `${text(RAN_AGAINST.join(', '))}. Nothing was recorded.`,
  );
  throw new CliExitError(1);
}

interface Labelled {
  ran_against?: unknown;
}

/** The remote tables have no such column, as with `reporter_format`. */
export function noteUnkeptLabel(
  built: { run: Labelled; results: readonly Labelled[] },
  deps: HistoryDeps,
): void {
  const rows = [built.run, ...built.results];
  if (rows.every((r) => r.ran_against === undefined)) return;
  deps.err(
    `note: what this ran against was not kept; the remote store has no ` +
      `column for it.`,
  );
}
