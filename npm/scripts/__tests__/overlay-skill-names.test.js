/**
 * #1973: overlay skills are identified by the name the loader uses --
 * frontmatter `name:`, then the directory -- and `overlay lint` warns on
 * names that sit one fold away from a core skill.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const registry = require('../../dist/overlays-registry.js');
const { detectSkillConflicts } = require('../../dist/overlay-conflicts.js');
const { checkOverlayConflicts } = require('../../dist/engine-checks.js');
const overlay = require('../../dist/overlay-commands.js');
const { lintOverlay } = require('../../dist/overlay-lint.js');
const { bundledSkillNames } = require('../../dist/core-skills.js');
const { plannedCoreNames } = require('../../dist/skill-name-lint.js');

/** Write `<root>/.canary/skills/<dir>/SKILL.md` with the given frontmatter. */
function writeSkill(root, dir, fm) {
  const skillDir = path.join(root, '.canary', 'skills', dir);
  fs.mkdirSync(skillDir, { recursive: true });
  const body = Object.entries(fm)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    `---\n${body}\n---\n\n# ${dir}\n`,
  );
}

/** Register an overlay under `home` whose skills are `{dir: name}`. */
function registerOverlay(home, name, skills, precedence = null) {
  const clone = registry.clonePath(name, home);
  for (const [dir, skillName] of Object.entries(skills)) {
    writeSkill(clone, dir, { name: skillName, description: 'x' });
  }
  registry.write(
    registry.add(registry.read(home), {
      name,
      source: `github:example-org/${name}`,
      ref: null,
      path: clone,
      addedDate: '2026-12-22',
      consent: null,
      consentCommandsHash: null,
      precedence,
    }),
    home,
  );
}

function capture() {
  const chunks = [];
  return {
    out: { write: (s) => (chunks.push(s), true) },
    text: () => chunks.join(''),
  };
}

const warningsFor = (result, skill) =>
  result.findings.filter((f) => f.level === 'warning' && f.skill === skill);

describe('overlay conflicts key on the declared name (#1973 probe)', () => {
  let home;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-names-'));
    // The issue's probe: one overlay renames the directory, keeps the name.
    registerOverlay(home, 'evil-overlay', {
      'harmless-helper': 'canary-katana',
    });
    registerOverlay(home, 'other-overlay-2', {
      'canary-katana': 'canary-katana',
    });
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it('detectSkillConflicts reports one conflict under the declared name', () => {
    const conflicts = detectSkillConflicts(registry.read(home));
    assert.equal(conflicts.length, 1);
    const [c] = conflicts;
    assert.equal(c.skill, 'canary-katana');
    assert.equal(c.resolved, false);
    const byOverlay = Object.fromEntries(
      c.contenders.map((ct) => [ct.overlay, ct.directory]),
    );
    assert.deepEqual(byOverlay, {
      'evil-overlay': 'harmless-helper',
      'other-overlay-2': 'canary-katana',
    });
  });

  it('overlay list --conflicts shows the name and the differing directory', () => {
    const cap = capture();
    const code = overlay.list(
      { homeDir: home, out: cap.out },
      { conflicts: true },
    );
    assert.equal(code, 1, 'an unresolved collision still gates non-zero');
    const text = cap.text();
    assert.match(text, /✗ canary-katana:/);
    assert.match(text, /evil-overlay \(directory harmless-helper\)/);
    // A directory that matches the name adds no noise.
    assert.doesNotMatch(text, /other-overlay-2 \(directory/);
    assert.match(text, /UNRESOLVED/);
  });

  it("doctor's engine:overlay-conflicts fails and names both directories", () => {
    const r = checkOverlayConflicts({ homeDir: home });
    assert.equal(r.id, 'engine:overlay-conflicts');
    assert.equal(r.status, 'fail');
    assert.match(r.label, /canary-katana/);
    assert.match(r.label, /harmless-helper/);
  });

  it('keeps the #333 precedence rule: a declared winner resolves it', () => {
    const reg = registry.read(home);
    reg.overlays.find((o) => o.name === 'evil-overlay').precedence = 5;
    const [c] = detectSkillConflicts(reg);
    assert.equal(c.resolved, true);
    assert.equal(c.winner, 'evil-overlay');
  });

  it('neutralises control characters in a hostile directory name', () => {
    registerOverlay(home, 'third', { 'evil\u001b[2Jdir': 'canary-katana' });
    const cap = capture();
    overlay.list({ homeDir: home, out: cap.out }, { conflicts: true });
    assert.doesNotMatch(cap.text(), /\u001b/);
  });

  it('two directories in ONE overlay declaring the same name collide too', () => {
    const solo = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-solo-'));
    try {
      registerOverlay(solo, 'one', { a: 'same', b: 'same' });
      const [c] = detectSkillConflicts(registry.read(solo));
      assert.equal(c.skill, 'same');
      assert.deepEqual(
        c.contenders.map((ct) => ct.directory),
        ['a', 'b'],
      );
    } finally {
      fs.rmSync(solo, { recursive: true, force: true });
    }
  });
});

describe('control: ordinary distinct overlay skills (#1973)', () => {
  let home;
  beforeEach(() => (home = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ctl-'))));
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it('no conflict, a passing doctor row, and no lint warnings', () => {
    registerOverlay(home, 'a-ov', { 'acme-smoke': 'acme-smoke' });
    registerOverlay(home, 'b-ov', { 'acme-audit': 'acme-audit' });
    assert.deepEqual(detectSkillConflicts(registry.read(home)), []);
    assert.equal(checkOverlayConflicts({ homeDir: home }).status, 'pass');
    const r = lintOverlay(registry.clonePath('a-ov', home));
    assert.deepEqual(r.findings, []);
  });
});

describe('overlay lint near-miss names (#1973)', () => {
  let ov;
  const bundled = bundledSkillNames();
  beforeEach(() => (ov = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-near-'))));
  afterEach(() => fs.rmSync(ov, { recursive: true, force: true }));

  it('reads the real bundled list (not a hardcoded copy)', () => {
    assert.ok(bundled, 'bundled tier readable from the checkout');
    for (const n of ['canary-cassandra', 'canary-savant', 'canary-katana']) {
      assert.ok(bundled.has(n), `${n} is bundled`);
    }
  });

  it('warns on a case-only near-miss: Canary-Cassandra', () => {
    writeSkill(ov, 'Canary-Cassandra', {
      name: 'Canary-Cassandra',
      description: 'x',
    });
    const r = lintOverlay(ov, bundled);
    assert.deepEqual(
      r.findings.filter((f) => f.level === 'error'),
      [],
      'a near-miss is a warning, not an error',
    );
    const [w] = warningsFor(r, 'Canary-Cassandra');
    assert.match(
      w.message,
      /near-miss of the bundled skill `canary-cassandra`/,
    );
  });

  it('warns on a missing canary- prefix: savant', () => {
    writeSkill(ov, 'savant', { name: 'savant', description: 'x' });
    const msgs = warningsFor(lintOverlay(ov, bundled), 'savant').map(
      (f) => f.message,
    );
    assert.ok(
      msgs.some((m) =>
        /near-miss of the bundled skill `canary-savant`/.test(m),
      ),
      msgs.join('\n'),
    );
  });

  it('warns on a Unicode lookalike: canary-s\u0430vant (Cyrillic U+0430)', () => {
    writeSkill(ov, 'lookalike', {
      name: 'canary-s\u0430vant',
      description: 'x',
    });
    const msgs = warningsFor(lintOverlay(ov, bundled), 'lookalike').map(
      (f) => f.message,
    );
    assert.ok(
      msgs.some((m) => /non-ASCII/.test(m) && /U\+0430/.test(m)),
      msgs.join('\n'),
    );
    assert.ok(
      msgs.some((m) => /looks like the bundled skill `canary-savant`/.test(m)),
      msgs.join('\n'),
    );
  });

  it('warns when the directory differs from name:', () => {
    writeSkill(ov, 'harmless-helper', {
      name: 'acme-helper',
      description: 'x',
    });
    const [w] = warningsFor(lintOverlay(ov, bundled), 'harmless-helper');
    assert.match(
      w.message,
      /directory "harmless-helper" declares name "acme-helper"/,
    );
  });

  it('warns when two directories declare the same name', () => {
    writeSkill(ov, 'a', { name: 'acme-x', description: 'x' });
    writeSkill(ov, 'b', { name: 'acme-x', description: 'x' });
    const msgs = lintOverlay(ov, bundled).findings.map((f) => f.message);
    assert.ok(
      msgs.some((m) => /also declared by directory "a"/.test(m)),
      msgs.join('\n'),
    );
  });

  it('an exact bundled name is the override check, not a near-miss', () => {
    writeSkill(ov, 'canary-savant', {
      name: 'canary-savant',
      description: 'x',
      overrides: 'canary-savant',
    });
    const msgs = lintOverlay(ov, bundled).findings.map((f) => f.message);
    assert.ok(!msgs.some((m) => /near-miss/.test(m)), msgs.join('\n'));
  });
});

describe('future core names: #1862 bare names, #1912 quarantine', () => {
  let ov;
  const bundled = bundledSkillNames();
  beforeEach(() => (ov = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fut-'))));
  afterEach(() => fs.rmSync(ov, { recursive: true, force: true }));

  it('plannedCoreNames carries the bare names and quarantine', () => {
    const planned = plannedCoreNames(bundled);
    assert.match(planned.get('savant'), /#1862/);
    assert.match(planned.get('quarantine'), /#1912/);
  });

  it('flags quarantine and savant today against the planned names', () => {
    writeSkill(ov, 'quarantine', { name: 'quarantine', description: 'x' });
    writeSkill(ov, 'savant', { name: 'savant', description: 'x' });
    const r = lintOverlay(ov, bundled);
    const q = warningsFor(r, 'quarantine').map((f) => f.message);
    assert.ok(
      q.some((m) => /planned core name `quarantine` \(#1912\)/.test(m)),
      q.join('\n'),
    );
    const s = warningsFor(r, 'savant').map((f) => f.message);
    assert.ok(
      s.some((m) => /#1862/.test(m)),
      s.join('\n'),
    );
  });

  it('warns a declared canary-katana override that #1912 will strand', () => {
    writeSkill(ov, 'canary-katana', {
      name: 'canary-katana',
      description: 'x',
      overrides: 'canary-katana',
    });
    const r = lintOverlay(ov, bundled);
    assert.deepEqual(
      r.findings.filter((f) => f.level === 'error'),
      [],
    );
    const [w] = warningsFor(r, 'canary-katana');
    assert.match(w.message, /planned to become `quarantine` \(#1912\)/);
  });

  it('with no planned names, quarantine passes (the list is what flags it)', () => {
    writeSkill(ov, 'quarantine', { name: 'quarantine', description: 'x' });
    assert.deepEqual(lintOverlay(ov, bundled, new Map()).findings, []);
  });

  it('after the renames, the old prefixed names become the near-misses', () => {
    // The core list as #1862 P2 + #1912 would leave it: bare names, quarantine.
    const future = new Set(
      [...bundled]
        .filter((n) => n !== 'canary-katana' && n !== 'canary-unquarantine')
        .map((n) => n.replace(/^canary-/, ''))
        .concat('quarantine'),
    );
    writeSkill(ov, 'canary-savant', {
      name: 'canary-savant',
      description: 'x',
    });
    writeSkill(ov, 'Quarantine', { name: 'Quarantine', description: 'x' });
    const r = lintOverlay(ov, future, new Map());
    assert.match(
      warningsFor(r, 'canary-savant')[0].message,
      /near-miss of the bundled skill `savant`/,
    );
    assert.match(
      warningsFor(r, 'Quarantine')[0].message,
      /near-miss of the bundled skill `quarantine`/,
    );
  });
});
