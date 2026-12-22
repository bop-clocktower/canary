/**
 * CLI-level tests for `canary migrate` -- ports of
 * `tests/unit/test_migrate_cli.py` (overlay resolution: --from name/path, the
 * single-overlay default, multi-overlay ambiguity, --overlay deprecation,
 * --from beats --overlay, the skills/docs-overlay refusal) and
 * `tests/unit/test_migrate_check_cli.py` (the --check freshness gate: in-sync 0,
 * drift 1, local-edit 2, and the --json summary).
 *
 * These drive the REAL ported `HarnessMigrator` + overlays; the Python tests
 * `patch(Path.home)`, which maps to injecting `deps.home()` here.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { HarnessMigrator } from '../src/core/migrator.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

function fakeHarnessProject(
  root: string,
  config = '{"framework": "vitest"}',
): void {
  writeFileSync(join(root, 'harness.config.json'), config, 'utf-8');
  mkdirSync(join(root, '.harness'));
}

function addOverlay(home: string, name: string): string {
  const skills = join(
    home,
    '.canary',
    'overlays',
    name,
    '.canary',
    'skills',
    'demo-skill',
  );
  mkdirSync(skills, { recursive: true });
  writeFileSync(
    join(skills, 'SKILL.md'),
    '---\nname: demo-skill\ndeploy_to: [all]\n---\n\n# demo-skill\n',
    'utf-8',
  );
  return join(home, '.canary', 'overlays', name);
}

function overlaySkill(
  base: string,
  dirName = 'demo',
  body = '# demo v1',
): string {
  const overlay = join(base, 'overlay');
  const skillDir = join(overlay, '.canary', 'skills', dirName);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    `---\nname: ${dirName}\ndeploy_to: [all]\n---\n\n${body}\n`,
    'utf-8',
  );
  return overlay;
}

/** `migrate` with an injected temp home (Python's `patch(Path.home)`). */
function run(project: string, home: string, ...args: string[]) {
  return invokeCanary(['migrate', '--path', project, ...args], {
    deps: { home: () => home },
  });
}

describe('canary migrate -- overlay resolution', () => {
  it('resolves --from by name and migrates', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      addOverlay(home, 'example-org-example-overlay');
      const res = await run(
        project,
        home,
        '--from',
        'example-org-example-overlay',
      );
      expect(res.code).toBe(0);
    } finally {
      rmTmp(base);
    }
  });

  it('uses a --from path directly', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      const overlay = join(base, 'sibling-overlay');
      mkdirSync(join(overlay, '.canary', 'skills'), { recursive: true });
      const res = await run(project, home, '--from', overlay);
      expect(res.code).toBe(0);
    } finally {
      rmTmp(base);
    }
  });

  it('defaults to the single tracked overlay', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      addOverlay(home, 'solo-overlay');
      const res = await run(project, home);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('solo-overlay');
      expect(res.stdout).toContain('only one registered');
    } finally {
      rmTmp(base);
    }
  });

  it('is unchanged when no overlays are tracked', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      mkdirSync(join(home, '.canary'), { recursive: true });
      const res = await run(project, home);
      expect(res.code).toBe(0);
      expect(res.stdout.toLowerCase()).not.toContain('tracked overlay');
    } finally {
      rmTmp(base);
    }
  });

  it('errors on multiple overlays without --from', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      addOverlay(home, 'alpha-overlay');
      addOverlay(home, 'beta-overlay');
      const res = await run(project, home);
      expect(res.code).not.toBe(0);
      expect(res.stderr).toContain('alpha-overlay');
      expect(res.stderr).toContain('beta-overlay');
      expect(res.stderr).toContain('--from');
    } finally {
      rmTmp(base);
    }
  });

  it('prints a deprecation for --overlay', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      const overlay = addOverlay(home, 'legacy-overlay');
      const res = await run(project, home, '--overlay', overlay);
      expect(res.code).toBe(0);
      expect(res.stdout.toLowerCase()).toContain('deprecated');
    } finally {
      rmTmp(base);
    }
  });

  it('lets --from beat --overlay', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      addOverlay(home, 'chosen-overlay');
      const other = addOverlay(home, 'ignored-overlay');
      const res = await run(
        project,
        home,
        '--from',
        'chosen-overlay',
        '--overlay',
        other,
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('ignoring --overlay');
    } finally {
      rmTmp(base);
    }
  });

  it('exits with the available list on an unresolvable --from', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      fakeHarnessProject(project);
      addOverlay(home, 'real-overlay');
      const res = await run(project, home, '--from', 'typo-overlay');
      expect(res.code).not.toBe(0);
      expect(res.stderr).toContain('typo-overlay');
      expect(res.stderr).toContain('real-overlay');
    } finally {
      rmTmp(base);
    }
  });

  it('refuses a skills/docs overlay repo with a distinct message', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      writeFileSync(
        join(project, 'harness.config.json'),
        '{"entryPoints": [], "layers": [{"name": "skills"}, {"name": "docs"}]}',
        'utf-8',
      );
      mkdirSync(join(project, '.harness'));
      const res = await run(project, home);
      expect(res.code).not.toBe(0);
      expect(res.stderr.toLowerCase()).toContain('overlay');
      expect(res.stderr).not.toContain('No harness project detected');
    } finally {
      rmTmp(base);
    }
  });
});

describe('canary migrate --check', () => {
  it('exits 0 when in sync', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base);
      new HarnessMigrator().migrate(project, {
        dryRun: false,
        overlayPath: overlay,
      });
      const res = await run(project, home, '--from', overlay, '--check');
      expect(res.code).toBe(0);
    } finally {
      rmTmp(base);
    }
  });

  it('exits 1 on drift', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base); // never deployed -> missing -> drift
      const res = await run(project, home, '--from', overlay, '--check');
      expect(res.code).toBe(1);
      expect(res.stdout).toContain('demo');
    } finally {
      rmTmp(base);
    }
  });

  it('exits 2 on a local edit', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base);
      new HarnessMigrator().migrate(project, {
        dryRun: false,
        overlayPath: overlay,
      });
      writeFileSync(
        join(project, '.canary', 'skills', 'demo', 'SKILL.md'),
        '---\nname: demo\ndeploy_to: [all]\n---\n\n# demo -- edited\n',
        'utf-8',
      );
      const res = await run(project, home, '--from', overlay, '--check');
      expect(res.code).toBe(2);
      expect(res.stdout.toLowerCase()).toContain('local');
    } finally {
      rmTmp(base);
    }
  });

  it('emits a machine-readable --json summary', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base);
      const res = await run(
        project,
        home,
        '--from',
        overlay,
        '--check',
        '--json',
      );
      expect(res.code).toBe(1);
      const payload = JSON.parse(
        res.stdout.slice(
          res.stdout.indexOf('{'),
          res.stdout.lastIndexOf('}') + 1,
        ),
      );
      expect(payload).toHaveProperty('has_drift');
      expect(payload.has_drift).toBe(true);
      expect(payload.skills[0].status).toBe('missing');
    } finally {
      rmTmp(base);
    }
  });
});

// --- migrate --json: workspace surface (#504 part 1, spec test 28) -----------

/** Parse the JSON object `migrate --json` printed after its banner lines. */
function migrateJson(stdout: string): Record<string, unknown> {
  return JSON.parse(
    stdout.slice(stdout.indexOf('{'), stdout.lastIndexOf('}') + 1),
  );
}

/**
 * A monorepo whose root probe misses every tier (`language: go` is not a
 * language fallback), so everything the payload knows came from the workspace.
 */
function workspaceProject(root: string): void {
  fakeHarnessProject(root, '{"language": "go"}');
  writeFileSync(
    join(root, 'pnpm-workspace.yaml'),
    'packages:\n  - "apps/*"\n',
    'utf-8',
  );
  for (const [pkg, config] of [
    ['e2e', 'playwright.config.ts'],
    ['lib', 'vitest.config.ts'],
  ]) {
    mkdirSync(join(root, 'apps', pkg!), { recursive: true });
    writeFileSync(join(root, 'apps', pkg!, config!), 'export default {};');
  }
}

/** Every key `migrate --json` carried before #504 part 1 -- none may go. */
const PRE_504_JSON_KEYS = [
  'framework',
  'shape',
  'dry_run',
  'created_files',
  'created_dirs',
  'skipped_configs',
  'preserved_files',
  'would_create',
  'manual_followups',
  'config_warnings',
  'deployed_skills',
  'installed_workflows',
];

describe('canary migrate --json carries the workspace surface (#504)', () => {
  it('reports workspace, shapes and existing_suites for a monorepo', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      workspaceProject(project);

      const res = await run(project, home, '--json');
      expect(res.code).toBe(0);
      const payload = migrateJson(res.stdout);

      // The scalar collapses on disagreement; the set does not.
      expect(payload['shape']).toBe('unknown');
      expect(payload['shapes']).toEqual(['e2e_ui', 'frontend_unit']);

      const ws = payload['workspace'] as Record<string, unknown>;
      expect(ws['manager']).toBe('pnpm');
      expect(ws['globs']).toEqual(['apps/*']);
      expect(ws['scanned']).toBe(2);
      expect(ws['unreadable']).toEqual([]);
      expect(ws['findings']).toEqual([
        {
          dir: 'apps/e2e',
          framework: 'playwright',
          shape: 'e2e_ui',
          source: 'playwright.config.ts',
          confidence: 'config',
        },
        {
          dir: 'apps/lib',
          framework: 'vitest',
          shape: 'frontend_unit',
          source: 'vitest.config.ts',
          confidence: 'config',
        },
      ]);
      // Mixed workspace: no scalar framework, so no suite scan ran.
      expect(payload['existing_suites']).toEqual([]);
    } finally {
      rmTmp(base);
    }
  });

  it('surfaces the existing suite that made would_create empty (#585 gap)', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      workspaceProject(project);

      const res = await run(
        project,
        home,
        '--framework',
        'playwright',
        '--json',
      );
      expect(res.code).toBe(0);
      const payload = migrateJson(res.stdout);

      // Before this field surfaced, a scripted consumer saw `would_create: []`
      // with no reason attached -- an abstention without its denominator.
      expect(payload['would_create']).toEqual([]);
      expect(payload['existing_suites']).toEqual([
        { dir: 'apps/e2e', config: 'playwright.config.ts', test_count: 0 },
      ]);
    } finally {
      rmTmp(base);
    }
  });

  it('is additive: a single-package repo keeps every prior key and gains the new ones', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await run(project, home, '--json');
      expect(res.code).toBe(0);
      const payload = migrateJson(res.stdout);

      for (const key of PRE_504_JSON_KEYS) expect(payload).toHaveProperty(key);
      expect(payload['workspace']).toBeNull();
      // `language: python` resolves via the language tier to pytest / api.
      expect(payload['shapes']).toEqual(['api']);
      expect(payload['existing_suites']).toEqual([]);
    } finally {
      rmTmp(base);
    }
  });
});

// --- workflow install (#459) -------------------------------------------------

const WORKFLOW_YML = 'name: guardian\non: pull_request\njobs: {}\n';

/** An overlay whose skill declares a workflow template to install. */
function overlayWithWorkflow(base: string): string {
  const overlay = join(base, 'overlay');
  const skillDir = join(overlay, '.canary', 'skills', 'guardian');
  mkdirSync(join(skillDir, 'templates'), { recursive: true });
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    '---\nname: guardian\ndeploy_to: [all]\n' +
      'install_workflows: [templates/canary-guardian.yml]\n' +
      'workflow_template_version: 1\n---\n\n# guardian\n',
    'utf-8',
  );
  writeFileSync(
    join(skillDir, 'templates', 'canary-guardian.yml'),
    WORKFLOW_YML,
    'utf-8',
  );
  return overlay;
}

describe('canary migrate -- workflow install', () => {
  it('--apply installs the declared workflow', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);
      const res = await run(project, home, '--from', overlay, '--apply');
      expect(res.code).toBe(0);
      expect(
        readFileSync(
          join(project, '.github', 'workflows', 'canary-guardian.yml'),
          'utf-8',
        ),
      ).toBe(WORKFLOW_YML);
    } finally {
      rmTmp(base);
    }
  });

  // The CLI must not offer a path that silently replaces a consumer's CI: the
  // default run reports the difference and leaves the file byte-identical.
  it('leaves a differing workflow alone, and replaces it only with --force', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);
      const dest = join(project, '.github', 'workflows');
      mkdirSync(dest, { recursive: true });
      const mine = 'name: mine\non: [push]\njobs: {}\n';
      writeFileSync(join(dest, 'canary-guardian.yml'), mine, 'utf-8');

      const reported = await run(project, home, '--from', overlay, '--apply');
      expect(readFileSync(join(dest, 'canary-guardian.yml'), 'utf-8')).toBe(
        mine,
      );
      expect(reported.stdout).toContain('canary-guardian.yml');
      expect(reported.stdout).toContain('--force');

      const forced = await run(
        project,
        home,
        '--from',
        overlay,
        '--apply',
        '--force',
      );
      expect(forced.code).toBe(0);
      expect(readFileSync(join(dest, 'canary-guardian.yml'), 'utf-8')).toBe(
        WORKFLOW_YML,
      );
    } finally {
      rmTmp(base);
    }
  });

  it('--json lists installed workflows', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);
      const res = await run(
        project,
        home,
        '--from',
        overlay,
        '--apply',
        '--json',
      );
      const payload = JSON.parse(
        res.stdout.slice(
          res.stdout.indexOf('{'),
          res.stdout.lastIndexOf('}') + 1,
        ),
      );
      expect(payload.installed_workflows[0].workflow).toBe(
        'canary-guardian.yml',
      );
      expect(payload.installed_workflows[0].status).toBe('installed');
    } finally {
      rmTmp(base);
    }
  });

  // #667: the consumer deleted the workflow deliberately and expressed that by
  // editing the deployed skill. A second `--apply` must not put it back, and
  // `--json` has to carry the withheld verdict so a scheduled freshness check
  // reports it instead of discovering it by its side effects.
  it('withholds the workflow of a locally edited skill, and says so in --json', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);
      await run(project, home, '--from', overlay, '--apply');

      const installed = join(
        project,
        '.github',
        'workflows',
        'canary-guardian.yml',
      );
      rmSync(installed);
      writeFileSync(
        join(project, '.canary', 'skills', 'guardian', 'SKILL.md'),
        '---\nname: guardian\ndeploy_to: [all]\n---\n\n# runs inline here\n',
        'utf-8',
      );

      const res = await run(
        project,
        home,
        '--from',
        overlay,
        '--apply',
        '--json',
      );
      const payload = JSON.parse(
        res.stdout.slice(
          res.stdout.indexOf('{'),
          res.stdout.lastIndexOf('}') + 1,
        ),
      );
      expect(payload.installed_workflows[0].status).toBe('withheld');
      expect(payload.installed_workflows[0].detail).toContain('local edits');
      expect(existsSync(installed)).toBe(false);
    } finally {
      rmTmp(base);
    }
  });
});

// --- adoption report (#459, acceptance criterion 4) ---------------------------

/** `migrate --adoption-report` with an injected temp home. */
function adoptionRun(project: string, home: string, ...args: string[]) {
  return run(project, home, '--adoption-report', ...args);
}

function adoptionJson(stdout: string): Record<string, unknown> {
  return JSON.parse(
    stdout.slice(stdout.indexOf('{'), stdout.lastIndexOf('}') + 1),
  );
}

function pieceStatus(
  payload: Record<string, unknown>,
  id: string,
): string | undefined {
  const pieces = payload['pieces'] as { id: string; status: string }[];
  return pieces.find((p) => p.id === id)?.status;
}

describe('canary migrate --adoption-report', () => {
  it('names the exact gap in a skills-deployed, workflow-less repo', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);
      // Deploy the skills, then delete the workflow: the #459 report -- a repo
      // that looks adopted while the guardian never runs.
      await run(project, home, '--from', overlay, '--apply');
      rmSync(join(project, '.github', 'workflows', 'canary-guardian.yml'));

      const res = await adoptionRun(project, home, '--from', overlay, '--json');
      const payload = adoptionJson(res.stdout);
      expect(pieceStatus(payload, 'skills')).toBe('present');
      expect(pieceStatus(payload, 'manifest')).toBe('present');
      expect(pieceStatus(payload, 'workflows')).toBe('missing');
      expect(payload['adopted']).toBe(false);
      expect(res.code).toBe(1);
    } finally {
      rmTmp(base);
    }
  });

  it('reports a fully adopted repo as adopted and exits 0', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      // The two pieces `migrate` does not create: the project-local pointer
      // file and its portable path pointers.
      mkdirSync(join(project, '.canary'), { recursive: true });
      writeFileSync(
        join(project, '.canary', 'company.json'),
        '{"coverage_report_path": "coverage/lcov.info"}',
        'utf-8',
      );
      const overlay = overlayWithWorkflow(base);
      await run(project, home, '--from', overlay, '--apply');

      const res = await adoptionRun(project, home, '--from', overlay, '--json');
      const payload = adoptionJson(res.stdout);
      expect(payload['adopted']).toBe(true);
      expect(payload['unverifiable']).toBe(0);
      expect(res.code).toBe(0);
    } finally {
      rmTmp(base);
    }
  });

  it('still reports with no overlay tracked -- that IS the common gap', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await adoptionRun(project, home, '--json');
      const payload = adoptionJson(res.stdout);
      expect(pieceStatus(payload, 'overlay')).toBe('missing');
      expect(pieceStatus(payload, 'skills')).toBe('unknown');
      expect(res.code).toBe(1);
    } finally {
      rmTmp(base);
    }
  });

  it('writes nothing -- no workflow, no manifest', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlayWithWorkflow(base);

      await adoptionRun(project, home, '--from', overlay);
      expect(
        existsSync(
          join(project, '.github', 'workflows', 'canary-guardian.yml'),
        ),
      ).toBe(false);
      expect(existsSync(join(project, '.canary', 'skills'))).toBe(false);
    } finally {
      rmTmp(base);
    }
  });

  it('renders a human report with a fix line under each gap', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await adoptionRun(project, home);
      expect(res.stdout).toContain('# Canary Adoption');
      expect(res.stdout).toContain('fix: ');
      expect(res.stdout).toContain('canary overlay add');
    } finally {
      rmTmp(base);
    }
  });
});

/**
 * #1065 — the zero-overlay branch of `migrate --check` was an abstention
 * wearing a pass.
 *
 * With an overlay that resolves, a run verifying zero skills already exits 3
 * via `FreshnessReport.exit_code()` (ADR 0009: exit 3 means "abstained --
 * verified zero items", CLI-wide, and names `migrate --check` as a gate).
 * With NO overlay at all — a strictly larger abstention, since not even the
 * comparison basis exists — the CLI short-circuited before building a
 * `GateResult` and returned a literal 0. A caller running
 * `canary migrate --check && ...` proceeded as though freshness had been
 * verified.
 *
 * The stream half matters for the same reason it did in #1040: this is a
 * diagnostic, not the report a `--json` caller parses off stdout. PR #1063
 * deliberately left this line on stdout *because* it exited 0; that premise
 * is what changes here.
 */
describe('#1065 migrate --check: no overlay is an abstention, not a pass', () => {
  it('exits 3 with the notice on stderr, not stdout', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await run(project, home, '--check');
      expect(res.code).toBe(EXIT_ABSTAINED);
      expect(res.stderr).toContain('No overlay to check against');
      expect(res.stdout).not.toContain('No overlay to check against');
    } finally {
      rmTmp(base);
    }
  });

  it('keeps stdout empty under --json so a parser sees no report', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await run(project, home, '--check', '--json');
      expect(res.code).toBe(EXIT_ABSTAINED);
      expect(res.stdout.trim()).toBe('');
    } finally {
      rmTmp(base);
    }
  });
});

// --- #1207: --apply abstains on the same tree --check abstains on -----------

/**
 * An overlay whose only skill targets a shape the project does not have, so
 * nothing in it can ever deploy here.
 */
function offShapeOverlay(base: string, shape = 'api'): string {
  const overlay = join(base, 'off-shape-overlay');
  const skillDir = join(overlay, '.canary', 'skills', `${shape}-only`);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    `---\nname: ${shape}-only\ndeploy_to: [${shape}]\n---\n\n# ${shape}-only\n`,
    'utf-8',
  );
  return overlay;
}

/**
 * #1207: #503 made `--check` exit 3 when it verifies zero overlay skills, but
 * `--apply` on the SAME tree still exited 0 -- so the adoption path an adopter
 * is told to run (`overlay add` -> `migrate --apply`) read as a success that
 * deployed nothing. `--apply` now uses `--check`'s denominator (overlay skills
 * matching the resolved shapes) and its exit code.
 */
describe('#1207 migrate --apply: zero deployed skills is an abstention', () => {
  it('exits 3 with the abstained line where --check also exits 3', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      // The issue's shape: framework not detected, shape set explicitly.
      fakeHarnessProject(project, '{"canary_shape": "mobile"}');
      const overlay = offShapeOverlay(base);

      const check = await run(project, home, '--from', overlay, '--check');
      expect(check.code).toBe(EXIT_ABSTAINED);

      const apply = await run(project, home, '--from', overlay, '--apply');
      expect(apply.code).toBe(EXIT_ABSTAINED);
      expect(apply.stdout).toContain('**Abstained**');
      expect(apply.stdout).toContain('not a pass');
      expect(apply.stdout).toContain('`mobile`');
      expect(apply.stdout).not.toContain('Migration complete');
    } finally {
      rmTmp(base);
    }
  });

  it('abstains with a detected framework too -- the rule is skills, not framework', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = offShapeOverlay(base, 'mobile');

      const res = await run(project, home, '--from', overlay, '--apply');
      expect(res.code).toBe(EXIT_ABSTAINED);
      expect(res.stdout).toContain('**Abstained**');
      expect(res.stdout).not.toContain('Migration complete');
    } finally {
      rmTmp(base);
    }
  });

  it('exits 3 under --json and flags abstained in the payload', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"canary_shape": "mobile"}');
      const overlay = offShapeOverlay(base);

      const res = await run(
        project,
        home,
        '--from',
        overlay,
        '--apply',
        '--json',
      );
      expect(res.code).toBe(EXIT_ABSTAINED);
      const payload = migrateJson(res.stdout);
      expect(payload['abstained']).toBe(true);
      expect(payload['deployed_skills']).toEqual([]);
    } finally {
      rmTmp(base);
    }
  });

  it('exits 0 when at least one overlay skill deploys', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base);

      const res = await run(project, home, '--from', overlay, '--apply');
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('Abstained');
      expect(res.stdout).toContain('Migration complete');
      expect(
        existsSync(join(project, '.canary', 'skills', 'demo', 'SKILL.md')),
      ).toBe(true);

      const json = await run(
        project,
        home,
        '--from',
        overlay,
        '--apply',
        '--json',
      );
      expect(json.code).toBe(0);
      expect(migrateJson(json.stdout)['abstained']).toBe(false);
    } finally {
      rmTmp(base);
    }
  });

  it('exits 0 with an unknown framework when a skill still deploys', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"canary_shape": "mobile"}');
      const overlay = overlaySkill(base); // deploy_to: [all]

      const res = await run(project, home, '--from', overlay, '--apply');
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('**Framework:** `unknown`');
      expect(res.stdout).not.toContain('Abstained');
    } finally {
      rmTmp(base);
    }
  });

  it('counts an already-current skill: a re-apply is not an abstention', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');
      const overlay = overlaySkill(base);

      expect(
        (await run(project, home, '--from', overlay, '--apply')).code,
      ).toBe(0);
      const again = await run(project, home, '--from', overlay, '--apply');
      expect(again.code).toBe(0);
      expect(again.stdout).toContain('already current');
    } finally {
      rmTmp(base);
    }
  });

  it('leaves --apply with no overlay unchanged (scaffold-only, exit 0)', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"language": "python"}');

      const res = await run(project, home, '--apply');
      expect(res.code).toBe(0);
      expect(res.stdout).not.toContain('Abstained');
      expect(res.stdout).toContain('Migration complete');
    } finally {
      rmTmp(base);
    }
  });

  it('leaves the dry run advisory: zero skills there still exits 0', async () => {
    const base = mkTmp();
    try {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project);
      mkdirSync(home);
      fakeHarnessProject(project, '{"canary_shape": "mobile"}');
      const overlay = offShapeOverlay(base);

      const res = await run(project, home, '--from', overlay);
      expect(res.code).toBe(0);
    } finally {
      rmTmp(base);
    }
  });
});
