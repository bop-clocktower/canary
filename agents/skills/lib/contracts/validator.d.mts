// Types the contract validator's own modules share. The records a document is
// made of are in records.d.mts.

/** A parsed JSON object nobody has vouched for: every field is `unknown`. */
export type Rec = Record<string, unknown>;

/** One schema node. Its keywords are checked by schema-problems.mjs. */
export type Schema = Record<string, unknown>;

/** An error or a warning; the document root's path is `$`. */
export interface Problem {
  path: string;
  message: string;
}

/** What checkValue carries: `$id` -> schema, the `$id` refs resolve against. */
export interface Ctx {
  registry: Record<string, unknown>;
  base: string;
  errors: Problem[];
}

/** One cross-field rule of a record. */
export type Rule = (record: Rec, prefix: string) => Problem[];

/** The layer a document claims, or the error that refuses the claim. */
export type Claim =
  { layer: string; error?: undefined } | { layer?: undefined; error: Problem };

export interface Verdict {
  valid: boolean;
  contract: string | null;
  checked: number;
  errors: Problem[];
  warnings: Problem[];
}

/** A `$ref` seen while walking, and the node that holds it. */
export interface Ref {
  ref: string;
  where: string;
  node: Schema;
  base: string;
}

/** What walkSchema carries through one schema file. */
export interface Walk {
  problems: string[];
  registry: Record<string, unknown>;
  nodes: Set<unknown>;
  refs: Ref[];
  base: string;
}

/** A Walk at one schema node. */
export interface Here extends Walk {
  at: { node: Schema; base: string };
}
