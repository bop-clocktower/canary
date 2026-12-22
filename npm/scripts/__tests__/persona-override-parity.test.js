/**
 * Parity: npm's reading of an overlay persona override and the engine's
 * (#1976, #2033).
 *
 * npm is CommonJS and compiles separately from the ESM engine, so doctor
 * cannot import the merge; `refusedOverrides` restates the rule from
 * ts/src/core/persona-overlay.ts and the loader in ts/src/core/persona.ts.
 * Three checks hold the two together, as skill-name-parity does for #1973:
 * shared fixtures through the npm rule, a tripwire on the engine's source
 * lines, and -- when ts/dist is built -- the same fixtures through the real
 * loader and merge.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  corePersonas,
  refusedOverrides,
} = require('../../dist/persona-overrides.js');

const REPO = path.resolve(__dirname, '..', '..', '..');
const CASES = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'persona-override-parity.json'),
    'utf8',
  ),
);

describe('refusedOverrides (npm mirror of the engine rule)', () => {
  const core = corePersonas();
  for (const c of CASES) {
    it(c.why, () => {
      assert.deepEqual(refusedOverrides(c.file, core), c.refused);
    });
  }
});

describe('the engine still uses the rule npm mirrors', () => {
  const read = (...p) =>
    fs.readFileSync(path.join(REPO, 'ts', 'src', 'core', ...p), 'utf8');
  // If one of these lines changes, change refusedOverrides in
  // npm/src/persona-overrides.ts with it, then update the pin.
  const PINS = {
    'persona-overlay.ts': [
      // a core id is matched trimmed and lower-cased
      /const lower = \(id: string\): string => id\.trim\(\)\.toLowerCase\(\);/,
      // only a string id with the boolean `overrides: true` declares
      /if \(typeof id === 'string' && overrides === true\) out\.add\(lower\(id\)\);/,
      // an undeclared core id is refused
      /\} else if \(coreIds\.has\(want\) && !layer\.overrides\.has\(want\)\) \{/,
      // the core fallback in any case is no change
      /if \(lower\(layer\.fallback\) === lower\(core\)\) \{/,
      /if \(!layer\.overridesFallback\) \{/,
    ],
    'persona.ts': [
      /fallback: typeof fallback === 'string' \? fallback : null,/,
      /overrides: declaredOverrides\(raw\['personas'\]\),/,
      /overridesFallback: raw\['overridesFallback'\] === true,/,
    ],
  };
  for (const [file, pins] of Object.entries(PINS)) {
    for (const pin of pins) {
      it(`${file}: ${pin.source.slice(0, 50)}`, () => {
        assert.match(read(file), pin);
      });
    }
  }

  it('the real loader refuses every fixture the same (needs ts/dist)', async (t) => {
    const built = path.join(REPO, 'ts', 'dist', 'core', 'persona.js');
    if (!fs.existsSync(built)) {
      t.skip('ts/dist not built: run `npm run build` in ts/ for this check');
      return;
    }
    const { effectivePersonaRegistry } = await import(built);
    for (const c of CASES) {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-parity-'));
      try {
        const dir = path.join(home, '.canary', 'overlays', 'ov', '.canary');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'personas.json'),
          JSON.stringify(c.file),
        );
        const { warnings } = effectivePersonaRegistry({ home });
        // The engine words each refusal; what must agree is how many and
        // which ids. Its third warning kind (a fallback naming no persona)
        // is about a declared change, which doctor does not report.
        const refused = warnings.filter((w) => !w.includes('which is no'));
        assert.equal(refused.length, c.refused.length, c.why);
        for (const [i, r] of c.refused.entries()) {
          assert.ok(refused[i].includes(`'${r.id}'`), `${c.why}: ${r.id}`);
          const kind = refused[i].includes('fallback') ? 'fallback' : 'persona';
          assert.equal(kind, r.kind, c.why);
        }
      } finally {
        fs.rmSync(home, { recursive: true, force: true });
      }
    }
  });
});
