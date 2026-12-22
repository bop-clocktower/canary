// A layered skill that takes a bundled skill's name must declare
// `overrides: <name>` (#1972, ADR 0055). `overlay lint` reports a missing
// declaration as an error, and `doctor` lists every declared override in an
// `engine:core-overrides` row, so a replaced gate shows up in the health report.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { lintOverlay } = require('../../dist/overlay-lint.js');
const {
  bundledSkillNames,
  checkCoreOverrides,
} = require('../../dist/core-skills.js');

const UNAVAILABLE =
  'bundled skill list unavailable, so the core-override check could not run';

/** A real bundled `cli:` gate. */
const CORE = 'canary-blackhawk';

function writeSkill(skillsDir, name, extra = []) {
  const dir = path.join(skillsDir, name);
  fs.mkdirSync(dir, { recursive: true });
  const fm = [`name: ${name}`, 'description: stub', ...extra].join('\n');
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\n${fm}\n---\n# ${name}\n`);
}

const skillsOf = (root) => path.join(root, '.canary', 'skills');
const errors = (r) => r.findings.filter((f) => f.level === 'error');

describe('bundledSkillNames', () => {
  it('reads the shipped bundled tier, not an empty set', () => {
    const names = bundledSkillNames();
    assert.ok(names !== null, 'bundled skills root not found');
    assert.ok(names.has(CORE));
    assert.ok(names.size > 10);
  });

  it('is null (cannot verify) when the root holds no bundled skills', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'no-bundled-'));
    try {
      assert.equal(bundledSkillNames([empty]), null);
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('overlay lint: core overrides', () => {
  let ov;
  beforeEach(() => (ov = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-core-'))));
  afterEach(() => fs.rmSync(ov, { recursive: true, force: true }));

  it('an undeclared core-named skill is an error naming the key', () => {
    writeSkill(skillsOf(ov), CORE);
    const errs = errors(lintOverlay(ov));
    assert.equal(errs.length, 1);
    assert.equal(errs[0].skill, CORE);
    assert.match(errs[0].message, new RegExp(`overrides: ${CORE}`));
  });

  it('a declared core override is clean', () => {
    writeSkill(skillsOf(ov), CORE, [`overrides: ${CORE}`]);
    assert.deepEqual(errors(lintOverlay(ov)), []);
  });

  it('an unreadable bundled tier prints the diagnostic', () => {
    writeSkill(skillsOf(ov), CORE);
    const r = lintOverlay(ov, null);
    assert.ok(r.findings.some((f) => f.message.includes(UNAVAILABLE)));
  });

  it('control: a skill with no bundled namesake is unaffected', () => {
    writeSkill(skillsOf(ov), 'acme-gate');
    assert.deepEqual(lintOverlay(ov).findings, []);
  });
});

describe('doctor: engine:core-overrides', () => {
  let home;
  let cwd;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-home-'));
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-cwd-'));
  });
  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it('no layered skill shadows core: a pass that says what it compared', () => {
    writeSkill(skillsOf(cwd), 'acme-gate');
    const r = checkCoreOverrides({ homeDir: home, cwd });
    assert.equal(r.id, 'engine:core-overrides');
    assert.equal(r.status, 'pass');
    assert.match(r.label, /1 layered skill/);
  });

  it('lists every declared override with its tier', () => {
    writeSkill(skillsOf(cwd), CORE, [`overrides: ${CORE}`]);
    const ovSkills = path.join(
      home,
      '.canary',
      'overlays',
      'acme',
      '.canary',
      'skills',
    );
    writeSkill(ovSkills, 'canary-katana', ['overrides: canary-katana']);
    const r = checkCoreOverrides({ homeDir: home, cwd });
    assert.equal(r.status, 'warn');
    assert.match(r.label, new RegExp(`local/${CORE}`));
    assert.match(r.label, /overlay:acme\/canary-katana/);
  });

  it('an undeclared override fails and names the missing key', () => {
    writeSkill(path.join(home, '.canary', 'skills'), CORE);
    const r = checkCoreOverrides({ homeDir: home, cwd });
    assert.equal(r.status, 'fail');
    assert.match(r.label, new RegExp(`global/${CORE}`));
    assert.match(r.remedy, new RegExp(`overrides: ${CORE}`));
  });

  it('sees an override in an ancestor up to the git root, as discovery does', () => {
    fs.mkdirSync(path.join(cwd, '.git'));
    writeSkill(skillsOf(cwd), CORE);
    const sub = path.join(cwd, 'packages', 'app');
    fs.mkdirSync(sub, { recursive: true });
    const r = checkCoreOverrides({ homeDir: home, cwd: sub });
    assert.equal(r.status, 'fail');
    assert.match(r.label, new RegExp(`local/${CORE}`));
  });

  it('names its denominator: skills and folders scanned', () => {
    fs.mkdirSync(path.join(cwd, '.git'));
    const sub = path.join(cwd, 'a');
    fs.mkdirSync(sub);
    writeSkill(skillsOf(cwd), 'acme-gate');
    const r = checkCoreOverrides({ homeDir: home, cwd: sub });
    assert.equal(r.status, 'pass');
    // global + local at a/ + local at the git root: 3 folders, 1 skill.
    assert.match(r.label, /1 layered skill\(s\) in 3 folder\(s\)/);
  });

  it('abstains (skip, denominator 0), never passes, when the bundled tier cannot be read', () => {
    writeSkill(skillsOf(cwd), CORE);
    const r = checkCoreOverrides({ homeDir: home, cwd, bundledNames: null });
    assert.equal(r.status, 'skip');
    assert.match(r.label, /abstained/i);
    assert.match(r.label, /0 compared/);
    assert.match(r.label, new RegExp(UNAVAILABLE));
  });

  it('abstains for a bundled root that exists but holds zero skills', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-bundled-'));
    fs.mkdirSync(path.join(root, 'agents', 'skills', 'claude-code'), {
      recursive: true,
    });
    try {
      const bundled = bundledSkillNames([root]);
      assert.equal(bundled, null);
      const r = checkCoreOverrides({
        homeDir: home,
        cwd,
        bundledNames: bundled,
      });
      assert.equal(r.status, 'skip');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
