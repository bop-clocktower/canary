/**
 * Turn assembled facts into the command's output (#593): fold in skill
 * judgment, pick Markdown or JSON, and deliver to stdout or a PR comment.
 *
 * Kept apart from `briefing-cli.ts`, which owns diff scoping and abstention,
 * so neither module crosses the perf size and import-count thresholds. Every
 * path here ends in exit 0: bad judgment and a failed comment both degrade to
 * printing the charter, because a charter is advisory and never a gate.
 *
 * It takes a narrow {@link CharterSink} rather than all of `MainDeps`: this
 * module needs four seams, and depending on only those keeps it decoupled.
 */
import { readFileSync } from 'node:fs';

import { jsonIndent2 } from '../cli-common.js';
import { block, text } from '../core/hardening/human.js';
import { renderCharter } from './charter.js';
// Briefing honors guardian's sticky identity (#1678): the same token posts both
// comments, so it reads guardian's variables through guardian's one definition.
import { identityFromEnv } from '../guardian/cli.js';
import { commentClientFor, postCharter, warningLine } from './comment.js';
import {
  type JudgmentResult,
  applyJudgment,
  parseJudgment,
} from './judgment.js';

type BriefingFacts = Parameters<typeof renderCharter>[0];

/** The slice of `MainDeps` delivery uses; `MainDeps` satisfies it. */
interface CharterSink {
  out(s: string): void;
  err(s: string): void;
  env: NodeJS.ProcessEnv;
  buildCommentClient?: Parameters<typeof commentClientFor>[1];
}

interface EmitOpts {
  json?: boolean;
  judgment?: string;
  comment?: boolean;
}

/** Read skill judgment; any problem degrades to a facts-only charter, never exit 1. */
function loadJudgment(
  path: string | undefined,
  facts: BriefingFacts,
  sink: CharterSink,
): JudgmentResult | undefined {
  if (path === undefined) return undefined;
  let raw: string;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (e) {
    sink.err(
      `WARNING: judgment ignored: '${text(path)}' could not be read (${text((e as Error).message)})`,
    );
    return undefined;
  }
  const parsed = parseJudgment(raw);
  if (typeof parsed === 'string') {
    sink.err(`WARNING: judgment ignored: ${text(parsed)}`);
    return undefined;
  }
  return applyJudgment(parsed, facts.units);
}

/** `--comment`: post, else print with a note or ::warning:: (never exit 1). */
async function deliverComment(
  charter: string,
  fallback: string,
  sink: CharterSink,
): Promise<void> {
  const client = commentClientFor(sink.env, sink.buildCommentClient);
  if (client === null) {
    sink.err('canary briefing: no PR context; charter printed to stdout');
    sink.out(block(fallback));
    return;
  }
  const result = await postCharter(client, charter, identityFromEnv(sink.env));
  if (result.kind === 'posted') {
    sink.out(
      `Charter posted as a PR comment (${text(result.action)}, id ${result.commentId}).`,
    );
    if (result.notice) sink.err(warningLine(result.notice));
    return;
  }
  sink.out(block(fallback));
  sink.out(warningLine(result.notice));
}

/** Write the charter (or its JSON) for `facts`, honouring the output flags. */
export async function emitCharter(
  facts: BriefingFacts,
  opts: EmitOpts,
  sink: CharterSink,
): Promise<void> {
  const judgment = loadJudgment(opts.judgment, facts, sink);
  const output =
    opts.json === true
      ? jsonIndent2(judgment === undefined ? facts : { ...facts, judgment })
      : renderCharter(facts, judgment);
  if (opts.comment === true) {
    // The comment is always the Markdown charter; `output` is the fallback.
    await deliverComment(renderCharter(facts, judgment), output, sink);
    return;
  }
  sink.out(block(output));
}
