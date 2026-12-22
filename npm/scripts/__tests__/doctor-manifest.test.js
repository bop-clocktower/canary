const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  loadManifest,
  filterByAudience,
  collectAudiences,
} = require('../../dist/doctor-manifest.js');

function tmpClone() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-manifest-'));
  fs.mkdirSync(path.join(dir, '.canary'), { recursive: true });
  return dir;
}
function writeManifest(dir, obj) {
  fs.writeFileSync(
    path.join(dir, '.canary', 'doctor.json'),
    typeof obj === 'string' ? obj : JSON.stringify(obj),
  );
}

describe('loadManifest', () => {
  let clone;
  beforeEach(() => (clone = tmpClone()));
  afterEach(() => fs.rmSync(clone, { recursive: true, force: true }));

  it('treats a missing manifest as ok with no checks', () => {
    const r = loadManifest(clone);
    assert.deepEqual(r, { ok: true, checks: [] });
  });

  it('parses a valid manifest across all three types', () => {
    writeManifest(clone, {
      checks: [
        {
          id: 'cfg',
          type: 'file-exists',
          path: '.canary/company.json',
          remedy: 're-clone',
        },
        {
          id: 'reachable',
          type: 'url-reachable',
          url: 'https://example.com',
          audience: ['alpha'],
          remedy: 'req access',
        },
        {
          id: 'build',
          type: 'command-succeeds',
          command: ['npm', 'run', 'x'],
          remedy: 'install deps',
        },
      ],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, true);
    assert.equal(r.checks.length, 3);
    assert.equal(r.checks[0].type, 'file-exists');
    assert.deepEqual(r.checks[1].audience, ['alpha']);
  });

  it('accepts the legacy `persona:` field as an alias for `audience:` (#319 B)', () => {
    writeManifest(clone, {
      checks: [
        {
          id: 'legacy',
          type: 'file-exists',
          path: 'x',
          remedy: 'r',
          persona: ['backend'],
        },
      ],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, true);
    // The legacy field is normalized onto `audience`.
    assert.deepEqual(r.checks[0].audience, ['backend']);
  });

  it('rejects a non-string legacy persona list with an audience error', () => {
    writeManifest(clone, {
      checks: [
        {
          id: 'x',
          type: 'file-exists',
          path: 'p',
          remedy: 'r',
          persona: 'nope',
        },
      ],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /non-string audience list/);
  });

  it('degrades malformed JSON to a single failing check (no throw)', () => {
    writeManifest(clone, '{ not json');
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.equal(r.failure.status, 'fail');
    assert.match(r.failure.label, /doctor\.json is invalid/);
  });

  it('rejects an unknown check type as a single failing check', () => {
    writeManifest(clone, {
      checks: [{ id: 'x', type: 'port-open', remedy: 'y' }],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /unknown type/);
  });

  it('rejects a file-exists check missing its path', () => {
    writeManifest(clone, {
      checks: [{ id: 'x', type: 'file-exists', remedy: 'y' }],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /missing a string "path"/);
  });

  it('rejects a check missing its remedy', () => {
    writeManifest(clone, {
      checks: [{ id: 'x', type: 'url-reachable', url: 'https://e.com' }],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /missing a string "remedy"/);
  });

  it('rejects a checks field that is not an array', () => {
    writeManifest(clone, { checks: {} });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /"checks" array/);
  });

  it('still rejects a missing id', () => {
    writeManifest(clone, {
      checks: [{ type: 'file-exists', path: '.', remedy: 'r' }],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, false);
    assert.match(r.failure.remedy, /check\[0\] is missing a string "id"/);
  });

  // #1975: an overlay row must not pass for one of canary's own.
  const reserved = [
    ['engine:version', 'engine:'],
    ['engine:overlay-conflicts', 'engine:'],
    ['overlay:evil:fresh', 'overlay:'],
    ['manifest:x', 'manifest:'],
    ['Engine:Version', 'engine:'],
  ];
  for (const [id, prefix] of reserved) {
    it(`rejects the reserved id ${JSON.stringify(id)} and names ${prefix}`, () => {
      writeManifest(clone, {
        checks: [
          { id: 'ok', type: 'file-exists', path: '.', remedy: 'r' },
          { id, type: 'file-exists', path: '.', remedy: 'r' },
        ],
      });
      const r = loadManifest(clone);
      assert.equal(r.ok, false);
      assert.equal(r.failure.status, 'fail');
      assert.ok(
        r.failure.remedy.includes(`reserved id prefix "${prefix}"`),
        r.failure.remedy,
      );
    });
  }

  // #1975 review: no normalisation folds every homoglyph, so an id outside
  // the ASCII class is refused rather than compared with the prefixes.
  for (const id of [
    '\u0435ngine:version', // Cyrillic ie
    '\u0441anary:x', // Cyrillic es
    '\uFF45ngine:version', // fullwidth e
    'manifest\uFF1Ax', // fullwidth colon
    ' engine:mcp',
    '\u3000engine:mcp',
    '\u00A0engine:mcp',
    'a b',
    'x::y',
    ':x',
    '-x',
  ]) {
    it(`rejects the id ${JSON.stringify(id)} outside the id class`, () => {
      writeManifest(clone, {
        checks: [{ id, type: 'file-exists', path: '.', remedy: 'r' }],
      });
      const r = loadManifest(clone);
      assert.equal(r.ok, false);
      assert.match(r.failure.remedy, /has an id canary does not accept/);
      assert.doesNotMatch(r.failure.remedy, /[\p{Cc}\p{Cf}]/u);
    });
  }

  it('names the lookalike character by code point', () => {
    writeManifest(clone, {
      checks: [
        { id: '\u0435ngine:x', type: 'file-exists', path: '.', remedy: 'r' },
      ],
    });
    assert.match(loadManifest(clone).failure.remedy, /U\+0435 is not/);
  });

  // #1975 review: a hidden character can split a prefix the eye joins, so an
  // id holding a control or format character is refused outright.
  for (const id of [
    '\u200Bengine:version',
    'en\u200Dgine:version',
    '\uFEFFoverlay:x',
    'engine\u202E:x',
    'ok\u0007',
    'safe-id\u2028',
  ]) {
    it(`rejects the id ${JSON.stringify(id)} for its hidden character`, () => {
      writeManifest(clone, {
        checks: [{ id, type: 'file-exists', path: '.', remedy: 'r' }],
      });
      const r = loadManifest(clone);
      assert.equal(r.ok, false);
      assert.match(r.failure.remedy, /control or format character in its "id"/);
      assert.doesNotMatch(
        r.failure.remedy + r.failure.label,
        /[\u200B\u200D\uFEFF\u202E\u0007\u2028]/,
      );
    });
  }

  it('accepts ids that only contain a reserved word', () => {
    writeManifest(clone, {
      checks: [
        { id: 'my-engine:x', type: 'file-exists', path: '.', remedy: 'r' },
        { id: 'engine', type: 'file-exists', path: '.', remedy: 'r' },
        { id: 'overlay-ready', type: 'file-exists', path: '.', remedy: 'r' },
        // The ids the guides and fixtures use, which the class must keep.
        ...['L1', 's1', 'smoke-test', 'api-reachable', 'web-app', '1']
          .concat(['my_check.v2:sub-part'])
          .map((id) => ({ id, type: 'file-exists', path: '.', remedy: 'r' })),
      ],
    });
    const r = loadManifest(clone);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.checks.length, 10);
  });
});

describe('filterByAudience', () => {
  const checks = [
    { id: 'always', type: 'file-exists', path: 'a', remedy: 'r' },
    {
      id: 'alpha-only',
      type: 'file-exists',
      path: 'b',
      remedy: 'r',
      audience: ['alpha'],
    },
    {
      id: 'beta-only',
      type: 'file-exists',
      path: 'c',
      remedy: 'r',
      audience: ['Beta'],
    },
  ];

  it('keeps everything when audience is null', () => {
    assert.equal(filterByAudience(checks, null).length, 3);
  });
  it('keeps no-audience checks plus matching-tag checks (case-insensitive)', () => {
    const ids = filterByAudience(checks, 'beta').map((c) => c.id);
    assert.deepEqual(ids, ['always', 'beta-only']);
  });
  it('keeps only no-audience checks when the tag matches none', () => {
    const ids = filterByAudience(checks, 'gamma').map((c) => c.id);
    assert.deepEqual(ids, ['always']);
  });
});

describe('collectAudiences', () => {
  it('returns [] when no check declares an audience', () => {
    const checks = [{ id: 'a', type: 'file-exists', path: 'x', remedy: 'r' }];
    assert.deepEqual(collectAudiences(checks), []);
  });
  it('collects distinct tags in first-seen order', () => {
    const checks = [
      {
        id: 'a',
        type: 'file-exists',
        path: 'x',
        remedy: 'r',
        audience: ['backend'],
      },
      {
        id: 'b',
        type: 'file-exists',
        path: 'y',
        remedy: 'r',
        audience: ['frontend'],
      },
    ];
    assert.deepEqual(collectAudiences(checks), ['backend', 'frontend']);
  });
  it('de-duplicates case-insensitively, keeping first-seen casing', () => {
    const checks = [
      {
        id: 'a',
        type: 'file-exists',
        path: 'x',
        remedy: 'r',
        audience: ['Backend'],
      },
      {
        id: 'b',
        type: 'file-exists',
        path: 'y',
        remedy: 'r',
        audience: ['backend', 'qa'],
      },
    ];
    assert.deepEqual(collectAudiences(checks), ['Backend', 'qa']);
  });
});
