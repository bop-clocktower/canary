// Types of parse-args.mjs, apart from it because that file is near the perf
// file-length threshold.

export interface ValueFlag {
  key: string;
  type?: 'string' | 'int';
}

export interface Positionals {
  key: string;
  defaults?: string[];
}

/** What a skill CLI declares to createParser. */
export interface ParserSpec {
  /** Program name used in error output. */
  prog: string;
  /** '--json' -> 'json' */
  booleans?: Record<string, string>;
  values?: Record<string, ValueFlag>;
  /** Initial option values. */
  defaults?: Record<string, unknown>;
  /** Value flags that must be supplied. */
  required?: string[];
  /**
   * Declaring positionals also enables the `--` end-of-options terminator and
   * a lone `-`; a CLI that takes no paths gets neither, since there is nothing
   * for them to protect.
   */
  positionals?: Positionals | null;
}

export type Opts = Record<string, unknown>;

export interface Parsed {
  opts: Opts;
  positionals: string[];
  help: boolean;
  error: string | null;
}

/** A spec with every default filled in, and its null-prototype lookup maps. */
export interface Config extends Required<Omit<ParserSpec, 'prog'>> {
  BOOLEANS: Record<string, string>;
  VALUES: Record<string, ValueFlag>;
}

/** One parse in progress. */
export interface State extends Config {
  argv: string[];
  opts: Opts;
  found: string[];
  endOfOptions: boolean;
}

/** A failed step; the other outcomes say `error?: undefined`. */
export interface Failed {
  error: string;
}

/** One token's outcome: keep scanning after `consumed` more, or stop. */
export type Outcome =
  | { consumed: number; error?: undefined }
  | { consumed?: undefined; help: true; error?: undefined }
  | (Failed & { consumed?: undefined });
