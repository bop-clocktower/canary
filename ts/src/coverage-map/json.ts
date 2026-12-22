/**
 * The JSON-object guard every coverage-map reader shares (manifest, runs,
 * templates, OpenAPI). Kept here, not borrowed: the `isRecord` helpers in
 * analysis/ and guardian/ sit outside this layer's allowed dependencies
 * (core, util, history), and neither of those exports one.
 */

import { jsonErrorReason } from '../core/hardening/index.js';

/** A parsed JSON object, keys not yet checked. */
export type Obj = Record<string, unknown>;

/** True for a plain JSON object: not null, not an array, not a scalar. */
export const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Why a JSON or YAML spec did not parse, without quoting it (#2000, from
 * #2004): a parser's message repeats the input's own bytes, so only the kind
 * of failure and its position survive. YAML keeps js-yaml's line number.
 */
export function parseFailure(file: string, e: unknown): string {
  if (file.endsWith('.json')) return jsonErrorReason(e);
  const line = (e as { mark?: { line?: number } } | null)?.mark?.line;
  return `not valid YAML${typeof line === 'number' ? ` at line ${line + 1}` : ''}`;
}
