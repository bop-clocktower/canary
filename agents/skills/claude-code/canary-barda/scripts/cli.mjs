#!/usr/bin/env node
// canary-barda -- build a standalone QA site from a canary.site/1 feed
// (#1151 phase 3b).
//
// Validates the feed, then writes index.html, site.json and the site kit into
// --out; --sites builds a picker and one such site per listed feed (#1151
// phase 5). An invalid feed builds nothing. A feed with zero runs still builds
// (every run panel abstains on the page) but says so: ABSTAINED, exit 3 under
// --strict (#508). Writes only, never deploys.
//
// Exit: 0 built · 1 unreadable/invalid feed or unusable --out · 2 usage ·
// 3 under --strict when the feed carries zero runs.
//
// Invoked via `canary skills run canary-barda -- --feed <file> --out <dir>`.

import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
} from '../../../lib/parse-args.mjs';
import { isMain } from '../../../lib/is-main.mjs';
import { buildSite, buildSites, outProblem } from './build.mjs';
import { readFeed } from './feed.mjs';
import { panelsFor } from './page.mjs';
import { readSites } from './sites.mjs';

const PREFIX = 'canary-barda:';
const EXIT_ABSTAINED = 3;

const USAGE =
  'usage: canary-barda [-h] (--feed PATH | --sites PATH) --out DIR\n' +
  '                    [--title TEXT] [--strict]\n' +
  '\n' +
  'Build a static QA site (index.html, site.json, kit/) from a canary.site/1\n' +
  'feed, or with --sites a picker page and one site per entry of a JSON list:\n' +
  '[{"slug": "web", "title": "Web shop", "feed": "web.site.json"}]\n' +
  'Feeds are validated first; one invalid feed builds nothing.';

export const CLI_SPEC = {
  prog: 'canary-barda',
  booleans: { '--strict': 'strict' },
  values: {
    '--feed': { key: 'feed' },
    '--sites': { key: 'sites' },
    '--out': { key: 'out' },
    '--title': { key: 'title' },
  },
  required: ['--out'],
};

const parseArgs = createParser(CLI_SPEC);

/** One feed as a job: what to write, and what to say about it. */
function feedJob({ feed, title }) {
  const { doc, errors } = readFeed(feed);
  if (!doc) return { errors };
  return {
    errors,
    write: (out) => buildSite(doc, out, { title: title ?? 'QA site' }),
    empty: doc.runs.length === 0 ? ['a feed'] : [],
    built: `${panelsFor(doc).length} panels, ${doc.runs.length} run(s)`,
  };
}

/** A list of sites as a job; `empty` names each site with no runs. */
function sitesJob({ sites: file, title }) {
  const { sites, index, errors } = readSites(file);
  if (!sites) return { errors };
  return {
    errors,
    write: (out) =>
      buildSites({ sites, index }, out, { title: title ?? 'QA sites' }),
    empty: sites.filter((s) => !s.doc.runs.length).map((s) => s.slug),
    built: `${sites.length} site(s): ${sites.map((s) => s.slug).join(', ')}`,
  };
}

function summarize(args, job, files) {
  if (job.empty.length) {
    // A page of abstentions is honest; a "built" line over it reads as done.
    console.log(
      `${PREFIX} ABSTAINED: built ${args.out} from ${job.empty.join(', ')} with 0 runs; every run panel will abstain.`,
    );
    return args.strict ? EXIT_ABSTAINED : 0;
  }
  console.log(`${PREFIX} built ${args.out}: ${files} file(s), ${job.built}`);
  return 0;
}

/** Writes the job and reports it; nothing is written over a blocked out dir. */
function run(args, job) {
  const blocked = outProblem(args.out);
  if (blocked) {
    console.error(`${PREFIX} ${blocked}`);
    return 1;
  }
  try {
    return summarize(args, job, job.write(args.out));
  } catch (exc) {
    // e.g. --out under a regular file: ENOTDIR, never a raw stack trace.
    console.error(`${PREFIX} cannot build into ${args.out}: ${exc.message}`);
    return 1;
  }
}

const usageError = ({ feed, sites }) =>
  Boolean(feed) === Boolean(sites)
    ? 'give exactly one of --feed and --sites'
    : null;

export function main(argv = []) {
  const { opts: args, help, error } = parseArgs(argv);
  if (help) {
    console.log(USAGE);
    return 0;
  }
  const misuse = error ?? usageError(args);
  if (misuse) {
    console.error(formatUsageError(CLI_SPEC.prog, misuse));
    return EXIT_USAGE;
  }
  const job = args.sites ? sitesJob(args) : feedJob(args);
  if (!job.write) {
    for (const e of job.errors) console.error(`${PREFIX} invalid feed: ${e}`);
    console.error(`${PREFIX} nothing built`);
    return 1;
  }
  return run(args, job);
}

// `process.exitCode`, not `process.exit()` (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
