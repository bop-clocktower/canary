/**
 * The ts/src hardening module's public surface (#1966): the ADR 0051 policy,
 * byte-identical to agents/skills/lib/hardening (held by the corpus test).
 * Keep these three signatures stable; other ts/src callers import them here.
 * The CLI's human-output wrappers (`text`, `block`, `runnerOutput`) live in
 * ./human.ts.
 */
export { md, plain } from './text.js';
export { visible } from './visible.js';
