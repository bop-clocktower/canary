// Ingest reporter: what a run and each test ran against. It goes in the run
// file only, so it is kept beside the payload and never in it. The list is a
// copy of ts/src/core/ran-against.ts; ts/test/ran-against.test.ts holds them
// equal.
import { redactTitle } from "../redact.js";

const RAN_AGAINST = ["live", "fake-backend", "mocked"] as const;
export type RanAgainst = (typeof RAN_AGAINST)[number];

const isRanAgainst = (v: unknown): v is RanAgainst => (RAN_AGAINST as readonly unknown[]).includes(v);

/** The run's label. One that is not valid warns and is left out. */
export function resolveRanAgainst(raw: string | undefined, warnings: string[]): RanAgainst | undefined {
  if (raw === undefined || isRanAgainst(raw)) return raw;
  warnings.push(`ranAgainst must be one of ${RAN_AGAINST.join(", ")} (got "${raw}"); leaving it out.`);
  return undefined;
}

/** undefined: the test said nothing. null: its label was not valid. */
type Own = RanAgainst | null | undefined;

const weakerOf = (a: RanAgainst, b: RanAgainst): RanAgainst =>
  RAN_AGAINST.indexOf(a) >= RAN_AGAINST.indexOf(b) ? a : b;

function ownLabel(annotations: ReadonlyArray<{ type: string; description?: string }>): Own {
  const said = annotations.filter((a) => a.type === "ran-against").map((a) => a.description);
  if (said.length === 0) return undefined;
  return said.every(isRanAgainst) ? said.reduce(weakerOf) : null;
}

/** Two rows with one title. With no run label, one unsaid makes both unknown. */
function mergeOwn(a: Own, b: Own, run: RanAgainst | undefined): Own {
  if (a === null || b === null) return null;
  if (a === b) return a;
  const [x, y] = [a ?? run, b ?? run];
  return x === undefined || y === undefined ? undefined : weakerOf(x, y);
}

export interface RunLabels {
  run?: RanAgainst;
  byTitle: ReadonlyMap<string, Own>;
}

/** Each test's own label, kept until the run file is written. */
export class TestLabels {
  private readonly byId = new Map<string, { title: string; own: Own }>();

  note(id: string, title: string, annotations: ReadonlyArray<{ type: string; description?: string }> = []): void {
    this.byId.set(id, { title, own: ownLabel(annotations) });
  }

  /** Keyed by the redacted title, which is what the payload's rows carry. */
  forRun(run: RanAgainst | undefined, env: NodeJS.ProcessEnv = process.env): RunLabels {
    const byTitle = new Map<string, Own>();
    for (const { title, own } of this.byId.values()) {
      const key = redactTitle(title, env);
      byTitle.set(key, byTitle.has(key) ? mergeOwn(byTitle.get(key), own, run) : own);
    }
    return { ...(run ? { run } : {}), byTitle };
  }
}
