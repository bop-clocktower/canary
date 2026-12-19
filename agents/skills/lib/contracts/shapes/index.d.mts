// Types of `canary-test-cli/project-shapes`. The records follow the published
// JSON schemas (run.v1, site.v1), which are the contract; they are loose here
// so a reader can type them its own way.

/** Every shape's name, in a stable order. */
export const SHAPE_NAMES: string[];

export interface ProjectShape {
  name: string;
  /** What is different about this project. */
  about: string;
  /** canary.run/1 records, each with every per-test result. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  runs: any[];
  /** The canary.site/1 feed canary-starling would compose from them. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  site: any;
}

/**
 * One made-up project.
 * @param name one of SHAPE_NAMES; throws on any other
 * @param options.now the clock its dates are relative to, in milliseconds
 */
export function projectShape(
  name: string,
  options?: { now?: number },
): ProjectShape;
