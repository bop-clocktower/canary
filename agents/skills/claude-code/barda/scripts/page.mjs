// page -- the index.html canary-barda writes (#1151 phase 3b).
//
// No inline script, no inline style and no handler attribute: the page loads
// kit/canary-site.js and kit/*.css from its own origin, so it runs under a
// `script-src 'self'` CSP. The kit finds the feed through the meta tag.

/** @import { SiteFeed } from '../../../lib/contracts/records.d.mts' */

/**
 * @typedef {object} Shell
 * @property {string} title
 * @property {string} meta
 * @property {string} script
 * @property {string} body
 * @property {string} [kit]
 */

/**
 * Every panel, in the order of a reader's questions: did the tests pass, what
 * needs attention, how is each suite, what is tested, what cannot be relied on,
 * and what this project does not measure. Must match the tags
 * lib/site-kit/canary-site.js registers (tested).
 */
export const PANEL_TAGS = [
  'canary-verdict',
  'canary-attention',
  'canary-suites',
  'canary-feature-matrix',
  'canary-tag-groups',
  'canary-flaky-skipped',
  'canary-pillars',
  'canary-reporting',
];

/**
 * A panel only a configured project can use is left off everyone else's page.
 * @param {Pick<SiteFeed, 'tag_groups'>} doc
 */
export const panelsFor = (doc) =>
  PANEL_TAGS.filter(
    (tag) =>
      tag !== 'canary-tag-groups' ||
      /** @type {number} */ (doc.tag_groups?.length) > 0,
  );

/** @param {string} s */
const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Light-DOM text, shown only if the kit never runs (opened from file://, or
// kit/ not deployed). No panel's shadow root has a default slot, so once a
// panel upgrades this is hidden -- no inline script needed to say why.
const FALLBACK =
  '<p>This panel did not load: the script in kit/ could not run. ' +
  'Serve this directory over http(s); a file:// page cannot load it.</p>';

/**
 * The document around a page's body; `meta` names the data it loads. `kit` is
 * where the kit is from this page.
 * @param {Shell} parts
 */
const shell = ({ title, meta, script, body, kit = 'kit/' }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    ${meta}
    <title>${escape(title)}</title>
    <link rel="icon" href="${kit}mark.png">
    <link rel="stylesheet" href="${kit}tokens.css">
    <link rel="stylesheet" href="${kit}page.css">
    <script type="module" src="${kit}${script}"></script>
  </head>
  <body>
${body}
  </body>
</html>
`;

/**
 * The wordmark and the links after it. `slot` puts it in the verdict's band,
 * and `home` makes the wordmark a link there.
 * @param {{ kit?: string, nav?: string, slot?: string, home?: string }} parts
 */
const brand = ({ kit = 'kit/', nav = '', slot = '', home = '' }) => {
  const mark = `<img src="${kit}mark.png" alt="" width="36" height="36">
        <span>Canary</span>`;
  return `    <header class="brand"${slot && ` slot="${slot}"`}>
      <div class="brand-inner">
        ${home ? `<a class="home" href="${escape(home)}" aria-label="Canary home">${mark}</a>` : mark}${nav}
      </div>
    </header>`;
};

/**
 * A page that opens with a plain heading instead of a verdict.
 * @param {{ title: string, lead: string, body: string, kit?: string, nav?: string, home?: string }} parts
 */
const headed = ({
  title,
  lead,
  body,
  kit,
  nav,
  home,
}) => `${brand({ kit, nav, home })}
    <main>
      <div class="page-head">
        <h1>${escape(title)}</h1>
        <p>${lead}</p>
      </div>
${body}
    </main>`;

/**
 * Each element's id is its tag, so the attention list can link to a panel.
 * @param {string[]} tags
 */
const elements = (tags) =>
  tags
    .map((tag) => `      <${tag} id="${tag}">${FALLBACK}</${tag}>`)
    .join('\n');

const BANNER =
  '    <p class="sample"><strong>Sample data.</strong> This shop and its tests are invented.</p>\n';

/**
 * One site's page. The banner follows from the feed's own `sample` flag, so a
 * page built from a copied demo feed still carries it (S10). `unlisted` asks
 * search engines to leave the page out.
 * @param {{ title: string, doc: Pick<SiteFeed, 'sample' | 'tag_groups'>, inPicker?: boolean, unlisted?: boolean, review?: string, home?: string }} options
 */
export function page({
  title,
  doc,
  inPicker = false,
  unlisted = false,
  review = '',
  home = '',
}) {
  const [verdict, ...rest] = panelsFor(doc);
  const nav =
    (inPicker ? '\n        <nav><a href="../">All sites</a></nav>' : '') +
    review;
  return shell({
    title,
    meta:
      '<meta name="canary-feed" content="site.json">' +
      (unlisted ? '\n    <meta name="robots" content="noindex">' : ''),
    script: 'canary-site.js',
    body: `    <main>
    <${verdict} id="${verdict}">
${brand({ nav, slot: 'top', home })}
      <h1 slot="project">${escape(title)}</h1>
      ${FALLBACK}
    </${verdict}>
${doc.sample === true ? BANNER : ''}${elements(rest)}
    </main>`,
  });
}

/**
 * The front page of a build with several sites.
 * @param {{ title: string, review?: string, home?: string }} options
 */
export const pickerPage = ({ title, review = '', home = '' }) =>
  shell({
    title,
    meta: '<meta name="canary-sites" content="sites.json">',
    script: 'picker.js',
    body: headed({
      title,
      lead: 'Pick a project to see its latest test results.',
      body: elements(['canary-sites', 'canary-standards']),
      nav: review,
      home,
    }),
  });

/** The review page's directory, and the slug --sites keeps for it. */
export const REVIEW_SLUG = 'case-review';

// Nothing a person writes or opens on the review page may leave it (#1884):
// the browser refuses every request its code could make.
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
  "font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";

/** The link every page gets when the build has a review page (P12). */
export const reviewLink = (up = '') =>
  `\n        <nav><a href="${up}${REVIEW_SLUG}/">Review cases</a></nav>`;

const REVIEW_FALLBACK =
  '      <div id="case-review"><p>The review did not load: the script in ' +
  'kit/ could not run. Serve this directory over http(s); a file:// page ' +
  'cannot load it.</p></div>';

/**
 * case-review/index.html: its own policy, the top kit, and a way back.
 * @param {{ home?: string }} options
 */
export const reviewPage = ({ home = '' } = {}) =>
  shell({
    title: 'Review cases',
    meta: `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    script: 'case-review-page.js',
    kit: '../kit/',
    body: headed({
      title: 'Review cases',
      lead: 'Write a case or open a CSV file. Nothing you write or open leaves this computer.',
      body: REVIEW_FALLBACK,
      kit: '../kit/',
      nav: '\n        <nav><a href="../">Back to the site</a></nav>',
      home,
    }),
  });
