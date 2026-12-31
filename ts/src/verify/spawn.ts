/** Run the project's test command, with a time limit that stops all of it. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';

import { familyOf, listProcesses, type Proc } from './processes.js';

export type Ended =
  | { kind: 'cant-start'; why: string }
  /** Canary itself was told to stop. */
  | { kind: 'interrupted'; signal: StopSignal }
  | {
      kind: 'ended';
      /** Null when a signal ended it. */
      exitCode: number | null;
      timedOut: boolean;
      /** The end of what it printed. */
      output: string;
    };

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
export type StopSignal = (typeof STOP_SIGNALS)[number];
export const exitCodeOf = (signal: StopSignal): number =>
  128 + constants.signals[signal];

const WINDOWS = process.platform === 'win32';
/** How long a runner gets to write its report after it is told to stop. */
const GRACE_MS = 10_000;
/** A process left behind can hold the output open for ever. */
const DRAIN_MS = 1000;
const KEEP_BYTES = 64 * 1024;
/** `setTimeout` fires at once for anything longer. */
const LONGEST_MS = 2 ** 31 - 1;

const sleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

/** Windows can't start `npx.cmd` without a shell, so run its script. */
function programOf([program, ...args]: readonly string[]): [string, string[]] {
  if (!WINDOWS || (program !== 'npx' && program !== 'npm')) {
    return [program!, args];
  }
  const bin = join(dirname(process.execPath), 'node_modules', 'npm', 'bin');
  return [process.execPath, [join(bin, `${program}-cli.js`), ...args]];
}

/** The last {@link KEEP_BYTES}, from the start of a line. */
function tailOf(child: ChildProcess): () => string {
  let kept = Buffer.alloc(0);
  let cut = false;
  const add = (chunk: Buffer): void => {
    kept = Buffer.concat([kept, chunk]);
    if (kept.length <= KEEP_BYTES) return;
    kept = kept.subarray(-KEEP_BYTES);
    cut = true;
  };
  child.stdout?.on('data', add);
  child.stderr?.on('data', add);
  return () => {
    const said = kept.toString('utf-8');
    // Half a line could hold half a secret, which nothing would recognise.
    return cut ? said.slice(said.search(/[\r\n]|$/)) : said;
  };
}

function signalTo(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false; // It has ended.
  }
}

/** Ask it to finish, wait, then end whatever is left. */
async function stopAll(root: number, hurried: () => boolean): Promise<void> {
  if (WINDOWS) {
    const args = ['/pid', String(root), '/T', '/F'];
    spawnSync('taskkill', args, { stdio: 'ignore', timeout: GRACE_MS });
    return;
  }
  const known = new Map<number, Proc>();
  const look = (): Proc[] => {
    const found = familyOf(root, listProcesses(), [...known.values()]);
    for (const p of found) known.set(p.pid, p);
    return found;
  };
  look();
  signalTo(-root, 'SIGINT');
  const until = Date.now() + GRACE_MS;
  while (signalTo(-root, 0) && Date.now() < until && !hurried()) {
    await sleep(50);
    look(); // It can start more while it stops.
  }
  signalTo(-root, 'SIGKILL'); // In case the list could not be read.
  for (let tries = 0; tries < 5; tries++) {
    const left = look();
    if (left.length === 0) return;
    for (const { pid } of left) signalTo(pid, 'SIGKILL');
    await sleep(20);
  }
}

export async function runLimited(
  command: readonly string[],
  o: { cwd: string; env: NodeJS.ProcessEnv; minutes: number },
): Promise<Ended> {
  const [program, args] = programOf(command);
  let child: ChildProcess;
  try {
    child = spawn(program, args, {
      cwd: o.cwd,
      env: o.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own group, so it can be stopped without stopping canary.
      detached: !WINDOWS,
      windowsHide: true,
    });
  } catch (e) {
    return { kind: 'cant-start', why: codeOf(e) };
  }
  const failed = new Promise<Ended>((done) =>
    child.once('error', (e) => done({ kind: 'cant-start', why: codeOf(e) })),
  );
  const root = child.pid;
  if (root === undefined) return failed;
  return watch(child, root, Math.min(o.minutes * 60_000, LONGEST_MS));
}

const codeOf = (e: unknown): string =>
  (e as NodeJS.ErrnoException).code ?? 'unknown error';

async function watch(
  child: ChildProcess,
  root: number,
  limitMs: number,
): Promise<Ended> {
  const output = tailOf(child);
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  const exited = new Promise<number | null>((done) => {
    child.once('exit', done);
  });
  const signals: StopSignal[] = [];
  let wake = (): void => {};
  const woken = new Promise<void>((done) => (wake = done));
  const handlers = STOP_SIGNALS.map((signal) => {
    const handler = (): void => {
      signals.push(signal);
      wake();
    };
    process.on(signal, handler);
    return () => process.off(signal, handler);
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    wake();
  }, limitMs);
  try {
    await Promise.race([exited, woken]);
    clearTimeout(timer);
    // A second signal means now.
    const first = signals.length;
    const stopping = timedOut || first > 0;
    if (stopping) {
      await stopAll(root, () => signals.length > Math.max(first, 1));
    }
    // Some commands can't be stopped, such as one run as another user.
    const gaveUp = sleep(DRAIN_MS).then(() => null);
    const exitCode = await (stopping ? Promise.race([exited, gaveUp]) : exited);
    await Promise.race([closed, sleep(DRAIN_MS)]);
    const [signal] = signals;
    return signal === undefined
      ? { kind: 'ended', exitCode, timedOut, output: output() }
      : { kind: 'interrupted', signal };
  } finally {
    clearTimeout(timer);
    for (const off of handlers) off();
    child.unref();
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
}
