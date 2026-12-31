/**
 * The ts/src hardening module's public surface (#1966): the ADR 0051 policy,
 * byte-identical to agents/skills/lib/hardening (held by the corpus test).
 * Keep these signatures stable; other ts/src callers import them here.
 * The CLI's human-output wrappers (`text`, `block`, `runnerOutput`) live in
 * ./human.ts. The content-free error reasons (#2004) twin errors.mjs.
 * `ensureAscii` is the JSON half of `splitLineCommands`, for a file or log.
 */
export { ensureAscii } from '../../util/ensure-ascii.js';
export { jsonErrorReason, systemErrorReason } from './errors.js';
export {
  logLine,
  md,
  plain,
  splitCommands,
  splitLineCommands,
} from './text.js';
export { visible } from './visible.js';
