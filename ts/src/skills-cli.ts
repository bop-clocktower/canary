/**
 * `canary skills` sub-app (`list`, `run`), wired to `SkillRegistry`.
 *
 * INTENTIONAL DEVIATION (`skills run`, entry-target branch): Python's `entry:`
 * skills load a Python `module:callable` via `importlib` and invoke it in-process
 * -- there is no portable Node equivalent. The `cli:` branch (spawn a `.py`/`.js`
 * target, the path skills actually use going forward) is ported faithfully; the
 * `entry:` branch preserves the Python exit-code ladder (bad format -> 5,
 * load/attr failure -> 6) over a dynamic `import()`, which will not resolve a
 * Python module. No Python test exercises the cli/entry execution branches.
 *
 * A `cli: canary <subcmd>` target (#1766) names canary's own command tree, not
 * a file: it is spawned as `node <this package's bin> <subcmd> ...`.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Command } from 'commander';
import pc from 'picocolors';

import { CliExitError, jsonIndent2, normalizeUsageExit } from './cli-common.js';
import {
  BUNDLED_UNAVAILABLE,
  coreOverrideNotice,
} from './core/core-override.js';
import {
  EXIT_ABSTAINED,
  gateOutcome,
  type GateResult,
} from './core/gate-result.js';
import { block, text } from './core/hardening/human.js';
import {
  checkExamples,
  countDeclaredIllustrative,
  spawnRunner,
  unsafeExample,
  type ExampleFinding,
} from './core/skill-examples.js';
import {
  SurfaceFindingKind,
  checkSurfaces,
  collectSurfaces,
  parseCanaryTarget,
  type CanaryCommandResolver,
  type SurfaceDeclaration,
  type SurfaceFinding,
} from './core/skill-surfaces.js';
import {
  isExecutableSkillAllowed,
  resolveCliPath,
  type SkillInfo,
  type SkillRegistry,
} from './core/skill-registry.js';
import {
  SkillDispatchError,
  dispatchProseSkill,
  type SkillDispatch,
} from './core/skill-dispatch.js';
import { CROSS, EM_DASH, type MainDeps } from './main-deps.js';

interface ListOptions {
  verbose?: boolean;
}

function overlayName(skill: SkillInfo): string {
  // Clone layout: ~/.canary/overlays/<overlay>/.canary/skills/<name>/SKILL.md
  const parts = skill.path.split(/[\\/]/);
  const i = parts.indexOf('overlays');
  return i >= 0 && i + 1 < parts.length ? parts[i + 1]! : '?';
}

function formatSkill(skill: SkillInfo, verbose: boolean): string {
  // rich rendered `\[cli]` etc. as literal "[cli]" (the backslash escapes the
  // markup); the equivalent picocolors output is the literal bracket text.
  let marker = '';
  if (skill.error) marker = ' [error]';
  else if (skill.cli) marker = ' [cli]';
  else if (skill.entry) marker = ' [entry]';
  if (skill.overridesBundled) marker += ' [overrides bundled]';
  // Frontmatter and paths are repository text: one inert line each (#1966).
  const desc = skill.description ? `  ${text(skill.description)}` : '';
  let line = `  /${text(skill.name)}${marker}${desc}`;
  if (verbose) line += `\n    ${pc.dim(text(skill.path))}`;
  return line;
}

/**
 * An empty discovery, reported as the abstention it is (#757).
 *
 * `No skills found.` was a claim about the world made by a check that had
 * verified nothing. All discovery can attest is that four specific roots held
 * nothing -- so it says which four, and whether each one even existed. The
 * distinction is what separates "this project has no skills" from "the tree I
 * was pointed at is not there", and an installed CLI that shipped no bundled
 * skills at all printed the first while meaning the second.
 */
function reportEmptyDiscovery(registry: SkillRegistry, deps: MainDeps): void {
  const roots = registry.searchRoots();
  const outcome = gateOutcome({ checked: 0, findings: [] }, 'advisory', {
    noun: 'skill(s)',
  });
  deps.out(pc.bold(pc.yellow(text(outcome.summaryLine))));
  deps.out('No skill was discoverable. Searched:');
  for (const root of roots) {
    const state = root.exists ? 'present, no skill inside' : 'does not exist';
    deps.out(
      `  ${text(root.tier).padEnd(8)} ${text(root.path)} ${pc.dim(`(${state})`)}`,
    );
  }
  const bundled = roots.find((r) => r.tier === 'bundled');
  if (bundled && !bundled.exists) {
    deps.out(
      `${pc.yellow(CROSS)} The bundled-skill root is missing from this ` +
        `install ${EM_DASH} the CLI cannot see its own skills, so no cwd will ` +
        'make them appear. Reinstall, or run from a Canary checkout.',
    );
  }
}

/**
 * Print one source tier: a separating blank line only when an earlier tier
 * printed, then the header, then its skills. Split out of `listCmd` to pay
 * down its complexity; every helper here stays at or under the perf-ratchet
 * warning threshold (10) so the paydown adds no new finding identity.
 */
function printTier(
  deps: MainDeps,
  header: string,
  skills: SkillInfo[],
  verbose: boolean,
  printedAbove: boolean,
): void {
  if (printedAbove) deps.out('');
  deps.out(header);
  for (const skill of skills) deps.out(formatSkill(skill, verbose));
}

function byOverlayName(a: SkillInfo, b: SkillInfo): number {
  return overlayName(a).localeCompare(overlayName(b));
}

/** Overlay skills print one header per overlay, groups sorted by name. */
function printOverlayGroups(
  deps: MainDeps,
  overlay: SkillInfo[],
  verbose: boolean,
  printedAbove: boolean,
): void {
  let above = printedAbove;
  let cur: string | null = null;
  for (const skill of [...overlay].sort(byOverlayName)) {
    const oname = overlayName(skill);
    if (oname !== cur) {
      if (above) deps.out('');
      deps.out(
        `${pc.bold('Overlay skills')} ${pc.dim(`(${text(oname)} ${EM_DASH} override bundled):`)}`,
      );
      cur = oname;
      above = true;
    }
    deps.out(formatSkill(skill, verbose));
  }
}

function listCmd(opts: ListOptions, deps: MainDeps): void {
  const verbose = opts.verbose === true;
  const registry = deps.makeSkillRegistry();
  const skills = registry.discover();
  if (skills.some((s) => s.coreCheckAbstained)) {
    deps.err(`skills list: ${BUNDLED_UNAVAILABLE}`);
  }
  if (skills.length === 0) {
    reportEmptyDiscovery(registry, deps);
    return;
  }

  const bySource = (source: string) =>
    skills.filter((s) => s.source === source);
  const bundled = bySource('bundled');
  const overlay = bySource('overlay');
  const globalSkills = bySource('global');
  const local = bySource('local');
  let printed = false;

  if (bundled.length) {
    printTier(deps, pc.bold('Bundled skills:'), bundled, verbose, printed);
    printed = true;
  }
  if (overlay.length) {
    printOverlayGroups(deps, overlay, verbose, printed);
    printed = true;
  }
  if (globalSkills.length) {
    const header = `${pc.bold('Global skills')} ${pc.dim(`(~/.canary/skills/ ${EM_DASH} override overlay):`)}`;
    printTier(deps, header, globalSkills, verbose, printed);
    printed = true;
  }
  if (local.length) {
    const header = `${pc.bold('Local overlay skills')} ${pc.dim('(override global):')}`;
    printTier(deps, header, local, verbose, printed);
  }
}

interface RunOptions {
  allowExecutableSkills?: boolean;
  json?: boolean;
}

/**
 * Tier 2: render a dispatched prose skill (#756).
 *
 * The determinism label leads, in both modes. A consumer merging this with a
 * `cli:` detector's findings has to be able to see that an agent produced it;
 * a payload that only carried the workflow text would read exactly like a
 * deterministic run's output.
 */
function renderDispatch(
  dispatch: SkillDispatch,
  json: boolean,
  deps: MainDeps,
): void {
  if (json) {
    deps.out(jsonIndent2(dispatch));
    return;
  }
  deps.out(
    `${pc.bold(text(dispatch.skill))} ${EM_DASH} dispatched as a prose skill ` +
      `${pc.dim('(no cli:/entry: target)')}`,
  );
  deps.out(
    `${pc.yellow('determinism:')} ${pc.bold('agent-applied')} ${EM_DASH} canary ` +
      'applied no judgment here. The workflow below must be executed by an ' +
      'agent runtime, and its results must not be merged with a ' +
      "deterministic detector's findings without carrying this label.",
  );
  if (dispatch.requires.length) {
    deps.out(`${pc.dim('requires:')} ${text(dispatch.requires.join(', '))}`);
  }
  if (dispatch.args.length) {
    deps.out(
      `${pc.dim('args (forwarded, uninterpreted):')} ${text(dispatch.args.join(' '))}`,
    );
  }
  deps.out(`${pc.dim(`source: ${text(dispatch.path)}`)}\n`);
  // The SKILL.md body is multi-line by design, so `block` keeps its lines and
  // shows any hidden character in one as `\xHH` rather than running it.
  deps.out(block(dispatch.instructions));
}

/**
 * Dispatch a skill with no `cli:`/`entry:` target instead of refusing it.
 *
 * Deliberately reached BEFORE the `--allow-executable-skills` gate: that flag
 * guards spawning someone else's code, and dispatch spawns nothing. Gating it
 * would leave the 14 CLI-less skills unreachable in precisely the CI contexts
 * #756 is about. See `core/skill-dispatch.ts` for the full reasoning.
 */
function runProseSkill(
  skill: SkillInfo,
  args: string[],
  opts: RunOptions,
  deps: MainDeps,
): void {
  try {
    renderDispatch(dispatchProseSkill(skill, args), opts.json ?? false, deps);
  } catch (exc) {
    if (!(exc instanceof SkillDispatchError)) throw exc;
    // A dispatch that could not happen is reported as a failure, never as an
    // empty run: exit 2 keeps the old "this skill is not runnable" contract.
    deps.out(
      `${pc.red(CROSS)} Skill ${pc.bold(text(skill.name))}: ${text(exc.message)}`,
    );
    throw new CliExitError(2);
  }
}

/** The bin shipped beside this module: `src/` and `dist/` both sit by `bin/`. */
const CANARY_BIN = fileURLToPath(new URL('../bin/canary.js', import.meta.url));

/**
 * The command line for a skill's `cli:` target; throws when it cannot run.
 *
 * A `canary <subcmd>` target (#1766) is checked with the resolver
 * `skills verify` uses, so verify and run cannot disagree about which skills
 * are runnable. It is spawned like a file target rather than re-entered
 * in-process: the same exit-code and stdio path every other `cli:` skill
 * takes, and a fresh program instead of re-parsing the one already running
 * this command.
 */
function cliCommand(
  skill: SkillInfo,
  deps: MainDeps,
  canaryCommands: CanaryCommandResolver,
): string[] {
  const sub = parseCanaryTarget(skill.cli!);
  if (sub === null) {
    const target = resolveCliPath(skill);
    return target.endsWith('.py') ? [deps.pythonExe(), target] : [target];
  }
  if (!canaryCommands(sub.path)) {
    throw new Error(
      `skill '${skill.name}' declares \`cli: ${skill.cli}\`, but ` +
        `\`canary ${sub.path.join(' ')}\` is not a registered canary command`,
    );
  }
  return [process.execPath, CANARY_BIN, ...sub.argv];
}

/**
 * The bundled tier was missing or empty, so whether this layered skill
 * replaces a core gate is unknown (#1972). Say so; and since an executable
 * skill's exit code may be standing in for a core gate's verdict, abstain
 * (ADR 0009) rather than run it. A prose skill only loads instructions.
 */
function abstainOnCoreCheck(skill: SkillInfo, deps: MainDeps): void {
  deps.err(`${text(skill.name)}: ${BUNDLED_UNAVAILABLE}`);
  if (!skill.isExecutable) return;
  const outcome = gateOutcome({ checked: 0, findings: [] }, 'gate', {
    noun: 'bundled skill(s)',
  });
  deps.err(text(outcome.summaryLine));
  throw new CliExitError(EXIT_ABSTAINED);
}

async function runCmd(
  name: string,
  args: string[],
  opts: RunOptions,
  deps: MainDeps,
  canaryCommands: CanaryCommandResolver,
): Promise<void> {
  const skill = deps.makeSkillRegistry().find(name);
  if (skill === null) {
    deps.out(`${pc.red(CROSS)} No skill named ${pc.bold(text(name))} found.`);
    throw new CliExitError(1);
  }
  if (skill.error) {
    deps.out(
      `${pc.red(CROSS)} Skill ${pc.bold(text(name))}: ${text(skill.error)}`,
    );
    throw new CliExitError(2);
  }
  // #1972: a declared replacement of a bundled skill always says so, so a
  // gate verdict can be traced to the file that produced it.
  if (skill.overridesBundled) deps.err(text(coreOverrideNotice(skill)));
  if (skill.coreCheckAbstained) abstainOnCoreCheck(skill, deps);
  // Tier 2 (#756): a skill with no cli:/entry: is dispatched, not refused.
  if (!skill.isExecutable) {
    runProseSkill(skill, args, opts, deps);
    return;
  }
  if (!isExecutableSkillAllowed(opts.allowExecutableSkills ?? false)) {
    deps.out(
      `${pc.red(CROSS)} Refusing to invoke executable skill in non-interactive context. Pass ${pc.bold('--allow-executable-skills')} to opt in (e.g. in trusted CI configurations).`,
    );
    throw new CliExitError(3);
  }

  const forwarded = args;

  if (skill.cli) {
    let cmd: string[];
    try {
      cmd = cliCommand(skill, deps, canaryCommands);
    } catch (exc) {
      deps.out(
        `${pc.red(CROSS)} ${text(exc instanceof Error ? exc.message : exc)}`,
      );
      throw new CliExitError(4);
    }
    const res = deps.runSubprocess(cmd[0]!, [...cmd.slice(1), ...forwarded], {
      // The caller's cwd, not skill.dir (#955): a relative path argument (and
      // a skill's own `.` default) means the caller's directory. The script
      // locates its own files via import.meta, so it needs no cwd of its own.
      cwd: deps.cwd(),
      inherit: true,
    });
    // A spawn failure (missing interpreter/binary) yields status=null; Python's
    // subprocess.run raises FileNotFoundError -> nonzero exit. Map null -> 1, not
    // a silent 0. A normal run passes its real exit code through.
    throw new CliExitError(res.status ?? 1);
  }

  // entry: branch -- see module docstring (Python-module semantics are not
  // portable; the exit-code ladder is preserved).
  const [moduleName, sep, attr] = partition(skill.entry!, ':');
  if (!moduleName || !attr || !sep) {
    deps.out(
      `${pc.red(CROSS)} Skill ${pc.bold(text(name))} entry must be 'module:callable', got '${text(skill.entry)}'`,
    );
    throw new CliExitError(5);
  }
  try {
    const mod = (await import(moduleName)) as Record<string, unknown>;
    const target = mod[attr];
    if (typeof target !== 'function') throw new Error('not callable');
    const rc = (target as () => unknown)();
    throw new CliExitError(typeof rc === 'number' ? rc : 0);
  } catch (exc) {
    if (exc instanceof CliExitError) throw exc;
    deps.out(
      `${pc.red(CROSS)} Skill ${pc.bold(text(name))} entry '${text(skill.entry)}': ${text(exc instanceof Error ? exc.message : exc)}`,
    );
    throw new CliExitError(6);
  }
}

interface VerifyOptions {
  root?: string;
  json?: boolean;
  runExamples?: boolean;
  canaryBin?: string;
}

/**
 * `skills verify` -- cross-surface consistency (#452) plus execution of the
 * commands the docs promise (#487).
 *
 * **Two checks, two summary lines, deliberately.** Folding them into one
 * denominator is the trap: 80 surfaces checked and 0 examples executed would
 * render as a single healthy number while the half that actually executes
 * something had abstained. Each check therefore reports its own denominator
 * through `gateOutcome`, and the reader sees both.
 *
 * Classified **advisory** (exit 0): both checks are landing on a corpus nothing
 * has ever swept, so their precision is unknown and ADR 0010 says promotion
 * waits for the triage. Abstention is still printed loudly -- that is what the
 * classification does *not* soften.
 */
/**
 * Run the examples half, or explain why it could not run.
 *
 * The examples half spawns a CLI: the running one unless `--canary-bin` names
 * another. When that file is missing, the honest result is a zero denominator
 * carrying the reason -- an unrunnable runner must never look like a clean
 * corpus.
 */
function exampleHalf(
  opts: VerifyOptions,
  surfaces: SurfaceDeclaration[],
  deps: MainDeps,
): GateResult<ExampleFinding> {
  // The running CLI, never `<root>/ts/bin/canary.js`: the root is the tree
  // under inspection, often a clone, and its own SKILL.md picks the examples.
  const bin = opts.canaryBin ?? CANARY_BIN;
  if ((opts.runExamples ?? true) && existsSync(bin)) {
    // Only bundled skills may run, and never from inside the inspected tree.
    const bundled = deps.makeSkillRegistry().bundledNames();
    return inNeutralDir((cwd) =>
      checkExamples(surfaces, spawnRunner(bin), cwd, (command) =>
        unsafeExample(command, bundled),
      ),
    );
  }
  return {
    checked: 0,
    findings: [],
    skipped: [
      {
        name: 'every documented example',
        reason:
          opts.runExamples === false
            ? '--no-run-examples was passed'
            : `no CLI at ${bin} (check --canary-bin)`,
      },
    ],
  };
}

/**
 * Per-kind tally over the FULL enum, including kinds that scored zero.
 *
 * A triage backlog is read by category, and `cli-not-executable=0` is the line
 * that says the rule ran. An absent line is indistinguishable from a rule that
 * was never evaluated -- the reading trap this whole check exists to close.
 */
function tallyByKind(findings: SurfaceFinding[]): string {
  return Object.values(SurfaceFindingKind)
    .map((kind) => `${kind}=${findings.filter((f) => f.kind === kind).length}`)
    .join(' ');
}

/** Both halves as JSON, each carrying its own `checked` and `abstained`. */
function verifyJson(
  root: string,
  surfaceResult: GateResult<SurfaceFinding>,
  exampleResult: GateResult<ExampleFinding>,
): string {
  return jsonIndent2({
    root,
    surfaces: {
      checked: surfaceResult.checked,
      abstained: !(surfaceResult.checked > 0),
      findings: surfaceResult.findings,
    },
    examples: {
      checked: exampleResult.checked,
      abstained: !(exampleResult.checked > 0),
      findings: exampleResult.findings,
      skipped: exampleResult.skipped ?? [],
      // The skipped bucket, split (#707). Emitted rather than left for the
      // consumer to derive: a CI step counting declared-illustrative examples
      // by matching the reason string would be a second copy of a literal
      // owned here, and it would drift to 0 silently.
      illustrative: countDeclaredIllustrative(exampleResult.skipped ?? []),
    },
  });
}

/** One summary line per half, plus the remediation text on an abstention. */
function verifyReport(
  root: string,
  surfaceResult: GateResult<SurfaceFinding>,
  exampleResult: GateResult<ExampleFinding>,
  deps: MainDeps,
): void {
  for (const f of surfaceResult.findings) {
    deps.err(
      `${pc.yellow(CROSS)} [${f.kind}] ${text(f.name)}: ${text(f.detail)}`,
    );
  }
  for (const f of exampleResult.findings) {
    deps.err(
      `${pc.yellow(CROSS)} [${f.kind}] ${text(f.skill)}: ${text(f.detail)}`,
    );
  }

  const surfaceOutcome = gateOutcome(surfaceResult, 'advisory', {
    noun: 'surface declaration(s)',
  });
  deps.out(`surfaces: ${text(surfaceOutcome.summaryLine)}`);
  deps.out(`  by kind: ${text(tallyByKind(surfaceResult.findings))}`);
  if (surfaceOutcome.abstained) {
    deps.out(
      `  no skill surface was found under ${text(root)} ${EM_DASH} check the path, ` +
        'or that `agents/skills/` has not been renamed.',
    );
  }

  const exampleOutcome = gateOutcome(exampleResult, 'advisory', {
    noun: 'documented example(s)',
  });
  deps.out(`examples: ${text(exampleOutcome.summaryLine)}`);
  // #707: the denominator, split. "29 unverifiable" reads as one fact and is
  // two — blocks nobody could run, and blocks the author declared as prose.
  // Only the first is a gap, and printing the total alone buries it.
  const skipped = exampleResult.skipped ?? [];
  const declared = countDeclaredIllustrative(skipped);
  deps.out(
    `  denominator: executed=${exampleResult.checked} ` +
      `illustrative=${declared} ` +
      `unverifiable=${skipped.length - declared} ` +
      `total=${exampleResult.checked + skipped.length}`,
  );
  if (exampleOutcome.abstained) {
    deps.out(
      `  zero documented commands were executed ${EM_DASH} nothing here is ` +
        'proven. Add a help-shaped example in a shell fence to a SKILL.md, or ' +
        'build the engine so the runner has a CLI to spawn.',
    );
  }
}

/**
 * A resolver over the live command tree that `cmd` belongs to (#1753), so a
 * `cli: canary <subcmd>` target is checked against what the program actually
 * registers. Walks from the root: each token must name a subcommand while the
 * current command has any; once it has none, the rest are arguments.
 */
function canaryCommandsOf(cmd: Command): CanaryCommandResolver {
  let top = cmd;
  while (top.parent) top = top.parent;
  return (path) => {
    let current = top;
    for (const token of path) {
      if (current.commands.length === 0) return true;
      const next = current.commands.find(
        (c) => c.name() === token || c.aliases().includes(token),
      );
      if (!next) return false;
      current = next;
    }
    return path.length > 0;
  };
}

function verifyCmd(
  opts: VerifyOptions,
  deps: MainDeps,
  canaryCommands: CanaryCommandResolver,
): void {
  const root = resolve(opts.root ?? deps.cwd());
  const surfaces = collectSurfaces(root);
  const surfaceResult = checkSurfaces(root, canaryCommands);
  const exampleResult = exampleHalf(opts, surfaces, deps);

  if (opts.json) {
    deps.out(verifyJson(root, surfaceResult, exampleResult));
    return;
  }
  verifyReport(root, surfaceResult, exampleResult, deps);
}

/** Python `str.partition(sep)` -> `[before, sep, after]`. */
function partition(s: string, sep: string): [string, string, string] {
  const i = s.indexOf(sep);
  if (i < 0) return [s, '', ''];
  return [s.slice(0, i), sep, s.slice(i + sep.length)];
}

/** Register `skills run` -- the tier-1 target path plus the tier-2 dispatcher. */
function registerRun(program: Command, deps: MainDeps): void {
  program
    .command('run')
    .description(
      "Invoke a skill: a code-bearing skill's cli/entry target, or a prose " +
        "skill's workflow via the dispatcher.",
    )
    .argument('<name>', 'Name of the skill to invoke.')
    .argument('[args...]', "Arguments forwarded to the skill's cli/entry.")
    .option(
      '--allow-executable-skills',
      'Opt-in to invoking cli:/entry: skills in non-interactive (CI) contexts.',
    )
    .option(
      '--json',
      'For a dispatched prose skill, emit the labelled payload as JSON.',
    )
    .action(
      async (name: string, args: string[], opts: RunOptions, cmd: Command) => {
        await runCmd(name, args ?? [], opts, deps, canaryCommandsOf(cmd));
      },
    );
}

/** Register `skills verify` -- the two-denominator cross-surface check. */
function registerVerify(program: Command, deps: MainDeps): void {
  program
    .command('verify')
    .description(
      'Check that skill surfaces agree and that documented examples still run.',
    )
    .option('--root <path>', 'Repository root to inspect (default: cwd).')
    .option('--json', 'Emit both denominators and every finding as JSON.')
    .option(
      '--no-run-examples',
      'Inspect declarations only; do not execute documented examples.',
    )
    .option(
      '--canary-bin <path>',
      'CLI to spawn for documented examples (default: this canary).',
    )
    .action((opts: VerifyOptions, cmd: Command) => {
      verifyCmd(opts, deps, canaryCommandsOf(cmd));
    });
}

/** Build the `skills` sub-app wired to `deps`. */
export function buildSkillsCommand(deps: MainDeps): Command {
  const program = new Command('skills');
  program
    .description('List and invoke discoverable Canary skills.')
    .exitOverride(normalizeUsageExit);

  program
    .command('list')
    .description('List every skill discoverable from the current directory.')
    .option('-v, --verbose', 'Also print the SKILL.md path for each skill.')
    .action((opts: ListOptions) => {
      listCmd(opts, deps);
    });
  registerRun(program, deps);
  registerVerify(program, deps);

  for (const sub of program.commands) {
    sub.exitOverride(normalizeUsageExit);
  }

  return program;
}

/**
 * Run `fn` with a fresh empty directory to use as the examples' cwd.
 *
 * The child's local skill tier walks cwd up to the nearest `.git`, so a cwd
 * inside the inspected tree would let that tree's `.canary/skills/` shadow a
 * bundled skill. A `.git` directory inside the scratch dir stops the walk
 * there, so it never reaches a shared ancestor such as the system tmp dir.
 */
function inNeutralDir<T>(fn: (cwd: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'canary-examples-'));
  try {
    mkdirSync(join(dir, '.git'));
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
