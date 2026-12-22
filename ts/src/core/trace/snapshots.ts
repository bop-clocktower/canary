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

/** The last snapshot of one frame, with every reference resolved. */
function resolveLast(frames: Raw[]): DomNode | null {
  const cache = new Map<number, Raw[]>();
  const nodesAt = (i: number): Raw[] => {
    const known = cache.get(i) ?? nodesOf(frames[i]);
    cache.set(i, known);
    return known;
  };
  const visit = (n: Raw, index: number): DomNode | string | null => {
    if (typeof n === 'string') return n;
    if (isReference(n)) {
      const [back, at] = n[0];
      // A reference to its own snapshot could recurse forever; none is valid.
      if (!(back > 0) || back > index) return null;
      const target = nodesAt(index - back)[at];
      return target === undefined ? null : visit(target, index - back);
    }
    if (!isElement(n)) return null;
    const children = n
      .slice(2)
      .map((c) => visit(c, index))
      .filter((c) => c !== null);
    return { tag: n[0].toLowerCase(), attrs: attributes(n[1]), children };
  };
  const last = visit(frames[frames.length - 1], frames.length - 1);
  return last === null || typeof last === 'string' ? null : last;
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

/** Last DOM of every frame in the given `*.trace` files, first-seen order. */
export function lastSnapshots(traces: string[]): DomNode[] {
  const out: DomNode[] = [];
  for (const trace of traces) {
    const frames = new Map<string, Raw[]>();
    for (const line of trace.split('\n')) {
      const event = parseLine(line);
      if (event?.type !== 'frame-snapshot' || !event.snapshot) continue;
      const id = event.snapshot.frameId ?? '';
      const list = frames.get(id) ?? [];
      list.push(event.snapshot.html);
      frames.set(id, list);
    }
    for (const list of frames.values()) {
      const dom = resolveLast(list);
      if (dom) out.push(dom);
    }
  }
  return out;
}
