/**
 * Rebuilds the last DOM snapshot of each frame from a Playwright trace.
 *
 * Playwright stores a snapshot as `[tag, attrs, ...children]`, and replaces an
 * unchanged subtree with `[[back, index]]`: node `index`, in post-order, of the
 * snapshot `back` places earlier in the same frame. This mirrors
 * `snapshotNodes` and the renderer in playwright-core, which is the only
 * specification of the format.
 */

export interface DomNode {
  tag: string;
  attrs: Record<string, string>;
  children: Array<DomNode | string>;
}

type Raw = unknown;

const isElement = (n: Raw): n is [string, Raw, ...Raw[]] =>
  Array.isArray(n) && typeof n[0] === 'string';
const isReference = (n: Raw): n is [[number, number]] =>
  Array.isArray(n) && Array.isArray(n[0]);

/** Post-order nodes; references are not counted, as in playwright-core. */
function nodesOf(html: Raw): Raw[] {
  const nodes: Raw[] = [];
  const visit = (n: Raw): void => {
    if (typeof n === 'string') nodes.push(n);
    else if (isElement(n)) {
      for (const child of n.slice(2)) visit(child);
      nodes.push(n);
    }
  };
  visit(html);
  return nodes;
}

function attributes(raw: Raw): Record<string, string> {
  const entries = Object.entries((raw ?? {}) as Record<string, unknown>);
  return Object.fromEntries(entries.map(([k, v]) => [k, String(v)]));
}

/** One frame's snapshots, oldest first, with references resolved on demand. */
class FrameHistory {
  private readonly cache = new Map<number, Raw[]>();

  constructor(private readonly frames: Raw[]) {}

  private nodesAt(index: number): Raw[] {
    const known = this.cache.get(index) ?? nodesOf(this.frames[index]);
    this.cache.set(index, known);
    return known;
  }

  private follow([back, at]: [number, number], index: number) {
    // A reference to its own snapshot could recurse forever; none is valid.
    if (!(back > 0) || back > index) return null;
    return this.resolve(this.nodesAt(index - back)[at], index - back);
  }

  private resolve(n: Raw, index: number): DomNode | string | null {
    if (typeof n === 'string') return n;
    if (isReference(n)) return this.follow(n[0], index);
    if (!isElement(n)) return null;
    const children = n
      .slice(2)
      .map((c) => this.resolve(c, index))
      .filter((c) => c !== null);
    return { tag: n[0].toLowerCase(), attrs: attributes(n[1]), children };
  }

  last(): DomNode | null {
    const index = this.frames.length - 1;
    const dom = this.resolve(this.frames[index], index);
    return typeof dom === 'string' ? null : dom;
  }
}

interface FrameEvent {
  type?: string;
  snapshot?: { frameId?: string; html?: unknown };
}

function parseLine(line: string): FrameEvent | null {
  if (!line.includes('"frame-snapshot"')) return null;
  try {
    return JSON.parse(line) as FrameEvent;
  } catch {
    return null; // a trace cut off mid-write ends in a partial line
  }
}

/** Raw snapshots in one trace file, grouped by frame in first-seen order. */
function framesOf(trace: string): Raw[][] {
  const frames = new Map<string, Raw[]>();
  for (const line of trace.split('\n')) {
    const event = parseLine(line);
    if (event?.type !== 'frame-snapshot' || !event.snapshot) continue;
    const id = event.snapshot.frameId ?? '';
    const list = frames.get(id) ?? [];
    list.push(event.snapshot.html);
    frames.set(id, list);
  }
  return [...frames.values()];
}

/** Last DOM of every frame in the given `*.trace` files, first-seen order. */
export function lastSnapshots(traces: string[]): DomNode[] {
  return traces
    .flatMap(framesOf)
    .map((frames) => new FrameHistory(frames).last())
    .filter((dom) => dom !== null);
}
