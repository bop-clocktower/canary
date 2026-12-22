/**
 * #1566: the history redactor's credential rules are a port of the TestTracker
 * reporter's (`npm/src/reporters/ingest/redact.ts`, #1354). This runs the
 * npm reporter's own rule cases (npm/scripts/__tests__/ingest-redact.test.js)
 * through BOTH implementations and requires identical output, so a rule
 * changed on one side alone fails here instead of drifting silently.
 *
 * The npm module is loaded by a computed path: it lives outside this
 * package's tsconfig `rootDir`, and vitest transforms it at run time.
 */
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { redactCredentials, redactFailureText } from '../src/util/redact.js';

type Env = Record<string, string | undefined>;
type RedactText = (text: string, env?: Env) => string;

const EMAIL = ['qa.member+fixture', 'example.test'].join('@');
const b64url = (s: string) => Buffer.from(s).toString('base64url');
const JWT = [
  b64url('{"alg":"none"}'),
  b64url('{"sub":"fixture-member","iat":1}'),
  b64url('not-a-real-signature-just-fixture-bytes'),
].join('.');
const BARE = 'Fx7'.repeat(12);
const NAMED_VALUE = ['fixture', 'pass', 'phrase', '42'].join('-');
const NAMED_ENV: Env = {
  CANARY_INGEST_REDACT_ENV: 'MEMBER_PASSWORD',
  MEMBER_PASSWORD: NAMED_VALUE,
};

// #1741 fixtures: synthetic, assembled at runtime so no literal here has a
// live credential's shape for a scanner to trip on.
const AKIA_ID = ['AKIA', 'FIXTURE0EXAMPLE0'].join('');
const AWS_SECRET = ['fixtureSecret0', 'Key0NotReal', 'Example0Fake0'].join('/');
const PEM_BEGIN = ['-----BEGIN', 'RSA PRIVATE', 'KEY-----'].join(' ');
const PEM_END = ['-----END', 'RSA PRIVATE', 'KEY-----'].join(' ');
const PEM_BODY =
  'MIIEfixture0body0not0a0real0key0AAAA\nQUJDREVGfixture0line0two==';

/** [label, text, the parts that must not survive either redactor]. */
const SHAPES: Array<[string, string, string[]]> = [
  ['bearer token', 'Authorization: Bearer fx0tok9 sent', ['fx0tok9']],
  ['AWS access key id', `key ${AKIA_ID} denied`, [AKIA_ID]],
  [
    'AWS secret key with a slash',
    `secret ${AWS_SECRET} rejected`,
    AWS_SECRET.split('/'),
  ],
  [
    'userinfo URL with no TLD',
    'connect postgres://fixture-user:fx-pw-1@localhost:5432/app',
    ['fixture-user', 'fx-pw-1'],
  ],
  [
    'userinfo URL with an empty user',
    'connect redis://:fx-pw-2@cache:6379 refused',
    ['fx-pw-2'],
  ],
  [
    'userinfo URL on a TLD host keeps no user name',
    'connect postgres://fixture-user:fx-pw-3@db.example.test/app',
    ['fixture-user', 'fx-pw-3'],
  ],
  [
    'access_token query parameter',
    'GET /cb?code=1&access_token=fx0qtok&state=2 failed',
    ['fx0qtok'],
  ],
  ['password pair', 'login password=fx-pw-4 rejected', ['fx-pw-4']],
  [
    'PEM private key body',
    `key ${PEM_BEGIN}\n${PEM_BODY}\n${PEM_END} bad`,
    ['fixture0body', 'line0two'],
  ],
  [
    'PEM private key body cut before its END line',
    `key ${PEM_BEGIN}\n${PEM_BODY}`,
    ['fixture0body', 'line0two'],
  ],
];

/**
 * [label, text, env, redacts] -- the npm suite's rule-level inputs, plus edge
 * shapes. `redacts` says the output must differ from the input, so two sides
 * that both became no-ops can no longer agree their way to green (#1741).
 */
const CASES: Array<[string, string, Env, boolean]> = [
  [
    'all four rules',
    `login as ${EMAIL} failed; header Bearer ${JWT}; api key ${BARE}; typed ${NAMED_VALUE}`,
    NAMED_ENV,
    true,
  ],
  [
    'long identifier survives',
    'expected ActivityCompletionDefinitionSchemaValidator',
    {},
    false,
  ],
  ['long number survives', `count ${'1234567890'.repeat(4)}`, {}, false],
  ['31 chars is under the threshold', 'Fx7'.repeat(10) + 'F', {}, false],
  [
    'stack frame path is not swallowed',
    '    at Object.<anonymous> (/home/runner/work/canary/canary/tests/e2e/checkout-flow-2fa.spec.ts:42:7)',
    {},
    false,
  ],
  ['opt-out 0', `login as ${EMAIL}`, { CANARY_INGEST_REDACT: '0' }, false],
  [
    'opt-out false',
    `login as ${EMAIL}`,
    { CANARY_INGEST_REDACT: 'false' },
    false,
  ],
  [
    'short named values are skipped',
    `pin a1 then ${NAMED_VALUE}`,
    {
      CANARY_INGEST_REDACT_ENV: 'PIN, MEMBER_PASSWORD ,UNSET',
      PIN: 'a1',
      MEMBER_PASSWORD: NAMED_VALUE,
    },
    true,
  ],
  [
    'placeholder is not re-redacted',
    `TOK=<secret:MEMBER_PASSWORD> then ${NAMED_VALUE}`,
    NAMED_ENV,
    true,
  ],
  [
    'a value running past a placeholder still wins',
    // The guard below caught this case vacuous: without the `>` the value
    // never occurred, so both sides returned the input unchanged.
    `<secret:MEMBER_PASSWORD>${NAMED_VALUE}`,
    {
      CANARY_INGEST_REDACT_ENV: 'MEMBER_PASSWORD',
      MEMBER_PASSWORD: `>${NAMED_VALUE}`,
    },
    true,
  ],
  ['jwt after a dash', `id-${JWT}.tail`, {}, true],
  ['email-like without tld', 'user@localhost here', {}, false],
  [
    'overlapping values of two names merge, one name per value',
    `typed ${NAMED_VALUE}-extra and ${NAMED_VALUE}`,
    {
      CANARY_INGEST_REDACT_ENV: 'A,B,C',
      A: NAMED_VALUE,
      B: `${NAMED_VALUE}-extra`,
      C: NAMED_VALUE,
    },
    true,
  ],
  [
    'overlapping occurrences of one value merge',
    'abcabcabcabc',
    { CANARY_INGEST_REDACT_ENV: 'R', R: 'abcabc' },
    true,
  ],
  // #1741: shapes neither redactor caught. Each secret part is SECRET_PART.
  ...SHAPES.map(([label, text]): [string, string, Env, boolean] => [
    label,
    text,
    {},
    true,
  ]),
  ['a bearer placeholder is left alone', 'Bearer <token> sent', {}, false],
  ['"Bearer undefined" is diagnostic, kept', 'got Bearer undefined', {}, false],
  [
    'a URL with only a user name keeps it',
    'clone ssh://git@localhost/repo.git failed',
    {},
    false,
  ],
  [
    'a 40-char path run without upper case survives',
    'see src/util/history/formats/a1b2c3d4e5f6g7h',
    {},
    false,
  ],
  ['prose about passwords survives', 'the password field is empty', {}, false],
];

/**
 * #1813: complexity is asserted as a ratio, not a wall-clock budget. An
 * absolute bound measures the runner (370–584ms for the same SHA under CI
 * coverage); a ratio cancels the runner out. Growing the input 4x reads ~4 for
 * linear work and ~16 for quadratic, so 8 sits a factor of 2 from each.
 */
const GROWTH = 4;
const MAX_SCALING_RATIO = 8;
/** Samples per size; the minimum is kept, since GC and preemption only add. */
const SAMPLES = 7;
/** Each sample repeats the call until it lasts this long: no sub-ms timing. */
const MIN_SAMPLE_MS = 4;

function timeMs(run: () => unknown, reps: number): number {
  const start = process.hrtime.bigint();
  for (let i = 0; i < reps; i++) run();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

/**
 * Warms `run` up, then returns how many calls make one MIN_SAMPLE_MS sample.
 * A full sample is spent as warm-up so no timed sample pays for JIT or regex
 * tier-up: without it, a one-call warm-up read up to 11.25 on a linear shape.
 */
function calibrate(run: () => unknown): number {
  run();
  let once = Infinity;
  for (let i = 0; i < 3; i++) once = Math.min(once, timeMs(run, 1));
  const reps = Math.max(1, Math.ceil(MIN_SAMPLE_MS / Math.max(once, 0.001)));
  timeMs(run, reps);
  return reps;
}

/**
 * Per-call time at make(GROWTH) over per-call time at make(1), each the
 * fastest of SAMPLES samples. Each size gets its own repetition count, so
 * samples at both sizes last about MIN_SAMPLE_MS. With one count for both, a
 * 4n sample ran 4x longer, so it was preempted more often on a busy CPU and
 * read high: 3 failures in 9 runs (8.02–9.00) under 10 busy loops.
 *
 * Catches a quadratic only when it is at least ~1/3 of the cost at n: with a
 * share q, the ratio is 4(1 - q) + 16q = 4 + 12q, which passes 8 at q = 1/3.
 */
function scalingRatio(
  fn: (input: string) => unknown,
  make: (multiplier: number) => string,
): number {
  const small = make(1);
  const large = make(GROWTH);
  const runSmall = () => fn(small);
  const runLarge = () => fn(large);
  const repsSmall = calibrate(runSmall);
  const repsLarge = calibrate(runLarge);
  let bestSmall = Infinity;
  let bestLarge = Infinity;
  // Interleaved, so slow drift (thermal, a neighbour job) hits both sizes.
  for (let i = 0; i < SAMPLES; i++) {
    bestSmall = Math.min(bestSmall, timeMs(runSmall, repsSmall) / repsSmall);
    bestLarge = Math.min(bestLarge, timeMs(runLarge, repsLarge) / repsLarge);
  }
  return bestLarge / bestSmall;
}

/** Which side of MAX_SCALING_RATIO the caller asserts the ratio lands on. */
type ExpectedSide = 'below' | 'above';

/**
 * A reading, measured a second time only when the first lands on the wrong
 * side of the bound for `expected`; the reading on the expected side wins.
 * This is a confirmatory re-measurement inside one assertion, NOT a test
 * retry: at most one extra reading, and nothing is re-run on any other failure.
 *
 * 'below' (every real redactor): the lower of two readings is kept. Noise does
 * not only push a ratio up: noise on the n samples pulls it down (under 10 busy
 * loops a linear case read as low as 1.79 and the planted quadratic as low as
 * 9.59), so a low reading is not proof of linear work. Taking the lower of two
 * is still cheap: a real quadratic reads well over the bound on both, and in
 * review probes it hid 0 of 60 pure and 0 of 60 mixed quadratics. The cost is
 * a borderline quadratic (about 1/3 to 0.45 of the cost at n), whose miss rate
 * roughly doubles (#1827).
 *
 * 'above' (the planted quadratic only): the higher of two readings is kept.
 * That same noise on the n samples is what read the planted quadratic at 7.88
 * on CI (#1863), and 'below' never looks twice at a low reading. Keeping the
 * higher cannot hide the failure this case guards: a non-backtracking engine
 * reads ~4 on both tries, still under the bound.
 */
function confirmReading(measure: () => number, expected: ExpectedSide): number {
  const first = measure();
  if (expected === 'below') {
    return first < MAX_SCALING_RATIO ? first : Math.min(first, measure());
  }
  return first > MAX_SCALING_RATIO ? first : Math.max(first, measure());
}

/** scalingRatio, confirmed by confirmReading for the side the caller expects. */
function confirmedScalingRatio(
  fn: (input: string) => unknown,
  make: (multiplier: number) => string,
  expected: ExpectedSide,
): number {
  return confirmReading(() => scalingRatio(fn, make), expected);
}

/** Placeholder while no npm redactor is loaded: any call is a test bug. */
const UNLOADED: RedactText = () => {
  throw new Error('npm redactor not loaded');
};
let npmRedactText: RedactText = UNLOADED;

beforeAll(async () => {
  const path = join(
    process.cwd(),
    '..',
    'npm',
    'src',
    'reporters',
    'ingest',
    'redact.ts',
  );
  const mod = (await import(path)) as { redactText: RedactText };
  npmRedactText = mod.redactText;
});

// Release the loaded module handle so no later file in the worker sees it.
afterAll(() => {
  npmRedactText = UNLOADED;
});

describe('history redactor parity with the TestTracker redactor (#1354)', () => {
  it.each(CASES)('%s', (_label, text, env, redacts) => {
    const out = redactCredentials(text, env);
    expect(out).toBe(npmRedactText(text, env));
    if (redacts) expect(out).not.toBe(text);
    else expect(out).toBe(text);
  });

  it.each(SHAPES)('#1741 both redactors remove a %s', (_label, text, parts) => {
    for (const out of [redactCredentials(text, {}), npmRedactText(text, {})]) {
      expect(parts.filter((p) => out.includes(p))).toEqual([]);
      expect(out).toContain('<token>');
      expect(redactCredentials(out, {})).toBe(out);
      expect(npmRedactText(out, {})).toBe(out);
    }
  });

  it('#1741 strips bidi, zero-width, C1 and separator code points, keeps \\n and \\t', () => {
    const text = 'a‮b⁦c​d\u0085e f g﻿h\r\n\ti\u0000j';
    expect(redactFailureText(text, {}, '/repo')).toBe('abcdefgh\n\tij');
  });

  it('#1741 C1 CSI and OSC introducers take their parameters with them', () => {
    const csi = 'x\u009B31;1my';
    const oscBel = 'x\u009D0;fixture-title\u0007y';
    const oscSt = 'x\u009D8;;https://example.test/\u009Cy';
    const escOscSt = 'x\u001B]0;fixture-title\u009Cy';
    for (const text of [csi, oscBel, oscSt, escOscSt])
      expect(redactFailureText(text, {}, '/repo')).toBe('xy');
  });

  it('#1741 a zero-width split no longer hides a bare token', () => {
    const half = 'Fx7'.repeat(6);
    expect(redactFailureText(`k ${half}​${half}`, {}, '/repo')).toBe(
      'k <token>',
    );
  });

  it('both are idempotent on their own output', () => {
    const once = redactCredentials(`${EMAIL} ${JWT} ${BARE}`, NAMED_ENV);
    expect(redactCredentials(once, NAMED_ENV)).toBe(once);
    expect(npmRedactText(once, NAMED_ENV)).toBe(once);
  });

  it('redactFailureText is idempotent and adds only the ANSI and path rules', () => {
    const esc = String.fromCharCode(27);
    const text = `${esc}[31m${EMAIL}${esc}[39m at f (/opt/fixture-ci/x/lib.js:1:2)`;
    const once = redactFailureText(text, {}, '/repo');
    expect(once).toBe('<email> at f (<path>/lib.js:1:2)');
    expect(redactFailureText(once, {}, '/repo')).toBe(once);
  });

  it('a URL path after its host, and relative paths, are left alone', () => {
    const text = 'GET https://dash.example/api/v1/x failed in tests/a.spec.ts';
    expect(redactFailureText(text, {}, '/repo')).toBe(text);
  });

  it('a file:// URL to a Windows path is rewritten whole', () => {
    expect(
      redactFailureText(
        'at file:///C:/Users/fixture/a/b.js:1:1',
        {},
        'C:\\repo',
      ),
    ).toBe('at <path>/b.js:1:1');
    expect(
      redactFailureText('see file:///C:/repo/src/c.ts', {}, 'C:\\repo'),
    ).toBe('see src/c.ts');
  });

  it('Windows and file:// paths are rewritten too', () => {
    const text =
      'at f (C:\\Users\\fixture\\a\\b.js:1:1) and file:///repo/src/c.ts';
    expect(redactFailureText(text, {}, '/repo')).toBe(
      'at f (<path>/b.js:1:1) and src/c.ts',
    );
  });

  describe('#1742 a path ending at a home directory keeps no user name', () => {
    // Home paths are joined at runtime so the leak gate's home-directory
    // pattern never sees one as a literal in this file.
    const MAC_HOME = ['', 'Users', 'fixture-user'].join('/');
    const LINUX_HOME = ['', 'home', 'fixture-user'].join('/');
    const WIN_HOME = ['C:', 'Users', 'fixture-user'].join('\\');
    const DEEP_HOME = ['', 'data', 'home', 'fixture.user'].join('/');
    it.each([
      ['macOS home', `cd ${MAC_HOME} failed`, 'cd <path> failed'],
      ['Linux home', `cwd=${LINUX_HOME}`, 'cwd=<path>'],
      ['Windows home', `in ${WIN_HOME}`, 'in <path>'],
      [
        'a dotted user name under home',
        `mount ${DEEP_HOME} here`,
        'mount <path> here',
      ],
      ['two segments, even with a dot', 'see /srv/fixture.user', 'see <path>'],
      [
        'a bare directory name is no file',
        'in /opt/fixture-ci/workspace',
        'in <path>',
      ],
      [
        'a file keeps its name',
        'at /opt/fixture-ci/x/lib.js:1:2',
        'at <path>/lib.js:1:2',
      ],
    ])('%s', (_label, text, want) => {
      expect(redactFailureText(text, {}, '/repo')).toBe(want);
    });

    it('the injected home directory, and any prefix of it, are bare', () => {
      // HOME is injected through env, never read from this machine.
      const env = { HOME: '/srv/accounts/fixture.user' };
      expect(
        redactFailureText('at /srv/accounts/fixture.user now', env, '/repo'),
      ).toBe('at <path> now');
      expect(
        redactFailureText('at /srv/accounts/fixture.user/', env, '/repo'),
      ).toBe('at <path>/');
      const win = { USERPROFILE: 'D:\\Profiles\\fixture.user' };
      expect(
        redactFailureText('at D:\\Profiles\\fixture.user', win, '/repo'),
      ).toBe('at <path>');
    });

    it('the account name is bare anywhere, not only under a home root', () => {
      // Post-push review of #1809: a dotted account name outside any home
      // root looked like a file and survived. The account is known from
      // HOME's last segment or USER / USERNAME, all injected through env.
      const home = { HOME: '/srv/accounts/fixture.user' };
      expect(
        redactFailureText('in /mnt/build/fixture.user', home, '/repo'),
      ).toBe('in <path>');
      for (const key of ['USER', 'USERNAME']) {
        expect(
          redactFailureText(
            'in /tmp/ws/fixture.user',
            { [key]: 'fixture.user' },
            '/repo',
          ),
        ).toBe('in <path>');
      }
      // A file beneath that directory still keeps only its own name.
      expect(
        redactFailureText('at /mnt/build/fixture.user/log.txt', home, '/repo'),
      ).toBe('at <path>/log.txt');
      // macOS and Windows file systems ignore case, so the match does too.
      expect(
        redactFailureText('in /mnt/build/Fixture.User', home, '/repo'),
      ).toBe('in <path>');
    });

    it('is idempotent', () => {
      const once = redactFailureText(`cd ${LINUX_HOME}`, {}, '/repo');
      expect(redactFailureText(once, {}, '/repo')).toBe(once);
    });
  });

  describe('confirmReading (#1863)', () => {
    /** A fake measurement that hands out `readings` in order and counts calls. */
    function readingsOf(...readings: number[]) {
      const fake = {
        calls: 0,
        measure: (): number => {
          const reading = readings[fake.calls++];
          if (reading === undefined) throw new Error('measured too often');
          return reading;
        },
      };
      return fake;
    }

    it('keeps a first reading already below the bound when below is expected', () => {
      const fake = readingsOf(5, 99);
      expect(confirmReading(fake.measure, 'below')).toBe(5);
      expect(fake.calls).toBe(1);
    });

    it('keeps the lower of two readings when below is expected', () => {
      const fake = readingsOf(9, 5);
      expect(confirmReading(fake.measure, 'below')).toBe(5);
      expect(fake.calls).toBe(2);
    });

    it('keeps a first reading already above the bound when above is expected', () => {
      const fake = readingsOf(14, 1);
      expect(confirmReading(fake.measure, 'above')).toBe(14);
      expect(fake.calls).toBe(1);
    });

    it('keeps the higher of two readings when above is expected', () => {
      // The #1863 shape: noise on the n samples read a real quadratic at 7.88.
      const fake = readingsOf(7.884231777440032, 14);
      expect(confirmReading(fake.measure, 'above')).toBe(14);
      expect(fake.calls).toBe(2);
    });

    it('re-measures a reading exactly at the bound when above is expected', () => {
      const fake = readingsOf(MAX_SCALING_RATIO, 12);
      expect(confirmReading(fake.measure, 'above')).toBe(12);
    });

    it('still reads a non-quadratic below the bound when above is expected', () => {
      // A linear engine reads ~4 on both tries, so the planted positive fails.
      const fake = readingsOf(4, 4.2);
      expect(confirmReading(fake.measure, 'above')).toBeLessThan(
        MAX_SCALING_RATIO,
      );
    });
  });

  describe('confirmedScalingRatio (#1813)', () => {
    it('reads a quadratic backtracking regex above the bound', () => {
      // Planted positive: `/a*b/` on a run of `a` retries from every start.
      // This relies on V8's backtracking regex engine. If Node turns on the
      // linear (non-backtracking) engine by default, this case reads ~4 and
      // fails loudly here; it never passes silently (#1827).
      const ratio = confirmedScalingRatio(
        (s) => /a*b/.test(s),
        (m) => 'a'.repeat(1500 * m),
        'above',
      );
      expect(ratio).toBeGreaterThan(MAX_SCALING_RATIO);
    });

    it('reads a linear scan below the bound', () => {
      const ratio = confirmedScalingRatio(
        (s) => /b/.test(s),
        (m) => 'a'.repeat(100_000 * m),
        'below',
      );
      expect(ratio).toBeLessThan(MAX_SCALING_RATIO);
    });
  });

  /**
   * Long runs with no match; `m` scales the run, m = 1 is the base size.
   *
   * Failure mode these cases cannot report: an EXPONENTIAL (catastrophic
   * backtracking) regression hangs the worker instead of failing. Each redactor
   * call is synchronous, so vitest's 30s `testTimeout`, a timer on the same
   * thread, never gets to fire; the job runs until the CI job timeout. A hang
   * in this file is that regression, not a slow runner (#1827).
   */
  const RUNS: Array<[string, (m: number) => string]> = [
    ['a', (m) => 'a'.repeat(8000 * m)],
    ['a.', (m) => 'a.'.repeat(4000 * m)],
    ['/a', (m) => '/a'.repeat(4000 * m)],
    // #1741 rules: unterminated starts of every new shape.
    ['x://a:', (m) => `x://${'a:'.repeat(4000 * m)}`],
    ['a://', (m) => 'a://'.repeat(2000 * m)],
    ['Bearer', (m) => 'Bearer '.repeat(1200 * m)],
    ['password=', (m) => 'password='.repeat(900 * m)],
    ['BEGIN', (m) => `${'-----BEGIN '.repeat(700 * m)}A PRIVATE KEY-----`],
    ['BEGIN A', (m) => `-----BEGIN ${'A '.repeat(4000 * m)}`],
    ['aB1/', (m) => 'aB1/'.repeat(2000 * m)],
    ['U+009B', (m) => '\u009B'.repeat(8000 * m)],
    ['U+009D', (m) => '\u009D'.repeat(8000 * m)],
  ];
  // Each redactor alone: one side's quadratic would hide behind the other's
  // larger linear cost if they were timed together.
  const REDACTORS: Array<[string, (s: string) => string]> = [
    ['history', (s) => redactFailureText(s, {}, '/repo')],
    ['npm', (s) => npmRedactText(s, {})],
  ];
  it.each(
    REDACTORS.flatMap(([who, fn]) =>
      RUNS.map(([run, make]) => [who, run, fn, make] as const),
    ),
  )(
    '%s redactor stays linear on a long %s run with no match',
    (_who, _run, fn, make) => {
      expect(confirmedScalingRatio(fn, make, 'below')).toBeLessThan(
        MAX_SCALING_RATIO,
      );
    },
  );
});
