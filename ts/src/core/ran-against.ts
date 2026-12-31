/**
 * What a result ran against: a claim by the team, which canary can only
 * lower (ADR 0057). Ordered strongest first, and the weaker of two wins.
 * `npm/src/reporters/ingest/entry/ran-against.ts` holds a copy of the list;
 * the npm package cannot import the engine, so a test holds them equal.
 */
export const RAN_AGAINST = ['live', 'fake-backend', 'mocked'] as const;
export type RanAgainst = (typeof RAN_AGAINST)[number];

export const isRanAgainst = (v: unknown): v is RanAgainst =>
  (RAN_AGAINST as readonly unknown[]).includes(v);

export const weakerOf = (a: RanAgainst, b: RanAgainst): RanAgainst =>
  RAN_AGAINST.indexOf(a) >= RAN_AGAINST.indexOf(b) ? a : b;

/** Neither field: nobody said. `badLabel`: somebody said something else. */
export interface LabelRead {
  ranAgainst?: RanAgainst;
  badLabel?: true;
}

/**
 * A result's label from its run's and its own. A stored `null` on the test
 * means its label was not valid, so it never falls back to the run's.
 */
export function labelOf(run: unknown, own: unknown): LabelRead {
  if (own === null) return { badLabel: true };
  const said = [run, own].filter((v) => v !== undefined && v !== null);
  if (said.length === 0) return {};
  if (!said.every(isRanAgainst)) return { badLabel: true };
  return { ranAgainst: said.reduce(weakerOf) };
}

/** One test's annotations as one label: undefined unsaid, null not valid. */
export function ownLabel(
  values: readonly unknown[],
): RanAgainst | null | undefined {
  if (values.length === 0) return undefined;
  return values.every(isRanAgainst) ? values.reduce(weakerOf) : null;
}
