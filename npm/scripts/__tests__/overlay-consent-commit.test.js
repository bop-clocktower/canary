/**
 * #2029 — command-check consent is bound to the overlay clone's commit.
 *
 * Consent used to cover only the argv (`commandSucceedsHash`). A check of
 * `node scripts/check.js` runs in the clone, so after `overlay update` pulled
 * a new `scripts/check.js`, doctor ran the new file under consent given for
 * the old one. Consent now also records the clone's HEAD commit, and doctor
 * runs the commands only when both the argv set and HEAD still match.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const overlay = require('../../dist/overlay-commands.js');
const registry = require('../../dist/overlays-registry.js');
const { runDoctor } = require('../../dist/doctor.js');
const {
  collectConsent,
  commandSucceedsHash,
  staleConsentReason,
} = require('../../dist/overlay-consent.js');

const TERMINAL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u180e]/u;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const CHECKS = [
  {
    id: 'check',
    type: 'command-succeeds',
    command: ['node', 'scripts/check.js'],
    remedy: 'r',
  },
];
const HASH = commandSucceedsHash(CHECKS);

let tmp;
beforeEach(() => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c2029-'))));
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const git = (cwd, args) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();

/** A source repo whose doctor.json runs `node scripts/check.js`. */
function sourceRepo() {
  const work = path.join(tmp, 'src');
  fs.mkdirSync(path.join(work, '.canary'), { recursive: true });
  fs.mkdirSync(path.join(work, 'scripts'));
  git(work, ['init', '--quiet']);
  git(work, ['config', 'user.email', 't@e.com']);
  git(work, ['config', 'user.name', 't']);
  fs.writeFileSync(
    path.join(work, '.canary', 'doctor.json'),
    JSON.stringify({ checks: CHECKS }),
  );
  commitCheck(work, 'v1');
  return work;
}

/** Change what `scripts/check.js` does, keeping the argv identical. */
function commitCheck(work, body) {
  fs.writeFileSync(path.join(work, 'scripts', 'check.js'), `// ${body}\n`);
  git(work, ['add', '-A']);
  git(work, ['commit', '--quiet', '-m', body]);
}

function capture() {
  const chunks = [];
  return { write: (s) => (chunks.push(s), true), text: () => chunks.join('') };
}

const home = () => path.join(tmp, 'home');

function addOverlay(src, answer = true) {
  const out = capture();
  const questions = [];
  const code = overlay.add(
    src,
    {},
    {
      homeDir: home(),
      out,
      err: out,
      now: () => '2026-12-22',
      confirm: (q) => (questions.push(q), answer),
    },
  );
  assert.equal(code, 0, out.text());
  return { text: out.text(), questions };
}

/** Run doctor over the registry; returns its output and the argvs it ran. */
async function doctor() {
  const out = capture();
  const ran = [];
  await runDoctor([], {
    homeDir: home(),
    cwd: tmp,
    out,
    runEngineChecks: async () => [],
    runCommand: (command) => (ran.push(command.join(' ')), { ok: true }),
  });
  return { text: out.text(), ran };
}

function setEntry(patch) {
  const reg = registry.read(home());
  const [entry] = reg.overlays;
  registry.write({ ...reg, overlays: [{ ...entry, ...patch }] }, home());
  return entry;
}

describe('consent is stored with the clone commit (#2029)', () => {
  it('records the clone HEAD and names the commit in the prompt', () => {
    const src = sourceRepo();
    const { questions, text } = addOverlay(src);
    const entry = registry.read(home()).overlays[0];
    assert.equal(entry.consentCommit, git(entry.path, ['rev-parse', 'HEAD']));
    assert.match(text + questions.join(''), /at this commit/);
    assert.ok(text.includes(entry.consentCommit.slice(0, 12)), text);
  });

  it('same argv at the same commit stays consented', async () => {
    addOverlay(sourceRepo());
    const { ran } = await doctor();
    assert.deepEqual(ran, ['node scripts/check.js']);
  });

  it('same argv at a new commit (overlay update moved HEAD) re-asks', async () => {
    const src = sourceRepo();
    addOverlay(src);
    const before = registry.read(home()).overlays[0].consentCommit;
    commitCheck(src, 'v2 -- a different script, the same argv');
    const out = capture();
    assert.equal(overlay.update(null, { homeDir: home(), out, err: out }), 0);
    const after = git(registry.read(home()).overlays[0].path, [
      'rev-parse',
      'HEAD',
    ]);
    assert.notEqual(after, before);
    assert.match(out.text(), /moved from .* until you approve them again/);

    const { text, ran } = await doctor();
    assert.deepEqual(ran, [], 'must not run the new script unasked');
    assert.ok(
      text.includes(
        `the overlay moved from ${before.slice(0, 12)} to ${after.slice(0, 12)} since you approved its commands`,
      ),
      text,
    );
    // The re-add asks again, and its yes covers the new commit.
    const again = addOverlay(src);
    assert.equal(again.questions.length, 1);
    assert.equal(registry.read(home()).overlays[0].consentCommit, after);
    assert.deepEqual((await doctor()).ran, ['node scripts/check.js']);
  });

  it('a changed argv still re-asks (control)', async () => {
    addOverlay(sourceRepo());
    setEntry({ consentCommandsHash: 'f'.repeat(64) });
    assert.deepEqual((await doctor()).ran, []);
  });
});

describe('when consent cannot be bound to a commit', () => {
  it('an unreadable HEAD is not granted, and says why', async () => {
    addOverlay(sourceRepo());
    const { path: clone } = registry.read(home()).overlays[0];
    fs.rmSync(path.join(clone, '.git'), { recursive: true, force: true });
    const { text, ran } = await doctor();
    assert.deepEqual(ran, []);
    assert.match(text, /cannot verify the overlay's commit/);
  });

  it('add does not ask when the clone HEAD cannot be read', () => {
    const dir = path.join(tmp, 'plain');
    fs.mkdirSync(path.join(dir, '.canary'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.canary', 'doctor.json'),
      JSON.stringify({ checks: CHECKS }),
    );
    const out = capture();
    let asked = false;
    const r = collectConsent(
      dir,
      'p',
      () => (asked = true),
      out,
      () => {
        throw new Error('git must not be consulted without a .git');
      },
    );
    assert.equal(asked, false);
    assert.deepEqual(r, {
      consent: false,
      consentCommandsHash: HASH,
      consentCommit: null,
    });
    assert.match(out.text(), /Cannot verify the overlay's commit/);
  });

  it('a legacy record with no commit re-asks once, naming the reason', async () => {
    const src = sourceRepo();
    addOverlay(src);
    // A record written before #2029: the field is absent, not null.
    const reg = registry.read(home());
    const { consentCommit, ...legacy } = reg.overlays[0];
    fs.writeFileSync(
      registry.registryPath(home()),
      JSON.stringify({ ...reg, overlays: [legacy] }),
    );
    const first = await doctor();
    assert.deepEqual(first.ran, []);
    assert.match(first.text, /approved before consent was tied to a commit/);
    assert.equal(addOverlay(src).questions.length, 1);
    assert.deepEqual((await doctor()).ran, ['node scripts/check.js']);
    assert.equal(
      registry.read(home()).overlays[0].consentCommit,
      consentCommit,
    );
  });

  it('a hostile commit-like string from the registry stays inert', async () => {
    addOverlay(sourceRepo());
    setEntry({ consentCommit: `\u001b[2J\u202e${A}\nFORGED ok` });
    const { text, ran } = await doctor();
    assert.deepEqual(ran, []);
    assert.match(text, /the overlay moved from/);
    for (const line of text.split('\n')) {
      assert.doesNotMatch(line, TERMINAL, JSON.stringify(line));
      assert.ok(!line.trimStart().startsWith('FORGED'), line);
    }
  });
});

describe('consentGranted / staleConsentReason', () => {
  const entry = (patch = {}) => ({
    consent: true,
    consentCommandsHash: HASH,
    consentCommit: A,
    ...patch,
  });

  it('needs both the hash and the commit to match', () => {
    assert.equal(registry.consentGranted(entry(), HASH, A), true);
    assert.equal(registry.consentGranted(entry(), HASH, B), false);
    assert.equal(registry.consentGranted(entry(), HASH, null), false);
    assert.equal(registry.consentGranted(entry(), 'x', A), false);
    assert.equal(
      registry.consentGranted(entry({ consentCommit: null }), HASH, null),
      false,
    );
  });

  it('gives a reason only when the commit is what failed', () => {
    assert.equal(staleConsentReason(entry(), HASH, A), null);
    assert.equal(staleConsentReason(entry({ consent: false }), HASH, B), null);
    assert.equal(staleConsentReason(entry(), 'x', B), null);
    assert.equal(
      staleConsentReason(entry(), HASH, B),
      'the overlay moved from aaaaaaaaaaaa to bbbbbbbbbbbb since you approved its commands',
    );
    assert.match(
      staleConsentReason(entry(), HASH, null),
      /cannot verify the overlay's commit/,
    );
  });
});
