// An overlay persona that replaces a core persona, or moves the fallback, must
// declare it (#1976). The engine keeps core and warns; doctor's
// `engine:persona-overrides` row (#2033) says so before a resolution does.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  corePersonas,
  checkPersonaOverrides,
} = require('../../dist/persona-overrides.js');
const { runEngineChecks } = require('../../dist/engine-checks.js');

const ID = 'engine:persona-overrides';

const persona = (id, extra = {}) => ({
  id,
  label: `Overlay ${id}`,
  audience: 'x',
  depth: 'brief',
  formats: ['bullets'],
  reasoning: true,
  ...extra,
});

/** An overlay clone at `<home>/.canary/overlays/<name>`, optionally with personas. */
function addOverlay(home, name, personasJson) {
  const dir = path.join(home, '.canary', 'overlays', name, '.canary');
  fs.mkdirSync(dir, { recursive: true });
  if (personasJson === undefined) return;
  const body =
    typeof personasJson === 'string'
      ? personasJson
      : JSON.stringify(personasJson);
  fs.writeFileSync(path.join(dir, 'personas.json'), body);
}

const HIDDEN = /[\u0000-\u001f\u007f-\u009f]/;

describe('corePersonas', () => {
  it('reads the shipped registry, ids lower-cased', () => {
    const core = corePersonas();
    assert.ok(core !== null, 'shipped persona registry not found');
    for (const id of ['sdet', 'junior', 'manual']) assert.ok(core.ids.has(id));
    assert.equal(core.fallback, 'junior');
  });

  it('is null (cannot verify) when no candidate file holds a registry', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'no-personas-'));
    try {
      const bad = path.join(tmp, 'registry.json');
      fs.writeFileSync(bad, '{"fallback": "x"}');
      assert.equal(corePersonas([path.join(tmp, 'missing.json'), bad]), null);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('doctor: engine:persona-overrides', () => {
  let home;
  beforeEach(() => (home = fs.mkdtempSync(path.join(os.tmpdir(), 'pov-'))));
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
  const check = () => checkPersonaOverrides({ homeDir: home });

  it('an undeclared core replacement warns, naming the overlay and the id', () => {
    addOverlay(home, 'acme', { personas: [persona('sdet')] });
    const r = check();
    assert.equal(r.id, ID);
    assert.equal(r.status, 'warn');
    assert.match(r.label, /overlay 'acme' replaces core persona 'sdet'/);
    assert.match(r.remedy, /"overrides": true/);
  });

  it('a core id matched in another case warns', () => {
    addOverlay(home, 'acme', { personas: [persona('Junior')] });
    const r = check();
    assert.equal(r.status, 'warn');
    assert.match(r.label, /core persona 'Junior'/);
  });

  it('an undeclared fallback change warns', () => {
    addOverlay(home, 'acme', { fallback: 'lead', personas: [persona('lead')] });
    const r = check();
    assert.equal(r.status, 'warn');
    assert.match(r.label, /overlay 'acme' moves the fallback to 'lead'/);
    assert.match(r.remedy, /"overridesFallback": true/);
  });

  it('reports every refusal across overlays', () => {
    addOverlay(home, 'a', { personas: [persona('sdet')] });
    addOverlay(home, 'b', { fallback: 'manual', personas: [] });
    const r = check();
    assert.equal(r.status, 'warn');
    assert.match(r.label, /^undeclared overlay persona overrides \(2\): /);
    assert.match(r.label, /overlay 'a' replaces core persona 'sdet'/);
    assert.match(r.label, /overlay 'b' moves the fallback to 'manual'/);
  });

  it('declared overrides do not warn', () => {
    addOverlay(home, 'acme', {
      fallback: 'manual',
      overridesFallback: true,
      personas: [persona('sdet', { overrides: true })],
    });
    const r = check();
    assert.equal(r.status, 'pass');
    assert.match(r.label, /1 personas\.json in 1 overlay\(s\)/);
  });

  it('new ids do not warn', () => {
    addOverlay(home, 'acme', { personas: [persona('lead')] });
    assert.equal(check().status, 'pass');
  });

  it('a personas.json that is not JSON skips as cannot verify, never a pass', () => {
    addOverlay(home, 'acme', '{ not json');
    const r = check();
    assert.equal(r.status, 'skip');
    assert.match(r.label, /cannot verify/);
    assert.match(r.label, /overlay 'acme'/);
  });

  it('a personas.json that is JSON but not an object skips too', () => {
    addOverlay(home, 'acme', '[]');
    assert.equal(check().status, 'skip');
  });

  it('an unreadable file does not hide a refusal elsewhere', () => {
    addOverlay(home, 'a', '{ not json');
    addOverlay(home, 'b', { personas: [persona('sdet')] });
    const r = check();
    assert.equal(r.status, 'warn');
    assert.match(r.label, /cannot verify overlay 'a'/);
  });

  it('no overlays passes with an explicit zero', () => {
    const r = check();
    assert.equal(r.status, 'pass');
    assert.equal(
      r.label,
      'no overlay personas: 0 personas.json in 0 overlay(s)',
    );
  });

  it('overlays without a personas.json pass with the count', () => {
    addOverlay(home, 'acme');
    const r = check();
    assert.equal(r.status, 'pass');
    assert.equal(
      r.label,
      'no overlay personas: 0 personas.json in 1 overlay(s)',
    );
  });

  it('an unreadable core registry skips: nothing was compared', () => {
    addOverlay(home, 'acme', { personas: [persona('sdet')] });
    const r = checkPersonaOverrides({ homeDir: home, corePersonas: null });
    assert.equal(r.status, 'skip');
    assert.match(r.label, /cannot verify/);
  });

  it('a hostile id stays inert in the label', () => {
    const evil = 'lead\u001b[2J\u001b]8;;http://x\u0007\nfake: pass';
    addOverlay(home, 'acme', { fallback: evil, personas: [] });
    const r = check();
    assert.equal(r.status, 'warn');
    assert.doesNotMatch(r.label, HIDDEN);
  });

  it(
    'a hostile overlay name stays inert in the label',
    {
      skip: process.platform === 'win32' && 'control characters in a file name',
    },
    () => {
      addOverlay(home, 'ev\u001b[31mil', { personas: [persona('sdet')] });
      addOverlay(home, 'bad\u001b[0m', '{ nope');
      const r = check();
      assert.equal(r.status, 'warn');
      assert.doesNotMatch(r.label, HIDDEN);
    },
  );

  it('runEngineChecks carries the row', async () => {
    const results = await runEngineChecks({
      homeDir: home,
      cwd: home,
      currentVersion: '1.0.0',
      getLatestVersion: async () => null,
      git: () => ({ status: 0, stdout: 'git version 2', stderr: '' }),
      skillProbe: () => ({ present: true, version: null }),
      bundledNames: new Set(),
    });
    assert.equal(results.filter((r) => r.id === ID).length, 1);
  });
});
