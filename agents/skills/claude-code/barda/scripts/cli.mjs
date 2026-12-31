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
  logNote,
} from '../../../lib/parse-args.mjs';
import { isMain } from '../../../lib/is-main.mjs';
import { outProblem } from './build.mjs';
import { jobFor } from './jobs.mjs';
import { plain, systemErrorReason } from '../../../lib/hardening/output.mjs';

const PREFIX = 'canary-barda:';
const EXIT_ABSTAINED = 3;

const USAGE =
  'usage: canary-barda [-h] (--feed PATH | --sites PATH) --out DIR\n' +
  '                    [--title TEXT] [--home URL] [--strict]\n' +
  '                    [--case-review]\n' +
  '\n' +
  'Build a static QA site (index.html, site.json, kit/) from a canary.site/1\n' +
  'feed, or with --sites a picker page and one site per entry of a JSON list:\n' +
  '[{"slug": "web", "title": "Web shop", "feed": "web.site.json"}]\n' +
  'Feeds are validated first; one invalid feed builds nothing.\n' +
  '--home makes the logo on every page a link to URL: a path from the top\n' +
  'of the web site, like /, or an http(s) address.\n' +
  '--case-review adds case-review/, a page that reviews manual test cases\n' +
  'in the browser, and links every page to it.';

export const CLI_SPEC = {
  prog: 'canary-barda',
  booleans: { '--strict': 'strict', '--case-review': 'caseReview' },
  values: {
    '--feed': { key: 'feed' },
    '--sites': { key: 'sites' },
    '--out': { key: 'out' },
    '--title': { key: 'title' },
    '--home': { key: 'home' },
  },
  required: ['--out'],
};

const parseArgs = createParser(CLI_SPEC);

function summarize(args, job, files) {
  if (job.empty.length) {
    // A page of abstentions is honest; a "built" line over it reads as done.
    console.log(
      logNote(
        `${PREFIX} ABSTAINED: built ${args.out} from ${job.empty.join(', ')} with 0 runs; every run panel will abstain.${job.others ?? ''}`,
      ),
    );
    return args.strict ? EXIT_ABSTAINED : 0;
  }
  console.log(
    logNote(`${PREFIX} built ${args.out}: ${files} file(s), ${job.built}`),
  );
  return 0;
}

/** Writes the job and reports it; nothing is written over a blocked out dir. */
function run(args, job) {
  const blocked = outProblem(args.out);
  if (blocked) {
    console.error(logNote(`${PREFIX} ${blocked}`));
    return 1;
  }
  try {
    return summarize(args, job, job.write(args.out));
  } catch (exc) {
    // e.g. --out under a regular file: ENOTDIR, never a raw stack trace.
    console.error(
      logNote(
        `${PREFIX} cannot build into ${args.out}: ${systemErrorReason(exc)}`,
      ),
    );
    return 1;
  }
}

// Pages sit at different depths, so a relative path would name a different
// place on each; and a link must not be able to run code. Browsers drop tabs and
// line breaks from an address, so `/<tab>/host` would leave the site.
const HOME = /^(\/(?![/\\])|https?:\/\/[^/\s])\S*$/i;

function usageError({ feed, sites, home }) {
  if (Boolean(feed) === Boolean(sites))
    return 'give exactly one of --feed and --sites';
  if (home != null && !HOME.test(home))
    return '--home must start with /, http:// or https://';
  return null;
}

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
  const job = jobFor(args);
  if (!job.write) {
    // An error can quote a list entry (a slug, a feed path); flatten it.
    for (const e of job.errors)
      console.error(logNote(`${PREFIX} invalid feed: ${plain(e, 4000)}`));
    console.error(logNote(`${PREFIX} nothing built`));
    return 1;
  }
  return run(args, job);
}

// `process.exitCode`, not `process.exit()` (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
