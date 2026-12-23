/**
 * Parity: npm's skill-name rule and the engine loader's (#1973).
 *
 * npm is CommonJS and compiles separately from the ESM engine, so it cannot
 * import `SkillRegistry`; `declaredSkillName` restates the loader's rule
 * (ts/src/core/skill-registry.ts, `parseNested`). Three checks hold the two
 * together: shared fixtures through the npm rule, a tripwire on the loader's
 * source line, and -- when ts/dist is built -- the same fixtures through the
 * real loader.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  declaredSkillName,
  parseFrontmatter,
} = require('../../dist/skill-frontmatter.js');

const REPO = path.resolve(__dirname, '..', '..', '..');
const CASES = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'skill-name-parity.json'),
    'utf8',
  ),
);

describe('declaredSkillName (npm mirror of the loader rule)', () => {
  for (const c of CASES) {
    it(c.why, () => {
      const { frontmatter } = parseFrontmatter(c.md);
      assert.equal(declaredSkillName(frontmatter, c.dir), c.name);
    });
  }
});

describe('the engine loader still uses the rule npm mirrors', () => {
  it('parseNested: name: when truthy, else the directory', () => {
    const src = fs.readFileSync(
      path.join(REPO, 'ts', 'src', 'core', 'skill-registry.ts'),
      'utf8',
    );
    // If this line changes, change declaredSkillName in
    // npm/src/skill-frontmatter.ts with it, then update this pin.
    assert.match(
      src,
      /const name = isTruthy\(fm\['name'\]\) \? \(fm\['name'\] as string\) : dirName;/,
    );
  });

  it('the real loader names every fixture the same (needs ts/dist)', async (t) => {
    const built = path.join(REPO, 'ts', 'dist', 'core', 'skill-registry.js');
    if (!fs.existsSync(built)) {
      t.skip('ts/dist not built: run `npm run build` in ts/ for this check');
      return;
    }
    const { SkillRegistry } = await import(built);
    const reg = new SkillRegistry();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'name-parity-'));
    try {
      for (const [i, c] of CASES.entries()) {
        const file = path.join(tmp, `${i}.md`);
        fs.writeFileSync(file, c.md);
        const info = reg.parseNested(file, c.dir, 'overlay');
        assert.equal(info.name, c.name, c.why);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
