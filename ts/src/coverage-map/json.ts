/**
 * The JSON-object guard every coverage-map reader shares (manifest, runs,
 * templates, OpenAPI). Kept here, not borrowed: the `isRecord` helpers in
 * analysis/ and guardian/ sit outside this layer's allowed dependencies
 * (core, util), and neither of those exports one.
 */

/** A parsed JSON object, keys not yet checked. */
export type Obj = Record<string, unknown>;

/** True for a plain JSON object: not null, not an array, not a scalar. */
export const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
