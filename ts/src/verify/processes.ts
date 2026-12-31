/**
 * The processes a command started, so all of them can be stopped. A process
 * group is not enough: Playwright starts its browsers and web servers in
 * groups of their own.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

export interface Proc {
  pid: number;
  parent: number;
  group: number;
}

/** Every process on the machine. Linux containers often have no `ps`. */
export function listProcesses(): Proc[] {
  return existsSync('/proc/self/stat') ? fromProc() : fromPs();
}

function fromProc(): Proc[] {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      try {
        const stat = readFileSync(`/proc/${name}/stat`, 'utf-8');
        // The program's name comes first, in brackets, and may hold anything.
        const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        const [, parent, group] = rest.map(Number);
        return [{ pid: Number(name), parent: parent!, group: group! }];
      } catch {
        return []; // It ended while we were reading.
      }
    });
}

function fromPs(): Proc[] {
  const args = ['-A', '-o', 'pid=,ppid=,pgid='];
  const { stdout } = spawnSync('ps', args, {
    encoding: 'utf-8',
    timeout: 5000,
  });
  return (stdout ?? '').split('\n').flatMap((line) => {
    const [pid, parent, group] = line.trim().split(/\s+/).map(Number);
    return pid && group ? [{ pid, parent: parent ?? 0, group }] : [];
  });
}

/**
 * The command, everything it started, and everything those started. `known`
 * is an earlier answer: a process whose parent has ended since is still found.
 * A pid can be reused, so a known one counts only in the same group.
 */
export function familyOf(
  root: number,
  all: readonly Proc[],
  known: readonly Proc[] = [],
): Proc[] {
  const groupOf = new Map(known.map((p) => [p.pid, p.group]));
  const ours = new Set<number>([root]);
  for (const { pid, group } of known) if (pid === group) ours.add(group);
  const children = new Map<number, Proc[]>();
  for (const p of all) {
    children.set(p.parent, [...(children.get(p.parent) ?? []), p]);
  }
  const found = new Map<number, Proc>();
  const queue = all.filter(
    (p) =>
      p.pid === root || ours.has(p.group) || groupOf.get(p.pid) === p.group,
  );
  for (let p = queue.pop(); p !== undefined; p = queue.pop()) {
    if (found.has(p.pid) || p.pid === process.pid) continue;
    found.set(p.pid, p);
    queue.push(...(children.get(p.pid) ?? []));
  }
  return [...found.values()];
}
