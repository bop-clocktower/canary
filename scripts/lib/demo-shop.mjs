// demo-shop -- the invented birdhouse shop behind scripts/demo-feed.mjs
// (#1151). Everything here is made up; nothing describes a real shop.

import {
  DAY,
  MINUTE,
  ciReady,
  collectedFrom,
  iso,
  makeQuarantine,
  makeResult,
  makeRun,
  makeSite,
  seeded,
} from '../../agents/skills/lib/contracts/shapes/build.mjs';

const SCOPE = { id: 'demo', env: 'showcase' };
const RUNS = 30;

// `returns` has no test anywhere: that is the gap the matrix should show.
const FEATURES = {
  browse: 'Browse birdhouses',
  search: 'Search',
  cart: 'Cart',
  checkout: 'Checkout',
  gifts: 'Gift cards',
  tracking: 'Order tracking',
  returns: 'Returns',
};

/** [feature (null: says nothing, '': covers none), title, what it checks, tags] */
const PRICING = [
  [
    'cart',
    'adds up mixed quantities',
    'Two nest boxes and a feeder cost what the shelf says.',
  ],
  [
    'cart',
    'rounds half a cent once',
    'Rounding happens on the total, not on every line.',
  ],
  [
    'checkout',
    'adds tax after the discount',
    'Tax is worked out on the price actually paid.',
  ],
  [
    'checkout',
    'takes the spring discount',
    'Ten percent off nest boxes in spring.',
    'promo:spring-nesting',
  ],
  [
    'gifts',
    'never goes below zero',
    'A large gift card leaves a balance, not a negative order.',
  ],
  [
    'search',
    'folds accents in a query',
    'A search with or without accents finds the same birdhouse.',
  ],
  [
    null,
    'formats a price in the shopper locale',
    'A price reads the way the shopper writes prices.',
  ],
  [
    '',
    'loads the settings file',
    'The settings file parses and has no unknown key.',
  ],
];
const ORDERS = [
  [
    'checkout',
    'reserves stock when an order is placed',
    'The last birdhouse cannot be sold twice.',
  ],
  [
    'checkout',
    'applies a promotion only once',
    'Pressing pay twice does not discount twice.',
    'promo:spring-nesting',
  ],
  [
    'tracking',
    'shows a parcel as shipped',
    'A shipped order says so within a minute.',
    'case:BH-12',
  ],
  [
    'gifts',
    'restores the balance of a cancelled order',
    'A gift card is whole again after a cancellation.',
    'case:BH-31',
  ],
  [
    null,
    'retries a lost stock message',
    'A dropped message is sent again and counted once.',
  ],
];
const PARTNERS = [
  [
    'tracking',
    'accepts the carrier status list',
    'Every status the carrier sends has a place in the shop.',
  ],
  [
    'checkout',
    'sends the card network what it expects',
    'The payment request has every required field.',
  ],
];
const BROWSER = [
  [
    'browse',
    'filters birdhouses by species',
    'Choosing wrens shows only houses that fit a wren.',
    'case:BH-2',
  ],
  [
    'search',
    'finds a feeder by part of its name',
    'Typing three letters is enough to find it.',
    'case:BH-4',
  ],
  [
    'cart',
    'keeps the cart after signing in',
    'Nothing is lost when a visitor signs in.',
    'case:BH-9',
  ],
  [
    'checkout',
    'buys a nest box as a guest',
    'A visitor can pay without making an account.',
    'case:BH-1',
    'promo:spring-nesting',
  ],
  [
    'checkout',
    'buys three for the price of two',
    'The cheapest of three is free.',
    'promo:winter-seed',
  ],
];
const PHOTOS = [
  [
    'browse',
    'product photo matches the approved one',
    'The page looks the way it was signed off.',
  ],
];
const LOAD = [
  [
    'search',
    'answers 200 searches a second',
    'Search stays fast on the busiest day.',
  ],
];
const RETIRED = 'prints a packing slip';

/** `status` of the test titled `title` on run `i` (0 is the latest). */
const always = (title, status) => (t) => (t === title ? status : undefined);

/** On some older runs, and on the latest, the same two tests are flaky. */
const flakyBrowser = (title, i, random) => {
  if (title === 'keeps the cart after signing in' && i % 6 === 0)
    return 'flaky';
  return title === 'finds a feeder by part of its name' && random() < 0.08
    ? 'flaky'
    : undefined;
};

/** Failing for the last three runs: something broke, and is still broken. */
const brokeRecently = (title, i) =>
  title === 'applies a promotion only once' && i < 3 ? 'failed' : undefined;

const ERROR = {
  message: 'expected total 40.50, received 36.45: the discount was taken twice',
  stack: null,
};

/** Each suite: level, tests, and what is particular about its runs. */
const SUITES = {
  pricing: { level: 'unit', tests: PRICING },
  orders: { level: 'integration', tests: ORDERS, pick: brokeRecently },
  partners: { level: 'contract', tests: PARTNERS },
  browser: { level: 'e2e', tests: BROWSER, pick: flakyBrowser },
  // Its second shard never arrived for the latest run.
  phones: { level: 'e2e', tests: BROWSER, shards: 2, lost: true },
  // Someone stopped the latest run.
  photos: { level: 'e2e', tests: PHOTOS, latest: 'cancelled' },
  // Last ran twelve days ago.
  load: { level: 'performance', tests: LOAD, age: 12 },
};
// Nobody said for the other suites, so the page calls those unknown.
const AGAINST = { pricing: 'mocked', orders: 'fake-backend', browser: 'live' };
const NEVER = { suite: 'accessibility', level: 'e2e' };

function resultOf(suite, [feature, title, description, ...tags], status) {
  const features =
    feature === null ? {} : { features: feature ? [feature] : [] };
  return makeResult({
    title,
    file: `tests/${suite}/${feature || 'shop'}.spec.ts`,
    status,
    duration_ms: 40 + title.length * 7,
    area: feature || null,
    description,
    tags,
    ...features,
    ...(status === 'failed' ? { error: ERROR } : {}),
  });
}

/** Run `i` of a suite, as one record or one per shard that reported. */
function runsOf(suite, spec, i, now, random) {
  const { level, tests, pick = always(), shards, lost, latest, age = 0 } = spec;
  const results = tests.map((t) =>
    resultOf(suite, t, pick(t[1], i, random) ?? 'passed'),
  );
  const record = (own, shard = null) =>
    makeRun({
      scope: SCOPE,
      suite,
      id: `${suite}-${RUNS - i}`,
      finished: now - (age + i) * DAY - 45 * MINUTE,
      level,
      ranAgainst: AGAINST[suite],
      results: own,
      collected: collectedFrom(own),
      shard,
      ...(i === 0 && latest ? { status: latest } : {}),
    });
  if (!shards) return [record(results)];
  return [...Array(shards).keys()]
    .filter((s) => !(lost && i === 0 && s > 0))
    .map((s) =>
      record(
        results.filter((_, n) => n % shards === s),
        { index: s + 1, total: shards },
      ),
    );
}

const register = (now) => [
  makeQuarantine(SCOPE, now - 60 * DAY, {
    title: RETIRED,
    file: 'tests/browser/shop.spec.ts',
    reason: 'test: skip the packing slip until the printer service is back',
    expires_on: iso(now - 5 * DAY).slice(0, 10),
  }),
  makeQuarantine(SCOPE, now - 4 * DAY, {
    title: 'shows delivery dates on a map',
    file: 'tests/browser/tracking.spec.ts',
    reason: 'test: skip the delivery map while its test data is rebuilt',
    expires_on: iso(now + 20 * DAY).slice(0, 10),
  }),
];

/** The shop's feed; the same `now` always gives the same feed. */
export function demoFeed(now) {
  const random = seeded(1151);
  const runs = Object.entries(SUITES).flatMap(([suite, spec]) =>
    [...Array(RUNS).keys()].flatMap((i) => runsOf(suite, spec, i, now, random)),
  );
  const declared = Object.entries(SUITES).map(([suite, { level }]) => ({
    suite,
    level,
  }));
  return makeSite({
    scope: SCOPE,
    now,
    runs,
    suites: [...declared, NEVER].map((s) => ({ scope: SCOPE, ...s })),
    features: Object.entries(FEATURES).map(([slug, name]) => ({ slug, name })),
    tag_groups: [
      { prefix: 'promo', label: 'Promotions' },
      { prefix: 'case', label: 'Manual cases' },
    ],
    register: register(now),
    assessments: ciReady(SCOPE, now, {
      'coverage-depth': { status: 'degraded', value: 0.58 },
      flakiness: { status: 'healthy', value: 0.02 },
      'assertion-quality': { status: 'healthy', value: 0.94 },
      'suite-runtime': { status: 'critical', value: 1.3 },
      'critical-paths': { reason: 'no list of critical paths was supplied' },
    }),
    sample: true,
  });
}
